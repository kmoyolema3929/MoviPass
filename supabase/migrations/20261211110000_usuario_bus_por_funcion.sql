-- =====================================================================
-- Cambio 12 (revisión final, parte 4): el usuario bus ve lo que le toca
-- según su función (cooperativas_usuarios.funcion_bus)
--
--   - chofer y controlador: su viaje de hoy, validan y venden en ruta.
--   - dueño: sus buses y lo recaudado; no conduce ni vende.
--
-- 1. buses.dueno_usuario_id (opcional): la cuenta del dueño en MoviPass.
--    Hasta ahora buses.dueno era solo un texto («Dueño o socio»), así que no
--    había forma de saber qué buses son de la cuenta de un dueño. El gerente
--    la elige en «Buses». La base exige que sea un usuario bus con función
--    'dueno' de la misma cooperativa, y no deja cambiar la función de un
--    dueño (ni moverlo de cooperativa) mientras tenga buses a su nombre.
-- 2. Ningún viaje se habilita a un dueño (trigger en viajes): así el dueño
--    no inicia viajes, no valida ni vende (las funciones de operación ya
--    exigen que el viaje sea del usuario bus). Si ya hay viajes de hoy o
--    futuros habilitados a un dueño sin terminar, la migración se DETIENE y
--    dice cuáles: cámbialos en «Despacho» y vuelve a ejecutarla. No cambia
--    datos sola.
-- 3. mi_panel_bus(): función, cooperativa (con su estado, para avisar si
--    está suspendida), bus habitual y cuántos buses tiene a su nombre.
-- 4. recaudacion_dueno(p_desde, p_hasta): por cada bus del dueño, los
--    viajes, los boletos y lo recaudado (aplicación, ventanilla y en ruta)
--    por fecha de viaje, y sus viajes de hoy. Solo lectura.
--
-- Requiere 20261209110000_chofer_habitual.sql y las anteriores. Se aplica
-- a mano en el SQL Editor. Se puede ejecutar dos veces. Todo en una sola
-- transacción.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Comprobaciones previas
-- ---------------------------------------------------------------------
do $$
declare
    v_lista text;
begin
    if to_regprocedure('public._es_chofer_de_cooperativa(uuid, uuid)') is null
       or to_regprocedure('public._revisar_rango_fechas(date, date)') is null
       or to_regprocedure('public.fecha_hoy_ecuador()') is null then
        raise exception 'Faltan funciones de cambios anteriores (_es_chofer_de_cooperativa, _revisar_rango_fechas o fecha_hoy_ecuador).';
    end if;

    -- Viajes de hoy o futuros, sin terminar, habilitados a un dueño.
    select string_agg(
               format('%s %s · bus %s · %s',
                      to_char(v.fecha, 'DD/MM/YYYY'), to_char(f.hora, 'HH24:MI'), b.placa,
                      coalesce(nullif(btrim(concat_ws(' ', p.nombres, p.apellidos)), ''), 'sin nombre')),
               E'\n' order by v.fecha, f.hora)
      into v_lista
    from public.viajes as v
    join public.frecuencias as f on f.id = v.frecuencia_id
    join public.buses as b on b.id = v.bus_id
    join public.cooperativas_usuarios as cu on cu.perfil_id = v.usuario_bus_id and cu.cooperativa_id = b.cooperativa_id
    left join public.perfiles as p on p.id = v.usuario_bus_id
    where cu.funcion_bus = 'dueno'
      and v.fecha >= public.fecha_hoy_ecuador()
      and v.estado_operativo in ('pendiente_inicio', 'en_curso');

    if v_lista is not null then
        raise exception E'Hay viajes habilitados a un dueño (el dueño no conduce ni vende). Cámbialos a un chofer o controlador en «Despacho» y vuelve a ejecutar esta migración:\n%', v_lista;
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Cuenta del dueño en cada bus
-- ---------------------------------------------------------------------
alter table public.buses
    add column if not exists dueno_usuario_id uuid references public.perfiles (id) on delete set null;

comment on column public.buses.dueno_usuario_id is
    'Cuenta MoviPass del dueño del bus (usuario bus con función dueno de la misma cooperativa). Opcional; buses.dueno sigue siendo el nombre que se muestra.';

