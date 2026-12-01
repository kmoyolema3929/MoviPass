-- =====================================================================
-- Cambio 12: el paso «Personal» de «Configura tu cooperativa»
--
-- La configuración pasa a 6 pasos: grupos de bus → plantillas → personal →
-- buses → frecuencias → hoja de ruta. «Personal» está hecho cuando la
-- cooperativa tiene al menos 1 oficinista activo y 1 usuario bus activo.
--
-- resumen_panel_gerente() no devolvía esos números. Esta migración vuelve a
-- crear la función desde su definición ACTUAL
-- (20261208090000_resumen_panel_gerente.sql) y solo agrega a «pasos»:
--   - oficinistas_activos: oficinistas de la cooperativa con estado 'activo'.
--   - usuarios_bus_activos: usuarios bus de la cooperativa con estado 'activo'.
-- Lo demás no cambia. Solo lee: no cambia ninguna tabla.
--
-- Requiere 20261208090000_resumen_panel_gerente.sql aplicada antes.
-- Se aplica a mano en el SQL Editor. Se puede ejecutar dos veces. Todo en
-- una sola transacción. create or replace conserva los permisos; se repiten
-- para dejarlos explícitos.
-- =====================================================================

begin;

do $$
begin
    if to_regprocedure('public.resumen_panel_gerente(uuid)') is null then
        raise exception 'Aplica primero 20261208090000_resumen_panel_gerente.sql.';
    end if;
end;
$$;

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

revoke all on function public.resumen_panel_gerente(uuid) from public, anon, authenticated;
grant execute on function public.resumen_panel_gerente(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
