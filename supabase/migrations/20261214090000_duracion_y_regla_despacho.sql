-- =====================================================================
-- Cambio 12: duración de las frecuencias y regla de asignación en Despacho
--
-- Hoy se podía habilitar al mismo chofer en viajes del mismo día que se
-- cruzan (10:00 Ambato → Guayaquil, 11:00 Guayaquil → Ambato...). La base no
-- sabía cuánto dura un viaje: frecuencias solo tenía la salida y paradas solo
-- las intermedias. Decidido con el equipo: la duración se guarda en la
-- frecuencia y, mientras falte, Despacho no deja cruzar viajes del mismo día.
--
--   1. frecuencias.duracion_minutos (15 a 1440). Las frecuencias que ya
--      existen quedan sin duración (null): NO se cambian datos.
--   2. guardar_frecuencia(): desde su definición ACTUAL
--      (20261119090000_frecuencias_aprobadas.sql). Lee p_datos.duracion_minutos:
--      obligatoria al crear; al editar, si viene vacía se conserva la que
--      tenía. Ninguna parada puede quedar después de la llegada estimada.
--   3. _viajes_del_usuario_bus() y _cruce_usuario_bus() (internas, sin
--      permisos para la aplicación): la regla, en un solo lugar.
--        - Ventana de un viaje: desde la salida (fecha + hora de la
--          frecuencia) hasta la llegada estimada (salida + duración; si ya
--          finalizó, su llegada real), más 30 minutos de descanso.
--        - Se cruzan si las ventanas se tocan (también viajes del día
--          anterior o siguiente que pasan la medianoche).
--        - Mismo día: el viaje anterior debe llegar a la ciudad de donde sale
--          este, y este debe llegar a la ciudad de donde sale el siguiente.
--        - Si este viaje u otro del mismo día del usuario no tiene duración,
--          no se puede revisar: se rechaza y se pide completarla.
--        - Cuentan los viajes ya habilitados a esa persona (pendiente de
--          inicio, en curso o finalizado).
--   4. habilitar_viaje(): desde su definición ACTUAL
--      (20261123090000_operacion_oficina.sql) + la regla (con un candado por
--      usuario bus, para que dos oficinistas no lo asignen a la vez).
--      Las asignaciones que ya existen NO se tocan.
--   5. despacho_del_dia(): desde su definición ACTUAL
--      (20261123090000_operacion_oficina.sql) + por viaje: duracion_minutos,
--      llegada_estimada y no_disponibles ({usuario_bus_id: motivo}), para
--      mostrar desactivados a los que no pueden hacerlo, con el motivo.
--   6. mis_avisos(): desde su definición ACTUAL
--      (20261213090000_avisos_leidos.sql) + aviso del gerente
--      «Completa la duración de N frecuencias» (frecuencias activas).
--   7. llegadas_de_viajes(p_viaje_ids): llegada aproximada (HH:MM) de una
--      lista de viajes, para la tarjeta, «Ver más» y el boleto. Funciona sin
--      sesión (sin abrir la lectura de las tablas) y solo devuelve la hora.
--   8. historial_ventas(): desde su definición ACTUAL
--      (20261213100000_historial_ventas.sql) + el id del viaje, para la
--      llegada aproximada en los boletos que imprime el personal.
--
-- El chofer habitual de un bus sigue siendo uno solo (no se toca).
-- Al final, comentada, una consulta de SOLO LECTURA de los cruces que ya
-- existen.
--
-- Requiere 20261213090000_avisos_leidos.sql. Se aplica a mano en el SQL
-- Editor. Se puede ejecutar dos veces. Todo en una sola transacción.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Comprobaciones previas
-- ---------------------------------------------------------------------
do $$
begin
    if to_regclass('public.avisos_leidos') is null then
        raise exception 'Primero aplica 20261213090000_avisos_leidos.sql (mis_avisos con clave).';
    end if;
    if to_regprocedure('public.exigir_despachador(uuid)') is null
       or to_regprocedure('public.exigir_gestor_de_frecuencias(uuid)') is null
       or to_regprocedure('public.texto_comparable(text)') is null
       or to_regprocedure('public.fecha_hoy_ecuador()') is null then
        raise exception 'Faltan funciones de cambios anteriores (exigir_despachador, exigir_gestor_de_frecuencias, texto_comparable o fecha_hoy_ecuador).';
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Duración de la frecuencia
-- ---------------------------------------------------------------------
alter table public.frecuencias
    add column if not exists duracion_minutos smallint;

alter table public.frecuencias drop constraint if exists frecuencias_duracion_check;
alter table public.frecuencias
    add constraint frecuencias_duracion_check
        check (duracion_minutos is null or duracion_minutos between 15 and 1440);

comment on column public.frecuencias.duracion_minutos is
    'Cambio 12: duración estimada del viaje en minutos (llegada aprox. = salida + duración). Obligatoria en las frecuencias nuevas; la usa Despacho para no cruzar viajes de un mismo usuario bus.';

