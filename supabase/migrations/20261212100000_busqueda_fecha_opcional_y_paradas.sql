-- =====================================================================
-- Cambio 12: buscador con fecha opcional y «Tipo de viaje»
--
--   1. buscar_viajes(): la fecha es opcional. Sin fecha devuelve los viajes
--      a la venta desde hoy (los mismos 14 días de proximos_viajes), por
--      fecha y hora; con fecha, solo ese día (igual que antes). Devuelve
--      además «paradas»: cuántas paradas intermedias tiene la frecuencia
--      (0 = directo). La pantalla filtra por tipo (como por cooperativa y
--      grupo), porque buscar_viajes() trae todos los viajes de la ruta y
--      ella pagina.
--   2. proximos_viajes(): recibe p_tipo ('directo' = sin paradas
--      intermedias, 'paradas' = con al menos una; vacío u otro valor =
--      todos) y devuelve «paradas». El filtro se aplica ANTES de armar los
--      destacados y las páginas: total_viajes, los destacados y las páginas
--      cuentan solo los viajes de ese tipo.
--
-- «Directo» sale de las paradas de la frecuencia (tabla paradas), no de la
-- columna frecuencias.tipo ('directa'/'compartida'), que el gerente puede
-- dejar distinta de sus paradas.
--
-- Definiciones ACTUALES de las que parte (20261210090000_destacados_en_lista.sql).
-- Mismos campos seguros y mismos permisos (anon y authenticated). Como
-- cambia lo que devuelven, se borran y se crean de nuevo.
--
-- Las paradas que ve el cliente en «Ver más» ya llegan, en orden y con su
-- hora estimada, en detalle_viaje_publico() (20261203100000): no cambia.
--
-- Se aplica a mano en el SQL Editor. Se puede ejecutar dos veces. Todo en
-- una sola transacción.
-- =====================================================================

begin;

do $$
begin
    if to_regclass('public.paradas') is null
       or to_regprocedure('public.viaje_a_la_venta(uuid)') is null
       or to_regprocedure('public._boleto_ocupa_asiento(text, text, timestamptz)') is null then
        raise exception 'Faltan la tabla paradas o funciones de cambios anteriores (viaje_a_la_venta, _boleto_ocupa_asiento).';
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. buscar_viajes(): fecha opcional y paradas
-- ---------------------------------------------------------------------
drop function if exists public.buscar_viajes(smallint, smallint, date, integer, uuid);

create function public.buscar_viajes(
    p_origen_canton_id smallint,
    p_destino_canton_id smallint,
    p_fecha date default null,
    p_asientos integer default 1,
    p_cooperativa_id uuid default null
)
returns table (
    viaje_id uuid, fecha date, hora time, origen text, destino text, tipo text, precio numeric,
    cooperativa_id uuid, cooperativa text, logo_url text, color_primario text, color_secundario text,
    grupo_id uuid, grupo text, tipo_bus text, asientos_total integer, asientos_libres integer,
    tiene_foto boolean,
    frecuencia_id bigint,
    destacada boolean,
    paradas integer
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
                   and public._boleto_ocupa_asiento(bo.estado, co.estado, co.vence_en))::int as ocupados,
               -- Cambio 12: paradas intermedias de la frecuencia (0 = directo).
               (select count(*) from public.paradas as pa where pa.frecuencia_id = f.id)::int as paradas
        from public.viajes as v
        cross join hoy
        join public.frecuencias as f on f.id = v.frecuencia_id
        join public.buses as b on b.id = v.bus_id
        join public.cooperativas as c on c.id = b.cooperativa_id
        left join public.grupos_bus as g on g.id = f.grupo_id
        where f.origen_canton_id = p_origen_canton_id
          and f.destino_canton_id = p_destino_canton_id
          -- Cambio 12: la fecha es opcional. Sin fecha, los próximos viajes desde
          -- hoy (los mismos 14 días de proximos_viajes); con fecha, solo ese día.
          and (case when p_fecha is null then v.fecha between hoy.d and hoy.d + 14
                    else v.fecha = p_fecha and p_fecha >= hoy.d end)
          and c.estado = 'activa'
          and (p_cooperativa_id is null or c.id = p_cooperativa_id)
          and public.viaje_a_la_venta(v.id)
    )
    select d.id, d.fecha, d.hora, d.origen::text, d.destino::text, d.tipo::text, d.precio,
           d.cooperativa_id, d.cooperativa::text, d.logo_url, d.color_primario::text, d.color_secundario::text,
           d.grupo_id, d.grupo::text, d.tipo_bus::text,
           d.total, greatest(d.total - d.ocupados, 0), d.foto_ruta is not null,
           d.frecuencia_id,
           coalesce(d.destacada, false),
           d.paradas
    from datos as d
    where greatest(d.total - d.ocupados, 0) >= greatest(coalesce(p_asientos, 1), 1)
    order by d.fecha, d.hora, d.cooperativa;
$$;

-- ---------------------------------------------------------------------
-- 2. proximos_viajes(): «Tipo de viaje» y paradas
-- ---------------------------------------------------------------------
drop function if exists public.proximos_viajes(date, date, uuid, integer, integer);
drop function if exists public.proximos_viajes(date, date, uuid, integer, integer, text);

create function public.proximos_viajes(
    p_desde date,
    p_hasta date,
    p_cooperativa_id uuid default null,
    p_limite integer default 12,
    p_desplazamiento integer default 0,
    p_tipo text default null
)
returns table (
    viaje_id uuid, fecha date, hora time, origen text, destino text, tipo text, precio numeric,
    cooperativa_id uuid, cooperativa text, logo_url text, color_primario text, color_secundario text,
    grupo_id uuid, grupo text, tipo_bus text, asientos_total integer, asientos_libres integer,
    tiene_foto boolean, total_viajes integer,
    frecuencia_id bigint,
    destacada boolean,
    orden_destacado integer,
    en_bloque boolean,
    paradas integer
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
                   and public._boleto_ocupa_asiento(bo.estado, co.estado, co.vence_en))::int as ocupados,
               -- Cambio 12: paradas intermedias de la frecuencia (0 = directo).
               (select count(*) from public.paradas as pa where pa.frecuencia_id = f.id)::int as paradas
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
          -- Cambio 12: «Tipo de viaje» (directo = sin paradas). Otro valor = todos.
          and (coalesce(p_tipo, '') not in ('directo', 'paradas')
               or (p_tipo = 'directo' and d.paradas = 0)
               or (p_tipo = 'paradas' and d.paradas > 0))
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
           o.en_bloque,
           o.paradas
    from ordenados as o
    order by o.posicion
    limit least(greatest(coalesce(p_limite, 12), 1), 50)
    offset greatest(coalesce(p_desplazamiento, 0), 0);
$$;

-- ---------------------------------------------------------------------
-- 3. Permisos (los mismos de antes): funcionan sin sesión
-- ---------------------------------------------------------------------
revoke all on function public.buscar_viajes(smallint, smallint, date, integer, uuid) from public, anon, authenticated;
grant execute on function public.buscar_viajes(smallint, smallint, date, integer, uuid) to anon, authenticated;

revoke all on function public.proximos_viajes(date, date, uuid, integer, integer, text) from public, anon, authenticated;
grant execute on function public.proximos_viajes(date, date, uuid, integer, integer, text) to anon, authenticated;

notify pgrst, 'reload schema';

commit;
