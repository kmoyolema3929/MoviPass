-- =====================================================================
-- Cambio 12 (revisión final, parte 2): cuenta bancaria de la cooperativa
-- para que el cliente sepa a dónde transferir o depositar.
--
-- Dónde se guarda: en una tabla aparte, cooperativas_cuenta_pago (una fila
-- por cooperativa), y NO en columnas de cooperativas. La política
-- «busqueda consulta cooperativas con viajes» deja leer a anon y
-- authenticated TODAS las columnas de cada cooperativa con viajes; una
-- columna nueva ahí quedaría pública. La tabla nueva tiene RLS activa, sin
-- políticas y sin permisos para anon ni authenticated: solo se lee y se
-- escribe con estas funciones (security definer).
--
--   1. cooperativas_cuenta_pago: banco, tipo de cuenta (ahorros o
--      corriente), número (solo dígitos, de 6 a 20), titular y su cédula o
--      RUC (cedula_ecuatoriana_valida / ruc_ecuatoriano_valido).
--   2. actualizar_cuenta_pago(): solo el gerente de ESA cooperativa (como
--      actualizar_marca_cooperativa; el UPDATE de cooperativas sigue siendo
--      solo del superadministrador).
--   3. mi_cuenta_pago(): el gerente la lee en «Mi cooperativa».
--   4. datos_pago_de_compra(p_compra_id): el cliente la ve solo para SU
--      compra (comprador_id = auth.uid()) mientras espera el comprobante
--      (pendiente_comprobante y sin vencer). Si la cooperativa no la
--      registró, devuelve registrada = false (la pantalla dice que pague en
--      la ventanilla).
--   5. mis_avisos(): se vuelve a crear desde su definición ACTUAL
--      (20261130090300_avisos_reportes_admin.sql) y agrega, para el gerente,
--      'cuenta_pago_faltante' («Registra tu cuenta bancaria en Mi
--      cooperativa para que tus clientes puedan transferir»). No es un paso
--      de «Configura tu cooperativa»: solo el aviso de la campana.
--      Además, con el glosario: «al superadministrador» (antes «al
--      administrador») y el aviso de perfil incompleto dice «para poder
--      comprar boletos» solo al cliente (el personal no compra).
--
-- Requiere las migraciones anteriores (cedula_ecuatoriana_valida,
-- ruc_ecuatoriano_valido, texto_de_nombre_valido, es_de_mi_cooperativa,
-- expirar_compras_vencidas). Se aplica a mano en el SQL Editor. Se puede
-- ejecutar dos veces. Todo en una sola transacción.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Comprobaciones previas
-- ---------------------------------------------------------------------
do $$
begin
    if to_regprocedure('public.cedula_ecuatoriana_valida(text)') is null
       or to_regprocedure('public.ruc_ecuatoriano_valido(text)') is null
       or to_regprocedure('public.texto_de_nombre_valido(text)') is null
       or to_regprocedure('public.es_de_mi_cooperativa(uuid)') is null
       or to_regprocedure('public.expirar_compras_vencidas()') is null then
        raise exception 'Faltan funciones de cambios anteriores (cedula_ecuatoriana_valida, ruc_ecuatoriano_valido, texto_de_nombre_valido, es_de_mi_cooperativa o expirar_compras_vencidas).';
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Tabla (privada)
-- ---------------------------------------------------------------------
create table if not exists public.cooperativas_cuenta_pago (
    cooperativa_id uuid primary key references public.cooperativas (id) on delete cascade,
    banco text not null,
    tipo_cuenta text not null,
    numero_cuenta text not null,
    titular text not null,
    identificacion_titular text not null,
    actualizado_en timestamptz not null default now(),
    actualizado_por uuid references auth.users (id) on delete set null
);

alter table public.cooperativas_cuenta_pago drop constraint if exists cuenta_pago_banco_check;
alter table public.cooperativas_cuenta_pago
    add constraint cuenta_pago_banco_check
    check (length(btrim(banco)) between 2 and 60 and banco = btrim(banco));

