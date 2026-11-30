-- =====================================================================
-- Cambio 1, parte 2 (3 de 4): búsqueda sin sesión y personal que también compra
--
--   1. buscar_viajes() y detalle_viaje_publico() (anon y authenticated):
--      solo viajes a la venta (viaje_a_la_venta) y solo campos seguros: nada
--      de pasajeros, compras, dueño o socio del bus, ni usuario bus.
--      Las usan el buscador público, el del cliente y el del personal que
--      compra para sí mismo. Así no se abre la lectura de buses ni
--      cooperativas (anon no tiene permiso sobre esas tablas) y el gerente,
--      que por RLS solo ve sus viajes, puede comprar en cualquier cooperativa.
--   2. crear_compra_cliente() y pasajero_de_mis_compras(): además del cliente,
--      el oficinista, el usuario bus y el gerente compran PARA SÍ MISMOS
--      (comprador_id = auth.uid(), como siempre).
--   3. mis_compras(): las compras propias con los datos del viaje, para
--      «Mis compras», el pago y el boleto. Con las tablas, el gerente no
--      vería la frecuencia ni el bus de otra cooperativa; con esta función
--      tampoco hace falta abrir RLS de buses (tiene el dueño del bus).
--   4. Trigger compras_no_validar_propia: con sesión, nadie aprueba ni rechaza
--      su propia compra. No afecta a las tareas automáticas (pg_cron) ni al
--      SQL Editor (auth.uid() nulo), ni a las ventas en oficina o en ruta
--      (se insertan ya aprobadas, no se actualizan).
--
-- registrar_comprobante() ya revisa comprador_id = auth.uid() en la nube y
-- la política de compras ya deja ver las propias: no cambian.
-- Se puede ejecutar dos veces. Todo en una sola transacción.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Comprobaciones previas
-- ---------------------------------------------------------------------
do $$
begin
    if to_regprocedure('public._viaje_para_venta(uuid)') is null
       or to_regprocedure('public._preparar_pasajeros(uuid, jsonb)') is null
       or to_regprocedure('public.expirar_compras_vencidas()') is null
       or to_regprocedure('public.viaje_a_la_venta(uuid)') is null then
        raise exception 'Faltan funciones de la compra del cliente (cambios 3 y 4).';
    end if;

    if not exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'cooperativas' and column_name = 'logo_url'
    ) then
        raise exception 'Primero aplica 20261130090000_marca_cooperativa_y_perfil.sql.';
    end if;
end;
$$;

-- Roles que compran desde la aplicación para sí mismos.
create or replace function public.puede_comprar_en_app()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select auth.uid() is not null
       and public.rol_actual() in ('cliente', 'oficinista', 'bus', 'cooperativa');
$$;

