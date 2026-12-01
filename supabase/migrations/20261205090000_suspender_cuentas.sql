-- =====================================================================
-- Cambio 12: suspender y activar cuentas y cooperativas, con motivo
--
-- Qué cambia:
--   1. perfiles y cooperativas guardan el motivo, quién y cuándo se
--      suspendió (motivo_suspension, suspendido_por/suspendida_por,
--      suspendido_en/suspendida_en). Al activar se limpian.
--   2. cambiar_estado_cuenta(p_usuario_id, p_estado, p_motivo): la única
--      función para suspender o activar una cuenta.
--        - Superadministrador: cualquier cuenta menos la suya y la de otro
--          superadministrador.
--        - Gerente: solo oficinistas y usuarios bus de SU cooperativa.
--        - Motivo obligatorio al suspender (de 5 a 300 caracteres).
--      Reemplaza a cambiar_estado_oficinista y cambiar_estado_usuario_bus
--      («Mi personal»), que se eliminan para no repetir reglas.
--   3. Cooperativas: el superadministrador las sigue suspendiendo con el
--      mismo update a la tabla (cooperativas.js); un disparador exige el
--      motivo y guarda quién y cuándo.
--      viajes_con_boletos_desde_hoy(p_cooperativa_id): cuántos viajes con
--      boletos vendidos tiene desde hoy (aviso antes de suspender).
--   4. Los viajes de una cooperativa suspendida no se buscan ni se venden
--      en ningún canal:
--        - viaje_a_la_venta(): exige cooperativa activa. Con eso se cierran
--          detalle_viaje_publico(), la columna a_la_venta (lista de venta
--          de la oficina), las destacadas y la consulta pública de viajes
--          (buscar_viajes() y proximos_viajes() ya lo exigían).
--        - _viaje_para_venta(): lo mismo (crear_compra_cliente() y
--          vender_en_oficina()).
--        - vender_en_ruta(): lo mismo (no usa _viaje_para_venta()).
--      Las compras ya hechas no se tocan: el cliente sigue viendo su
--      boleto y el usuario bus puede validar a los que ya compraron.
--   5. usuarios_para_admin() devuelve además el motivo y la fecha.
--
-- Cada función que ya existía se vuelve a crear con su definición ACTUAL
-- completa (viaje_a_la_venta: 20261125090000; _viaje_para_venta y
-- vender_en_ruta: 20261201090000; usuarios_para_admin: 20261201090000)
-- y solo se agrega lo indicado.
--
-- Se aplica a mano en el SQL Editor. Se puede ejecutar dos veces. Todo en
-- una sola transacción.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Requisitos de cambios anteriores
-- ---------------------------------------------------------------------
do $$
begin
    if to_regprocedure('public.rol_actual()') is null
       or to_regprocedure('public.es_de_mi_cooperativa(uuid)') is null
       or to_regprocedure('public.fecha_hoy_ecuador()') is null
       or to_regprocedure('public._boleto_ocupa_asiento(text, text, timestamp with time zone)') is null
       or to_regprocedure('public._mi_viaje_asignado(uuid)') is null
       or to_regprocedure('public._exigir_viaje_en_curso(text)') is null
       or to_regprocedure('public._preparar_pasajeros(uuid, jsonb)') is null
       or to_regprocedure('public._codigo_boleto()') is null then
        raise exception 'Faltan funciones de cambios anteriores (rol_actual, es_de_mi_cooperativa, fecha_hoy_ecuador, _boleto_ocupa_asiento, _mi_viaje_asignado, _exigir_viaje_en_curso, _preparar_pasajeros o _codigo_boleto).';
    end if;

    if not exists (select 1 from information_schema.columns
                   where table_schema = 'public' and table_name = 'perfiles' and column_name = 'estado')
       or not exists (select 1 from information_schema.columns
                      where table_schema = 'public' and table_name = 'cooperativas' and column_name = 'estado') then
        raise exception 'Faltan las columnas estado de perfiles o de cooperativas.';
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Columnas del motivo
-- ---------------------------------------------------------------------
alter table public.perfiles
    add column if not exists motivo_suspension text,
    add column if not exists suspendido_por uuid references public.perfiles (id) on delete set null,
    add column if not exists suspendido_en timestamptz;