-- ---------------------------------------------------------------------
-- 2. guardar_frecuencia(): + duración
-- ---------------------------------------------------------------------
create or replace function public.guardar_frecuencia(
    p_cooperativa_id uuid,
    p_frecuencia_id bigint,
    p_datos jsonb,
    p_paradas jsonb default '[]'::jsonb
)
returns bigint
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_id bigint := p_frecuencia_id;
    v_tipo text := coalesce(p_datos ->> 'tipo', 'directa');
    v_paradas jsonb := coalesce(p_paradas, '[]'::jsonb);
    v_parada jsonb;
    v_orden int := 0;
    v_lugares text[] := '{}';
    v_lugar text;
    v_origen smallint := nullif(p_datos ->> 'origen_canton_id', '')::smallint;
    v_destino smallint := nullif(p_datos ->> 'destino_canton_id', '')::smallint;
    -- Cambio 12: duración en minutos (obligatoria al crear).
    v_duracion_texto text := nullif(btrim(coalesce(p_datos ->> 'duracion_minutos', '')), '');
    v_duracion int;
    v_salida time := nullif(p_datos ->> 'hora', '')::time;
    v_minutos_parada int;
begin
    perform public.exigir_gestor_de_frecuencias(p_cooperativa_id);

    if v_tipo not in ('directa', 'compartida') then
        raise exception 'Elige el tipo: directa o con paradas.' using errcode = '23514';
    end if;

    if jsonb_typeof(v_paradas) <> 'array' then
        raise exception 'Las paradas no son válidas.' using errcode = '22023';
    end if;

    if v_tipo = 'directa' and jsonb_array_length(v_paradas) > 0 then
        raise exception 'Una frecuencia directa no tiene paradas.' using errcode = '23514';
    end if;

    if v_tipo = 'compartida' and jsonb_array_length(v_paradas) = 0 then
        raise exception 'Agrega al menos una parada a la frecuencia con paradas.' using errcode = '23514';
    end if;

    if jsonb_typeof(p_datos -> 'precio_base') is distinct from 'number'
       or (p_datos ->> 'precio_base')::numeric < 0 then
        raise exception 'Escribe un precio base válido (0 o más).' using errcode = '23514';
    end if;

    -- Cambio 12: duración del viaje.
    if v_duracion_texto is not null and v_duracion_texto !~ '^[0-9]{1,4}$' then
        raise exception 'Escribe la duración del viaje en horas y minutos.' using errcode = '23514';
    end if;
    v_duracion := v_duracion_texto::int;

    if v_id is null and v_duracion is null then
        raise exception 'Escribe la duración del viaje (horas y minutos).' using errcode = '23514';
    end if;

    if v_duracion is not null and v_duracion not between 15 and 1440 then
        raise exception 'La duración del viaje debe estar entre 15 minutos y 24 horas.' using errcode = '23514';
    end if;

    -- Al editar sin duración se conserva la que tenía (para revisar las paradas).
    if v_id is not null and v_duracion is null then
        select f.duracion_minutos into v_duracion
        from public.frecuencias as f
        where f.id = v_id and f.cooperativa_id = p_cooperativa_id;
    end if;

    -- Paradas: lugar sin repetir y distinto del origen y del destino.
    for v_parada in select e.value from jsonb_array_elements(v_paradas) as e loop
        v_lugar := case
            when nullif(v_parada ->> 'canton_id', '') is not null then 'c' || (v_parada ->> 'canton_id')
            else 't' || public.texto_comparable(v_parada ->> 'nombre')
        end;

        if v_lugar in ('c' || v_origen, 'c' || v_destino) then
            raise exception 'Una parada no puede ser el origen ni el destino de la frecuencia.' using errcode = '23514';
        end if;

        if v_lugar = any (v_lugares) then
            raise exception 'Hay una parada repetida.' using errcode = '23514';
        end if;

        v_lugares := v_lugares || v_lugar;

        -- Cambio 12: ninguna parada después de la llegada estimada.
        if v_duracion is not null and v_salida is not null and nullif(v_parada ->> 'hora_estimada', '') is not null then
            v_minutos_parada := mod((extract(epoch from ((v_parada ->> 'hora_estimada')::time - v_salida)) / 60)::int + 1440, 1440);
            if v_minutos_parada >= v_duracion then
                raise exception 'La parada % (%) queda después de la llegada estimada (%). Revisa la duración o la hora de la parada.',
                    coalesce(nullif(v_parada ->> 'nombre', ''), 'elegida'),
                    to_char((v_parada ->> 'hora_estimada')::time, 'HH24:MI'),
                    to_char(v_salida + make_interval(mins => v_duracion), 'HH24:MI')
                    using errcode = '23514';
            end if;
        end if;
    end loop;

    if v_id is null then
        insert into public.frecuencias (
            cooperativa_id, origen, destino, origen_canton_id, destino_canton_id, hora,
            precio_base, numero_resolucion, grupo_id, activa, tipo, duracion_minutos
        )
        values (
            p_cooperativa_id, '', '', v_origen, v_destino, (p_datos ->> 'hora')::time,
            (p_datos ->> 'precio_base')::numeric, coalesce(p_datos ->> 'numero_resolucion', ''),
            nullif(p_datos ->> 'grupo_id', '')::uuid, coalesce((p_datos ->> 'activa')::boolean, true), v_tipo,
            v_duracion
        )
        returning id into v_id;
    else
        perform 1
        from public.frecuencias as f
        where f.id = v_id and f.cooperativa_id = p_cooperativa_id
        for update;

        if not found then
            raise exception 'La frecuencia ya no existe. Recarga la página.' using errcode = '40001';
        end if;

        -- Las paradas se reemplazan (primero se quitan para poder cambiar el tipo).
        delete from public.paradas as p where p.frecuencia_id = v_id;

        update public.frecuencias
        set origen_canton_id = v_origen,
            destino_canton_id = v_destino,
            hora = (p_datos ->> 'hora')::time,
            precio_base = (p_datos ->> 'precio_base')::numeric,
            numero_resolucion = coalesce(p_datos ->> 'numero_resolucion', ''),
            grupo_id = nullif(p_datos ->> 'grupo_id', '')::uuid,
            activa = coalesce((p_datos ->> 'activa')::boolean, true),
            tipo = v_tipo,
            duracion_minutos = coalesce(v_duracion, duracion_minutos)
        where id = v_id;
    end if;

    for v_parada in select e.value from jsonb_array_elements(v_paradas) as e loop
        v_orden := v_orden + 1;

        insert into public.paradas (frecuencia_id, canton_id, nombre, hora_estimada, orden)
        values (
            v_id,
            nullif(v_parada ->> 'canton_id', '')::smallint,
            coalesce(v_parada ->> 'nombre', ''),
            nullif(v_parada ->> 'hora_estimada', '')::time,
            v_orden
        );
    end loop;

    return v_id;
