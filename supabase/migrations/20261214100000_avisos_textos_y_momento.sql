-- =====================================================================
-- Cambio 12: textos de los avisos (campana) y su hora
--
-- La campana ahora muestra en cada aviso un título corto (lo pone el
-- frontend según el código: «Comprobante por aprobar», «Faltan
-- duraciones»...) y debajo el detalle. Los mensajes de mis_avisos()
-- repetían ese título; aquí se dejan solo con el detalle.
--
--   mis_avisos(): desde su definición ACTUAL
--   (20261214090000_duracion_y_regla_despacho.sql), con:
--     - detalles sin repetir el título;
--     - columna nueva momento (timestamptz): cuándo pasó, para la hora
--       relativa («hace 5 min», «ayer»). Compras: cuándo se hizo la compra;
--       comprobantes por aprobar: cuándo se subió. Los demás, null.
--   La lógica, los niveles y las claves NO cambian: los avisos leídos o
--   descartados (avisos_leidos) siguen así. No se cambian datos.
--
-- Como cambia lo que devuelve, se quita y se vuelve a crear (igual que en
-- 20261213090000_avisos_leidos.sql). El frontend actual funciona con la
-- versión anterior y con esta (sin momento, el aviso sale sin hora).
--
-- Requiere 20261214090000_duracion_y_regla_despacho.sql. Se aplica a mano
-- en el SQL Editor. Se puede ejecutar dos veces. Todo en una sola
-- transacción.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Comprobaciones previas
-- ---------------------------------------------------------------------
do $$
begin
    if not exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'frecuencias' and column_name = 'duracion_minutos'
    ) or to_regclass('public.avisos_leidos') is null then
        raise exception 'Primero aplica 20261214090000_duracion_y_regla_despacho.sql.';
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. mis_avisos(): detalles sin repetir el título y momento
-- ---------------------------------------------------------------------
drop function if exists public.mis_avisos();

