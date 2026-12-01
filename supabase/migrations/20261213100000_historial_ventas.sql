-- =====================================================================
-- Cambio 12 (corrección 4): ventas por la aplicación
--
-- Al aprobar una compra por transferencia o depósito, salía de «Validar
-- pagos» y el «Historial de ventas» la mostraba con la fecha en que el
-- cliente la creó, sin canal ni quién la aprobó: no se encontraba.
--
--   1. historial_ventas(p_cooperativa_id, p_canal, p_estado, p_desde,
--      p_hasta): todas las ventas de la cooperativa (oficinista o gerente
--      de esa cooperativa), con:
--        - canal (compras.origen): APP = Aplicación, OFICINA = Ventanilla,
--          EN_RUTA = En ruta;
--        - fecha de la venta = cuando se aprobó, rechazó o vendió
--          (validado_en); si no tiene (pendiente o vencida), cuando se creó.
--          Es la misma fecha que usa resumen_panel_gerente() para «hoy»;
--        - quién la aprobó (o rechazó), vendió o cobró en ruta, y el cliente;
--        - sus boletos con el tipo de pasajero (nombre y descuento) y la
--          tarifa normal del viaje (viajes.precio).
--      Los filtros son opcionales (null = todos). Las 200 más recientes,
--      con el total de registros y lo aprobado por canal de TODO el filtro.
--   2. resumen_panel_oficinista(): desde su definición ACTUAL
--      (20261211100000_resumen_panel_oficinista.sql) y agrega app_boletos /
--      app_total: boletos de compras de la aplicación APROBADAS HOY
--      (validado_en en hora de Ecuador), para «Ventas en la aplicación».
--
-- Revisado, sin cambios: resumen_panel_gerente() ya cuenta la venta el día
-- en que se aprobó (coalesce(validado_en, creado_en)) y de todos los canales;
-- reporte_cooperativa() cuenta todos los boletos emitidos o abordados de
-- compras aprobadas (agrupa por origen); despacho_del_dia(),
-- manifiesto_del_viaje() y mapa_del_viaje() cuentan todos los boletos no
-- anulados, de cualquier canal (asientos ocupados y pasajeros por abordar).
--
-- Solo lectura: no cambia datos. Se aplica a mano en el SQL Editor. Se
-- puede ejecutar dos veces. Todo en una sola transacción.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Comprobaciones previas
-- ---------------------------------------------------------------------
do $$
begin
    if to_regprocedure('public.es_de_mi_cooperativa(uuid)') is null
       or to_regprocedure('public.fecha_hoy_ecuador()') is null
       or to_regprocedure('public.rol_actual()') is null then
        raise exception 'Faltan funciones de cambios anteriores (es_de_mi_cooperativa, fecha_hoy_ecuador o rol_actual).';
    end if;

    if not exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'compras' and column_name = 'origen'
    ) then
        raise exception 'Primero aplica 20261123090000_operacion_oficina.sql (compras.origen y compras.vendedor_id).';
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Historial de ventas de la cooperativa
-- ---------------------------------------------------------------------
create or replace function public.historial_ventas(
    p_cooperativa_id uuid,
    p_canal text default null,
    p_estado text default null,
    p_desde date default null,
    p_hasta date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    v_limite constant integer := 200;
    v_canal text := nullif(trim(coalesce(p_canal, '')), '');
    v_estado text := nullif(trim(coalesce(p_estado, '')), '');
begin
    if auth.uid() is null then
        raise exception 'Inicia sesión.' using errcode = '42501';
    end if;

    if coalesce(public.rol_actual(), '') not in ('oficinista', 'cooperativa')
       or not public.es_de_mi_cooperativa(p_cooperativa_id) then
        raise exception 'Solo el personal de la cooperativa ve su historial de ventas.' using errcode = '42501';
    end if;

    if v_canal is not null and v_canal not in ('APP', 'OFICINA', 'EN_RUTA') then
        raise exception 'Elige un canal de la lista.' using errcode = '22023';
    end if;

    if v_estado is not null and v_estado not in ('aprobada', 'pendiente_validacion', 'pendiente_comprobante', 'rechazada', 'vencida') then
        raise exception 'Elige un estado de la lista.' using errcode = '22023';
    end if;

    if p_desde is not null and p_hasta is not null and p_desde > p_hasta then
        raise exception '«Hasta» no puede ser anterior a «Desde».' using errcode = '22023';
    end if;

    return (
        with base as (
            select co.*,
                   coalesce(co.validado_en, co.creado_en) as momento
            from public.compras as co
            where co.cooperativa_id = p_cooperativa_id
              and (v_canal is null or co.origen = v_canal)
              and (v_estado is null or co.estado = v_estado)
              and (p_desde is null or (coalesce(co.validado_en, co.creado_en) at time zone 'America/Guayaquil')::date >= p_desde)
              and (p_hasta is null or (coalesce(co.validado_en, co.creado_en) at time zone 'America/Guayaquil')::date <= p_hasta)
        ),
        pagina as (
            select * from base order by momento desc, id limit v_limite
        )
        select jsonb_build_object(
            'limite', v_limite,
            'total_registros', (select count(*) from base),
            'total_aprobado', coalesce((select sum(total) from base where estado = 'aprobada'), 0),
            'por_canal', coalesce((
                select jsonb_object_agg(x.origen, jsonb_build_object('ventas', x.ventas, 'total', x.total))
                from (
                    select origen, count(*) filter (where estado = 'aprobada') as ventas,
                           coalesce(sum(total) filter (where estado = 'aprobada'), 0) as total
                    from base group by origen
                ) as x
            ), '{}'::jsonb),
            'ventas', coalesce((
                select jsonb_agg(jsonb_build_object(
                    'id', p.id,
                    'origen', p.origen,
                    'metodo_pago', p.metodo_pago,
                    'estado', p.estado,
                    'total', p.total,
                    'creado_en', p.creado_en,
                    'validado_en', p.validado_en,
                    'momento', p.momento,
                    'motivo_rechazo', p.motivo_rechazo,
                    'viaje', jsonb_build_object(
                        'fecha', v.fecha, 'hora', f.hora, 'origen', f.origen, 'destino', f.destino,
                        'precio', v.precio,
                        'bus', jsonb_build_object('numero_interno', b.numero_interno, 'placa', b.placa)
                    ),
                    -- Quién: en la aplicación, quien aprobó o rechazó el pago;
                    -- en ventanilla y en ruta, quien vendió o cobró.
                    'responsable', case
                        when p.origen = 'APP' and p.estado in ('aprobada', 'rechazada') then jsonb_build_object(
                            'accion', case when p.estado = 'aprobada' then 'Aprobó' else 'Rechazó' end,
                            'nombre', nullif(trim(coalesce(va.nombres, '') || ' ' || coalesce(va.apellidos, '')), ''))
                        when p.origen = 'OFICINA' then jsonb_build_object(
                            'accion', 'Vendió',
                            'nombre', nullif(trim(coalesce(ve.nombres, '') || ' ' || coalesce(ve.apellidos, '')), ''))
                        when p.origen = 'EN_RUTA' then jsonb_build_object(
                            'accion', 'Cobró en ruta',
                            'nombre', nullif(trim(coalesce(ve.nombres, '') || ' ' || coalesce(ve.apellidos, '')), ''))
                        else null
                    end,
                    'cliente', nullif(trim(coalesce(cl.nombres, '') || ' ' || coalesce(cl.apellidos, '')), ''),
                    'boletos', coalesce((
                        select jsonb_agg(jsonb_build_object(
                            'numero_asiento', bo.numero_asiento,
                            'pasajero_nombres', bo.pasajero_nombres,
                            'pasajero_apellidos', bo.pasajero_apellidos,
                            'pasajero_cedula', bo.pasajero_cedula,
                            'tipo_pasajero', bo.tipo_pasajero,
                            'tipo_nombre', tp.nombre,
                            'descuento', tp.descuento,
                            'precio', bo.precio,
                            'precio_normal', v.precio,
                            'estado', bo.estado,
                            'codigo', bo.codigo
                        ) order by bo.numero_asiento)
                        from public.boletos as bo
                        left join public.tipos_pasajero as tp on tp.codigo = bo.tipo_pasajero
                        where bo.compra_id = p.id
                    ), '[]'::jsonb)
                ) order by p.momento desc, p.id)
                from pagina as p
                join public.viajes as v on v.id = p.viaje_id
                join public.frecuencias as f on f.id = v.frecuencia_id
                join public.buses as b on b.id = v.bus_id
                left join public.perfiles as va on va.id = p.validado_por
                left join public.perfiles as ve on ve.id = p.vendedor_id
                left join public.perfiles as cl on cl.id = p.comprador_id
            ), '[]'::jsonb)
        )
    );
end;
$$;

-- ---------------------------------------------------------------------
-- 2. resumen_panel_oficinista(): + ventas en la aplicación aprobadas hoy
-- ---------------------------------------------------------------------
create or replace function public.resumen_panel_oficinista(p_cooperativa_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    v_hoy date := public.fecha_hoy_ecuador();
    v_usuario uuid := auth.uid();
    v_ventanilla record;
    v_en_ruta record;
    v_app record;
begin
    if v_usuario is null then
        raise exception 'Inicia sesión.' using errcode = '42501';
    end if;

    if public.rol_actual() is distinct from 'oficinista' or not public.es_de_mi_cooperativa(p_cooperativa_id) then
        raise exception 'Solo el oficinista de la cooperativa ve este resumen.' using errcode = '42501';
    end if;

    -- Ventas de hoy en ventanilla (toda la cooperativa y las propias).
    select count(bo.*)::int as boletos,
           coalesce(sum(bo.precio), 0) as total,
           count(bo.*) filter (where co.vendedor_id = v_usuario)::int as mis_boletos,
           coalesce(sum(bo.precio) filter (where co.vendedor_id = v_usuario), 0) as mis_total
    into v_ventanilla
    from public.compras as co
    join public.boletos as bo on bo.compra_id = co.id
    where co.cooperativa_id = p_cooperativa_id
      and co.origen = 'OFICINA'
      and co.estado = 'aprobada'
      and bo.estado in ('emitido', 'abordado')
      and (co.creado_en at time zone 'America/Guayaquil')::date = v_hoy;

    -- Cobrado hoy en ruta por los usuarios bus.
    select count(bo.*)::int as boletos,
           coalesce(sum(bo.precio), 0) as total
    into v_en_ruta
    from public.compras as co
    join public.boletos as bo on bo.compra_id = co.id
    where co.cooperativa_id = p_cooperativa_id
      and co.origen = 'EN_RUTA'
      and co.estado = 'aprobada'
      and bo.estado in ('emitido', 'abordado')
      and (co.creado_en at time zone 'America/Guayaquil')::date = v_hoy;

    -- Cambio 12: compras de la aplicación aprobadas hoy (por cualquier oficinista).
    select count(bo.*)::int as boletos,
           coalesce(sum(bo.precio), 0) as total,
           count(bo.*) filter (where co.validado_por = v_usuario)::int as mis_boletos
    into v_app
    from public.compras as co
    join public.boletos as bo on bo.compra_id = co.id
    where co.cooperativa_id = p_cooperativa_id
      and co.origen = 'APP'
      and co.estado = 'aprobada'
      and bo.estado in ('emitido', 'abordado')
      and (coalesce(co.validado_en, co.creado_en) at time zone 'America/Guayaquil')::date = v_hoy;

    return jsonb_build_object(
        'fecha', v_hoy,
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
            'ventanilla_boletos', v_ventanilla.boletos,
            'ventanilla_total', v_ventanilla.total,
            'mis_boletos', v_ventanilla.mis_boletos,
            'mis_total', v_ventanilla.mis_total,
            'app_boletos', v_app.boletos,
            'app_total', v_app.total,
            'app_mis_boletos', v_app.mis_boletos,
            'comprobantes_por_aprobar', (
                select count(*)
                from public.compras as co
                where co.cooperativa_id = p_cooperativa_id
                  and co.estado = 'pendiente_validacion'
                  and co.comprador_id is distinct from v_usuario
            ),
            'en_ruta_boletos', v_en_ruta.boletos,
            'en_ruta_total', v_en_ruta.total
        )
    );
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Permisos
-- ---------------------------------------------------------------------
revoke all on function public.historial_ventas(uuid, text, text, date, date) from public, anon, authenticated;
grant execute on function public.historial_ventas(uuid, text, text, date, date) to authenticated;

revoke all on function public.resumen_panel_oficinista(uuid) from public, anon, authenticated;
grant execute on function public.resumen_panel_oficinista(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