end;
$function$;

-- ---------------------------------------------------------------------
-- 3. La regla (interna)
-- ---------------------------------------------------------------------

-- Viajes ya habilitados a un usuario bus entre dos fechas, con su ventana.
-- Lugar: el cantón si se conoce; si no, el texto comparable.
create or replace function public._viajes_del_usuario_bus(p_usuario uuid, p_desde date, p_hasta date)
returns table (
    id uuid, fecha date, hora time, duracion_minutos smallint, estado_operativo text,
    origen text, destino text, lugar_origen text, lugar_destino text,
    inicio timestamp, fin timestamp
)
language sql
stable
security definer
set search_path = ''
as $$
    select v.id, v.fecha, f.hora, f.duracion_minutos, v.estado_operativo::text,
           f.origen::text, f.destino::text,
           coalesce('c' || f.origen_canton_id::text, 't' || public.texto_comparable(f.origen)),
           coalesce('c' || f.destino_canton_id::text, 't' || public.texto_comparable(f.destino)),
           v.fecha + f.hora,
           case when v.estado_operativo = 'finalizado' and v.llegada_real is not null
                then v.llegada_real at time zone 'America/Guayaquil'
                else v.fecha + f.hora + make_interval(mins => f.duracion_minutos)
           end
    from public.viajes as v
    join public.frecuencias as f on f.id = v.frecuencia_id
    where v.usuario_bus_id = p_usuario
      and v.estado_operativo in ('pendiente_inicio', 'en_curso', 'finalizado')
      and v.fecha between p_desde and p_hasta;
$$;

