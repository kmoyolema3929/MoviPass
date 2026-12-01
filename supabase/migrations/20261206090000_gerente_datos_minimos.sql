-- =====================================================================
-- Cambio 12: el gerente se crea con datos mínimos y los completa él mismo
--
-- El rol 'cooperativa' sigue siendo el gerente (no hay rol nuevo).
--
-- Qué cambia:
--   1. validar_perfil(): el gerente (rol 'cooperativa'), como el cliente,
--      puede no tener todavía cédula ni fecha de nacimiento; si vienen, se
--      validan igual. Oficinistas, usuarios bus y superadministrador siguen
--      con cédula obligatoria.
--   2. crear_perfil_al_registrar(): nuevo origen 'gerente' (solo nombre,
--      apellido, correo y contraseña). El origen 'personal' sigue exigiendo
--      cédula y fecha.
--   3. asignar_usuario_a_cooperativa(): el gerente puede dar el rol
--      'cooperativa' (otro gerente) solo a una cuenta NUEVA (cliente, sin
--      cooperativa, que nunca inició sesión y creada hace menos de 1 hora)
--      y solo en SU cooperativa. El superadministrador, a cualquiera.
--   4. marcar_contrasena_temporal(): el gerente también puede marcarla a un
--      gerente nuevo de su cooperativa (sigue exigiendo que nunca haya
--      iniciado sesión).
--   5. Siempre al menos un gerente activo por cooperativa:
--        - _cooperativas_sin_otro_gerente(): la regla, en un solo lugar.
--        - cambiar_estado_cuenta(): el gerente sigue sin poder cambiar a
--          otro gerente; el superadministrador sí, pero no puede suspender
--          al último gerente activo.
--        - Disparadores de respaldo: al cambiar el rol o el estado de un
--          gerente (perfiles) y al quitarlo de la cooperativa
--          (cooperativas_usuarios). Borrar la cooperativa o la cuenta entera
--          (en cascada) no se bloquea.
--   6. completar_mis_datos(p_cedula, p_fecha_nacimiento, p_telefono): el
--      teléfono opcional (pantalla «Completa tus datos» del gerente). La
--      compra la sigue llamando con dos datos.
--   7. obtener_gerentes_de_cooperativa(): los gerentes en «Mi personal».
--   8. Términos de uso: toda cuenta con perfiles.terminos_aceptados_en vacío
--      (personal o gerente creado por otro, o cualquier cuenta que se haya
--      saltado la aceptación) los acepta en su primer ingreso:
--        - aceptar_terminos(): solo el perfil propio; guarda la fecha (si
--          ya estaban aceptados, la conserva).
--        - crear_compra_cliente(): rechaza la compra si el comprador no los
--          aceptó.
--      Las cuentas que ya los aceptaron no cambian.
--
-- Cada función que ya existía se vuelve a crear con su definición ACTUAL
-- completa y solo se cambia lo indicado:
--   validar_perfil, crear_perfil_al_registrar, completar_mis_datos,
--   crear_compra_cliente: 20261204090000_registro_minimo.sql
--   asignar_usuario_a_cooperativa: 20261118090000_personal_cooperativa.sql
--     (igual en cambio1-base-nube.txt)
--   marcar_contrasena_temporal: 20261130090100_contrasena_temporal_y_asistente.sql
--   cambiar_estado_cuenta: 20261205090000_suspender_cuentas.sql
--
-- Requiere 20261205090000_suspender_cuentas.sql aplicada antes.
-- Se aplica a mano en el SQL Editor. Se puede ejecutar dos veces. Todo en
-- una sola transacción.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Requisitos
-- ---------------------------------------------------------------------
do $$
begin
    if to_regprocedure('public.cambiar_estado_cuenta(uuid, text, text)') is null then
        raise exception 'Aplica primero 20261205090000_suspender_cuentas.sql.';
    end if;

    if to_regprocedure('public.marcar_contrasena_temporal(uuid)') is null
       or to_regprocedure('public._huella_contrasena(uuid)') is null
       or to_regprocedure('public.completar_mis_datos(text, date)') is null
          and to_regprocedure('public.completar_mis_datos(text, date, text)') is null
       or to_regprocedure('public.exigir_datos_de_persona(text, text, text, text)') is null
       or to_regprocedure('public.es_de_mi_cooperativa(uuid)') is null then
        raise exception 'Faltan funciones de cambios anteriores (marcar_contrasena_temporal, completar_mis_datos, exigir_datos_de_persona o es_de_mi_cooperativa).';
    end if;

    -- Las que usa crear_compra_cliente().
    if to_regprocedure('public.puede_comprar_en_app()') is null
       or to_regprocedure('public.expirar_compras_vencidas()') is null
       or to_regprocedure('public._viaje_para_venta(uuid)') is null
       or to_regprocedure('public._preparar_pasajeros(uuid, jsonb)') is null then
        raise exception 'Faltan funciones de la compra (puede_comprar_en_app, expirar_compras_vencidas, _viaje_para_venta o _preparar_pasajeros).';
    end if;

    if not exists (select 1 from information_schema.columns
                   where table_schema = 'public' and table_name = 'perfiles' and column_name = 'terminos_aceptados_en') then
        raise exception 'Falta la columna perfiles.terminos_aceptados_en.';
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Reglas de los datos de una persona (registro_minimo + gerente)
-- ---------------------------------------------------------------------
create or replace function public.validar_perfil()
returns trigger
language plpgsql
set search_path to ''
as $function$
declare
    v_nuevo boolean := tg_op = 'INSERT';
    -- Cambio 12: el cliente y el gerente pueden no tener todavía cédula ni
    -- fecha de nacimiento (el cliente las da al comprar; el gerente, en su
    -- primer ingreso).
    v_sin_datos_aun boolean := new.rol in ('cliente', 'cooperativa');
    v_edad integer;
