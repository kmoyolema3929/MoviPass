-- =====================================================================
-- Cambio 12: la cuenta para transferencias es obligatoria
--
-- Antes un cliente podía elegir «Transferencia» (o «Depósito») en una
-- cooperativa sin cuenta registrada: la compra quedaba «Esperando
-- comprobante» y la pantalla de pago solo decía «La cooperativa todavía no
-- registró su cuenta para transferencias. Paga en su ventanilla». Las dos
-- formas de pago de la aplicación van a la cuenta de la cooperativa, así
-- que sin cuenta no se puede pagar en la aplicación.
--
--   1. cooperativa_tiene_cuenta_pago(): ayuda interna (sin permisos para
--      anon ni authenticated).
--   2. metodos_pago_de_viaje(p_viaje_id): lo que el cliente PUEDE usar para
--      ese viaje: {"cuenta_registrada": true|false, "metodos": [...]}. Solo
--      dice si hay cuenta; nunca los datos de la cuenta (esos siguen solo en
--      datos_pago_de_compra(), para la compra propia).
--   3. crear_compra_cliente(): desde su definición ACTUAL
--      (20261206090000_gerente_datos_minimos.sql) y rechaza la compra si la
--      cooperativa del viaje no tiene cuenta.
--   4. resumen_panel_gerente(): desde su definición ACTUAL
--      (20261208110000_resumen_panel_personal.sql) y agrega pasos.cuenta_pago
--      (true/false): «Cuenta para transferencias» es un paso obligatorio de
--      «Configura tu cooperativa», del asistente y de «Siguiente paso».
--
-- No cambia datos. Las compras que ya quedaron con transferencia o depósito
-- sin cuenta se revisan aparte (ver la consulta al final, solo lectura).
--
-- Requiere 20261211090000_cuenta_pago_cooperativa.sql. Se aplica a mano en
-- el SQL Editor. Se puede ejecutar dos veces. Todo en una sola transacción.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Comprobaciones previas
-- ---------------------------------------------------------------------
do $$
begin
    if to_regclass('public.cooperativas_cuenta_pago') is null then
        raise exception 'Falta la tabla cooperativas_cuenta_pago (20261211090000_cuenta_pago_cooperativa.sql).';
    end if;
    if to_regprocedure('public._viaje_para_venta(uuid)') is null
       or to_regprocedure('public._preparar_pasajeros(uuid, jsonb)') is null
       or to_regprocedure('public.puede_comprar_en_app()') is null
       or to_regprocedure('public.viaje_a_la_venta(uuid)') is null then
        raise exception 'Faltan funciones de cambios anteriores (_viaje_para_venta, _preparar_pasajeros, puede_comprar_en_app o viaje_a_la_venta).';
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. ¿La cooperativa registró su cuenta? (interna)
-- ---------------------------------------------------------------------
create or replace function public.cooperativa_tiene_cuenta_pago(p_cooperativa_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.cooperativas_cuenta_pago as cp
        where cp.cooperativa_id = p_cooperativa_id
    );
$$;