create index if not exists buses_dueno_usuario_idx on public.buses (dueno_usuario_id) where dueno_usuario_id is not null;

create or replace function public._es_dueno_de_cooperativa(p_perfil_id uuid, p_cooperativa_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.cooperativas_usuarios as cu
        join public.perfiles as p on p.id = cu.perfil_id
        where cu.perfil_id = p_perfil_id
          and cu.cooperativa_id = p_cooperativa_id
          and p.rol = 'bus'
          and cu.funcion_bus = 'dueno'
    );
$$;

create or replace function public.validar_dueno_del_bus()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if new.dueno_usuario_id is not null
       and not public._es_dueno_de_cooperativa(new.dueno_usuario_id, new.cooperativa_id) then
        raise exception 'La cuenta del dueño debe ser un usuario bus con función «dueño» de esta cooperativa.' using errcode = '23514';
    end if;
    return new;
end;
$$;

drop trigger if exists buses_validar_dueno on public.buses;
create trigger buses_validar_dueno
    before insert or update of dueno_usuario_id, cooperativa_id on public.buses
    for each row execute function public.validar_dueno_del_bus();

-- No se cambia la función de un dueño (ni de cooperativa) mientras tenga buses a su nombre.
create or replace function public.proteger_dueno_con_buses()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if old.funcion_bus = 'dueno'
       and (new.funcion_bus is distinct from 'dueno'
            or new.cooperativa_id is distinct from old.cooperativa_id
            or new.perfil_id is distinct from old.perfil_id)
       and exists (
           select 1 from public.buses as b
           where b.dueno_usuario_id = old.perfil_id
             and b.cooperativa_id = old.cooperativa_id
       ) then
        raise exception 'Este usuario es la cuenta del dueño de un bus. Primero quítalo de ese bus en «Buses».' using errcode = '23514';
    end if;
    return new;
end;
$$;

drop trigger if exists cooperativas_usuarios_dueno_con_buses on public.cooperativas_usuarios;
create trigger cooperativas_usuarios_dueno_con_buses
    before update of funcion_bus, cooperativa_id, perfil_id on public.cooperativas_usuarios
    for each row execute function public.proteger_dueno_con_buses();

-- ---------------------------------------------------------------------
-- 2. Ningún viaje se habilita a un dueño
-- ---------------------------------------------------------------------
create or replace function public.impedir_viaje_a_dueno()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_cooperativa uuid;
begin
    if new.usuario_bus_id is null then
        return new;
    end if;
    if tg_op = 'UPDATE' and new.usuario_bus_id is not distinct from old.usuario_bus_id then
        return new;
    end if;

    select b.cooperativa_id into v_cooperativa from public.buses as b where b.id = new.bus_id;

    if public._es_dueno_de_cooperativa(new.usuario_bus_id, v_cooperativa) then
        raise exception 'El dueño no conduce ni vende: habilita el viaje a un chofer o un controlador.' using errcode = '23514';
    end if;
    return new;
end;
$$;

drop trigger if exists viajes_no_a_dueno on public.viajes;
create trigger viajes_no_a_dueno
    before insert or update of usuario_bus_id on public.viajes
    for each row execute function public.impedir_viaje_a_dueno();

-- ---------------------------------------------------------------------
-- 3. Datos del panel del usuario bus
-- ---------------------------------------------------------------------
create or replace function public.mi_panel_bus()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    v_usuario uuid := auth.uid();
    v_fila record;
