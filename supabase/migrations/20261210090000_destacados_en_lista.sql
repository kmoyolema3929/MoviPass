-- =====================================================================
-- Cambio 12: los viajes destacados salen DENTRO de la lista
--
-- Antes la portada tenía una sección aparte, «Viajes destacados», con
-- destacadas_inicio(). Ahora los destacados salen en «Viajes disponibles»
-- (proximos_viajes) y en los resultados del buscador (buscar_viajes) con la
-- misma tarjeta y la etiqueta «⭐ Destacado», al inicio de cada página.
--
-- Reglas (las mismas en la pantalla: filtrosBusqueda.ordenarConDestacados):
--   - Frecuencia destacada: destacada y activa, cooperativa activa y
--     vigencia sin vencer (destacadas_hasta vacía o >= hoy, fecha de
--     Ecuador). El cupo lo sigue controlando marcar_frecuencia_destacada().
--   - Cada frecuencia destacada sale UNA sola vez como destacada, con su
--     PRÓXIMO viaje que cumple la búsqueda y los filtros (el primero por
--     fecha y hora). Sus otros viajes salen en la lista normal, sin etiqueta.
--   - Orden de los destacados: intercalado por cooperativa (primero una de
--     cada cooperativa, luego la segunda de cada una...) y rota cada día
--     (día 0 = 2026-01-01). Con dia = días desde el día 0 y C = cooperativas:
--       turno de la cooperativa  = (posición por id - dia) mod C
--       vuelta de la frecuencia  = (posición por id en su cooperativa
--                                   - floor(dia / C)) mod (sus frecuencias)
--     y se ordena por (vuelta, turno). Cada día la cooperativa que va
--     primera cambia; cada C días cambia la frecuencia que va primera de
--     cada cooperativa: así cada frecuencia tiene su día de ir primera.
--   - Hasta 3 destacados al inicio de CADA página (página de p_limite
--     viajes; si p_limite < 3, hasta p_limite). Con 8 destacados: 3 en la
--     página 1, 3 en la 2 y 2 en la 3. Si no hay páginas para todos, los que
--     no caben salen en la lista normal, sin etiqueta.
--   - Ningún viaje se repite ni se pierde entre páginas, y total_viajes
--     cuenta cada viaje una vez: la base arma el orden completo (posición de
--     cada viaje) y recién entonces aplica limit/offset.
--
-- proximos_viajes() devuelve cuatro columnas más:
--   frecuencia_id, destacada (la frecuencia es destacada), orden_destacado
--   (0, 1, 2... solo en los viajes que salen como destacados) y en_bloque
--   (sale como destacado, con la etiqueta, al inicio de su página).
-- buscar_viajes() devuelve frecuencia_id y destacada: trae todos los viajes
--   de esa ruta y fecha y la pantalla, que pagina, arma los destacados
--   después de sus filtros de cooperativa y grupo.
--
-- destacadas_inicio() queda sin uso (la portada ya no tiene la sección): se
-- borra. Nadie más la usa (ni funciones ni vistas).
--
-- Definiciones ACTUALES de las que parte:
--   proximos_viajes(): 20261203100000_proximos_viajes_total.sql
--   buscar_viajes():   20261202100000_proximos_viajes.sql
-- Mismos filtros, mismos campos seguros y mismos permisos. Como cambia lo
-- que devuelven (returns table), se borran y se crean de nuevo.
--
-- Se aplica a mano en el SQL Editor. Se puede ejecutar dos veces (también
-- si ya se aplicó la versión anterior de este archivo). Todo en una sola
-- transacción.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. proximos_viajes(): destacados al inicio de cada página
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
    viaje_id uuid, fecha date, hora time, origen text, destino text, tipo text, precio numeric,
    cooperativa_id uuid, cooperativa text, logo_url text, color_primario text, color_secundario text,
    grupo_id uuid, grupo text, tipo_bus text, asientos_total integer, asientos_libres integer,
    tiene_foto boolean, total_viajes integer,
    frecuencia_id bigint,
    destacada boolean,
    orden_destacado integer,
    en_bloque boolean
)
language sql
stable
security definer
set search_path = ''
as $$
    with hoy as (
        select public.fecha_hoy_ecuador() as d
    ),
    rango as (
        select greatest(coalesce(p_desde, hoy.d), hoy.d) as desde,
               least(coalesce(p_hasta, hoy.d + 14), hoy.d + 14) as hasta
        from hoy
    ),
    datos as (
        select v.id, v.fecha, f.hora, f.origen, f.destino, f.tipo, v.precio,
               c.id as cooperativa_id, c.nombre as cooperativa, c.logo_url, c.color_primario, c.color_secundario,
               g.id as grupo_id, g.nombre as grupo, b.tipo_bus, b.foto_ruta,
               f.id as frecuencia_id,
               (f.destacada
                and f.activa
                and (c.destacadas_hasta is null or c.destacadas_hasta >= hoy.d)) as destacada,
               (select count(*) from public.asientos as a
                 where a.bus_id = b.id and coalesce(a.tipo, '') <> 'bloqueado')::int as total,
               (select count(*) from public.boletos as bo
                 join public.compras as co on co.id = bo.compra_id
                 where bo.viaje_id = v.id
                   and public._boleto_ocupa_asiento(bo.estado, co.estado, co.vence_en))::int as ocupados
        from rango as r
        cross join hoy
        join public.viajes as v on v.fecha between r.desde and r.hasta
        join public.frecuencias as f on f.id = v.frecuencia_id
        join public.buses as b on b.id = v.bus_id
        join public.cooperativas as c on c.id = b.cooperativa_id
        left join public.grupos_bus as g on g.id = f.grupo_id
        where c.estado = 'activa'
          and (p_cooperativa_id is null or c.id = p_cooperativa_id)
          and public.viaje_a_la_venta(v.id)
    ),
    disponibles as (
        select d.* from datos as d
        where d.total - d.ocupados > 0
    ),
    -- El próximo viaje (primero por fecha y hora) de cada frecuencia destacada.
    primeros as (
        select distinct on (x.frecuencia_id) x.id, x.frecuencia_id, x.cooperativa_id
        from disponibles as x
        where x.destacada
        order by x.frecuencia_id, x.fecha, x.hora, x.id
    ),
    -- Posición de su cooperativa (por id) y de la frecuencia dentro de su cooperativa (por id).
    posiciones as (
        select p.id,
               dense_rank() over (order by p.cooperativa_id) - 1 as cpos,
               row_number() over (partition by p.cooperativa_id order by p.frecuencia_id) - 1 as fpos,
               count(*) over (partition by p.cooperativa_id) as nf
        from primeros as p
    ),
    turnos as (
        select po.id,
               ((((po.fpos - floor(dd.dia::numeric / nc.n)::bigint) % po.nf) + po.nf) % po.nf) as vuelta,
               ((((po.cpos - dd.dia) % nc.n) + nc.n) % nc.n) as turno
        from posiciones as po
        cross join (select max(x.cpos) + 1 as n from posiciones as x) as nc
        cross join (select h.d - date '2026-01-01' as dia from hoy as h) as dd
    ),
    -- Intercalado por cooperativa y rotado por día: 0, 1, 2...
    destacados as (
        select t.id, (row_number() over (order by t.vuelta, t.turno) - 1)::int as orden
        from turnos as t
    ),
    -- l: viajes por página; k: destacados por página; t: viajes; b: destacados que caben
    -- (k por página en las páginas que hay; en la última, no más que sus viajes).
    medidas as (
        select m.l, m.k, m.t,
               case when m.t = 0 then 0
                    else least(m.nd, ((m.t + m.l - 1) / m.l - 1) * m.k
                                     + least(m.k, m.t - ((m.t + m.l - 1) / m.l - 1) * m.l))
               end as b
        from (
            select least(greatest(coalesce(p_limite, 12), 1), 50) as l,
                   least(3, least(greatest(coalesce(p_limite, 12), 1), 50)) as k,
                   (select count(*) from disponibles)::int as t,
                   (select count(*) from destacados)::int as nd
        ) as m
    ),
    marcados as (
        select x.*, de.orden, coalesce(de.orden < me.b, false) as en_bloque
        from disponibles as x
        cross join medidas as me
        left join destacados as de on de.id = x.id
    ),
    -- Todos los demás, por fecha y hora (también los otros viajes de las destacadas).
    normales as (
        select m.id, (row_number() over (order by m.fecha, m.hora, m.cooperativa, m.id) - 1)::int as j
        from marcados as m
        where not m.en_bloque
    ),
    -- Posición de cada viaje en la lista completa: el destacado i va en la
    -- página i / k, lugar i mod k; los normales llenan el resto en orden.
    ordenados as (
        select m.*,
               case
                   when m.en_bloque
                       then (m.orden / me.k) * me.l + m.orden % me.k
                   when me.l > me.k and n.j < (me.b / me.k) * (me.l - me.k)
                       then (n.j / (me.l - me.k)) * me.l + me.k + n.j % (me.l - me.k)
                   else (me.b / me.k) * me.l + me.b % me.k + (n.j - (me.b / me.k) * (me.l - me.k))
               end as posicion
        from marcados as m
        cross join medidas as me
        left join normales as n on n.id = m.id
    )
    select o.id, o.fecha, o.hora, o.origen::text, o.destino::text, o.tipo::text, o.precio,
           o.cooperativa_id, o.cooperativa::text, o.logo_url, o.color_primario::text, o.color_secundario::text,
           o.grupo_id, o.grupo::text, o.tipo_bus::text,
           o.total, greatest(o.total - o.ocupados, 0), o.foto_ruta is not null,
           (count(*) over ())::int,
           o.frecuencia_id,
           coalesce(o.destacada, false),
           case when o.en_bloque then o.orden end,
           o.en_bloque
    from ordenados as o
    order by o.posicion
    limit least(greatest(coalesce(p_limite, 12), 1), 50)
    offset greatest(coalesce(p_desplazamiento, 0), 0);