-- ---------------------------------------------------------------------
-- 2. Formas de pago que el cliente puede usar en un viaje
-- ---------------------------------------------------------------------
create or replace function public.metodos_pago_de_viaje(p_viaje_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select case
        when public.cooperativa_tiene_cuenta_pago(b.cooperativa_id)
            then jsonb_build_object('cuenta_registrada', true, 'metodos', jsonb_build_array('transferencia', 'deposito'))
        else jsonb_build_object('cuenta_registrada', false, 'metodos', '[]'::jsonb)
    end
    from public.viajes as v
    join public.buses as b on b.id = v.bus_id
    where v.id = p_viaje_id;
$$;

-- ---------------------------------------------------------------------
-- 3. crear_compra_cliente(): sin cuenta, no se compra en la aplicación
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

  -- Cambio 12: transferencia y depósito van a la cuenta de la cooperativa.
  -- Sin cuenta registrada no se puede pagar desde la aplicación (antes la
  -- compra quedaba esperando un comprobante que no se podía hacer).
  if not public.cooperativa_tiene_cuenta_pago(v_cooperativa) then
    raise exception 'Esta cooperativa todavía no recibe transferencias ni depósitos en la aplicación. Compra tu boleto en su ventanilla.'
      using errcode = '22023';
  end if;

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
-- 4. resumen_panel_gerente(): pasos.cuenta_pago
-- ---------------------------------------------------------------------
create or replace function public.resumen_panel_gerente(p_cooperativa_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
    v_hoy date := public.fecha_hoy_ecuador();
begin
    if auth.uid() is null then
        raise exception 'Inicia sesión.' using errcode = '42501';
    end if;

    if public.rol_actual() is distinct from 'cooperativa' or not public.es_de_mi_cooperativa(p_cooperativa_id) then
        raise exception 'Solo el gerente de la cooperativa ve este resumen.' using errcode = '42501';
    end if;

    return jsonb_build_object(
        'fecha', v_hoy,

        'pasos', jsonb_build_object(
            'grupos', (select count(*) from public.grupos_bus as g where g.cooperativa_id = p_cooperativa_id),
            'plantillas', (select count(*) from public.plantillas_bus as pb where pb.cooperativa_id = p_cooperativa_id),
            'buses', (select count(*) from public.buses as b where b.cooperativa_id = p_cooperativa_id),
            'buses_sin_plantilla', coalesce((
                select jsonb_agg(b.placa order by b.placa)
                from public.buses as b
                where b.cooperativa_id = p_cooperativa_id
                  and b.plantilla_id is null
            ), '[]'::jsonb),
            'frecuencias', (select count(*) from public.frecuencias as f where f.cooperativa_id = p_cooperativa_id),
            'hojas_desde_hoy', (
                select count(*)
                from public.hojas_ruta as h
                join public.frecuencias as f on f.id = h.frecuencia_id
                where f.cooperativa_id = p_cooperativa_id
                  and h.fecha >= v_hoy
            ),
            -- Cambio 12: «Personal» = al menos 1 oficinista activo y 1 usuario bus activo.
            'oficinistas_activos', (
                select count(*)
                from public.cooperativas_usuarios as cu
                join public.perfiles as p on p.id = cu.perfil_id
                where cu.cooperativa_id = p_cooperativa_id
                  and p.rol = 'oficinista'
                  and p.estado = 'activo'
            ),
            'usuarios_bus_activos', (
                select count(*)
                from public.cooperativas_usuarios as cu
                join public.perfiles as p on p.id = cu.perfil_id
                where cu.cooperativa_id = p_cooperativa_id
                  and p.rol = 'bus'
                  and p.estado = 'activo'
            ),
            -- Cambio 12: cuenta para transferencias registrada (paso obligatorio).
            'cuenta_pago', exists (
                select 1 from public.cooperativas_cuenta_pago as cp
                where cp.cooperativa_id = p_cooperativa_id
            )
        ),

        'hoy', jsonb_build_object(
            'viajes', (
                select count(*)
                from public.viajes as v
                join public.frecuencias as f on f.id = v.frecuencia_id
                join public.buses as b on b.id = v.bus_id
                where b.cooperativa_id = p_cooperativa_id
                  and v.fecha = v_hoy
                  and f.activa
            ),
            'boletos_vendidos', (
                select count(*)
                from public.boletos as bo
                join public.compras as co on co.id = bo.compra_id
                where co.cooperativa_id = p_cooperativa_id
                  and co.estado = 'aprobada'
                  and bo.estado in ('emitido', 'abordado')
                  and (coalesce(co.validado_en, co.creado_en) at time zone 'America/Guayaquil')::date = v_hoy
            ),
            'ingresos', coalesce((
                select sum(bo.precio)
                from public.boletos as bo
                join public.compras as co on co.id = bo.compra_id
                where co.cooperativa_id = p_cooperativa_id
                  and co.estado = 'aprobada'
                  and bo.estado in ('emitido', 'abordado')
                  and (coalesce(co.validado_en, co.creado_en) at time zone 'America/Guayaquil')::date = v_hoy
            ), 0),
            'comprobantes_por_aprobar', (
                select count(*)
                from public.compras as co
                where co.cooperativa_id = p_cooperativa_id
                  and co.estado = 'pendiente_validacion'
                  and co.comprador_id is distinct from auth.uid()
            ),
            'hoja_ruta_hasta', (
                select max(v.fecha)
                from public.viajes as v
                join public.buses as b on b.id = v.bus_id
                where b.cooperativa_id = p_cooperativa_id
                  and v.fecha >= v_hoy
            )
        ),

        'avisos_hoja_ruta', coalesce((
            select jsonb_agg(jsonb_build_object(
                'nombre', g.nombre,
                'aviso_hoja_ruta', g.aviso_hoja_ruta,
                'aviso_hoja_ruta_en', g.aviso_hoja_ruta_en
            ) order by g.nombre)
            from public.grupos_bus as g
            where g.cooperativa_id = p_cooperativa_id
              and nullif(btrim(coalesce(g.aviso_hoja_ruta, '')), '') is not null
        ), '[]'::jsonb)
    );
end;
$function$;

-- ---------------------------------------------------------------------
-- 5. Permisos
-- ---------------------------------------------------------------------
revoke all on function public.cooperativa_tiene_cuenta_pago(uuid) from public, anon, authenticated;

revoke all on function public.metodos_pago_de_viaje(uuid) from public, anon, authenticated;
grant execute on function public.metodos_pago_de_viaje(uuid) to authenticated;

revoke all on function public.crear_compra_cliente(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.crear_compra_cliente(uuid, text, jsonb) to authenticated;

revoke all on function public.resumen_panel_gerente(uuid) from public, anon, authenticated;
grant execute on function public.resumen_panel_gerente(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;

-- =====================================================================
-- Revisión (SOLO LECTURA, no es parte de la migración): compras de la
-- aplicación con transferencia o depósito hechas cuando su cooperativa no
-- tenía cuenta (hoy sigue sin cuenta, o la registró después de la compra).
-- «cuenta_registrada_en» es la última vez que se guardó la cuenta: si el
-- gerente la editó después, puede marcar de más; revisar esas a mano.
-- Ejecutar aparte en el SQL Editor para decidir qué hacer.
--
-- select co.id, co.estado, co.metodo_pago, co.total, co.creado_en, co.vence_en,
--        c.nombre as cooperativa, v.fecha as fecha_viaje,
--        cp.actualizado_en as cuenta_registrada_en,
--        (select count(*) from public.boletos as bo where bo.compra_id = co.id) as boletos,
--        co.comprobante_subido_en
-- from public.compras as co
-- join public.cooperativas as c on c.id = co.cooperativa_id
-- join public.viajes as v on v.id = co.viaje_id
-- left join public.cooperativas_cuenta_pago as cp on cp.cooperativa_id = co.cooperativa_id
-- where co.metodo_pago in ('transferencia', 'deposito')
--   and co.comprador_id is not null
--   and (cp.cooperativa_id is null or cp.actualizado_en > co.creado_en)
-- order by co.estado, co.creado_en desc;
-- =====================================================================
