-- =====================================================================
-- Cambio 12 (corrección 1): avisos leídos y descartados
--
-- Los avisos de mis_avisos() se calculan al momento, no se guardan. Lo que
-- se guarda ahora es, por usuario, cuáles leyó y cuáles descartó:
--
--   1. Tabla avisos_leidos (usuario_id, clave, leido_en, descartado_en).
--      RLS: cada usuario solo ve, crea, cambia y borra sus filas.
--   2. mis_avisos(): desde su definición ACTUAL
--      (20261211090000_cuenta_pago_cooperativa.sql). Ahora devuelve un aviso
--      por caso, con su clave y el id al que se refiere (ref_id):
--        contrasena_temporal:<usuario>
--        perfil_incompleto:<usuario>
--        compra_sin_comprobante:<compra>                 (una por compra)
--        comprobante_por_aprobar:<compra>:<subido_en>    (una por compra)
--        cuenta_pago_faltante:<cooperativa>
--        destacadas_vencidas:<cooperativa>:<fecha>
--        destacadas_por_vencer:<cooperativa>:<fecha>
--      El comprobante lleva la hora en que se subió (segundos desde 1970):
--      si llega un comprobante nuevo para la misma compra, la clave cambia y
--      el aviso vuelve a salir como no leído.
--      Cambia lo que devuelve (columnas clave y ref_id): se borra y se vuelve
--      a crear (ninguna otra función ni vista la usa).
--      Los avisos de la hoja de ruta automática siguen saliendo de
--      grupos_bus en la campana; su clave es hoja_ruta:<grupo>:<aviso_en>.
--   3. marcar_avisos_leidos(p_claves text[]) y descartar_aviso(p_clave text):
--      SECURITY INVOKER (pasan por la RLS de la tabla), solo con auth.uid()
--      y con la clave revisada.
--
-- No cambia datos existentes. Requiere 20261211090000_cuenta_pago_cooperativa.sql.
-- Se aplica a mano en el SQL Editor. Se puede ejecutar dos veces. Todo en
-- una sola transacción.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Comprobaciones previas
-- ---------------------------------------------------------------------
do $$
begin
    if to_regclass('public.cooperativas_cuenta_pago') is null then
        raise exception 'Primero aplica 20261211090000_cuenta_pago_cooperativa.sql (tabla cooperativas_cuenta_pago).';
    end if;
    if to_regprocedure('public.rol_actual()') is null
       or to_regprocedure('public.fecha_hoy_ecuador()') is null
       or to_regprocedure('public.es_de_mi_cooperativa(uuid)') is null
       or to_regprocedure('public.cedula_ecuatoriana_valida(text)') is null
       or to_regprocedure('public.texto_de_nombre_valido(text)') is null then
        raise exception 'Faltan funciones de cambios anteriores (rol_actual, fecha_hoy_ecuador, es_de_mi_cooperativa, cedula_ecuatoriana_valida o texto_de_nombre_valido).';
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Tabla: qué avisos leyó o descartó cada usuario
-- ---------------------------------------------------------------------
create table if not exists public.avisos_leidos (
    usuario_id uuid not null default auth.uid()
        references public.perfiles (id) on delete cascade,
    clave text not null
        constraint avisos_leidos_clave_check
        check (char_length(clave) between 3 and 200 and clave ~ '^[a-z_]+(:[A-Za-z0-9_.-]+){0,3}$'),
    leido_en timestamptz not null default now(),
    descartado_en timestamptz,
    primary key (usuario_id, clave)
);

comment on table public.avisos_leidos is
    'Cambio 12: avisos de mis_avisos() (y de la hoja de ruta) que cada usuario leyó o descartó. El aviso se calcula; aquí solo su estado.';

alter table public.avisos_leidos enable row level security;

revoke all on table public.avisos_leidos from public, anon, authenticated;
grant select, insert, update, delete on table public.avisos_leidos to authenticated;

drop policy if exists "avisos_leidos: ver los propios" on public.avisos_leidos;
create policy "avisos_leidos: ver los propios"
    on public.avisos_leidos for select to authenticated
    using (usuario_id = (select auth.uid()));

drop policy if exists "avisos_leidos: crear los propios" on public.avisos_leidos;
create policy "avisos_leidos: crear los propios"
    on public.avisos_leidos for insert to authenticated
    with check (usuario_id = (select auth.uid()));

drop policy if exists "avisos_leidos: cambiar los propios" on public.avisos_leidos;
create policy "avisos_leidos: cambiar los propios"
    on public.avisos_leidos for update to authenticated
    using (usuario_id = (select auth.uid()))
    with check (usuario_id = (select auth.uid()));