begin
    -- Solo se limpia y revisa lo que cambia (los datos antiguos no bloquean
    -- otros cambios, como el estado).
    if v_nuevo or new.cedula is distinct from old.cedula then
        new.cedula := nullif(btrim(coalesce(new.cedula, '')), '');

        if new.cedula is not null and not public.cedula_ecuatoriana_valida(new.cedula) then
            raise exception 'La cédula ingresada no es válida.' using errcode = '23514';
        end if;
    end if;

    -- Oficinistas, usuarios bus y el superadministrador siempre tienen cédula
    -- (también al cambiar el rol de una cuenta de cliente a una de trabajo).
    if not v_sin_datos_aun
       and (v_nuevo or new.cedula is distinct from old.cedula or new.rol is distinct from old.rol)
       and new.cedula is null then
        raise exception 'La cédula es obligatoria para el personal.' using errcode = '23514';
    end if;

    if v_nuevo or new.nombres is distinct from old.nombres then
        new.nombres := pg_catalog.regexp_replace(btrim(coalesce(new.nombres, '')), '\s+', ' ', 'g');

        if not public.texto_de_nombre_valido(new.nombres) then
            raise exception 'Escribe los nombres (de 2 a 80 letras).' using errcode = '23514';
        end if;
    end if;

    if v_nuevo or new.apellidos is distinct from old.apellidos then
        new.apellidos := pg_catalog.regexp_replace(btrim(coalesce(new.apellidos, '')), '\s+', ' ', 'g');

        if not public.texto_de_nombre_valido(new.apellidos) then
            raise exception 'Escribe los apellidos (de 2 a 80 letras).' using errcode = '23514';
        end if;
    end if;

    if v_nuevo or new.telefono is distinct from old.telefono then
        new.telefono := nullif(btrim(coalesce(new.telefono, '')), '');

        if new.telefono is not null and new.telefono !~ '^09[0-9]{8}$' then
            raise exception 'El teléfono debe tener 10 dígitos y empezar con 09.' using errcode = '23514';
        end if;
    end if;

    if v_nuevo or new.fecha_nacimiento is distinct from old.fecha_nacimiento then
        if new.fecha_nacimiento is null then
            if not v_sin_datos_aun then
                raise exception 'La fecha de nacimiento es obligatoria.' using errcode = '23514';
            end if;
        else
            if new.fecha_nacimiento > public.fecha_hoy_ecuador() then
                raise exception 'La fecha de nacimiento no puede ser futura.' using errcode = '23514';
            end if;

            v_edad := public.edad_cumplida(new.fecha_nacimiento);

            if v_edad < 18 then
                raise exception 'Debes ser mayor de 18 años para tener una cuenta. Los menores viajan como acompañantes.'
                    using errcode = '23514';
            end if;

            if v_edad > 120 then
                raise exception 'Revisa la fecha de nacimiento.' using errcode = '23514';
            end if;
        end if;
    end if;

    return new;
