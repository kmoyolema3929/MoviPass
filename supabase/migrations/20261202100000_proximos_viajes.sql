-- =====================================================================
-- Cambio 12: «Próximos viajes» en la portada, sin buscar
--
-- proximos_viajes() devuelve los viajes a la venta desde ahora (hoy, los que
-- aún no salen, y los días siguientes), ordenados por fecha y hora, por
-- páginas. Funciona sin sesión (anon), igual que buscar_viajes():
--   - Solo viajes que cumplen viaje_a_la_venta() y de cooperativas activas.
--   - Fechas entre hoy (fecha_hoy_ecuador()) y hoy + 14 días como máximo:
--     p_desde y p_hasta se recortan a ese rango (null = sin límite propio).
--   - Los mismos campos seguros que buscar_viajes(): nada de pasajeros,
--     compras, dueño o socio del bus, ni usuario bus. Los asientos libres
--     se cuentan igual, con _boleto_ocupa_asiento().
--   - No devuelve viajes sin asientos libres.
--   - p_limite entre 1 y 50 (no se puede pedir todo de golpe);
--     p_desplazamiento desde 0. El orden incluye el id para que las páginas
--     no se mezclen.
--
-- Además, buscar_viajes() pasa a mostrar solo viajes de cooperativas
-- activas, igual que proximos_viajes().
--
-- Se aplica a mano en el SQL Editor. Se puede ejecutar dos veces.
-- Todo en una sola transacción.
-- =====================================================================

begin;

create or replace function public.proximos_viajes(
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
    tiene_foto boolean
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
    select d.id, d.fecha, d.hora, d.origen::text, d.destino::text, d.tipo::text, d.precio,
           d.cooperativa_id, d.cooperativa::text, d.logo_url, d.color_primario::text, d.color_secundario::text,
           d.grupo_id, d.grupo::text, d.tipo_bus::text,
           d.total, greatest(d.total - d.ocupados, 0), d.foto_ruta is not null
    from datos as d
    where d.total - d.ocupados > 0
    order by d.fecha, d.hora, d.cooperativa, d.id
    limit least(greatest(coalesce(p_limite, 12), 1), 50)
    offset greatest(coalesce(p_desplazamiento, 0), 0);
$$;

-- ---------------------------------------------------------------------
-- buscar_viajes(): solo cooperativas activas, igual que proximos_viajes()
-- (antes el buscador mostraba viajes de una cooperativa suspendida). Es la
-- misma función de 20261130090200_personal_que_compra.sql con una condición
-- más (c.estado = 'activa'); misma firma y mismas columnas.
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
          and c.estado = 'activa'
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

-- ---------------------------------------------------------------------
-- Permisos
-- ---------------------------------------------------------------------
revoke all on function public.proximos_viajes(date, date, uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.proximos_viajes(date, date, uuid, integer, integer) to anon, authenticated;

revoke all on function public.buscar_viajes(smallint, smallint, date, integer, uuid) from public, anon, authenticated;
grant execute on function public.buscar_viajes(smallint, smallint, date, integer, uuid) to anon, authenticated;

notify pgrst, 'reload schema';

commit;