alter table public.perfiles drop constraint if exists perfiles_motivo_suspension_check;
alter table public.perfiles
    add constraint perfiles_motivo_suspension_check
        check (motivo_suspension is null
               or (motivo_suspension = btrim(motivo_suspension) and length(motivo_suspension) between 5 and 300));

-- Una cuenta activa no guarda datos de suspensión. (Las suspendidas antes
-- de este cambio pueden quedar sin motivo.)
alter table public.perfiles drop constraint if exists perfiles_suspension_solo_suspendido_check;
alter table public.perfiles
    add constraint perfiles_suspension_solo_suspendido_check
        check (estado = 'suspendido'
               or (motivo_suspension is null and suspendido_por is null and suspendido_en is null));

comment on column public.perfiles.motivo_suspension is 'Motivo de la suspensión (de 5 a 300 caracteres). Null si está activa.';
comment on column public.perfiles.suspendido_por is 'Quién suspendió la cuenta.';
comment on column public.perfiles.suspendido_en is 'Cuándo se suspendió la cuenta.';

alter table public.cooperativas
    add column if not exists motivo_suspension text,
    add column if not exists suspendida_por uuid references public.perfiles (id) on delete set null,
    add column if not exists suspendida_en timestamptz;

alter table public.cooperativas drop constraint if exists cooperativas_motivo_suspension_check;
alter table public.cooperativas
    add constraint cooperativas_motivo_suspension_check
        check (motivo_suspension is null
               or (motivo_suspension = btrim(motivo_suspension) and length(motivo_suspension) between 5 and 300));

alter table public.cooperativas drop constraint if exists cooperativas_suspension_solo_suspendida_check;
alter table public.cooperativas
    add constraint cooperativas_suspension_solo_suspendida_check
        check (estado = 'suspendida'
               or (motivo_suspension is null and suspendida_por is null and suspendida_en is null));

comment on column public.cooperativas.motivo_suspension is 'Motivo de la suspensión (de 5 a 300 caracteres). Null si está activa.';
comment on column public.cooperativas.suspendida_por is 'Quién suspendió la cooperativa.';
comment on column public.cooperativas.suspendida_en is 'Cuándo se suspendió la cooperativa.';

-- Motivo limpio: sin espacios de más.
create or replace function public._limpiar_motivo(p_motivo text)
returns text
language sql
immutable
set search_path to ''
as $function$
    select nullif(pg_catalog.regexp_replace(btrim(coalesce(p_motivo, '')), '\s+', ' ', 'g'), '');
$function$;

-- ---------------------------------------------------------------------
-- 2. Suspender o activar una cuenta
-- ---------------------------------------------------------------------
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

-- «Mi personal» usa ahora cambiar_estado_cuenta (mismas reglas, un solo lugar).
drop function if exists public.cambiar_estado_oficinista(uuid, text);
drop function if exists public.cambiar_estado_usuario_bus(uuid, text);

-- ---------------------------------------------------------------------
-- 3. Cooperativas: motivo al suspender (mismo update de cooperativas.js)
-- ---------------------------------------------------------------------
create or replace function public.registrar_suspension_cooperativa()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
    if new.estado = 'suspendida' then
        if tg_op = 'INSERT' or old.estado is distinct from 'suspendida' then
            new.motivo_suspension := public._limpiar_motivo(new.motivo_suspension);

            if new.motivo_suspension is null or length(new.motivo_suspension) not between 5 and 300 then
                raise exception 'Escribe el motivo de la suspensión (de 5 a 300 caracteres).' using errcode = '23514';
            end if;

            new.suspendida_por := auth.uid();
            new.suspendida_en := now();
        else
            -- Sigue suspendida (por ejemplo, se edita el nombre): se conserva quién y cuándo.
            new.suspendida_por := old.suspendida_por;
            new.suspendida_en := old.suspendida_en;

            if new.motivo_suspension is distinct from old.motivo_suspension then
                new.motivo_suspension := public._limpiar_motivo(new.motivo_suspension);

                if new.motivo_suspension is null or length(new.motivo_suspension) not between 5 and 300 then
                    raise exception 'Escribe el motivo de la suspensión (de 5 a 300 caracteres).' using errcode = '23514';
                end if;
            end if;
        end if;
    else
        new.motivo_suspension := null;
        new.suspendida_por := null;
        new.suspendida_en := null;
    end if;

    return new;