end;
$function$;

drop trigger if exists perfiles_validar on public.perfiles;
create trigger perfiles_validar
    before insert or update on public.perfiles
    for each row execute function public.validar_perfil();

-- ---------------------------------------------------------------------
-- 2. Crear el perfil al registrarse (registro_minimo + origen 'gerente')
--    Cliente ('registro'): nombre, apellido y aceptar términos.
--    Personal ('personal'): cédula y fecha obligatorias, como antes.
--    Gerente ('gerente'): solo nombre y apellido; el resto, en su primer
--    ingreso. El perfil nace como cliente; asignar_usuario_a_cooperativa le
--    da el rol.
-- ---------------------------------------------------------------------
create or replace function public.crear_perfil_al_registrar()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_datos jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
    v_fecha date;
    v_personal boolean := (v_datos ->> 'origen') = 'personal';
    v_gerente boolean := (v_datos ->> 'origen') = 'gerente';
    v_acepta boolean := lower(coalesce(v_datos ->> 'acepta_terminos', '')) = 'true';
begin
    begin
        v_fecha := nullif(btrim(coalesce(v_datos ->> 'fecha_nacimiento', '')), '')::date;
    exception when others then
        raise exception 'La fecha de nacimiento no es válida.' using errcode = '23514';
    end;

    if not v_personal and not v_gerente and not v_acepta then
        raise exception 'Debes aceptar los Términos de uso y la Política de privacidad.' using errcode = '23514';
    end if;

    if v_personal and nullif(btrim(coalesce(v_datos ->> 'cedula', '')), '') is null then
        raise exception 'La cédula es obligatoria para el personal.' using errcode = '23514';
    end if;

    if v_personal and v_fecha is null then
        raise exception 'La fecha de nacimiento es obligatoria.' using errcode = '23514';
    end if;

    insert into public.perfiles (id, cedula, nombres, apellidos, telefono, fecha_nacimiento, terminos_aceptados_en, rol)
    values (
        new.id,
        v_datos ->> 'cedula',
        v_datos ->> 'nombres',
        v_datos ->> 'apellidos',
        v_datos ->> 'telefono',
        v_fecha,
        case when v_acepta then pg_catalog.now() end,
        'cliente'
    );

    return new;
exception
    when unique_violation then
        raise exception 'Esta cédula ya está registrada en otra cuenta.' using errcode = '23505';
end;
$function$;

-- ---------------------------------------------------------------------
-- 3. Asignar a la cooperativa (20261118090000 + el gerente crea gerentes)
-- ---------------------------------------------------------------------
create or replace function public.asignar_usuario_a_cooperativa(
    p_usuario_id uuid,
    p_cooperativa_id uuid,
    p_rol text,
    p_ubicacion_oficina text default null,
    p_funcion_bus text default null
)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_llamador text := public.rol_actual();
    v_perfil public.perfiles%rowtype;
    v_ubicacion text := pg_catalog.regexp_replace(btrim(coalesce(p_ubicacion_oficina, '')), '\s+', ' ', 'g');
    v_funcion text := nullif(lower(btrim(coalesce(p_funcion_bus, ''))), '');
