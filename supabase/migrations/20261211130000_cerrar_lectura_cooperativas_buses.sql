-- =====================================================================
-- Cambio 12 (revisión final, parte 6): cerrar la lectura abierta de
-- cooperativas y buses
--
-- Las políticas «busqueda consulta cooperativas con viajes» y «busqueda
-- consulta buses con viajes» (20261104100000_plantillas_por_tipo_de_bus.sql)
-- eran de cuando la búsqueda leía las tablas directamente. Dejaban leer TODAS
-- las columnas de cada cooperativa y cada bus con viajes a cualquier cuenta
-- con sesión que no fuera gerente: un cliente, un usuario bus o un
-- oficinista de OTRA cooperativa veía el RUC, la dirección, el teléfono, el
-- cupo, el motivo de la suspensión y quién suspendió; y de los buses, el
-- dueño, el chofer habitual, el chasis... (anon no podía: no tiene permiso
-- de tabla sobre cooperativas ni buses).
--
-- Hoy la búsqueda y la compra van por funciones security definer
-- (buscar_viajes, proximos_viajes, detalle_viaje_publico, mis_compras,
-- mi_cooperativa_marca...) que devuelven solo lo necesario (nombre, logo y
-- colores). Se revisó:
--   - Ninguna pantalla pública, del cliente ni del usuario bus lee
--     cooperativas ni buses directamente.
--   - Ninguna función security invoker ni vista lee cooperativas; ninguna
--     política de otra tabla consulta cooperativas.
--   - El OFICINISTA sí lee buses directamente («Vender en ventanilla»,
--     «Validar pagos») y las políticas de hojas_ruta del oficinista consultan
--     buses. Lo hacía gracias a «busqueda consulta buses con viajes» (y solo
--     para buses que ya tenían viajes). Se le da su propia política: los
--     buses de SU cooperativa.
--
-- Después de esta migración:
--   cooperativas: superadministrador (todas); gerente y oficinista (la suya).
--   buses: superadministrador (todos); gerente (los suyos); oficinista (los
--   de su cooperativa). Los demás, solo por las funciones.
--
-- Se aplica a mano en el SQL Editor. Se puede ejecutar dos veces. Todo en
-- una sola transacción.
-- =====================================================================

begin;

do $$
begin
    if to_regprocedure('public.es_de_mi_cooperativa(uuid)') is null
       or to_regprocedure('public.rol_actual()') is null then
        raise exception 'Faltan funciones de cambios anteriores (es_de_mi_cooperativa o rol_actual).';
    end if;
end;
$$;

-- 1. Cooperativas: fuera la lectura abierta.
drop policy if exists "busqueda consulta cooperativas con viajes" on public.cooperativas;

-- 2. Buses: fuera la lectura abierta; el oficinista lee los de su cooperativa.
drop policy if exists "busqueda consulta buses con viajes" on public.buses;

drop policy if exists "oficinista consulta los buses de su cooperativa" on public.buses;
create policy "oficinista consulta los buses de su cooperativa"
    on public.buses
    for select
    to authenticated
    using (
        (select public.rol_actual()) = 'oficinista'
        and public.es_de_mi_cooperativa(cooperativa_id)
    );

-- 3. Por si acaso: anon sin permiso de tabla (ya no lo tenía).
revoke all on table public.cooperativas from anon;
revoke all on table public.buses from anon;

notify pgrst, 'reload schema';

commit;