drop policy if exists "avisos_leidos: borrar los propios" on public.avisos_leidos;
create policy "avisos_leidos: borrar los propios"
    on public.avisos_leidos for delete to authenticated
    using (usuario_id = (select auth.uid()));

-- ---------------------------------------------------------------------
-- 2. mis_avisos(): un aviso por caso, con su clave
-- ---------------------------------------------------------------------
drop function if exists public.mis_avisos();

create function public.mis_avisos()
returns table (codigo text, nivel text, mensaje text, cantidad integer, clave text, ref_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    v_usuario uuid := auth.uid();
    v_rol text := public.rol_actual();
    v_perfil public.perfiles%rowtype;
    v_hoy date := public.fecha_hoy_ecuador();
    v_coop record;
begin
    if v_usuario is null or v_rol is null then
        return;
    end if;

    select p.* into v_perfil from public.perfiles as p where p.id = v_usuario;

    if v_perfil.debe_cambiar_contrasena then
        return query select 'contrasena_temporal'::text, 'danger'::text,
            'Cambia tu contraseña temporal por una propia.'::text, 1,
            'contrasena_temporal:' || v_usuario::text, null::uuid;
    end if;

    if not public.cedula_ecuatoriana_valida(coalesce(v_perfil.cedula, ''))
       or not public.texto_de_nombre_valido(coalesce(v_perfil.nombres, ''))
       or not public.texto_de_nombre_valido(coalesce(v_perfil.apellidos, ''))
       or v_perfil.fecha_nacimiento is null then
        return query select 'perfil_incompleto'::text, 'warning'::text,
            case when v_rol = 'cliente'
                 then 'Completa tu perfil (cédula, nombres, apellidos y fecha de nacimiento) para poder comprar boletos.'
                 else 'Completa tu perfil (cédula, nombres, apellidos y fecha de nacimiento).' end,
            1, 'perfil_incompleto:' || v_usuario::text, null::uuid;
    end if;

    -- Compras propias esperando el comprobante (vencen a las 3 horas): una por compra.
    return query
    select 'compra_sin_comprobante'::text, 'warning'::text,
        'Tu compra ' || f.origen || ' → ' || f.destino || ' del ' || to_char(v.fecha, 'DD/MM/YYYY')
        || ' espera el comprobante de pago'
        || coalesce(' (vence a las ' || to_char(c.vence_en at time zone 'America/Guayaquil', 'HH24:MI') || ').', '.'),
        1, 'compra_sin_comprobante:' || c.id::text, c.id
    from public.compras as c
    join public.viajes as v on v.id = c.viaje_id
    join public.frecuencias as f on f.id = v.frecuencia_id
    where c.comprador_id = v_usuario
      and c.estado = 'pendiente_comprobante'
      and (c.vence_en is null or c.vence_en > now())
    order by c.vence_en nulls last, c.creado_en;

    -- Comprobantes por aprobar de su cooperativa (sin contar los propios):
    -- uno por compra; la clave lleva la hora del comprobante.
    if v_rol in ('oficinista', 'cooperativa') then
        return query
        select 'comprobantes_por_aprobar'::text, 'info'::text,
            'Comprobante por aprobar: ' || f.origen || ' → ' || f.destino || ', '
            || to_char(v.fecha, 'DD/MM') || ' ' || to_char(f.hora, 'HH24:MI')
            || ' · $' || to_char(c.total, 'FM999990.00') || '.',
            1,
            'comprobante_por_aprobar:' || c.id::text || ':'
            || coalesce(floor(extract(epoch from c.comprobante_subido_en))::bigint, 0)::text,
            c.id
        from public.compras as c
        join public.viajes as v on v.id = c.viaje_id
        join public.frecuencias as f on f.id = v.frecuencia_id
        where c.estado = 'pendiente_validacion'
          and c.comprador_id is distinct from v_usuario
          and public.es_de_mi_cooperativa(c.cooperativa_id)
        order by c.comprobante_subido_en nulls last;
    end if;

    if v_rol = 'cooperativa' then
        -- Cuenta bancaria sin registrar (sus clientes no pueden transferir).
        return query
        select 'cuenta_pago_faltante'::text, 'warning'::text,
            'Registra tu cuenta bancaria en Mi cooperativa para que tus clientes puedan transferir.'::text,
            1, 'cuenta_pago_faltante:' || c.id::text, c.id
        from public.cooperativas as c
        join public.cooperativas_usuarios as cu on cu.cooperativa_id = c.id
        where cu.perfil_id = v_usuario
          and not exists (select 1 from public.cooperativas_cuenta_pago as cp where cp.cooperativa_id = c.id);

        -- Cupo de destacadas (cambio 5): vence en 7 días o ya venció con destacadas marcadas.
        for v_coop in
            select c.id, c.nombre, c.destacadas_hasta,
                   (select count(*) from public.frecuencias as f where f.cooperativa_id = c.id and f.destacada)::int as usadas
            from public.cooperativas as c
            join public.cooperativas_usuarios as cu on cu.cooperativa_id = c.id
            where cu.perfil_id = v_usuario
              and c.cupo_destacadas > 0
              and c.destacadas_hasta is not null
              and c.destacadas_hasta <= v_hoy + 7
        loop
            if v_coop.destacadas_hasta < v_hoy then
                if v_coop.usadas > 0 then
                    return query select 'destacadas_vencidas'::text, 'warning'::text,
                        'Tu periodo de frecuencias destacadas venció el ' || to_char(v_coop.destacadas_hasta, 'DD/MM/YYYY')
                        || ': ya no salen en la portada. Solicita la renovación al superadministrador.', v_coop.usadas,
                        'destacadas_vencidas:' || v_coop.id::text || ':' || to_char(v_coop.destacadas_hasta, 'YYYY-MM-DD'),
                        v_coop.id;
                end if;
            else
                return query select 'destacadas_por_vencer'::text, 'info'::text,
                    'Tu periodo de frecuencias destacadas vence el ' || to_char(v_coop.destacadas_hasta, 'DD/MM/YYYY')
                    || '. Solicita la renovación al superadministrador.', v_coop.usadas,
                    'destacadas_por_vencer:' || v_coop.id::text || ':' || to_char(v_coop.destacadas_hasta, 'YYYY-MM-DD'),
                    v_coop.id;
            end if;
        end loop;
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Marcar como leídos y descartar (solo los propios)
-- ---------------------------------------------------------------------

-- Una o varias claves («Marcar todas como leídas» manda las de la lista).
-- Devuelve cuántas quedaron marcadas.
create or replace function public.marcar_avisos_leidos(p_claves text[])
returns integer
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
    v_usuario uuid := auth.uid();
    v_n integer;
begin
    if v_usuario is null then
        raise exception 'Inicia sesión.' using errcode = '42501';
    end if;
    if p_claves is null or cardinality(p_claves) = 0 then
        return 0;
    end if;
    if cardinality(p_claves) > 500 then
        raise exception 'Demasiados avisos a la vez.' using errcode = '22023';
    end if;
    if exists (
        select 1 from unnest(p_claves) as k(clave)
        where k.clave is null
           or char_length(k.clave) not between 3 and 200
           or k.clave !~ '^[a-z_]+(:[A-Za-z0-9_.-]+){0,3}$'
    ) then
        raise exception 'El aviso no es válido.' using errcode = '22023';
    end if;

    insert into public.avisos_leidos as al (usuario_id, clave, leido_en)
    select v_usuario, k.clave, now()
    from (select distinct unnest(p_claves) as clave) as k
    on conflict (usuario_id, clave) do nothing;

    get diagnostics v_n = row_count;
    return v_n;
end;
$$;

-- Descarta un aviso (la X): deja de salir en la campana. Queda leído.
create or replace function public.descartar_aviso(p_clave text)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
    v_usuario uuid := auth.uid();
begin
    if v_usuario is null then
        raise exception 'Inicia sesión.' using errcode = '42501';
    end if;
    if p_clave is null
       or char_length(p_clave) not between 3 and 200
       or p_clave !~ '^[a-z_]+(:[A-Za-z0-9_.-]+){0,3}$' then
        raise exception 'El aviso no es válido.' using errcode = '22023';
    end if;

    insert into public.avisos_leidos as al (usuario_id, clave, leido_en, descartado_en)
    values (v_usuario, p_clave, now(), now())
    on conflict (usuario_id, clave)
    do update set descartado_en = coalesce(al.descartado_en, now());
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Permisos
-- ---------------------------------------------------------------------
revoke all on function public.mis_avisos() from public, anon, authenticated;
grant execute on function public.mis_avisos() to authenticated;

revoke all on function public.marcar_avisos_leidos(text[]) from public, anon, authenticated;
grant execute on function public.marcar_avisos_leidos(text[]) to authenticated;

revoke all on function public.descartar_aviso(text) from public, anon, authenticated;
grant execute on function public.descartar_aviso(text) to authenticated;

notify pgrst, 'reload schema';

commit;
