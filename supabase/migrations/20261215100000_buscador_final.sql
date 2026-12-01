-- =====================================================================
-- Cambio 12: buscador final
--
-- Junta en una sola migración lo que falta del buscador:
--
--   0. Corrige «Origen + Destino + Cuándo: Todos» sin resultados.
--      Causa: 20261212100000_busqueda_fecha_opcional_y_paradas.sql NO se
--      aplicó en la base. buscar_viajes() seguía con la definición de
--      20261210090000_destacados_en_lista.sql («v.fecha = p_fecha»): sin
--      fecha no encontraba nada (por eso «Mañana» sí funcionaba).
--      proximos_viajes() tampoco recibía p_tipo. Esta migración incluye esas
--      dos funciones, rehechas desde su definición ACTUAL del repositorio
--      (20261212100000), así que ya no hace falta aplicar esa migración.
--      Sin fecha: desde hoy hasta 14 días, por fecha y hora (igual que la
--      lista general); los destacados y las páginas los arma la pantalla.
--   1. _en_horario(hora, horario) (interna): madrugada 00:00–05:59,
--      manana 06:00–11:59, tarde 12:00–17:59, noche 18:00–23:59; vacío u
--      otro valor = cualquiera.
--   2. buscar_viajes(): + p_horario (opcional).
--   3. proximos_viajes(): + p_horario (opcional), aplicado ANTES de armar
--      destacados, total y páginas (el contador y la paginación cuentan
--      solo los viajes de ese horario).
--   4. ciudades_con_viajes(): ahora devuelve los PARES (origen, destino)
--      de cantón con viajes a la venta (los mismos de proximos_viajes()),
--      para que Origen y Destino dependan una de la otra. Solo ids de
--      cantón: los nombres y la provincia salen de los catálogos. Las
--      paradas intermedias no se incluyen: buscar_viajes() busca por el
--      origen y el destino de la frecuencia (no por tramos entre paradas).
--
-- Mismos permisos: buscar_viajes, proximos_viajes y ciudades_con_viajes sin
-- sesión (anon) y con sesión; _en_horario solo para estas funciones.
-- No cambia datos. Se aplica a mano en el SQL Editor. Se puede ejecutar dos
-- veces. Todo en una sola transacción.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Comprobaciones previas
-- ---------------------------------------------------------------------
do $$
begin
    if to_regclass('public.paradas') is null
       or to_regprocedure('public.viaje_a_la_venta(uuid)') is null
       or to_regprocedure('public._boleto_ocupa_asiento(text, text, timestamptz)') is null
       or to_regprocedure('public.fecha_hoy_ecuador()') is null then
        raise exception 'Faltan la tabla paradas o funciones de cambios anteriores (viaje_a_la_venta, _boleto_ocupa_asiento, fecha_hoy_ecuador).';
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Horario de salida (interna)
-- ---------------------------------------------------------------------
create or replace function public._en_horario(p_hora time, p_horario text)
returns boolean
language sql
immutable
set search_path = ''
as $$
    select case coalesce(p_horario, '')
        when 'madrugada' then p_hora < time '06:00'
        when 'manana' then p_hora >= time '06:00' and p_hora < time '12:00'
        when 'tarde' then p_hora >= time '12:00' and p_hora < time '18:00'
        when 'noche' then p_hora >= time '18:00'
        else true
    end;
$$;

-- ---------------------------------------------------------------------
-- 2. buscar_viajes(): definición de 20261212100000 + p_horario
-- ---------------------------------------------------------------------
drop function if exists public.buscar_viajes(smallint, smallint, date, integer, uuid);
drop function if exists public.buscar_viajes(smallint, smallint, date, integer, uuid, text);

create function public.buscar_viajes(
    p_origen_canton_id smallint,
    p_destino_canton_id smallint,
    p_fecha date default null,
    p_asientos integer default 1,
    p_cooperativa_id uuid default null,
    -- Cambio 12 (buscador final): horario de salida (madrugada, manana, tarde, noche).
    p_horario text default null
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
          -- Cambio 12 (buscador final): «Horario de salida».
          and public._en_horario(f.hora, p_horario)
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
-- 3. proximos_viajes(): definición de 20261212100000 + p_horario
-- ---------------------------------------------------------------------
drop function if exists public.proximos_viajes(date, date, uuid, integer, integer);
drop function if exists public.proximos_viajes(date, date, uuid, integer, integer, text);
drop function if exists public.proximos_viajes(date, date, uuid, integer, integer, text, text);

create function public.proximos_viajes(
    p_desde date,
    p_hasta date,
    p_cooperativa_id uuid default null,
    p_limite integer default 12,
    p_desplazamiento integer default 0,
    p_tipo text default null,
    -- Cambio 12 (buscador final): horario de salida (madrugada, manana, tarde, noche).
    p_horario text default null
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
          -- Cambio 12 (buscador final): «Horario de salida», también antes de
          -- armar destacados, total y páginas.
          and public._en_horario(d.hora, p_horario)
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
-- 4. ciudades_con_viajes(): pares (origen, destino)
-- ---------------------------------------------------------------------
drop function if exists public.ciudades_con_viajes();

create function public.ciudades_con_viajes()
returns table (origen_canton_id smallint, destino_canton_id smallint)
language sql
stable
security definer
set search_path = ''
as $$
    with hoy as (
        select public.fecha_hoy_ecuador() as d
    )
    -- Los mismos viajes que ve proximos_viajes(): de hoy a 14 días y a la venta.
    select distinct f.origen_canton_id::smallint, f.destino_canton_id::smallint
    from hoy
    join public.viajes as v on v.fecha between hoy.d and hoy.d + 14
    join public.frecuencias as f on f.id = v.frecuencia_id
    join public.buses as b on b.id = v.bus_id
    join public.cooperativas as c on c.id = b.cooperativa_id
    join public.cantones as co on co.id = f.origen_canton_id and co.activo
    join public.cantones as cd on cd.id = f.destino_canton_id and cd.activo
    where c.estado = 'activa'
      and public.viaje_a_la_venta(v.id);
$$;

comment on function public.ciudades_con_viajes() is
    'Cambio 12: pares (origen, destino) de cantón con viajes a la venta (de hoy a 14 días), para las listas del buscador. Solo ids de cantón.';

-- ---------------------------------------------------------------------
-- 5. Permisos
-- ---------------------------------------------------------------------
revoke all on function public._en_horario(time, text) from public, anon, authenticated;

revoke all on function public.buscar_viajes(smallint, smallint, date, integer, uuid, text) from public, anon, authenticated;
grant execute on function public.buscar_viajes(smallint, smallint, date, integer, uuid, text) to anon, authenticated;

revoke all on function public.proximos_viajes(date, date, uuid, integer, integer, text, text) from public, anon, authenticated;
grant execute on function public.proximos_viajes(date, date, uuid, integer, integer, text, text) to anon, authenticated;

revoke all on function public.ciudades_con_viajes() from public, anon, authenticated;
grant execute on function public.ciudades_con_viajes() to anon, authenticated;

notify pgrst, 'reload schema';

commit;