$$;

-- ---------------------------------------------------------------------
-- 2. buscar_viajes(): frecuencia_id y destacada (la pantalla arma las páginas)
-- ---------------------------------------------------------------------
drop function if exists public.buscar_viajes(smallint, smallint, date, integer, uuid);

create function public.buscar_viajes(
    p_origen_canton_id smallint,
    p_destino_canton_id smallint,
    p_fecha date,
    p_asientos integer default 1,
    p_cooperativa_id uuid default null
)
returns table (
    viaje_id uuid, fecha date, hora time, origen text, destino text, tipo text, precio numeric,
    cooperativa_id uuid, cooperativa text, logo_url text, color_primario text, color_secundario text,
    grupo_id uuid, grupo text, tipo_bus text, asientos_total integer, asientos_libres integer,
    tiene_foto boolean,
    frecuencia_id bigint,
    destacada boolean
)
language sql
stable
security definer
set search_path = ''
as $$
    with hoy as (
        select public.fecha_hoy_ecuador() as d
    ),
    datos as (
        select v.id, v.fecha, f.hora, f.origen, f.destino, f.tipo, v.precio,
               c.id as cooperativa_id, c.nombre as cooperativa, c.logo_url, c.color_primario, c.color_secundario,
               g.id as grupo_id, g.nombre as grupo, b.tipo_bus, b.foto_ruta,
               f.id as frecuencia_id,
               (f.destacada
                and f.activa
                and (c.destacadas_hasta is null or c.destacadas_hasta >= hoy.d)) as destacada,
               (select count(*) from public.asientos as a
                 where a.bus_id = b.id and coalesce(a.tipo, '') <> 'bloqueado')::int as total,
               (select count(*) from public.boletos as bo
                 join public.compras as co on co.id = bo.compra_id
                 where bo.viaje_id = v.id
                   and public._boleto_ocupa_asiento(bo.estado, co.estado, co.vence_en))::int as ocupados
        from public.viajes as v
        cross join hoy
        join public.frecuencias as f on f.id = v.frecuencia_id
        join public.buses as b on b.id = v.bus_id
        join public.cooperativas as c on c.id = b.cooperativa_id
        left join public.grupos_bus as g on g.id = f.grupo_id
        where f.origen_canton_id = p_origen_canton_id
          and f.destino_canton_id = p_destino_canton_id
          and v.fecha = p_fecha
          and p_fecha >= hoy.d
          and c.estado = 'activa'
          and (p_cooperativa_id is null or c.id = p_cooperativa_id)
          and public.viaje_a_la_venta(v.id)
    )
    select d.id, d.fecha, d.hora, d.origen::text, d.destino::text, d.tipo::text, d.precio,
           d.cooperativa_id, d.cooperativa::text, d.logo_url, d.color_primario::text, d.color_secundario::text,
           d.grupo_id, d.grupo::text, d.tipo_bus::text,
           d.total, greatest(d.total - d.ocupados, 0), d.foto_ruta is not null,
           d.frecuencia_id,
           coalesce(d.destacada, false)
    from datos as d
    where greatest(d.total - d.ocupados, 0) >= greatest(coalesce(p_asientos, 1), 1)
    order by d.hora, d.cooperativa;
$$;

-- ---------------------------------------------------------------------
-- 3. destacadas_inicio(): sin uso
-- ---------------------------------------------------------------------
drop function if exists public.destacadas_inicio();

-- ---------------------------------------------------------------------
-- 4. Permisos (los mismos de antes): funcionan sin sesión
-- ---------------------------------------------------------------------
revoke all on function public.proximos_viajes(date, date, uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.proximos_viajes(date, date, uuid, integer, integer) to anon, authenticated;

revoke all on function public.buscar_viajes(smallint, smallint, date, integer, uuid) from public, anon, authenticated;
grant execute on function public.buscar_viajes(smallint, smallint, date, integer, uuid) to anon, authenticated;

notify pgrst, 'reload schema';

commit;
