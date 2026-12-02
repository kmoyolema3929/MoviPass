-- =====================================================================
-- Hoja de ruta: permite elegir qué buses forman la ruta
--
-- - _generar_hoja_ruta / generar_hoja_ruta aceptan p_buses uuid[] default null.
--   Si se envía, solo esos buses participan en la rotación (deben ser del grupo,
--   estar activos y tener plantilla). Si es null/vacío, se usan todos los buses
--   elegibles del grupo (comportamiento anterior).
-- - Se mantiene compatibilidad con llamadas de 3 argumentos (cron/automático).
-- - resumen_grupo_hoja_ruta incluye estado_operativo para que la UI permita
--   seleccionar buses elegibles.
-- =====================================================================

drop function if exists public.generar_hoja_ruta(uuid, date, date);
drop function if exists public._generar_hoja_ruta(uuid, date, date);

create or replace function public._generar_hoja_ruta(
    p_grupo_id uuid,
    p_desde date,
    p_hasta date,
    p_buses uuid[] default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_hoy date := (now() at time zone 'America/Guayaquil')::date;
    v_frecuencias bigint[];
    v_todas_frecuencias bigint[];
    v_buses uuid[];
    v_todos_buses uuid[];
    v_f int;
    v_b int;
    v_orden uuid[];
    v_ultimo date;
    v_seq uuid[];
    v_k int;
    v_dia date;
    v_boletos int;
    v_existente uuid[];
    v_i int;
    v_generados jsonb := '[]'::jsonb;
    v_conservados jsonb := '[]'::jsonb;
begin
    perform 1 from public.grupos_bus as g where g.id = p_grupo_id for update;

    if not found then
        raise exception 'El grupo de bus no existe. Recarga la página.' using errcode = '40001';
    end if;

    if p_desde is null or p_hasta is null or p_hasta < p_desde then
        raise exception 'Elige un rango de fechas válido.' using errcode = '22023';
    end if;

    if p_desde < v_hoy then
        raise exception 'No se pueden generar días pasados (hoy es %).', to_char(v_hoy, 'DD/MM/YYYY') using errcode = '23514';
    end if;

    if p_hasta > v_hoy + 14 then
        raise exception 'Solo se puede generar hasta 14 días de anticipación (hasta el %).', to_char(v_hoy + 14, 'DD/MM/YYYY')
            using errcode = '23514';
    end if;

    select coalesce(array_agg(f.id order by f.orden_hoja_ruta nulls last, f.hora, f.id), '{}')
      into v_frecuencias
    from public.frecuencias as f
    where f.grupo_id = p_grupo_id and f.activa;

    select coalesce(array_agg(f.id), '{}') into v_todas_frecuencias
    from public.frecuencias as f where f.grupo_id = p_grupo_id;

    -- Solo buses activos con plantilla participan en la rotación.
    select coalesce(array_agg(b.id order by substring(b.numero_interno from '^[0-9]+')::int nulls last, b.numero_interno), '{}')
      into v_buses
    from public.buses as b
    where b.grupo_id = p_grupo_id and b.plantilla_id is not null and b.estado_operativo = 'activo';

    select coalesce(array_agg(b.id), '{}') into v_todos_buses
    from public.buses as b where b.grupo_id = p_grupo_id;

    -- Si se eligieron buses específicos, usar solo esos (deben ser elegibles).
    if p_buses is not null and cardinality(p_buses) > 0 then
        if exists (
            select 1
            from unnest(p_buses) as x(id)
            where not (x.id = any (v_buses))
        ) then
            raise exception 'Uno o más buses seleccionados no están disponibles para esta hoja de ruta. Solo se pueden usar buses activos, con plantilla y del grupo.'
                using errcode = '23514';
        end if;

        v_buses := array(
            select b.id
            from unnest(v_buses) with ordinality as b(id, n)
            where b.id = any (p_buses)
            order by b.n
        );
    end if;

    v_f := cardinality(v_frecuencias);
    v_b := cardinality(v_buses);

    if v_f = 0 then
        raise exception 'El grupo no tiene frecuencias activas.' using errcode = '23514';
    end if;

    if v_b < v_f + 2 then
        raise exception 'Faltan % %: el grupo tiene % % activos con plantilla y % % activa%; se necesitan al menos % (frecuencias + descanso + retén).',
            v_f + 2 - v_b, case when v_f + 2 - v_b = 1 then 'bus' else 'buses' end,
            v_b, case when v_b = 1 then 'bus' else 'buses' end,
            v_f, case when v_f = 1 then 'frecuencia' else 'frecuencias' end, case when v_f = 1 then '' else 's' end,
            v_f + 2
            using errcode = '23514';
    end if;

    select max(x.fecha) into v_ultimo
    from (
        select h.fecha from public.hojas_ruta as h
        where h.frecuencia_id = any (v_todas_frecuencias) and h.fecha < p_desde
        union all
        select p.fecha from public.hojas_ruta_paradas as p
        where p.grupo_id = p_grupo_id and p.fecha < p_desde
    ) as x;

    if v_ultimo is not null then
        v_orden := public.orden_dia_hoja_ruta(p_grupo_id, v_ultimo);
    end if;

    for v_dia in select d::date from generate_series(p_desde, p_hasta, interval '1 day') as d loop
        v_boletos := public.boletos_dia_hoja_ruta(p_grupo_id, v_dia);

        if v_boletos > 0 then
            v_conservados := v_conservados || jsonb_build_object('fecha', v_dia, 'boletos', v_boletos);
            v_existente := public.orden_dia_hoja_ruta(p_grupo_id, v_dia);

            if cardinality(v_existente) > 0 then
                v_orden := v_existente;
                v_ultimo := v_dia;
            end if;

            continue;
        end if;

        if v_orden is null or cardinality(v_orden) = 0 then
            v_seq := v_buses;
        else
            v_seq := array(
                select u.id from unnest(v_orden) with ordinality as u(id, n)
                where u.id = any (v_buses) order by u.n
            ) || array(
                select u.id from unnest(v_buses) with ordinality as u(id, n)
                where not (u.id = any (v_orden)) order by u.n
            );

            v_k := (v_dia - v_ultimo) % v_b;

            if v_k > 0 then
                v_seq := v_seq[v_b - v_k + 1 : v_b] || v_seq[1 : v_b - v_k];
            end if;
        end if;

        delete from public.hojas_ruta as h
        where h.fecha = v_dia
          and (h.frecuencia_id = any (v_todas_frecuencias) or h.bus_id = any (v_todos_buses));

        delete from public.hojas_ruta_paradas as p
        where p.fecha = v_dia
          and (p.grupo_id = p_grupo_id or p.bus_id = any (v_todos_buses));

        for v_i in 1..v_f loop
            insert into public.hojas_ruta (frecuencia_id, bus_id, fecha)
            values (v_frecuencias[v_i], v_seq[v_i], v_dia);
        end loop;

        for v_i in (v_f + 1)..(v_b - 1) loop
            insert into public.hojas_ruta_paradas (grupo_id, fecha, bus_id, tipo, posicion)
            values (p_grupo_id, v_dia, v_seq[v_i], 'descanso', v_i - v_f);
        end loop;

        insert into public.hojas_ruta_paradas (grupo_id, fecha, bus_id, tipo, posicion)
        values (p_grupo_id, v_dia, v_seq[v_b], 'reten', 1);

        v_generados := v_generados || to_jsonb(v_dia);
        v_orden := v_seq;
        v_ultimo := v_dia;
    end loop;

    update public.grupos_bus as g
    set aviso_hoja_ruta = null,
        aviso_hoja_ruta_en = null
    where g.id = p_grupo_id
      and g.aviso_hoja_ruta is not null;

    return jsonb_build_object('generados', v_generados, 'conservados', v_conservados);
exception
    when unique_violation then
        raise exception 'Un bus del grupo ya tiene otro turno en esos días (por ejemplo en otra frecuencia). Revisa la hoja de ruta. Detalle: %', sqlerrm
            using errcode = '23505';
end;
$function$;

revoke all on function public._generar_hoja_ruta(uuid, date, date, uuid[]) from public, anon, authenticated;

create or replace function public.generar_hoja_ruta(
    p_grupo_id uuid,
    p_desde date,
    p_hasta date,
    p_buses uuid[] default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
begin
    perform public.exigir_gestor_de_hoja_ruta(p_grupo_id);
    return public._generar_hoja_ruta(p_grupo_id, p_desde, p_hasta, p_buses);
end;
$function$;

revoke all on function public.generar_hoja_ruta(uuid, date, date, uuid[]) from public, anon;
grant execute on function public.generar_hoja_ruta(uuid, date, date, uuid[]) to authenticated;

-- Resumen del grupo para la pantalla de hoja de ruta: incluye estado_operativo.
create or replace function public.resumen_grupo_hoja_ruta(p_grupo_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
    perform public.exigir_gestor_de_hoja_ruta(p_grupo_id);

    return jsonb_build_object(
        'frecuencias', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', f.id, 'origen', f.origen, 'destino', f.destino, 'hora', f.hora,
                'activa', f.activa, 'orden_hoja_ruta', f.orden_hoja_ruta
            ) order by f.orden_hoja_ruta nulls last, f.hora, f.id)
            from public.frecuencias as f where f.grupo_id = p_grupo_id
        ), '[]'::jsonb),
        'buses', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', b.id, 'numero_interno', b.numero_interno, 'placa', b.placa,
                'con_plantilla', b.plantilla_id is not null,
                'estado_operativo', b.estado_operativo
            ) order by substring(b.numero_interno from '^[0-9]+')::int nulls last, b.numero_interno)
            from public.buses as b where b.grupo_id = p_grupo_id
        ), '[]'::jsonb)
    );
end;
$function$;

revoke all on function public.resumen_grupo_hoja_ruta(uuid) from public, anon;
grant execute on function public.resumen_grupo_hoja_ruta(uuid) to authenticated;

notify pgrst, 'reload schema';
