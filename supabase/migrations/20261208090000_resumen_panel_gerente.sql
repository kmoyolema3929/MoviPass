-- =====================================================================
-- Cambio 12: panel del gerente — resumen en una sola consulta
--
-- resumen_panel_gerente(p_cooperativa_id) devuelve lo que el panel necesita
-- y antes pedía en varias consultas (o no tenía):
--   - pasos: cuántos grupos de bus, plantillas, buses (y las placas de los
--     que no tienen plantilla), frecuencias y hojas de ruta desde hoy. Con
--     eso el panel arma «Configura tu cooperativa» (2 de 5).
--   - hoy: viajes de hoy, boletos vendidos hoy, ingresos de hoy,
--     comprobantes por aprobar y el último día con viajes (hoja de ruta
--     hasta DD/MM).
--   - avisos_hoja_ruta: grupos cuya hoja de ruta automática no se pudo
--     generar (grupos_bus.aviso_hoja_ruta).
--
-- Definiciones (las mismas de despacho_del_dia, reporte_cooperativa y
-- mis_avisos):
--   - Viajes de hoy: viajes de los buses de la cooperativa con fecha de hoy
--     (Ecuador) y frecuencia activa.
--   - Vendidos hoy: boletos pagados (emitido o abordado) de compras
--     aprobadas de la cooperativa, cuya venta se cerró hoy: fecha de
--     validación (o de creación, si no tiene) en hora de Ecuador.
--   - Ingresos de hoy: la suma del precio de esos boletos.
--   - Comprobantes por aprobar: compras de la cooperativa en
--     'pendiente_validacion' (sin las del propio gerente, como mis_avisos).
--   - Hoja de ruta hasta: el último día con viajes desde hoy (null si no hay).
--
-- Solo el gerente de esa cooperativa (security definer). Solo lee: no
-- cambia ninguna tabla ni función existente.
--
-- Se aplica a mano en el SQL Editor. Se puede ejecutar dos veces. Todo en
-- una sola transacción.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Requisitos
-- ---------------------------------------------------------------------
do $$
begin
    if to_regprocedure('public.rol_actual()') is null
       or to_regprocedure('public.es_de_mi_cooperativa(uuid)') is null
       or to_regprocedure('public.fecha_hoy_ecuador()') is null then
        raise exception 'Faltan funciones de cambios anteriores (rol_actual, es_de_mi_cooperativa o fecha_hoy_ecuador).';
    end if;

    if not exists (select 1 from information_schema.columns
                   where table_schema = 'public' and table_name = 'grupos_bus' and column_name = 'aviso_hoja_ruta') then
        raise exception 'Falta grupos_bus.aviso_hoja_ruta (aplica primero 20261127090000_tareas_automaticas.sql).';
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Resumen del panel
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
-- 2. Permisos
-- ---------------------------------------------------------------------
revoke all on function public.resumen_panel_gerente(uuid) from public, anon, authenticated;
grant execute on function public.resumen_panel_gerente(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
