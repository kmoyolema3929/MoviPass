-- =====================================================================
-- Cambio 12: registro mínimo (nombre, apellido, correo y contraseña);
-- la cédula y la fecha de nacimiento se piden al comprar por primera vez.
--
--   1. perfiles.cedula deja de ser NOT NULL. Sigue siendo UNIQUE (varias
--      filas con NULL no chocan entre sí).
--   2. validar_perfil(): para el CLIENTE, la cédula y la fecha de nacimiento
--      pueden quedar vacías (se guardan como NULL); si vienen, se validan
--      igual que antes (cédula ecuatoriana válida y única, de 18 a 120 años).
--      Para el personal (cooperativa, oficinista, bus) y el administrador la
--      cédula sigue siendo obligatoria: se revisa al crear el perfil, al
--      cambiar la cédula o al cambiar el rol (asignar a una cooperativa). La
--      fecha sigue siendo obligatoria para ellos cuando se guarda o se cambia,
--      como hasta ahora.
--   3. crear_perfil_al_registrar(): igual que antes, pero la cuenta del
--      personal (origen 'personal') debe traer cédula y fecha de nacimiento.
--   4. completar_mis_datos(p_cedula, p_fecha_nacimiento): el comprador guarda
--      SU cédula y SU fecha de nacimiento, solo si estaban vacías (no cambia
--      una cédula ya guardada).
--   5. crear_compra_cliente(): rechaza con un mensaje claro si el comprador
--      todavía no tiene cédula y fecha de nacimiento. Es la de
--      20261130090200_personal_que_compra.sql con esa revisión al inicio.
--
-- No cambia nada más. Nombres y apellidos: texto_de_nombre_valido() ya
-- acepta UN nombre y UN apellido (de 2 a 80 letras).
-- Asignar una cuenta existente (asignar_cuenta_existente) busca por cédula y
-- correo: un cliente sin cédula no se puede asignar hasta que la guarde.
--
-- Se aplica a mano en el SQL Editor. Se puede ejecutar dos veces.
-- Todo en una sola transacción.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. La cédula puede quedar vacía (solo el cliente; lo revisa validar_perfil)
-- ---------------------------------------------------------------------
alter table public.perfiles alter column cedula drop not null;

-- ---------------------------------------------------------------------
-- 2. Reglas de los datos de una persona
-- ---------------------------------------------------------------------
create or replace function public.validar_perfil()
returns trigger
language plpgsql
set search_path to ''
as $function$
declare
    v_nuevo boolean := tg_op = 'INSERT';
    v_cliente boolean := new.rol = 'cliente';
    v_edad integer;
begin
    -- Solo se limpia y revisa lo que cambia (los datos antiguos no bloquean
    -- otros cambios, como el estado).
    if v_nuevo or new.cedula is distinct from old.cedula then
        new.cedula := nullif(btrim(coalesce(new.cedula, '')), '');

        -- Cambio 12: el cliente puede no tener cédula todavía (la da al comprar).
        if new.cedula is not null and not public.cedula_ecuatoriana_valida(new.cedula) then
            raise exception 'La cédula ingresada no es válida.' using errcode = '23514';
        end if;
    end if;

    -- El personal y el administrador siempre tienen cédula (también al
    -- cambiar el rol de una cuenta de cliente a una cuenta de trabajo).
    if not v_cliente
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
            -- Cambio 12: el cliente puede no tenerla todavía (la da al comprar).
            if not v_cliente then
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
-- 3. Crear el perfil al registrarse
--    Cliente (origen 'registro'): nombre, apellido y aceptar términos; la
--    cédula y la fecha pueden faltar. Personal (origen 'personal'): cédula y
--    fecha obligatorias, como antes.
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
    v_acepta boolean := lower(coalesce(v_datos ->> 'acepta_terminos', '')) = 'true';
begin
    begin
        v_fecha := nullif(btrim(coalesce(v_datos ->> 'fecha_nacimiento', '')), '')::date;
    exception when others then
        raise exception 'La fecha de nacimiento no es válida.' using errcode = '23514';
    end;

    if not v_personal and not v_acepta then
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
-- 4. El comprador completa su cédula y su fecha de nacimiento
--    Solo su propio perfil y solo lo que está vacío: una cédula o una fecha
--    ya guardadas no se cambian aquí (para eso está «Mi perfil»).
-- ---------------------------------------------------------------------
create or replace function public.completar_mis_datos(p_cedula text, p_fecha_nacimiento date)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_perfil public.perfiles%rowtype;
    v_cedula text := nullif(btrim(coalesce(p_cedula, '')), '');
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

    -- validar_perfil() revisa la cédula (ecuatoriana válida) y la edad.
    update public.perfiles
    set cedula = coalesce(v_perfil.cedula, v_cedula),
        fecha_nacimiento = coalesce(v_perfil.fecha_nacimiento, p_fecha_nacimiento)
    where id = auth.uid()
      and (cedula is null or fecha_nacimiento is null);

    return (
        select jsonb_build_object('cedula', p.cedula, 'fecha_nacimiento', p.fecha_nacimiento)
        from public.perfiles as p
        where p.id = auth.uid()
    );
exception
    when unique_violation then
        raise exception 'Esta cédula ya está registrada en otra cuenta.' using errcode = '23505';
end;
$function$;

-- ---------------------------------------------------------------------
-- 5. Comprar en la aplicación: el comprador necesita cédula y fecha de
--    nacimiento (la de 20261130090200_personal_que_compra.sql + esa revisión)
-- ---------------------------------------------------------------------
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
-- Permisos
-- ---------------------------------------------------------------------
revoke all on function public.completar_mis_datos(text, date) from public, anon, authenticated;
grant execute on function public.completar_mis_datos(text, date) to authenticated;

revoke all on function public.crear_compra_cliente(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.crear_compra_cliente(uuid, text, jsonb) to authenticated;

notify pgrst, 'reload schema';

commit;