end;
$function$;

drop trigger if exists cooperativas_registrar_suspension on public.cooperativas;
create trigger cooperativas_registrar_suspension
    before insert or update on public.cooperativas
    for each row execute function public.registrar_suspension_cooperativa();

-- Cuántos viajes de la cooperativa, desde hoy, tienen boletos vendidos.
create or replace function public.viajes_con_boletos_desde_hoy(p_cooperativa_id uuid)
returns integer
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
    if public.rol_actual() is distinct from 'administrador' then
        raise exception 'Solo el superadministrador puede consultar esto.' using errcode = '42501';
    end if;

    return (
        select count(distinct v.id)::int
        from public.viajes as v
        join public.buses as b on b.id = v.bus_id
        where b.cooperativa_id = p_cooperativa_id
          and v.fecha >= public.fecha_hoy_ecuador()
          and exists (
              select 1
              from public.boletos as bo
              join public.compras as co on co.id = bo.compra_id
              where bo.viaje_id = v.id
                and public._boleto_ocupa_asiento(bo.estado, co.estado, co.vence_en)
          )
    );
end;
$function$;

-- ---------------------------------------------------------------------
-- 4. Viajes de cooperativas suspendidas: ni se buscan ni se venden
-- ---------------------------------------------------------------------
-- viaje_a_la_venta (20261125090000) + cooperativa activa.
create or replace function public.viaje_a_la_venta(p_viaje_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
    select exists (
        select 1
        from public.viajes as v
        join public.frecuencias as f on f.id = v.frecuencia_id
        join public.buses as b on b.id = v.bus_id
        join public.cooperativas as c on c.id = b.cooperativa_id
        left join public.hojas_ruta as h on h.id = v.hoja_ruta_id
        where v.id = p_viaje_id
          and f.activa
          and c.estado = 'activa'
          and (v.hoja_ruta_id is null or h.estado = 'Programado')
          and v.estado_operativo not in ('en_curso', 'finalizado')
          and (v.fecha + f.hora) > (now() at time zone 'America/Guayaquil')
    );
$function$;

-- _viaje_para_venta (20261201090000) + cooperativa activa.
CREATE OR REPLACE FUNCTION public._viaje_para_venta(p_viaje_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_fecha date;
  v_hora time;
  v_cooperativa uuid;
  v_hoja bigint;
  v_activa boolean;
  v_estado_hoja text;
  v_operativo text;
  v_estado_cooperativa text;
begin
  select v.fecha, f.hora, b.cooperativa_id, v.hoja_ruta_id, f.activa, v.estado_operativo, c.estado
    into v_fecha, v_hora, v_cooperativa, v_hoja, v_activa, v_operativo, v_estado_cooperativa
  from public.viajes as v
  join public.frecuencias as f on f.id = v.frecuencia_id
  join public.buses as b on b.id = v.bus_id
  join public.cooperativas as c on c.id = b.cooperativa_id
  where v.id = p_viaje_id
  for update of v;

  if not found then
    raise exception 'El viaje no existe.';
  end if;

  if v_estado_cooperativa is distinct from 'activa' then
    raise exception 'La cooperativa de este viaje está suspendida: sus boletos no están a la venta.';
  end if;

  if v_activa is not true then
    raise exception 'La frecuencia de este viaje está desactivada.';
  end if;

  if v_hoja is not null then
    select h.estado into v_estado_hoja
    from public.hojas_ruta as h
    where h.id = v_hoja;

    if v_estado_hoja is distinct from 'Programado' then
      raise exception 'Este viaje no está disponible para la venta. Busca otro viaje.';
    end if;
  end if;

  if v_operativo = 'finalizado' then
    raise exception 'Este viaje ya terminó.';
  end if;

  if v_operativo = 'en_curso' or (v_fecha + v_hora) < (now() at time zone 'America/Guayaquil') then
    raise exception 'Este viaje ya salió.';
  end if;

  return v_cooperativa;
end;
$function$;

-- vender_en_ruta (20261201090000) + cooperativa activa.
CREATE OR REPLACE FUNCTION public.vender_en_ruta(p_viaje_id uuid, p_pasajeros jsonb, p_parada text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    v_usuario uuid := auth.uid();
    v_viaje public.viajes%rowtype;
    v_cooperativa uuid;
    v_parada text := btrim(coalesce(p_parada, ''));
    v_parada_id bigint;
    v_parada_nombre text;
    v_preparado jsonb;
    v_compra uuid;
    v_pasajero jsonb;
    v_boletos jsonb;
begin
    v_viaje := public._mi_viaje_asignado(p_viaje_id);
    perform public._exigir_viaje_en_curso(v_viaje.estado_operativo);

    select b.cooperativa_id into v_cooperativa from public.buses as b where b.id = v_viaje.bus_id;

    if not exists (
        select 1 from public.cooperativas as c
        where c.id = v_cooperativa and c.estado = 'activa'
    ) then
        raise exception 'La cooperativa de este viaje está suspendida: no se pueden vender boletos.' using errcode = '42501';
    end if;

    if v_parada = '' then
        raise exception 'Elige la parada donde sube el pasajero.' using errcode = '23514';
    end if;

    if v_parada = 'origen' then
        select f.origen into v_parada_nombre from public.frecuencias as f where f.id = v_viaje.frecuencia_id;
    elsif v_parada ~ '^[0-9]{1,18}$' then
        select p.id, p.nombre into v_parada_id, v_parada_nombre
        from public.paradas as p
        where p.id = v_parada::bigint
          and p.frecuencia_id = v_viaje.frecuencia_id;
    end if;

    if v_parada_nombre is null then
        raise exception 'Esa parada no pertenece a este viaje. Actualiza la página.' using errcode = '23514';
    end if;

    v_parada_nombre := left(btrim(v_parada_nombre), 80);

    -- De 1 a 10 pasajeros, tarifa activa, cédula y nombres válidos.
    -- Precio: el completo del viaje con el descuento de la tarifa (opción A).
    v_preparado := public._preparar_pasajeros(p_viaje_id, p_pasajeros);

    insert into public.compras (
        viaje_id, cooperativa_id, vendedor_id, metodo_pago, estado, origen,
        subtotal, descuento, total, validado_por, validado_en
    )
    values (
        p_viaje_id, v_cooperativa, v_usuario, 'efectivo', 'aprobada', 'EN_RUTA',
        (v_preparado ->> 'subtotal')::numeric,
        (v_preparado ->> 'subtotal')::numeric - (v_preparado ->> 'total')::numeric,
        (v_preparado ->> 'total')::numeric,
        v_usuario, now()
    )
    returning id into v_compra;

    for v_pasajero in select * from jsonb_array_elements(v_preparado -> 'pasajeros')
    loop
        insert into public.boletos (
            compra_id, viaje_id, numero_asiento, pasajero_cedula, pasajero_nombres,
            pasajero_apellidos, tipo_pasajero, precio, estado, codigo,
            abordado_en, abordado_por, parada_id, parada_subida
        )
        values (
            v_compra, p_viaje_id,
            (v_pasajero ->> 'numero_asiento')::smallint,
            v_pasajero ->> 'cedula',
            v_pasajero ->> 'nombres',
            v_pasajero ->> 'apellidos',
            v_pasajero ->> 'tipo',
            (v_pasajero ->> 'precio')::numeric,
            -- El pasajero ya está en el bus.
            'abordado',
            public._codigo_boleto(),
            now(), v_usuario, v_parada_id, v_parada_nombre
        );
    end loop;

    select coalesce(jsonb_agg(
               jsonb_build_object(
                   'codigo', b.codigo,
                   'numero_asiento', b.numero_asiento,
                   'pasajero', b.pasajero_nombres || ' ' || b.pasajero_apellidos,
                   'cedula', b.pasajero_cedula,
                   'tipo', b.tipo_pasajero,
                   'precio', b.precio
               )
               order by b.numero_asiento
           ), '[]'::jsonb)
      into v_boletos
    from public.boletos as b
    where b.compra_id = v_compra;

    return jsonb_build_object(
        'compra_id', v_compra,
        'origen', 'EN_RUTA',
        'emitido_en', now(),
        'parada', v_parada_nombre,
        'subtotal', (v_preparado ->> 'subtotal')::numeric,
        'total', (v_preparado ->> 'total')::numeric,
        'boletos', v_boletos
    );
exception
    when unique_violation then
        raise exception 'Uno o más asientos acaban de ser ocupados. Revisa el mapa e inténtalo de nuevo.'
            using errcode = '23505';
end;
$function$;

-- ---------------------------------------------------------------------
-- 5. usuarios_para_admin (20261201090000) + motivo y fecha de suspensión.
--    Cambian las columnas que devuelve: se borra y se vuelve a crear.
-- ---------------------------------------------------------------------
drop function if exists public.usuarios_para_admin();

create function public.usuarios_para_admin()
returns table (
    id uuid,
    cedula text,
    nombres text,
    apellidos text,
    correo text,
    telefono text,
    rol text,
    estado text,
    cooperativa_id uuid,
    cooperativa text,
    funcion_bus text,
    ubicacion_oficina text,
    creado_en timestamptz,
    ultimo_ingreso timestamptz,
    correo_confirmado boolean,
    motivo_suspension text,
    suspendido_en timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if public.rol_actual() is distinct from 'administrador' then
        raise exception 'Solo el superadministrador ve la lista de usuarios.' using errcode = '42501';
    end if;

    return query
    select p.id, p.cedula, p.nombres, p.apellidos, u.email::text, p.telefono, p.rol, p.estado::text,
           c.id, c.nombre::text, cu.funcion_bus::text, cu.ubicacion_oficina::text,
           p.creado_en, u.last_sign_in_at, u.email_confirmed_at is not null,
           p.motivo_suspension, p.suspendido_en
    from public.perfiles as p
    join auth.users as u on u.id = p.id
    left join public.cooperativas_usuarios as cu on cu.perfil_id = p.id
    left join public.cooperativas as c on c.id = cu.cooperativa_id
    order by p.apellidos, p.nombres, c.nombre;
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Permisos
-- ---------------------------------------------------------------------
revoke all on function public._limpiar_motivo(text) from public, anon, authenticated;
-- La usa el disparador de cooperativas, que corre con el rol de quien edita.
grant execute on function public._limpiar_motivo(text) to authenticated;

revoke all on function public.cambiar_estado_cuenta(uuid, text, text) from public, anon, authenticated;
grant execute on function public.cambiar_estado_cuenta(uuid, text, text) to authenticated;

revoke all on function public.registrar_suspension_cooperativa() from public, anon, authenticated;

revoke all on function public.viajes_con_boletos_desde_hoy(uuid) from public, anon, authenticated;
grant execute on function public.viajes_con_boletos_desde_hoy(uuid) to authenticated;

revoke all on function public.usuarios_para_admin() from public, anon, authenticated;
grant execute on function public.usuarios_para_admin() to authenticated;

-- viaje_a_la_venta, _viaje_para_venta y vender_en_ruta: create or replace
-- conserva sus permisos.

notify pgrst, 'reload schema';

commit;