begin
    if v_llamador is null or v_llamador not in ('administrador', 'cooperativa') then
        raise exception 'No tienes permiso para asignar personal.'
            using errcode = '42501';
    end if;

    if p_rol is null or p_rol not in ('oficinista', 'cooperativa', 'bus') then
        raise exception 'Rol no válido.' using errcode = '22023';
    end if;

    select p.* into v_perfil
    from public.perfiles as p
    where p.id = p_usuario_id;

    if not found then
        raise exception 'El usuario no existe.' using errcode = '22023';
    end if;

    if v_llamador = 'cooperativa' then
        if not public.es_de_mi_cooperativa(p_cooperativa_id) then
            raise exception 'Solo puedes asignar personal a tu cooperativa.'
                using errcode = '42501';
        end if;

        if v_perfil.rol is distinct from 'cliente' then
            raise exception 'Este usuario ya tiene otro rol y no se puede reasignar.'
                using errcode = '42501';
        end if;

        -- Cambio 12: otro gerente, solo con una cuenta recién creada desde
        -- «Mi personal» (nunca inició sesión ni tiene cooperativa).
        if p_rol = 'cooperativa' and not exists (
            select 1
            from auth.users as u
            where u.id = p_usuario_id
              and u.last_sign_in_at is null
              and u.created_at > now() - interval '1 hour'
        ) or p_rol = 'cooperativa' and exists (
            select 1 from public.cooperativas_usuarios as cu where cu.perfil_id = p_usuario_id
        ) then
            raise exception 'Solo puedes crear gerentes con una cuenta nueva desde «Mi personal».'
                using errcode = '42501';
        end if;
    end if;

    if p_rol = 'oficinista' and length(v_ubicacion) not between 3 and 120 then
        raise exception 'Escribe la ubicación de la oficina (de 3 a 120 caracteres).'
            using errcode = '23514';
    end if;

    if p_rol = 'bus' then
        if v_funcion is null or v_funcion not in ('chofer', 'controlador', 'dueno') then
            raise exception 'Elige la función del usuario bus: chofer, controlador o dueño.'
                using errcode = '23514';
        end if;

        perform public.exigir_datos_de_persona(
            v_perfil.cedula, v_perfil.nombres, v_perfil.apellidos, nullif(btrim(coalesce(v_perfil.telefono, '')), '')
        );
    end if;

    update public.perfiles
    set rol = p_rol
    where id = p_usuario_id;

    insert into public.cooperativas_usuarios (cooperativa_id, perfil_id, ubicacion_oficina, funcion_bus)
    values (
        p_cooperativa_id,
        p_usuario_id,
        case when p_rol = 'oficinista' then v_ubicacion end,
        case when p_rol = 'bus' then v_funcion end
    );
end;
$function$;

