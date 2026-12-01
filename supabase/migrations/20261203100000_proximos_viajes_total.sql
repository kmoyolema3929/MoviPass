-- =====================================================================
-- Cambio 12: paginación con números en «Viajes disponibles» y marca del bus
--
--   1. proximos_viajes() devuelve una columna más, total_viajes: cuántos
--      viajes cumplen los filtros (fechas y cooperativa) en total, calculada
--      con count(*) over () ANTES de limit/offset. Con ella la portada sabe
--      cuántas páginas hay («Mostrando 11–20 de 87 viajes»). Todo lo demás
--      es igual a 20261202100000_proximos_viajes.sql: mismos filtros, mismo
--      orden, mismos campos seguros y como máximo 50 filas por llamada.
--      Como cambia lo que devuelve (returns table), no basta con create or
--      replace: se borra y se crea de nuevo, con los mismos permisos.
--   2. detalle_viaje_publico() devuelve la marca de carrocería del bus en
--      'bus' -> 'marca': el nombre del catálogo marcas_carroceria o, si
--      eligieron «Otro», el texto de buses.marca_carroceria_otra. Es la
--      definición de 20261130090200_personal_que_compra.sql (con la
--      distribución de la plantilla y _boleto_ocupa_asiento) y solo cambia
--      eso; misma firma, mismo tipo de retorno (jsonb) y mismos permisos.
--
-- Se aplica a mano en el SQL Editor. Se puede ejecutar dos veces.
-- Todo en una sola transacción.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. proximos_viajes() con total_viajes
-- ---------------------------------------------------------------------
drop function if exists public.proximos_viajes(date, date, uuid, integer, integer);

create function public.proximos_viajes(
    p_desde date,
    p_hasta date,
    p_cooperativa_id uuid default null,
    p_limite integer default 12,
    p_desplazamiento integer default 0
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
    tiene_foto boolean,
    total_viajes integer
)
language sql
stable
security definer
set search_path = ''
as $$
    with rango as (
        select greatest(coalesce(p_desde, public.fecha_hoy_ecuador()), public.fecha_hoy_ecuador()) as desde,
               least(coalesce(p_hasta, public.fecha_hoy_ecuador() + 14), public.fecha_hoy_ecuador() + 14) as hasta
    ),
    datos as (
        select v.id, v.fecha, f.hora, f.origen, f.destino, f.tipo, v.precio,
               c.id as cooperativa_id, c.nombre as cooperativa, c.logo_url, c.color_primario, c.color_secundario,
               g.id as grupo_id, g.nombre as grupo, b.tipo_bus, b.foto_ruta,
               (select count(*) from public.asientos as a
                 where a.bus_id = b.id and coalesce(a.tipo, '') <> 'bloqueado')::int as total,
               (select count(*) from public.boletos as bo
                 join public.compras as co on co.id = bo.compra_id
                 where bo.viaje_id = v.id
                   and public._boleto_ocupa_asiento(bo.estado, co.estado, co.vence_en))::int as ocupados
        from rango as r
        join public.viajes as v on v.fecha between r.desde and r.hasta
        join public.frecuencias as f on f.id = v.frecuencia_id
        join public.buses as b on b.id = v.bus_id
        join public.cooperativas as c on c.id = b.cooperativa_id
        left join public.grupos_bus as g on g.id = f.grupo_id
        where c.estado = 'activa'
          and (p_cooperativa_id is null or c.id = p_cooperativa_id)
          and public.viaje_a_la_venta(v.id)
    )
    -- count(*) over () se calcula sobre todas las filas que pasan el where,
    -- antes de limit/offset: es el total de viajes, no el de la página.
    select d.id, d.fecha, d.hora, d.origen::text, d.destino::text, d.tipo::text, d.precio,
           d.cooperativa_id, d.cooperativa::text, d.logo_url, d.color_primario::text, d.color_secundario::text,
           d.grupo_id, d.grupo::text, d.tipo_bus::text,
           d.total, greatest(d.total - d.ocupados, 0), d.foto_ruta is not null,
           (count(*) over ())::int
    from datos as d
    where d.total - d.ocupados > 0
    order by d.fecha, d.hora, d.cooperativa, d.id
    limit least(greatest(coalesce(p_limite, 12), 1), 50)
    offset greatest(coalesce(p_desplazamiento, 0), 0);
$$;

-- ---------------------------------------------------------------------
-- 2. detalle_viaje_publico() con la marca de carrocería del bus
-- ---------------------------------------------------------------------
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
            'grupo', g.nombre,
            -- Cambio 12: marca de carrocería (catálogo, o el texto si es «Otro»).
            'marca', case
                when lower(m.nombre) = 'otro' then nullif(btrim(b.marca_carroceria_otra), '')
                else m.nombre
            end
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
    left join public.marcas_carroceria as m on m.id = b.marca_carroceria_id
    where v.id = p_viaje_id;
$$;

-- ---------------------------------------------------------------------
-- Permisos (los mismos de antes)
-- ---------------------------------------------------------------------
revoke all on function public.proximos_viajes(date, date, uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.proximos_viajes(date, date, uuid, integer, integer) to anon, authenticated;

revoke all on function public.detalle_viaje_publico(uuid) from public, anon, authenticated;
grant execute on function public.detalle_viaje_publico(uuid) to anon, authenticated;

notify pgrst, 'reload schema';

commit;
