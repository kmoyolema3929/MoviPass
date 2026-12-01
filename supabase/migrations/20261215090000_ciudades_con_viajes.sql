-- =====================================================================
-- Cambio 12: ciudades del buscador
--
-- El buscador (portada y «Buscar viajes» del cliente) ahora tiene una sola
-- lista de Origen y otra de Destino, agrupadas por provincia, con solo las
-- ciudades que tienen viajes a la venta: como origen en la lista de Origen y
-- como destino en la de Destino.
--
--   ciudades_con_viajes(): por cada cantón con viajes a la venta (los mismos
--   de proximos_viajes(): de hoy a 14 días, cooperativa activa y
--   viaje_a_la_venta()), devuelve SOLO:
--     canton_id, provincia_id, como_origen, como_destino.
--   Los nombres los pone la pantalla con los catálogos de cantones y
--   provincias (que ya se leen sin sesión). No devuelve viajes, frecuencias,
--   buses ni cooperativas, y no abre la lectura de ninguna tabla.
--
-- Sin esta función, el buscador muestra todas las ciudades (como antes).
-- No cambia datos. Se aplica a mano en el SQL Editor. Se puede ejecutar dos
-- veces. Todo en una sola transacción.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Comprobaciones previas
-- ---------------------------------------------------------------------
do $$
begin
    if to_regprocedure('public.viaje_a_la_venta(uuid)') is null
       or to_regprocedure('public.fecha_hoy_ecuador()') is null then
        raise exception 'Faltan funciones de cambios anteriores (viaje_a_la_venta o fecha_hoy_ecuador).';
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. ciudades_con_viajes()
-- ---------------------------------------------------------------------
create or replace function public.ciudades_con_viajes()
returns table (canton_id smallint, provincia_id smallint, como_origen boolean, como_destino boolean)
language sql
stable
security definer
set search_path = ''
as $$
    with hoy as (
        select public.fecha_hoy_ecuador() as d
    ),
    -- Los mismos viajes que ve proximos_viajes(): de hoy a 14 días y a la venta.
    a_la_venta as (
        select f.origen_canton_id, f.destino_canton_id
        from hoy
        join public.viajes as v on v.fecha between hoy.d and hoy.d + 14
        join public.frecuencias as f on f.id = v.frecuencia_id
        join public.buses as b on b.id = v.bus_id
        join public.cooperativas as c on c.id = b.cooperativa_id
        where c.estado = 'activa'
          and public.viaje_a_la_venta(v.id)
    ),
    lugares as (
        select x.origen_canton_id as canton, true as origen, false as destino from a_la_venta as x
        union all
        select x.destino_canton_id, false, true from a_la_venta as x
    )
    select ca.id::smallint, ca.provincia_id::smallint, bool_or(l.origen), bool_or(l.destino)
    from lugares as l
    join public.cantones as ca on ca.id = l.canton
    where ca.activo
    group by ca.id, ca.provincia_id;
$$;

comment on function public.ciudades_con_viajes() is
    'Cambio 12: cantones con viajes a la venta (de hoy a 14 días), como origen o destino, para las listas del buscador. Solo ids de cantón y provincia.';

-- ---------------------------------------------------------------------
-- 2. Permisos: sin sesión (portada) y con sesión
-- ---------------------------------------------------------------------
revoke all on function public.ciudades_con_viajes() from public, anon, authenticated;
grant execute on function public.ciudades_con_viajes() to anon, authenticated;

notify pgrst, 'reload schema';

commit;