-- ---------------------------------------------------------------------
-- 4. Contraseña temporal (20261130090100 + gerentes de su cooperativa)
-- ---------------------------------------------------------------------
create or replace function public.marcar_contrasena_temporal(p_usuario_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_rol_llamador text := public.rol_actual();
    v_rol text;
    v_ingreso timestamptz;
    v_huella text;
begin
    select p.rol into v_rol from public.perfiles as p where p.id = p_usuario_id;

    if not found then
        raise exception 'El usuario no existe.' using errcode = '22023';
    end if;

    if not (
        v_rol_llamador = 'administrador'
        or (v_rol_llamador = 'cooperativa' and v_rol in ('oficinista', 'bus', 'cooperativa')
            and p_usuario_id is distinct from auth.uid()
            and public.es_personal_de_mi_cooperativa(p_usuario_id))
    ) then
        raise exception 'No tienes permiso para dar una contraseña temporal a esta cuenta.' using errcode = '42501';
    end if;

    if v_rol not in ('oficinista', 'bus', 'cooperativa') then
        raise exception 'Solo el personal de una cooperativa recibe contraseña temporal.' using errcode = '22023';
    end if;

    -- Solo cuentas nuevas: también protege a los gerentes que ya trabajan.
    select u.last_sign_in_at into v_ingreso from auth.users as u where u.id = p_usuario_id;

    if v_ingreso is not null then
        raise exception 'Esta cuenta ya inició sesión: no se le puede poner una contraseña temporal.' using errcode = '23514';
    end if;

    v_huella := public._huella_contrasena(p_usuario_id);

    insert into public.contrasenas_temporales (perfil_id, huella, creado_por)
    values (p_usuario_id, v_huella, auth.uid())
    on conflict (perfil_id) do update
    set huella = excluded.huella,
        creado_por = excluded.creado_por,
        creado_en = now();

    update public.perfiles set debe_cambiar_contrasena = true where id = p_usuario_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Siempre al menos un gerente activo por cooperativa
-- ---------------------------------------------------------------------
-- Nombres de las cooperativas de este perfil (o solo p_cooperativa_id) que
-- no tienen OTRO gerente activo. Null si ninguna.
create or replace function public._cooperativas_sin_otro_gerente(p_perfil_id uuid, p_cooperativa_id uuid default null)
returns text
language sql
stable
security definer
set search_path to ''
as $function$
    select string_agg(c.nombre::text, ', ' order by c.nombre)
    from public.cooperativas_usuarios as cu
    join public.cooperativas as c on c.id = cu.cooperativa_id
    where cu.perfil_id = p_perfil_id
      and (p_cooperativa_id is null or cu.cooperativa_id = p_cooperativa_id)
      and not exists (
          select 1
          from public.cooperativas_usuarios as otro
          join public.perfiles as p on p.id = otro.perfil_id
          where otro.cooperativa_id = cu.cooperativa_id
            and otro.perfil_id <> p_perfil_id
            and p.rol = 'cooperativa'
            and p.estado = 'activo'
      );
$function$;

-- Suspender o activar (20261205090000 + último gerente activo).
create or replace function public.cambiar_estado_cuenta(p_usuario_id uuid, p_estado text, p_motivo text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_rol text := public.rol_actual();
    v_cuenta public.perfiles%rowtype;
    v_motivo text := public._limpiar_motivo(p_motivo);
    v_sin_gerente text;
begin
    if auth.uid() is null then
        raise exception 'Inicia sesión.' using errcode = '42501';
    end if;

    if v_rol is null or v_rol not in ('administrador', 'cooperativa') then
        raise exception 'Tu cuenta no puede suspender ni activar cuentas.' using errcode = '42501';
    end if;

    if p_estado is null or p_estado not in ('activo', 'suspendido') then
        raise exception 'Estado no válido.' using errcode = '22023';
    end if;

    if p_usuario_id = auth.uid() then
        raise exception 'No puedes suspender ni activar tu propia cuenta.' using errcode = '42501';
    end if;

    select p.* into v_cuenta
    from public.perfiles as p
    where p.id = p_usuario_id
    for update;

    if not found then
        raise exception 'No se encontró esa cuenta. Recarga la página.' using errcode = '42501';
    end if;

    if v_cuenta.rol = 'administrador' then
        raise exception 'No se puede suspender ni activar a otro superadministrador.' using errcode = '42501';
    end if;

    -- El gerente: solo oficinistas y usuarios bus de su cooperativa.
    if v_rol = 'cooperativa' and not (
        v_cuenta.rol in ('oficinista', 'bus')
        and exists (
            select 1
            from public.cooperativas_usuarios as cu
            where cu.perfil_id = p_usuario_id
              and public.es_de_mi_cooperativa(cu.cooperativa_id)
        )
    ) then
        raise exception 'Solo puedes suspender o activar a los oficinistas y usuarios bus de tu cooperativa.'
            using errcode = '42501';
    end if;

    if p_estado = 'suspendido' then
        if v_motivo is null or length(v_motivo) not between 5 and 300 then
            raise exception 'Escribe el motivo de la suspensión (de 5 a 300 caracteres).' using errcode = '23514';
        end if;

        -- Cambio 12: una cooperativa nunca queda sin gerente activo.
        if v_cuenta.rol = 'cooperativa' and v_cuenta.estado = 'activo' then
            v_sin_gerente := public._cooperativas_sin_otro_gerente(p_usuario_id);

            if v_sin_gerente is not null then
                raise exception 'No se puede suspender: % quedaría sin gerente activo. Primero crea o activa otro gerente.', v_sin_gerente
                    using errcode = '23514';
            end if;
        end if;

        update public.perfiles
        set estado = 'suspendido',
            motivo_suspension = v_motivo,
            suspendido_por = auth.uid(),
            suspendido_en = now()
        where id = p_usuario_id
        returning * into v_cuenta;
    else
        update public.perfiles
        set estado = 'activo',
            motivo_suspension = null,
            suspendido_por = null,
            suspendido_en = null
        where id = p_usuario_id
        returning * into v_cuenta;
    end if;

    return jsonb_build_object(
        'id', v_cuenta.id,
        'estado', v_cuenta.estado,
        'motivo_suspension', v_cuenta.motivo_suspension,
        'suspendido_en', v_cuenta.suspendido_en
    );
end;
$function$;

-- Respaldo: cambiar el rol o el estado de un gerente activo por cualquier camino.
create or replace function public.proteger_ultimo_gerente_perfil()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_sin_gerente text;
begin
    if old.rol = 'cooperativa' and old.estado = 'activo'
       and (new.rol is distinct from 'cooperativa' or new.estado is distinct from 'activo') then
        v_sin_gerente := public._cooperativas_sin_otro_gerente(old.id);

        if v_sin_gerente is not null then
            raise exception '% quedaría sin gerente activo. Primero crea o activa otro gerente.', v_sin_gerente
                using errcode = '23514';
        end if;
    end if;

    return new;
end;
$function$;

drop trigger if exists perfiles_proteger_ultimo_gerente on public.perfiles;
create trigger perfiles_proteger_ultimo_gerente
    before update of rol, estado on public.perfiles
    for each row execute function public.proteger_ultimo_gerente_perfil();

-- Respaldo: quitar a un gerente activo de su cooperativa. Si se borra la
-- cooperativa o la cuenta entera (en cascada), ya no existen y se permite.
create or replace function public.proteger_ultimo_gerente_asignacion()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_sin_gerente text;
begin
    if exists (select 1 from public.cooperativas as c where c.id = old.cooperativa_id)
       and exists (
           select 1 from public.perfiles as p
           where p.id = old.perfil_id and p.rol = 'cooperativa' and p.estado = 'activo'
       ) then
        v_sin_gerente := public._cooperativas_sin_otro_gerente(old.perfil_id, old.cooperativa_id);

        if v_sin_gerente is not null then
            raise exception '% quedaría sin gerente activo. Primero crea o activa otro gerente.', v_sin_gerente
                using errcode = '23514';
        end if;
    end if;

    return old;
end;
$function$;

drop trigger if exists cooperativas_usuarios_proteger_ultimo_gerente on public.cooperativas_usuarios;
create trigger cooperativas_usuarios_proteger_ultimo_gerente
    before delete on public.cooperativas_usuarios
    for each row execute function public.proteger_ultimo_gerente_asignacion();

-- ---------------------------------------------------------------------
-- 6. Completar mis datos (registro_minimo + teléfono opcional)
--    Cambia la firma: se borra la de dos datos. La compra la llama con
--    p_cedula y p_fecha_nacimiento por nombre y sigue funcionando.
-- ---------------------------------------------------------------------
drop function if exists public.completar_mis_datos(text, date);

create or replace function public.completar_mis_datos(p_cedula text, p_fecha_nacimiento date, p_telefono text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_perfil public.perfiles%rowtype;
    v_cedula text := nullif(btrim(coalesce(p_cedula, '')), '');
    v_telefono text := nullif(btrim(coalesce(p_telefono, '')), '');
begin
    if auth.uid() is null then
        raise exception 'Inicia sesión para completar tus datos.' using errcode = '42501';
    end if;

    select p.* into v_perfil
    from public.perfiles as p
    where p.id = auth.uid()
    for update;

    if not found then
        raise exception 'No se encontró tu perfil.' using errcode = '42501';
    end if;

    if v_perfil.estado is distinct from 'activo' then
        raise exception 'Tu cuenta está suspendida.' using errcode = '42501';
    end if;

    -- Una cédula ya guardada no se cambia (si viene la misma, no pasa nada).
    if v_perfil.cedula is not null and v_cedula is not null and v_cedula <> v_perfil.cedula then
        raise exception 'Tu cédula ya está guardada y no se puede cambiar aquí.' using errcode = '22023';
    end if;

    if v_perfil.cedula is null and v_cedula is null then
        raise exception 'Escribe tu cédula.' using errcode = '22023';
    end if;

    if v_perfil.fecha_nacimiento is null and p_fecha_nacimiento is null then
        raise exception 'Escribe tu fecha de nacimiento.' using errcode = '22023';
    end if;

    -- validar_perfil() revisa la cédula (ecuatoriana válida), la edad y el
    -- teléfono (09xxxxxxxx). El teléfono solo se guarda si se escribe.
    update public.perfiles
    set cedula = coalesce(v_perfil.cedula, v_cedula),
        fecha_nacimiento = coalesce(v_perfil.fecha_nacimiento, p_fecha_nacimiento),
        telefono = coalesce(v_telefono, telefono)
    where id = auth.uid()
      and (cedula is null or fecha_nacimiento is null);

    return (
        select jsonb_build_object('cedula', p.cedula, 'fecha_nacimiento', p.fecha_nacimiento, 'telefono', p.telefono)
        from public.perfiles as p
        where p.id = auth.uid()
    );
exception
    when unique_violation then
        raise exception 'Esta cédula ya está registrada en otra cuenta.' using errcode = '23505';
end;
$function$;

-- ---------------------------------------------------------------------
-- 7. Gerentes de la cooperativa («Mi personal»)
-- ---------------------------------------------------------------------
create or replace function public.obtener_gerentes_de_cooperativa(p_cooperativa_id uuid)
returns table (
    id uuid, nombres text, apellidos text, cedula text, estado text, telefono text
)
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
    if public.rol_actual() is distinct from 'administrador'
       and not (
           public.rol_actual() = 'cooperativa'
           and public.es_de_mi_cooperativa(p_cooperativa_id)
       ) then
        raise exception 'No tienes permiso para ver este personal.'
            using errcode = '42501';
    end if;

    return query
    select p.id, p.nombres::text, p.apellidos::text, p.cedula::text, p.estado::text, p.telefono::text
    from public.perfiles as p
    join public.cooperativas_usuarios as cu on cu.perfil_id = p.id
    where cu.cooperativa_id = p_cooperativa_id
      and p.rol = 'cooperativa'
    order by p.apellidos, p.nombres;
end;
$function$;

-- ---------------------------------------------------------------------
-- 8. Términos de uso: toda cuenta los acepta antes de usar la aplicación
--    (el personal y el gerente creados por otro, o cualquier cuenta que se
--    haya saltado la aceptación). Las que ya los aceptaron no cambian.
-- ---------------------------------------------------------------------
create or replace function public.aceptar_terminos()
returns timestamptz
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_estado text;
    v_aceptados timestamptz;
begin
    if auth.uid() is null then
        raise exception 'Inicia sesión.' using errcode = '42501';
    end if;

    select p.estado into v_estado
    from public.perfiles as p
    where p.id = auth.uid()
    for update;

    if not found then
        raise exception 'No se encontró tu perfil.' using errcode = '42501';
    end if;

    if v_estado is distinct from 'activo' then
        raise exception 'Tu cuenta está suspendida.' using errcode = '42501';
    end if;

    -- Solo el perfil propio; si ya estaban aceptados, se conserva la fecha.
    update public.perfiles
    set terminos_aceptados_en = coalesce(terminos_aceptados_en, now())
    where id = auth.uid()
    returning terminos_aceptados_en into v_aceptados;

    return v_aceptados;
end;
$function$;

-- Comprar en la aplicación (20261204090000_registro_minimo.sql + términos).
create or replace function public.crear_compra_cliente(p_viaje_id uuid, p_metodo text, p_pasajeros jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuario uuid := auth.uid();
  v_cooperativa uuid;
  v_preparado jsonb;
  v_compra uuid;
  v_vence timestamptz := now() + interval '3 hours';
  v_pasajero jsonb;
begin
  if v_usuario is null or not public.puede_comprar_en_app() then
    raise exception 'Tu cuenta no puede comprar desde la aplicación.'
      using errcode = '42501';
  end if;

  -- Cambio 12: la cédula y la fecha de nacimiento se piden al comprar.
  if exists (
    select 1
    from public.perfiles as p
    where p.id = v_usuario
      and (p.cedula is null or p.fecha_nacimiento is null)
  ) then
    raise exception 'Completa tu cédula y tu fecha de nacimiento para comprar.'
      using errcode = '22023';
  end if;

  -- Cambio 12: el comprador debe haber aceptado los Términos de uso.
  if exists (
    select 1
    from public.perfiles as p
    where p.id = v_usuario
      and p.terminos_aceptados_en is null
  ) then
    raise exception 'Acepta los Términos de uso y la Política de privacidad para comprar.'
      using errcode = '22023';
  end if;

  if p_metodo not in ('deposito', 'transferencia') then
    raise exception 'El método de pago debe ser depósito o transferencia.';
  end if;

  perform public.expirar_compras_vencidas();

  v_cooperativa := public._viaje_para_venta(p_viaje_id);
  v_preparado := public._preparar_pasajeros(p_viaje_id, p_pasajeros);

  insert into public.compras (
    viaje_id, cooperativa_id, comprador_id, metodo_pago, estado,
    subtotal, descuento, total, vence_en
  )
  values (
    p_viaje_id, v_cooperativa, v_usuario, p_metodo, 'pendiente_comprobante',
    (v_preparado ->> 'subtotal')::numeric,
    (v_preparado ->> 'subtotal')::numeric - (v_preparado ->> 'total')::numeric,
    (v_preparado ->> 'total')::numeric,
    v_vence
  )
  returning id into v_compra;

  for v_pasajero in select * from jsonb_array_elements(v_preparado -> 'pasajeros')
  loop
    insert into public.boletos (
      compra_id, viaje_id, numero_asiento, pasajero_cedula, pasajero_nombres,
      pasajero_apellidos, tipo_pasajero, precio, estado
    )
    values (
      v_compra, p_viaje_id,
      (v_pasajero ->> 'numero_asiento')::smallint,
      v_pasajero ->> 'cedula',
      v_pasajero ->> 'nombres',
      v_pasajero ->> 'apellidos',
      v_pasajero ->> 'tipo',
      (v_pasajero ->> 'precio')::numeric,
      'reservado'
    );
  end loop;

  return jsonb_build_object(
    'compra_id', v_compra,
    'total', (v_preparado ->> 'total')::numeric,
    'vence_en', v_vence
  );
exception
  when unique_violation then
    raise exception 'Uno o más asientos acaban de ser ocupados. Actualiza el mapa e inténtalo de nuevo.';
end;
$$;

-- ---------------------------------------------------------------------
-- 9. Permisos
-- ---------------------------------------------------------------------
revoke all on function public._cooperativas_sin_otro_gerente(uuid, uuid) from public, anon, authenticated;
revoke all on function public.proteger_ultimo_gerente_perfil() from public, anon, authenticated;
revoke all on function public.proteger_ultimo_gerente_asignacion() from public, anon, authenticated;

revoke all on function public.completar_mis_datos(text, date, text) from public, anon, authenticated;
grant execute on function public.completar_mis_datos(text, date, text) to authenticated;

revoke all on function public.obtener_gerentes_de_cooperativa(uuid) from public, anon, authenticated;
grant execute on function public.obtener_gerentes_de_cooperativa(uuid) to authenticated;

revoke all on function public.aceptar_terminos() from public, anon, authenticated;
grant execute on function public.aceptar_terminos() to authenticated;

revoke all on function public.crear_compra_cliente(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.crear_compra_cliente(uuid, text, jsonb) to authenticated;

-- validar_perfil, crear_perfil_al_registrar, asignar_usuario_a_cooperativa,
-- marcar_contrasena_temporal y cambiar_estado_cuenta: create or replace (crear_compra_cliente se repite arriba)
-- conserva sus permisos.

notify pgrst, 'reload schema';

commit;