-- ¿El boleto ocupa el asiento? Igual que asientos_ocupados(), pero sin esperar
-- a expirar_compras_vencidas(): una reserva sin comprobante cuyo plazo de 3
-- horas ya pasó cuenta como libre aunque la tarea de pg_cron (cada 5 minutos)
-- todavía no la haya anulado. Las funciones de búsqueda son STABLE y no
-- pueden actualizar compras; la compra sigue usando _viaje_para_venta y el
-- índice único de boletos, así que no se vende dos veces el mismo asiento.
create or replace function public._boleto_ocupa_asiento(p_estado_boleto text, p_estado_compra text, p_vence_en timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
    select p_estado_boleto in ('emitido', 'abordado')
        or (
            p_estado_boleto = 'reservado'
            and not (p_estado_compra = 'pendiente_comprobante'
                     and p_vence_en is not null
                     and p_vence_en < pg_catalog.now())
        );
$$;

-- ---------------------------------------------------------------------
-- 1. Búsqueda pública
-- ---------------------------------------------------------------------
create or replace function public.buscar_viajes(
    p_origen_canton_id smallint,
    p_destino_canton_id smallint,
    p_fecha date,
    p_asientos integer default 1,
    p_cooperativa_id uuid default null
)
returns table (
    viaje_id uuid,
    fecha date,
    hora time,
    origen text,
    destino text,
    tipo text,
    precio numeric,
    cooperativa_id uuid,
    cooperativa text,
    logo_url text,
    color_primario text,
    color_secundario text,
    grupo_id uuid,
    grupo text,
    tipo_bus text,
    asientos_total integer,
    asientos_libres integer,
    tiene_foto boolean
)
language sql
stable
security definer
set search_path = ''
as $$
    with datos as (
        select v.id, v.fecha, f.hora, f.origen, f.destino, f.tipo, v.precio,
               c.id as cooperativa_id, c.nombre as cooperativa, c.logo_url, c.color_primario, c.color_secundario,
               g.id as grupo_id, g.nombre as grupo, b.tipo_bus, b.foto_ruta,
               (select count(*) from public.asientos as a
                 where a.bus_id = b.id and coalesce(a.tipo, '') <> 'bloqueado')::int as total,
               (select count(*) from public.boletos as bo
                 join public.compras as co on co.id = bo.compra_id
                 where bo.viaje_id = v.id
                   and public._boleto_ocupa_asiento(bo.estado, co.estado, co.vence_en))::int as ocupados
        from public.viajes as v
        join public.frecuencias as f on f.id = v.frecuencia_id
        join public.buses as b on b.id = v.bus_id
        join public.cooperativas as c on c.id = b.cooperativa_id
        left join public.grupos_bus as g on g.id = f.grupo_id
        where f.origen_canton_id = p_origen_canton_id
          and f.destino_canton_id = p_destino_canton_id
          and v.fecha = p_fecha
          and p_fecha >= public.fecha_hoy_ecuador()
          and (p_cooperativa_id is null or c.id = p_cooperativa_id)
          and public.viaje_a_la_venta(v.id)
    )
    select d.id, d.fecha, d.hora, d.origen::text, d.destino::text, d.tipo::text, d.precio,
           d.cooperativa_id, d.cooperativa::text, d.logo_url, d.color_primario::text, d.color_secundario::text,
           d.grupo_id, d.grupo::text, d.tipo_bus::text,
           d.total, greatest(d.total - d.ocupados, 0), d.foto_ruta is not null
    from datos as d
    where greatest(d.total - d.ocupados, 0) >= greatest(coalesce(p_asientos, 1), 1)
    order by d.hora, d.cooperativa;
$$;

-- Detalle de un viaje a la venta: «Mostrar más» y la selección de asientos.
-- Devuelve null si el viaje no existe o ya no está a la venta.
create or replace function public.detalle_viaje_publico(p_viaje_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select case when public.viaje_a_la_venta(v.id) then jsonb_build_object(
        'viaje', jsonb_build_object(
            'id', v.id,
            'fecha', v.fecha,
            'hora', f.hora,
            'origen', f.origen,
            'destino', f.destino,
            'tipo', f.tipo,
            'precio', v.precio,
            'paradas', coalesce((
                select jsonb_agg(jsonb_build_object('nombre', p.nombre, 'hora_estimada', p.hora_estimada)
                                 order by p.orden, p.hora_estimada)
                from public.paradas as p
                where p.frecuencia_id = f.id
            ), '[]'::jsonb)
        ),
        'cooperativa', jsonb_build_object(
            'id', c.id,
            'nombre', c.nombre,
            'logo_url', c.logo_url,
            'color_primario', c.color_primario,
            'color_secundario', c.color_secundario
        ),
        'bus', jsonb_build_object(
            'numero_interno', b.numero_interno,
            'placa', b.placa,
            'tipo_bus', b.tipo_bus,
            'foto_ruta', b.foto_ruta,
            'grupo', g.nombre
        ),
        -- Lo mismo que usa seleccionAsientos.js para dibujar: los asientos (vista
        -- asientos) y la distribución de la plantilla del bus, que trae las celdas
        -- especiales (baño, pasillo, puerta...). Solo la distribución: ni el
        -- nombre ni la cooperativa de la plantilla.
        'asientos', coalesce((
            select jsonb_agg(jsonb_build_object(
                'numero', a.numero, 'piso', a.piso, 'fila', a.fila, 'columna', a.columna, 'tipo', a.tipo
            ) order by a.piso, a.fila, a.columna)
            from public.asientos as a
            where a.bus_id = b.id
        ), '[]'::jsonb),
        'distribucion', (
            select pb.distribucion
            from public.plantillas_bus as pb
            where pb.id = b.plantilla_id
        ),
        'ocupados', coalesce((
            select jsonb_agg(bo.numero_asiento order by bo.numero_asiento)
            from public.boletos as bo
            join public.compras as co on co.id = bo.compra_id
            where bo.viaje_id = v.id
              and public._boleto_ocupa_asiento(bo.estado, co.estado, co.vence_en)
        ), '[]'::jsonb)
    ) end
    from public.viajes as v
    join public.frecuencias as f on f.id = v.frecuencia_id
    join public.buses as b on b.id = v.bus_id
    join public.cooperativas as c on c.id = b.cooperativa_id
    left join public.grupos_bus as g on g.id = f.grupo_id
    where v.id = p_viaje_id;
$$;

-- ---------------------------------------------------------------------
-- 2. Compra en la aplicación: cliente y personal (para sí mismos)
--    Mismo cuerpo que la nube; solo cambia el rol que se exige.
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

create or replace function public.pasajero_de_mis_compras(p_cedula text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    v_usuario uuid := auth.uid();
    v_cedula text := btrim(coalesce(p_cedula, ''));
    v_resultado jsonb;
begin
    if v_usuario is null then
        raise exception 'Inicia sesión.' using errcode = '42501';
    end if;

    if not public.puede_comprar_en_app() then
        raise exception 'Tu cuenta no puede buscar acompañantes.' using errcode = '42501';
    end if;

    if v_cedula !~ '^[0-9]{10}$' then
        return null;
    end if;

    -- La propia cédula: los nombres del perfil.
    select jsonb_build_object('nombres', p.nombres, 'apellidos', p.apellidos)
      into v_resultado
    from public.perfiles as p
    where p.id = v_usuario
      and p.cedula = v_cedula
      and nullif(btrim(coalesce(p.nombres, '')), '') is not null
      and nullif(btrim(coalesce(p.apellidos, '')), '') is not null;

    if v_resultado is not null then
        return v_resultado;
    end if;

    -- Un acompañante: el boleto más reciente de las compras de esta cuenta.
    select jsonb_build_object('nombres', b.pasajero_nombres, 'apellidos', b.pasajero_apellidos)
      into v_resultado
    from public.boletos as b
    join public.compras as c on c.id = b.compra_id
    where c.comprador_id = v_usuario
      and b.pasajero_cedula = v_cedula
    order by b.creado_en desc
    limit 1;

    return v_resultado;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Mis compras (solo las propias: comprador_id = auth.uid())
--    p_compra_id null = todas, de la más reciente a la más antigua.
-- ---------------------------------------------------------------------
create or replace function public.mis_compras(p_compra_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_usuario uuid := auth.uid();
begin
    if v_usuario is null then
        raise exception 'Inicia sesión.' using errcode = '42501';
    end if;

    -- Igual que antes al leer las compras: las reservas sin comprobante vencen.
    perform public.expirar_compras_vencidas();

    return coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', co.id,
            'estado', co.estado,
            'origen', co.origen,
            'metodo_pago', co.metodo_pago,
            'subtotal', co.subtotal,
            'descuento', co.descuento,
            'total', co.total,
            'creado_en', co.creado_en,
            'vence_en', co.vence_en,
            'motivo_rechazo', co.motivo_rechazo,
            'comprobante_ruta', co.comprobante_ruta,
            'viaje', jsonb_build_object(
                'id', v.id,
                'fecha', v.fecha,
                'frecuencia', jsonb_build_object('origen', f.origen, 'destino', f.destino, 'hora', f.hora),
                'bus', jsonb_build_object(
                    'placa', b.placa,
                    'numero_interno', b.numero_interno,
                    'tipo_bus', b.tipo_bus,
                    'cooperativa', jsonb_build_object(
                        'nombre', c.nombre, 'logo_url', c.logo_url,
                        'color_primario', c.color_primario, 'color_secundario', c.color_secundario
                    )
                )
            ),
            'boletos', coalesce((
                select jsonb_agg(jsonb_build_object(
                    'numero_asiento', bo.numero_asiento,
                    'pasajero_cedula', bo.pasajero_cedula,
                    'pasajero_nombres', bo.pasajero_nombres,
                    'pasajero_apellidos', bo.pasajero_apellidos,
                    'tipo_pasajero', bo.tipo_pasajero,
                    'precio', bo.precio,
                    'estado', bo.estado,
                    'codigo', bo.codigo
                ) order by bo.numero_asiento)
                from public.boletos as bo
                where bo.compra_id = co.id
            ), '[]'::jsonb)
        ) order by co.creado_en desc)
        from public.compras as co
        join public.viajes as v on v.id = co.viaje_id
        join public.frecuencias as f on f.id = v.frecuencia_id
        join public.buses as b on b.id = v.bus_id
        join public.cooperativas as c on c.id = co.cooperativa_id
        where co.comprador_id = v_usuario
          and (p_compra_id is null or co.id = p_compra_id)
    ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Nadie valida su propia compra (con sesión)
-- ---------------------------------------------------------------------
create or replace function public.impedir_validar_compra_propia()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if auth.uid() is not null
       and new.comprador_id = auth.uid()
       and new.estado in ('aprobada', 'rechazada')
       and new.estado is distinct from old.estado then
        raise exception 'No puedes aprobar ni rechazar tu propio comprobante: debe validarlo otro oficinista de la cooperativa.'
            using errcode = '42501';
    end if;

    return new;
end;
$$;

drop trigger if exists compras_no_validar_propia on public.compras;
create trigger compras_no_validar_propia
    before update of estado on public.compras
    for each row execute function public.impedir_validar_compra_propia();

-- ---------------------------------------------------------------------
-- 5. Permisos
-- ---------------------------------------------------------------------
revoke all on function public._boleto_ocupa_asiento(text, text, timestamptz) from public, anon, authenticated;

revoke all on function public.puede_comprar_en_app() from public, anon, authenticated;
grant execute on function public.puede_comprar_en_app() to authenticated;

revoke all on function public.buscar_viajes(smallint, smallint, date, integer, uuid) from public, anon, authenticated;
grant execute on function public.buscar_viajes(smallint, smallint, date, integer, uuid) to anon, authenticated;

revoke all on function public.detalle_viaje_publico(uuid) from public, anon, authenticated;
grant execute on function public.detalle_viaje_publico(uuid) to anon, authenticated;

revoke all on function public.crear_compra_cliente(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.crear_compra_cliente(uuid, text, jsonb) to authenticated;

revoke all on function public.pasajero_de_mis_compras(text) from public, anon, authenticated;
grant execute on function public.pasajero_de_mis_compras(text) to authenticated;

revoke all on function public.mis_compras(uuid) from public, anon, authenticated;
grant execute on function public.mis_compras(uuid) to authenticated;

revoke all on function public.impedir_validar_compra_propia() from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;