create function public.mis_avisos()
returns table (codigo text, nivel text, mensaje text, cantidad integer, clave text, ref_id uuid, momento timestamptz)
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

    -- Título en la campana: «Contraseña temporal».
    if v_perfil.debe_cambiar_contrasena then
        return query select 'contrasena_temporal'::text, 'danger'::text,
            'Cámbiala por una propia para proteger tu cuenta.'::text, 1,
            'contrasena_temporal:' || v_usuario::text, null::uuid, null::timestamptz;
    end if;

    -- Título: «Perfil incompleto».
    if not public.cedula_ecuatoriana_valida(coalesce(v_perfil.cedula, ''))
       or not public.texto_de_nombre_valido(coalesce(v_perfil.nombres, ''))
       or not public.texto_de_nombre_valido(coalesce(v_perfil.apellidos, ''))
       or v_perfil.fecha_nacimiento is null then
        return query select 'perfil_incompleto'::text, 'warning'::text,
            case when v_rol = 'cliente'
                 then 'Agrega cédula, nombres, apellidos y fecha de nacimiento para poder comprar boletos.'
                 else 'Agrega cédula, nombres, apellidos y fecha de nacimiento.' end,
            1, 'perfil_incompleto:' || v_usuario::text, null::uuid, null::timestamptz;
    end if;

    -- Título: «Falta tu comprobante». Compras propias esperando el comprobante
    -- (vencen a las 3 horas): una por compra.
    return query
    select 'compra_sin_comprobante'::text, 'warning'::text,
        f.origen || ' → ' || f.destino || ' del ' || to_char(v.fecha, 'DD/MM/YYYY') || '. '
        || coalesce('Súbelo antes de las ' || to_char(c.vence_en at time zone 'America/Guayaquil', 'HH24:MI') || '.',
                    'Súbelo para confirmar la compra.'),
        1, 'compra_sin_comprobante:' || c.id::text, c.id, c.creado_en
    from public.compras as c
    join public.viajes as v on v.id = c.viaje_id
    join public.frecuencias as f on f.id = v.frecuencia_id
    where c.comprador_id = v_usuario
      and c.estado = 'pendiente_comprobante'
      and (c.vence_en is null or c.vence_en > now())
    order by c.vence_en nulls last, c.creado_en;

    -- Título: «Comprobante por aprobar». Los de su cooperativa (sin contar los
    -- propios): uno por compra; la clave lleva la hora del comprobante.
    if v_rol in ('oficinista', 'cooperativa') then
        return query
        select 'comprobantes_por_aprobar'::text, 'info'::text,
            f.origen || ' → ' || f.destino || ', '
            || to_char(v.fecha, 'DD/MM') || ' ' || to_char(f.hora, 'HH24:MI')
            || ' · $' || to_char(c.total, 'FM999990.00') || '.',
            1,
            'comprobante_por_aprobar:' || c.id::text || ':'
            || coalesce(floor(extract(epoch from c.comprobante_subido_en))::bigint, 0)::text,
            c.id, c.comprobante_subido_en
        from public.compras as c
        join public.viajes as v on v.id = c.viaje_id
        join public.frecuencias as f on f.id = v.frecuencia_id
        where c.estado = 'pendiente_validacion'
          and c.comprador_id is distinct from v_usuario
          and public.es_de_mi_cooperativa(c.cooperativa_id)
        order by c.comprobante_subido_en nulls last;
    end if;

    if v_rol = 'cooperativa' then
        -- Título: «Falta la cuenta bancaria» (sus clientes no pueden transferir).
        return query
        select 'cuenta_pago_faltante'::text, 'warning'::text,
            'Regístrala en Mi cooperativa para que tus clientes puedan transferir.'::text,
            1, 'cuenta_pago_faltante:' || c.id::text, c.id, null::timestamptz
        from public.cooperativas as c
        join public.cooperativas_usuarios as cu on cu.cooperativa_id = c.id
        where cu.perfil_id = v_usuario
          and not exists (select 1 from public.cooperativas_cuenta_pago as cp where cp.cooperativa_id = c.id);

        -- Cambio 12. Título: «Faltan duraciones». Frecuencias activas sin
        -- duración (Despacho la necesita para no cruzar viajes). La clave lleva
        -- cuántas faltan: si cambia, vuelve a salir.
        return query
        select 'frecuencias_sin_duracion'::text, 'warning'::text,
            case when x.n = 1 then 'Completa la duración de 1 frecuencia.'
                 else 'Completa la duración de ' || x.n || ' frecuencias.' end,
            x.n::int, 'frecuencias_sin_duracion:' || x.coop::text || ':' || x.n::text, x.coop, null::timestamptz
        from (
            select c.id as coop, count(f.id) as n
            from public.cooperativas as c
            join public.cooperativas_usuarios as cu on cu.cooperativa_id = c.id
            join public.frecuencias as f on f.cooperativa_id = c.id and f.activa and f.duracion_minutos is null
            where cu.perfil_id = v_usuario
            group by c.id
        ) as x
        where x.n > 0;

        -- Cupo de destacadas (cambio 5): vence en 7 días o ya venció con destacadas marcadas.
        -- Títulos: «Destacadas vencidas» y «Destacadas por vencer».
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
                        'Vencieron el ' || to_char(v_coop.destacadas_hasta, 'DD/MM/YYYY')
                        || ' y ya no salen en la portada. Pide la renovación al superadministrador.', v_coop.usadas,
                        'destacadas_vencidas:' || v_coop.id::text || ':' || to_char(v_coop.destacadas_hasta, 'YYYY-MM-DD'),
                        v_coop.id, null::timestamptz;
                end if;
            else
                return query select 'destacadas_por_vencer'::text, 'info'::text,
                    'Vencen el ' || to_char(v_coop.destacadas_hasta, 'DD/MM/YYYY')
                    || '. Pide la renovación al superadministrador.', v_coop.usadas,
                    'destacadas_por_vencer:' || v_coop.id::text || ':' || to_char(v_coop.destacadas_hasta, 'YYYY-MM-DD'),
                    v_coop.id, null::timestamptz;
            end if;
        end loop;
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 2. Permisos
-- ---------------------------------------------------------------------
revoke all on function public.mis_avisos() from public, anon, authenticated;
grant execute on function public.mis_avisos() to authenticated;

notify pgrst, 'reload schema';

commit;