alter table public.cooperativas_cuenta_pago drop constraint if exists cuenta_pago_tipo_check;
alter table public.cooperativas_cuenta_pago
    add constraint cuenta_pago_tipo_check
    check (tipo_cuenta in ('ahorros', 'corriente'));

alter table public.cooperativas_cuenta_pago drop constraint if exists cuenta_pago_numero_check;
alter table public.cooperativas_cuenta_pago
    add constraint cuenta_pago_numero_check
    check (numero_cuenta ~ '^[0-9]{6,20}$');

alter table public.cooperativas_cuenta_pago drop constraint if exists cuenta_pago_titular_check;
alter table public.cooperativas_cuenta_pago
    add constraint cuenta_pago_titular_check
    check (length(btrim(titular)) between 3 and 100 and titular = btrim(titular) and titular ~ '[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]');

alter table public.cooperativas_cuenta_pago drop constraint if exists cuenta_pago_identificacion_check;
alter table public.cooperativas_cuenta_pago
    add constraint cuenta_pago_identificacion_check
    check (public.cedula_ecuatoriana_valida(identificacion_titular) or public.ruc_ecuatoriano_valido(identificacion_titular));

comment on table public.cooperativas_cuenta_pago is
    'Cuenta bancaria de cada cooperativa para transferencias y depósitos. Privada: solo con actualizar_cuenta_pago(), mi_cuenta_pago() y datos_pago_de_compra().';

