-- =====================================================================
-- Cambio 12 (revisión final, parte 3): cifras de hoy del panel del
-- oficinista
--
-- resumen_panel_gerente() es solo del gerente. El oficinista tiene su
-- propio resumen, con el mismo estilo (una consulta, solo lectura):
--   - viajes: viajes de hoy de su cooperativa (frecuencia activa), igual
--     que el gerente.
--   - ventanilla_boletos / ventanilla_total: boletos vendidos HOY en
--     ventanilla (compras origen 'OFICINA', aprobadas; boletos emitidos o
--     abordados) por toda la cooperativa, y mis_boletos / mis_total: los
--     que vendió este oficinista (vendedor_id).
--   - comprobantes_por_aprobar: compras en 'pendiente_validacion' de su
--     cooperativa (como mis_avisos; sin contar las propias).
--   - en_ruta_boletos / en_ruta_total: lo cobrado HOY en ruta por los
--     usuarios bus (compras origen 'EN_RUTA', aprobadas).
-- «Hoy» es la fecha de Ecuador (fecha_hoy_ecuador) y la venta cuenta el día
-- en que se hizo (creado_en en hora de Ecuador).
-- Los viajes de hoy (la lista) siguen saliendo de despacho_del_dia(), que
-- el oficinista ya puede leer.
--
-- Se aplica a mano en el SQL Editor. Se puede ejecutar dos veces. Todo en
-- una sola transacción.
-- =====================================================================

begin;

do $$
begin
    if to_regprocedure('public.es_de_mi_cooperativa(uuid)') is null
       or to_regprocedure('public.fecha_hoy_ecuador()') is null
       or to_regprocedure('public.rol_actual()') is null then
        raise exception 'Faltan funciones de cambios anteriores (es_de_mi_cooperativa, fecha_hoy_ecuador o rol_actual).';
    end if;

    if not exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'compras' and column_name = 'vendedor_id'
    ) or not exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'compras' and column_name = 'origen'
    ) then
        raise exception 'Primero aplica 20261123090000_operacion_oficina.sql (compras.origen y compras.vendedor_id).';
    end if;
end;
$$;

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

revoke all on function public.resumen_panel_oficinista(uuid) from public, anon, authenticated;
grant execute on function public.resumen_panel_oficinista(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