-- Motivo por el que ese usuario bus no puede hacer ese viaje (null = puede).
create or replace function public._cruce_usuario_bus(p_viaje_id uuid, p_usuario uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    v_descanso constant interval := interval '30 minutes';
    t record;
    o record;
    v_texto text;
begin
    if p_viaje_id is null or p_usuario is null then
        return null;
    end if;

    select v.id, v.fecha, f.hora, f.duracion_minutos, f.origen::text as origen, f.destino::text as destino,
           coalesce('c' || f.origen_canton_id::text, 't' || public.texto_comparable(f.origen)) as lugar_origen,
           coalesce('c' || f.destino_canton_id::text, 't' || public.texto_comparable(f.destino)) as lugar_destino,
           v.fecha + f.hora as inicio,
           v.fecha + f.hora + make_interval(mins => f.duracion_minutos) as fin
      into t
    from public.viajes as v
    join public.frecuencias as f on f.id = v.frecuencia_id
    where v.id = p_viaje_id;

    if not found then
        return null;
    end if;

    -- 1. Sin duración no se puede revisar el cruce (solo si tiene otro viaje ese día).
    for o in
        select x.* from public._viajes_del_usuario_bus(p_usuario, t.fecha, t.fecha) as x
        where x.id <> p_viaje_id
        order by x.inicio
    loop
        if t.duracion_minutos is null then
            return format('Falta la duración de la frecuencia %s → %s %s: complétala en Frecuencias.',
                          t.origen, t.destino, to_char(t.hora, 'HH24:MI'));
        end if;
        if o.duracion_minutos is null then
            return format('Falta la duración de la frecuencia %s → %s %s: complétala en Frecuencias.',
                          o.origen, o.destino, to_char(o.hora, 'HH24:MI'));
        end if;
    end loop;

    -- 2. Horarios que se cruzan (más 30 minutos de descanso), también con el
    --    día anterior y el siguiente (viajes que pasan la medianoche).
    if t.fin is not null then
        for o in
            select x.* from public._viajes_del_usuario_bus(p_usuario, t.fecha - 1, t.fecha + 1) as x
            where x.id <> p_viaje_id and x.fin is not null
            order by x.inicio
        loop
            if t.inicio < o.fin + v_descanso and o.inicio < t.fin + v_descanso then
                v_texto := format('Ocupado: %s → %s %s–%s', o.origen, o.destino,
                                  to_char(o.inicio, 'HH24:MI'), to_char(o.fin, 'HH24:MI'));
                if o.fin::date > o.fecha then
                    v_texto := v_texto || ' del día siguiente';
                end if;
                if o.fecha <> t.fecha then
                    v_texto := v_texto || format(' (viaje del %s)', to_char(o.fecha, 'DD/MM'));
                end if;
                if t.inicio >= o.fin or o.inicio >= t.fin then
                    v_texto := v_texto || ' y 30 min de descanso';
                end if;
                return v_texto || '.';
            end if;
        end loop;
    end if;

    -- 3. Mismo día: el anterior llega a donde sale este; este llega a donde sale el siguiente.
    select x.* into o
    from public._viajes_del_usuario_bus(p_usuario, t.fecha, t.fecha) as x
    where x.id <> p_viaje_id and x.inicio < t.inicio
    order by x.inicio desc
    limit 1;

    if found and o.lugar_destino is distinct from t.lugar_origen then
        return format('Su viaje anterior (%s → %s %s) llega a %s y este sale de %s.',
                      o.origen, o.destino, to_char(o.hora, 'HH24:MI'), o.destino, t.origen);
    end if;

    select x.* into o
    from public._viajes_del_usuario_bus(p_usuario, t.fecha, t.fecha) as x
    where x.id <> p_viaje_id and x.inicio > t.inicio
    order by x.inicio
    limit 1;

    if found and t.lugar_destino is distinct from o.lugar_origen then
        return format('Este viaje llega a %s y su siguiente viaje (%s → %s %s) sale de %s.',
                      t.destino, o.origen, o.destino, to_char(o.hora, 'HH24:MI'), o.origen);
    end if;

    return null;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. habilitar_viaje(): + la regla
-- ---------------------------------------------------------------------
create or replace function public.habilitar_viaje(p_viaje_id uuid, p_usuario_bus_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_viaje public.viajes%rowtype;
    v_cooperativa uuid;
    v_usuario_bus_del_bus uuid;
    v_estado_hoja text;
    v_activa boolean;
    v_usuario uuid;
    v_motivo text;
begin
    select v.* into v_viaje
    from public.viajes as v
    where v.id = p_viaje_id
    for update;

    if not found then
        raise exception 'El viaje no existe. Recarga la página.' using errcode = '40001';
    end if;

    select b.cooperativa_id, b.usuario_bus_id into v_cooperativa, v_usuario_bus_del_bus
    from public.buses as b
    where b.id = v_viaje.bus_id;

    perform public.exigir_despachador(v_cooperativa);

    if v_viaje.fecha <> public.fecha_hoy_ecuador() then
        raise exception 'Solo se pueden habilitar los viajes de hoy (%).', to_char(public.fecha_hoy_ecuador(), 'DD/MM/YYYY')
            using errcode = '23514';
    end if;

    if v_viaje.estado_operativo = 'en_curso' then
        raise exception 'El viaje ya está en curso: no se puede cambiar el usuario bus.' using errcode = '23514';
    end if;

    if v_viaje.estado_operativo = 'finalizado' then
        raise exception 'El viaje ya terminó.' using errcode = '23514';
    end if;

    select f.activa into v_activa from public.frecuencias as f where f.id = v_viaje.frecuencia_id;
    if v_activa is not true then
        raise exception 'La frecuencia de este viaje está desactivada.' using errcode = '23514';
    end if;

    if v_viaje.hoja_ruta_id is not null then
        select h.estado into v_estado_hoja from public.hojas_ruta as h where h.id = v_viaje.hoja_ruta_id;
        if v_estado_hoja = 'Cancelado' then
            raise exception 'El viaje está cancelado en la hoja de ruta.' using errcode = '23514';
        end if;
    end if;

    v_usuario := coalesce(p_usuario_bus_id, v_usuario_bus_del_bus);

    if v_usuario is null then
        raise exception 'Elige el usuario bus que hará este viaje (el bus no tiene uno asignado).' using errcode = '23514';
    end if;

    if not exists (
        select 1
        from public.perfiles as p
        join public.cooperativas_usuarios as cu on cu.perfil_id = p.id
        where p.id = v_usuario
          and p.rol = 'bus'
          and p.estado = 'activo'
          and cu.cooperativa_id = v_cooperativa
    ) then
        raise exception 'Ese usuario bus no está activo en la cooperativa del viaje.' using errcode = '23514';
    end if;

    -- Cambio 12: no dos viajes que se crucen (ni de otra ciudad) para la misma
    -- persona. El candado evita que dos oficinistas lo asignen a la vez.
    perform pg_advisory_xact_lock(hashtextextended('habilitar_viaje:' || v_usuario::text, 0));
    v_motivo := public._cruce_usuario_bus(p_viaje_id, v_usuario);
    if v_motivo is not null then
        raise exception 'Ese usuario bus no está disponible para este viaje. %', v_motivo using errcode = '23514';
    end if;

    update public.viajes
    set estado_operativo = 'pendiente_inicio',
        usuario_bus_id = v_usuario,
        habilitado_por = auth.uid(),
        habilitado_en = now()
    where id = p_viaje_id;

    return jsonb_build_object('viaje_id', p_viaje_id, 'estado_operativo', 'pendiente_inicio', 'usuario_bus_id', v_usuario);
end;
$function$;

-- ---------------------------------------------------------------------
-- 5. despacho_del_dia(): + duración, llegada y no disponibles
-- ---------------------------------------------------------------------
create or replace function public.despacho_del_dia(p_cooperativa_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
    v_hoy date := public.fecha_hoy_ecuador();
begin
    perform public.exigir_despachador(p_cooperativa_id);

    return jsonb_build_object(
        'fecha', v_hoy,
        'viajes', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', v.id,
                'fecha', v.fecha,
                'hora', f.hora,
                'origen', f.origen,
                'destino', f.destino,
                'tipo', f.tipo,
                'grupo', g.nombre,
                'estado_hoja', h.estado,
                'estado_operativo', v.estado_operativo,
                'habilitado_en', v.habilitado_en,
                'salida_real', v.salida_real,
                'llegada_real', v.llegada_real,
                -- Cambio 12: duración y llegada aproximada de la frecuencia.
                'duracion_minutos', f.duracion_minutos,
                'llegada_estimada', case when f.duracion_minutos is null then null
                                         else to_char(f.hora + make_interval(mins => f.duracion_minutos), 'HH24:MI') end,
                'bus', jsonb_build_object(
                    'id', b.id, 'numero_interno', b.numero_interno, 'placa', b.placa,
                    'usuario_bus_id', b.usuario_bus_id
                ),
                'usuario_bus', case when ub.id is null then null else jsonb_build_object(
                    'id', ub.id, 'nombres', ub.nombres, 'apellidos', ub.apellidos
                ) end,
                'boletos', (
                    select count(*)
                    from public.boletos as bo
                    where bo.viaje_id = v.id and bo.estado <> 'anulado'
                ),
                -- Cambio 12: quiénes no pueden hacer este viaje y por qué
                -- (solo mientras se puede habilitar o cambiar).
                'no_disponibles', case when v.estado_operativo in ('programado', 'pendiente_inicio') then coalesce((
                    select jsonb_object_agg(pu.id, m.motivo)
                    from public.perfiles as pu
                    join public.cooperativas_usuarios as cu on cu.perfil_id = pu.id
                    cross join lateral (select public._cruce_usuario_bus(v.id, pu.id) as motivo) as m
                    where cu.cooperativa_id = p_cooperativa_id
                      and pu.rol = 'bus'
                      and pu.estado = 'activo'
                      and m.motivo is not null
                ), '{}'::jsonb) else '{}'::jsonb end
            ) order by f.hora, b.numero_interno)
            from public.viajes as v
            join public.frecuencias as f on f.id = v.frecuencia_id
            join public.buses as b on b.id = v.bus_id
            left join public.grupos_bus as g on g.id = f.grupo_id
            left join public.hojas_ruta as h on h.id = v.hoja_ruta_id
            left join public.perfiles as ub on ub.id = v.usuario_bus_id
            where b.cooperativa_id = p_cooperativa_id
              and v.fecha = v_hoy
              and f.activa
        ), '[]'::jsonb),
        'usuarios_bus', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', p.id,
                'nombres', p.nombres,
                'apellidos', p.apellidos,
                'funcion_bus', cu.funcion_bus
            ) order by p.apellidos, p.nombres)
            from public.perfiles as p
            join public.cooperativas_usuarios as cu on cu.perfil_id = p.id
            where cu.cooperativa_id = p_cooperativa_id
              and p.rol = 'bus'
              and p.estado = 'activo'
        ), '[]'::jsonb)
    );