begin
    if v_usuario is null or public.rol_actual() is distinct from 'bus' then
        raise exception 'Solo un usuario bus tiene este panel.' using errcode = '42501';
    end if;

    select cu.funcion_bus::text as funcion, c.id, c.nombre::text as nombre, c.estado::text as estado,
           c.logo_url, c.color_primario::text as color_primario, c.color_secundario::text as color_secundario
      into v_fila
    from public.cooperativas_usuarios as cu
    join public.cooperativas as c on c.id = cu.cooperativa_id
    where cu.perfil_id = v_usuario
    order by c.nombre
    limit 1;

    if not found then
        return jsonb_build_object('funcion', null, 'cooperativa', null, 'bus_habitual', null, 'buses_dueno', 0);
    end if;

    return jsonb_build_object(
        'funcion', v_fila.funcion,
        'cooperativa', jsonb_build_object(
            'id', v_fila.id, 'nombre', v_fila.nombre, 'estado', v_fila.estado,
            'logo_url', v_fila.logo_url, 'color_primario', v_fila.color_primario, 'color_secundario', v_fila.color_secundario
        ),
        'bus_habitual', (
            select jsonb_build_object('id', b.id, 'numero_interno', b.numero_interno, 'placa', b.placa)
            from public.buses as b
            where b.usuario_bus_id = v_usuario
            limit 1
        ),
        'buses_dueno', (
            select count(*) from public.buses as b where b.dueno_usuario_id = v_usuario
        )
    );
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Recaudación del dueño (por fecha de viaje)
-- ---------------------------------------------------------------------
create or replace function public.recaudacion_dueno(p_desde date, p_hasta date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    v_usuario uuid := auth.uid();
    v_hoy date := public.fecha_hoy_ecuador();
begin
    if v_usuario is null or public.rol_actual() is distinct from 'bus' or not exists (
        select 1 from public.cooperativas_usuarios as cu
        where cu.perfil_id = v_usuario and cu.funcion_bus = 'dueno'
    ) then
        raise exception 'Solo el dueño ve la recaudación de sus buses.' using errcode = '42501';
    end if;

    perform public._revisar_rango_fechas(p_desde, p_hasta);

    return jsonb_build_object(
        'desde', p_desde,
        'hasta', p_hasta,
        'fecha', v_hoy,
        'buses', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', b.id,
                'numero_interno', b.numero_interno,
                'placa', b.placa,
                'viajes', (
                    select count(*) from public.viajes as v
                    where v.bus_id = b.id and v.fecha between p_desde and p_hasta
                      and v.estado_operativo in ('en_curso', 'finalizado')
                ),
                'boletos', coalesce(r.boletos, 0),
                'total', coalesce(r.total, 0),
                'app', coalesce(r.app, 0),
                'ventanilla', coalesce(r.ventanilla, 0),
                'en_ruta', coalesce(r.en_ruta, 0),
                'viajes_hoy', coalesce((
                    select jsonb_agg(jsonb_build_object(
                        'id', v.id, 'hora', f.hora, 'origen', f.origen, 'destino', f.destino,
                        'estado_operativo', v.estado_operativo,
                        'usuario_bus', case when ub.id is null then null
                                            else jsonb_build_object('nombres', ub.nombres, 'apellidos', ub.apellidos) end
                    ) order by f.hora)
                    from public.viajes as v
                    join public.frecuencias as f on f.id = v.frecuencia_id
                    left join public.perfiles as ub on ub.id = v.usuario_bus_id
                    where v.bus_id = b.id and v.fecha = v_hoy and f.activa
                ), '[]'::jsonb)
            ) order by b.numero_interno, b.placa)
            from public.buses as b
            left join lateral (
                select count(*)::int as boletos,
                       sum(bo.precio) as total,
                       sum(bo.precio) filter (where co.origen = 'APP') as app,
                       sum(bo.precio) filter (where co.origen = 'OFICINA') as ventanilla,
                       sum(bo.precio) filter (where co.origen = 'EN_RUTA') as en_ruta
                from public.viajes as v
                join public.boletos as bo on bo.viaje_id = v.id
                join public.compras as co on co.id = bo.compra_id
                where v.bus_id = b.id
                  and v.fecha between p_desde and p_hasta
                  and co.estado = 'aprobada'
                  and bo.estado in ('emitido', 'abordado')
            ) as r on true
            where b.dueno_usuario_id = v_usuario
        ), '[]'::jsonb)
    );
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Permisos
-- ---------------------------------------------------------------------
revoke all on function public._es_dueno_de_cooperativa(uuid, uuid) from public, anon, authenticated;
revoke all on function public.validar_dueno_del_bus() from public, anon, authenticated;
revoke all on function public.proteger_dueno_con_buses() from public, anon, authenticated;
revoke all on function public.impedir_viaje_a_dueno() from public, anon, authenticated;

revoke all on function public.mi_panel_bus() from public, anon, authenticated;
grant execute on function public.mi_panel_bus() to authenticated;

revoke all on function public.recaudacion_dueno(date, date) from public, anon, authenticated;
grant execute on function public.recaudacion_dueno(date, date) to authenticated;

notify pgrst, 'reload schema';

commit;