alter table public.cooperativas_cuenta_pago enable row level security;
revoke all on table public.cooperativas_cuenta_pago from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Guardar (solo el gerente de esa cooperativa)
-- ---------------------------------------------------------------------
create or replace function public.actualizar_cuenta_pago(
    p_cooperativa_id uuid,
    p_banco text,
    p_tipo_cuenta text,
    p_numero_cuenta text,
    p_titular text,
    p_identificacion_titular text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_banco text := regexp_replace(btrim(coalesce(p_banco, '')), '\s+', ' ', 'g');
    v_tipo text := lower(btrim(coalesce(p_tipo_cuenta, '')));
    v_numero text := regexp_replace(coalesce(p_numero_cuenta, ''), '[\s-]', '', 'g');
    v_titular text := regexp_replace(btrim(coalesce(p_titular, '')), '\s+', ' ', 'g');
    v_identificacion text := regexp_replace(coalesce(p_identificacion_titular, ''), '\s', '', 'g');
begin
    if public.rol_actual() is distinct from 'cooperativa' or not public.es_de_mi_cooperativa(p_cooperativa_id) then
        raise exception 'Solo el gerente puede registrar la cuenta bancaria de su cooperativa.' using errcode = '42501';
    end if;

    if not exists (select 1 from public.cooperativas as c where c.id = p_cooperativa_id) then
        raise exception 'La cooperativa ya no existe. Recarga la página.' using errcode = '40001';
    end if;

    if length(v_banco) not between 2 and 60 then
        raise exception 'Escribe el nombre del banco (de 2 a 60 caracteres).' using errcode = '23514';
    end if;

    if v_tipo not in ('ahorros', 'corriente') then
        raise exception 'Elige el tipo de cuenta: ahorros o corriente.' using errcode = '23514';
    end if;

    if v_numero !~ '^[0-9]{6,20}$' then
        raise exception 'El número de cuenta debe tener solo dígitos, de 6 a 20.' using errcode = '23514';
    end if;

    if length(v_titular) not between 3 and 100 or v_titular !~ '[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]' then
        raise exception 'Escribe el nombre del titular de la cuenta (de 3 a 100 caracteres).' using errcode = '23514';
    end if;

    if not (public.cedula_ecuatoriana_valida(v_identificacion) or public.ruc_ecuatoriano_valido(v_identificacion)) then
        raise exception 'La cédula o el RUC del titular no es válido.' using errcode = '23514';
    end if;

    insert into public.cooperativas_cuenta_pago as cp
        (cooperativa_id, banco, tipo_cuenta, numero_cuenta, titular, identificacion_titular, actualizado_en, actualizado_por)
    values (p_cooperativa_id, v_banco, v_tipo, v_numero, v_titular, v_identificacion, now(), auth.uid())
    on conflict (cooperativa_id) do update
    set banco = excluded.banco,
        tipo_cuenta = excluded.tipo_cuenta,
        numero_cuenta = excluded.numero_cuenta,
        titular = excluded.titular,
        identificacion_titular = excluded.identificacion_titular,
        actualizado_en = excluded.actualizado_en,
        actualizado_por = excluded.actualizado_por;

    return jsonb_build_object(
        'banco', v_banco, 'tipo_cuenta', v_tipo, 'numero_cuenta', v_numero,
        'titular', v_titular, 'identificacion_titular', v_identificacion
    );
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Leer en «Mi cooperativa» (solo el gerente). null si no la registró.
-- ---------------------------------------------------------------------
create or replace function public.mi_cuenta_pago(p_cooperativa_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if public.rol_actual() is distinct from 'cooperativa' or not public.es_de_mi_cooperativa(p_cooperativa_id) then
        raise exception 'Solo el gerente ve la cuenta bancaria de su cooperativa.' using errcode = '42501';
    end if;

    return (
        select jsonb_build_object(
            'banco', cp.banco, 'tipo_cuenta', cp.tipo_cuenta, 'numero_cuenta', cp.numero_cuenta,
            'titular', cp.titular, 'identificacion_titular', cp.identificacion_titular,
            'actualizado_en', cp.actualizado_en
        )
        from public.cooperativas_cuenta_pago as cp
        where cp.cooperativa_id = p_cooperativa_id
    );
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Datos para pagar UNA compra propia que espera el comprobante
-- ---------------------------------------------------------------------
create or replace function public.datos_pago_de_compra(p_compra_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_usuario uuid := auth.uid();
    v_compra record;
    v_cuenta public.cooperativas_cuenta_pago%rowtype;
begin
    if v_usuario is null then
        raise exception 'Inicia sesión.' using errcode = '42501';
    end if;

    -- Igual que mis_compras(): las reservas sin comprobante vencen al leerlas.
    perform public.expirar_compras_vencidas();

    select co.id, co.estado, co.total, co.vence_en, co.cooperativa_id, c.nombre::text as cooperativa
    into v_compra
    from public.compras as co
    join public.cooperativas as c on c.id = co.cooperativa_id
    where co.id = p_compra_id
      and co.comprador_id = v_usuario;

    if not found then
        raise exception 'No encontramos esa compra en tu cuenta.' using errcode = '42501';
    end if;

    if v_compra.estado <> 'pendiente_comprobante' or (v_compra.vence_en is not null and v_compra.vence_en <= now()) then
        raise exception 'Esta compra ya no espera el comprobante de pago.' using errcode = '22023';
    end if;

    select cp.* into v_cuenta
    from public.cooperativas_cuenta_pago as cp
    where cp.cooperativa_id = v_compra.cooperativa_id;

    if not found then
        return jsonb_build_object(
            'registrada', false,
            'cooperativa', v_compra.cooperativa,
            'total', v_compra.total
        );
    end if;

    return jsonb_build_object(
        'registrada', true,
        'cooperativa', v_compra.cooperativa,
        'total', v_compra.total,
        'banco', v_cuenta.banco,
        'tipo_cuenta', v_cuenta.tipo_cuenta,
        'numero_cuenta', v_cuenta.numero_cuenta,
        'titular', v_cuenta.titular,
        'identificacion_titular', v_cuenta.identificacion_titular
    );
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Avisos (definición actual + 'cuenta_pago_faltante' para el gerente)
-- ---------------------------------------------------------------------
create or replace function public.mis_avisos()
returns table (codigo text, nivel text, mensaje text, cantidad integer)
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
    v_n integer;
    v_coop record;
begin
    if v_usuario is null or v_rol is null then
        return;
    end if;

    select p.* into v_perfil from public.perfiles as p where p.id = v_usuario;

    if v_perfil.debe_cambiar_contrasena then
        return query select 'contrasena_temporal'::text, 'danger'::text,
            'Cambia tu contraseña temporal por una propia.'::text, 1;
    end if;

    if not public.cedula_ecuatoriana_valida(coalesce(v_perfil.cedula, ''))
       or not public.texto_de_nombre_valido(coalesce(v_perfil.nombres, ''))
       or not public.texto_de_nombre_valido(coalesce(v_perfil.apellidos, ''))
       or v_perfil.fecha_nacimiento is null then
        return query select 'perfil_incompleto'::text, 'warning'::text,
            case when v_rol = 'cliente'
                 then 'Completa tu perfil (cédula, nombres, apellidos y fecha de nacimiento) para poder comprar boletos.'
                 else 'Completa tu perfil (cédula, nombres, apellidos y fecha de nacimiento).' end, 1;
    end if;

    -- Compras propias esperando el comprobante (vencen a las 3 horas).
    select count(*) into v_n
    from public.compras as c
    where c.comprador_id = v_usuario
      and c.estado = 'pendiente_comprobante'
      and (c.vence_en is null or c.vence_en > now());

    if v_n > 0 then
        return query select 'compra_sin_comprobante'::text, 'warning'::text,
            case when v_n = 1 then 'Tienes una compra esperando el comprobante de pago.'
                 else 'Tienes ' || v_n || ' compras esperando el comprobante de pago.' end, v_n;
    end if;

    -- Comprobantes por aprobar de su cooperativa (sin contar los propios).
    if v_rol in ('oficinista', 'cooperativa') then
        select count(*) into v_n
        from public.compras as c
        where c.estado = 'pendiente_validacion'
          and c.comprador_id is distinct from v_usuario
          and public.es_de_mi_cooperativa(c.cooperativa_id);

        if v_n > 0 then
            return query select 'comprobantes_por_aprobar'::text, 'info'::text,
                case when v_n = 1 then 'Hay un comprobante de pago por aprobar.'
                     else 'Hay ' || v_n || ' comprobantes de pago por aprobar.' end, v_n;
        end if;
    end if;

    if v_rol = 'cooperativa' then
        -- Cambio 12: cuenta bancaria sin registrar (sus clientes no saben a dónde transferir).
        select count(*) into v_n
        from public.cooperativas as c
        join public.cooperativas_usuarios as cu on cu.cooperativa_id = c.id
        where cu.perfil_id = v_usuario
          and not exists (select 1 from public.cooperativas_cuenta_pago as cp where cp.cooperativa_id = c.id);

        if v_n > 0 then
            return query select 'cuenta_pago_faltante'::text, 'warning'::text,
                'Registra tu cuenta bancaria en Mi cooperativa para que tus clientes puedan transferir.'::text, v_n;
        end if;

        -- Cupo de destacadas (cambio 5): vence en 7 días o ya venció con destacadas marcadas.
        for v_coop in
            select c.nombre, c.destacadas_hasta,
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
                        || ': ya no salen en la portada. Solicita la renovación al superadministrador.', v_coop.usadas;
                end if;
            else
                return query select 'destacadas_por_vencer'::text, 'info'::text,
                    'Tu periodo de frecuencias destacadas vence el ' || to_char(v_coop.destacadas_hasta, 'DD/MM/YYYY')
                    || '. Solicita la renovación al superadministrador.', v_coop.usadas;
            end if;
        end loop;
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Permisos
-- ---------------------------------------------------------------------
revoke all on function public.actualizar_cuenta_pago(uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.actualizar_cuenta_pago(uuid, text, text, text, text, text) to authenticated;

revoke all on function public.mi_cuenta_pago(uuid) from public, anon, authenticated;
grant execute on function public.mi_cuenta_pago(uuid) to authenticated;

revoke all on function public.datos_pago_de_compra(uuid) from public, anon, authenticated;
grant execute on function public.datos_pago_de_compra(uuid) to authenticated;

revoke all on function public.mis_avisos() from public, anon, authenticated;
grant execute on function public.mis_avisos() to authenticated;

notify pgrst, 'reload schema';

commit;