end;
$function$;

-- ---------------------------------------------------------------------
-- 6. mis_avisos(): + «Completa la duración de N frecuencias» (gerente)
-- ---------------------------------------------------------------------
create or replace function public.mis_avisos()
returns table (codigo text, nivel text, mensaje text, cantidad integer, clave text, ref_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    v_usuario uuid := auth.uid();
    v_rol text := public.rol_actual();
    v_perfil public.perfiles%rowtype;
    v_hoy date := public.fecha_hoy_ecuador();
    v_coop record;
begin
    if v_usuario is null or v_rol is null then
        return;
    end if;

    select p.* into v_perfil from public.perfiles as p where p.id = v_usuario;

    if v_perfil.debe_cambiar_contrasena then
        return query select 'contrasena_temporal'::text, 'danger'::text,
            'Cambia tu contraseña temporal por una propia.'::text, 1,
            'contrasena_temporal:' || v_usuario::text, null::uuid;
    end if;

    if not public.cedula_ecuatoriana_valida(coalesce(v_perfil.cedula, ''))
       or not public.texto_de_nombre_valido(coalesce(v_perfil.nombres, ''))
       or not public.texto_de_nombre_valido(coalesce(v_perfil.apellidos, ''))
       or v_perfil.fecha_nacimiento is null then
        return query select 'perfil_incompleto'::text, 'warning'::text,
            case when v_rol = 'cliente'
                 then 'Completa tu perfil (cédula, nombres, apellidos y fecha de nacimiento) para poder comprar boletos.'
                 else 'Completa tu perfil (cédula, nombres, apellidos y fecha de nacimiento).' end,
            1, 'perfil_incompleto:' || v_usuario::text, null::uuid;
    end if;

    -- Compras propias esperando el comprobante (vencen a las 3 horas): una por compra.
    return query
    select 'compra_sin_comprobante'::text, 'warning'::text,
        'Tu compra ' || f.origen || ' → ' || f.destino || ' del ' || to_char(v.fecha, 'DD/MM/YYYY')
        || ' espera el comprobante de pago'
        || coalesce(' (vence a las ' || to_char(c.vence_en at time zone 'America/Guayaquil', 'HH24:MI') || ').', '.'),
        1, 'compra_sin_comprobante:' || c.id::text, c.id
    from public.compras as c
    join public.viajes as v on v.id = c.viaje_id
    join public.frecuencias as f on f.id = v.frecuencia_id
    where c.comprador_id = v_usuario
      and c.estado = 'pendiente_comprobante'
      and (c.vence_en is null or c.vence_en > now())
    order by c.vence_en nulls last, c.creado_en;

    -- Comprobantes por aprobar de su cooperativa (sin contar los propios):
    -- uno por compra; la clave lleva la hora del comprobante.
    if v_rol in ('oficinista', 'cooperativa') then
        return query
        select 'comprobantes_por_aprobar'::text, 'info'::text,
            'Comprobante por aprobar: ' || f.origen || ' → ' || f.destino || ', '
            || to_char(v.fecha, 'DD/MM') || ' ' || to_char(f.hora, 'HH24:MI')
            || ' · $' || to_char(c.total, 'FM999990.00') || '.',
            1,
            'comprobante_por_aprobar:' || c.id::text || ':'
            || coalesce(floor(extract(epoch from c.comprobante_subido_en))::bigint, 0)::text,
            c.id
        from public.compras as c
        join public.viajes as v on v.id = c.viaje_id
        join public.frecuencias as f on f.id = v.frecuencia_id
        where c.estado = 'pendiente_validacion'
          and c.comprador_id is distinct from v_usuario
          and public.es_de_mi_cooperativa(c.cooperativa_id)
        order by c.comprobante_subido_en nulls last;
    end if;

    if v_rol = 'cooperativa' then
        -- Cuenta bancaria sin registrar (sus clientes no pueden transferir).
        return query
        select 'cuenta_pago_faltante'::text, 'warning'::text,
            'Registra tu cuenta bancaria en Mi cooperativa para que tus clientes puedan transferir.'::text,
            1, 'cuenta_pago_faltante:' || c.id::text, c.id
        from public.cooperativas as c
        join public.cooperativas_usuarios as cu on cu.cooperativa_id = c.id
        where cu.perfil_id = v_usuario
          and not exists (select 1 from public.cooperativas_cuenta_pago as cp where cp.cooperativa_id = c.id);

        -- Cambio 12: frecuencias activas sin duración (Despacho la necesita para
        -- no cruzar viajes). La clave lleva cuántas faltan: si cambia, vuelve a salir.
        return query
        select 'frecuencias_sin_duracion'::text, 'warning'::text,
            case when x.n = 1 then 'Completa la duración de 1 frecuencia.'
                 else 'Completa la duración de ' || x.n || ' frecuencias.' end,
            x.n::int, 'frecuencias_sin_duracion:' || x.coop::text || ':' || x.n::text, x.coop
        from (
            select c.id as coop, count(f.id) as n
            from public.cooperativas as c
            join public.cooperativas_usuarios as cu on cu.cooperativa_id = c.id
            join public.frecuencias as f on f.cooperativa_id = c.id and f.activa and f.duracion_minutos is null
            where cu.perfil_id = v_usuario
            group by c.id
        ) as x
        where x.n > 0;

        -- Cupo de destacadas (cambio 5): vence en 7 días o ya venció con destacadas marcadas.
        for v_coop in
            select c.id, c.nombre, c.destacadas_hasta,
                   (select count(*) from public.frecuencias as f where f.cooperativa_id = c.id and f.destacada)::int as usadas
            from public.cooperativas as c
            join public.cooperativas_usuarios as cu on cu.cooperativa_id = c.id
            where cu.perfil_id = v_usuario
              and c.cupo_destacadas > 0
              and c.destacadas_hasta is not null
              and c.destacadas_hasta <= v_hoy + 7
        loop
            if v_coop.destacadas_hasta < v_hoy then
                if v_coop.usadas > 0 then
                    return query select 'destacadas_vencidas'::text, 'warning'::text,
                        'Tu periodo de frecuencias destacadas venció el ' || to_char(v_coop.destacadas_hasta, 'DD/MM/YYYY')
                        || ': ya no salen en la portada. Solicita la renovación al superadministrador.', v_coop.usadas,
                        'destacadas_vencidas:' || v_coop.id::text || ':' || to_char(v_coop.destacadas_hasta, 'YYYY-MM-DD'),
                        v_coop.id;
                end if;
            else
                return query select 'destacadas_por_vencer'::text, 'info'::text,
                    'Tu periodo de frecuencias destacadas vence el ' || to_char(v_coop.destacadas_hasta, 'DD/MM/YYYY')
                    || '. Solicita la renovación al superadministrador.', v_coop.usadas,
                    'destacadas_por_vencer:' || v_coop.id::text || ':' || to_char(v_coop.destacadas_hasta, 'YYYY-MM-DD'),
                    v_coop.id;
            end if;
        end loop;
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 7. Llegada aproximada de una lista de viajes (público)
-- ---------------------------------------------------------------------
create or replace function public.llegadas_de_viajes(p_viaje_ids uuid[])
returns table (viaje_id uuid, llegada text, dia_siguiente boolean)
language sql
stable
security definer
set search_path = ''
as $$
    -- Solo la hora de llegada (sin datos de la frecuencia ni del bus); como
    -- máximo 200 viajes por llamada.
    select v.id,
           to_char(f.hora + make_interval(mins => f.duracion_minutos), 'HH24:MI'),
           (v.fecha + f.hora + make_interval(mins => f.duracion_minutos))::date > v.fecha
    from public.viajes as v
    join public.frecuencias as f on f.id = v.frecuencia_id
    where v.id = any ((coalesce(p_viaje_ids, '{}'::uuid[]))[1:200])
      and f.duracion_minutos is not null;
$$;

-- ---------------------------------------------------------------------
-- 8. historial_ventas(): + id del viaje (nada más cambia)
-- ---------------------------------------------------------------------
create or replace function public.historial_ventas(
    p_cooperativa_id uuid,
    p_canal text default null,
    p_estado text default null,
    p_desde date default null,
    p_hasta date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    v_limite constant integer := 200;
    v_canal text := nullif(trim(coalesce(p_canal, '')), '');
    v_estado text := nullif(trim(coalesce(p_estado, '')), '');
begin
    if auth.uid() is null then
        raise exception 'Inicia sesión.' using errcode = '42501';
    end if;

    if coalesce(public.rol_actual(), '') not in ('oficinista', 'cooperativa')
       or not public.es_de_mi_cooperativa(p_cooperativa_id) then
        raise exception 'Solo el personal de la cooperativa ve su historial de ventas.' using errcode = '42501';
    end if;

    if v_canal is not null and v_canal not in ('APP', 'OFICINA', 'EN_RUTA') then
        raise exception 'Elige un canal de la lista.' using errcode = '22023';
    end if;

    if v_estado is not null and v_estado not in ('aprobada', 'pendiente_validacion', 'pendiente_comprobante', 'rechazada', 'vencida') then
        raise exception 'Elige un estado de la lista.' using errcode = '22023';
    end if;

    if p_desde is not null and p_hasta is not null and p_desde > p_hasta then
        raise exception '«Hasta» no puede ser anterior a «Desde».' using errcode = '22023';
    end if;

    return (
        with base as (
            select co.*,
                   coalesce(co.validado_en, co.creado_en) as momento
            from public.compras as co
            where co.cooperativa_id = p_cooperativa_id
              and (v_canal is null or co.origen = v_canal)
              and (v_estado is null or co.estado = v_estado)
              and (p_desde is null or (coalesce(co.validado_en, co.creado_en) at time zone 'America/Guayaquil')::date >= p_desde)
              and (p_hasta is null or (coalesce(co.validado_en, co.creado_en) at time zone 'America/Guayaquil')::date <= p_hasta)
        ),
        pagina as (
            select * from base order by momento desc, id limit v_limite
        )
        select jsonb_build_object(
            'limite', v_limite,
            'total_registros', (select count(*) from base),
            'total_aprobado', coalesce((select sum(total) from base where estado = 'aprobada'), 0),
            'por_canal', coalesce((
                select jsonb_object_agg(x.origen, jsonb_build_object('ventas', x.ventas, 'total', x.total))
                from (
                    select origen, count(*) filter (where estado = 'aprobada') as ventas,
                           coalesce(sum(total) filter (where estado = 'aprobada'), 0) as total
                    from base group by origen
                ) as x
            ), '{}'::jsonb),
            'ventas', coalesce((
                select jsonb_agg(jsonb_build_object(
                    'id', p.id,
                    'origen', p.origen,
                    'metodo_pago', p.metodo_pago,
                    'estado', p.estado,
                    'total', p.total,
                    'creado_en', p.creado_en,
                    'validado_en', p.validado_en,
                    'momento', p.momento,
                    'motivo_rechazo', p.motivo_rechazo,
                    'viaje', jsonb_build_object(
                        -- Cambio 12: el id, para la llegada aprox. en el boleto impreso.
                        'id', v.id,
                        'fecha', v.fecha, 'hora', f.hora, 'origen', f.origen, 'destino', f.destino,
                        'precio', v.precio,
                        'bus', jsonb_build_object('numero_interno', b.numero_interno, 'placa', b.placa)
                    ),
                    -- Quién: en la aplicación, quien aprobó o rechazó el pago;
                    -- en ventanilla y en ruta, quien vendió o cobró.
                    'responsable', case
                        when p.origen = 'APP' and p.estado in ('aprobada', 'rechazada') then jsonb_build_object(
                            'accion', case when p.estado = 'aprobada' then 'Aprobó' else 'Rechazó' end,
                            'nombre', nullif(trim(coalesce(va.nombres, '') || ' ' || coalesce(va.apellidos, '')), ''))
                        when p.origen = 'OFICINA' then jsonb_build_object(
                            'accion', 'Vendió',
                            'nombre', nullif(trim(coalesce(ve.nombres, '') || ' ' || coalesce(ve.apellidos, '')), ''))
                        when p.origen = 'EN_RUTA' then jsonb_build_object(
                            'accion', 'Cobró en ruta',
                            'nombre', nullif(trim(coalesce(ve.nombres, '') || ' ' || coalesce(ve.apellidos, '')), ''))
                        else null
                    end,
                    'cliente', nullif(trim(coalesce(cl.nombres, '') || ' ' || coalesce(cl.apellidos, '')), ''),
                    'boletos', coalesce((
                        select jsonb_agg(jsonb_build_object(
                            'numero_asiento', bo.numero_asiento,
                            'pasajero_nombres', bo.pasajero_nombres,
                            'pasajero_apellidos', bo.pasajero_apellidos,
                            'pasajero_cedula', bo.pasajero_cedula,
                            'tipo_pasajero', bo.tipo_pasajero,
                            'tipo_nombre', tp.nombre,
                            'descuento', tp.descuento,
                            'precio', bo.precio,
                            'precio_normal', v.precio,
                            'estado', bo.estado,
                            'codigo', bo.codigo
                        ) order by bo.numero_asiento)
                        from public.boletos as bo
                        left join public.tipos_pasajero as tp on tp.codigo = bo.tipo_pasajero
                        where bo.compra_id = p.id
                    ), '[]'::jsonb)
                ) order by p.momento desc, p.id)
                from pagina as p
                join public.viajes as v on v.id = p.viaje_id
                join public.frecuencias as f on f.id = v.frecuencia_id
                join public.buses as b on b.id = v.bus_id
                left join public.perfiles as va on va.id = p.validado_por
                left join public.perfiles as ve on ve.id = p.vendedor_id
                left join public.perfiles as cl on cl.id = p.comprador_id
            ), '[]'::jsonb)
        )
    );
end;
$$;

-- ---------------------------------------------------------------------
-- 9. Permisos
-- ---------------------------------------------------------------------
revoke all on function public._viajes_del_usuario_bus(uuid, date, date) from public, anon, authenticated;
revoke all on function public._cruce_usuario_bus(uuid, uuid) from public, anon, authenticated;

revoke all on function public.guardar_frecuencia(uuid, bigint, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.guardar_frecuencia(uuid, bigint, jsonb, jsonb) to authenticated;

revoke all on function public.habilitar_viaje(uuid, uuid) from public, anon, authenticated;
grant execute on function public.habilitar_viaje(uuid, uuid) to authenticated;

revoke all on function public.despacho_del_dia(uuid) from public, anon, authenticated;
grant execute on function public.despacho_del_dia(uuid) to authenticated;

revoke all on function public.mis_avisos() from public, anon, authenticated;
grant execute on function public.mis_avisos() to authenticated;

revoke all on function public.llegadas_de_viajes(uuid[]) from public, anon, authenticated;
grant execute on function public.llegadas_de_viajes(uuid[]) to anon, authenticated;

revoke all on function public.historial_ventas(uuid, text, text, date, date) from public, anon, authenticated;
grant execute on function public.historial_ventas(uuid, text, text, date, date) to authenticated;

notify pgrst, 'reload schema';

commit;

-- =====================================================================
-- Revisión de SOLO LECTURA (no es parte de la migración): asignaciones que
-- ya existen y hoy no pasarían la regla. No cambia nada; para verlas,
-- quita los comentarios y ejecútala aparte.
-- =====================================================================
-- select v.fecha,
--        to_char(f.hora, 'HH24:MI') as hora,
--        f.origen || ' → ' || f.destino as viaje,
--        trim(coalesce(p.nombres, '') || ' ' || coalesce(p.apellidos, '')) as usuario_bus,
--        v.estado_operativo,
--        public._cruce_usuario_bus(v.id, v.usuario_bus_id) as motivo
-- from public.viajes as v
-- join public.frecuencias as f on f.id = v.frecuencia_id
-- left join public.perfiles as p on p.id = v.usuario_bus_id
-- where v.usuario_bus_id is not null
--   and v.estado_operativo in ('pendiente_inicio', 'en_curso', 'finalizado')
--   and v.fecha >= public.fecha_hoy_ecuador() - 7
--   and public._cruce_usuario_bus(v.id, v.usuario_bus_id) is not null
-- order by v.fecha, f.hora;
