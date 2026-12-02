-- =====================================================================
-- Buses, despacho y viaje: estado operativo, año, tripulación habitual
-- y controlador en viajes
--
-- Requisitos (confirmados):
-- - buses: numero interno pasa a llamarse "Número de unidad / disco" en UI
--   (la columna sigue siendo numero_interno), se agrega anio obligatorio
--   (1990 a año actual+1) y estado_operativo ('activo' por defecto,
--   'en_mantenimiento', 'fuera_de_servicio'). Bus no activo no se usa en
--   generación de hoja de ruta, no aparece en Despacho para habilitar y se
--   muestra con etiqueta en tabla; si tiene viajes futuros generados, avisar
--   cuántos sin borrarlos. No agregar pisos/asientos. Mantener placa, grupo,
--   plantilla, dueño/socio, cuenta del dueño y foto.
-- - Tripulación habitual en Buses: chofer habitual (usuario_bus_id, ya existe)
--   y controlador habitual (controlador_bus_id nuevo). Cada uno de un solo bus.
--   Validar en BD: rol bus, misma cooperativa, función chofer/controlador,
--   activo no requerido para habitual? (se valida pertenencia/función; estado
--   activo se exige al habilitar viaje).
-- - Viaje: guarda chofer (usuario_bus_id) y controlador (controlador_bus_id
--   opcional). En Despacho el oficinista propone habituales; puede cambiarlos
--   o dejar sin controlador. Regla de asignación (cruces, 30 min descanso,
--   ciudad de salida, duración) aplica a ambos con motivo en lista. Chofer y
--   controlador del viaje pueden iniciar, validar QR, vender en ruta, ver
--   manifiesto y reporte; dueño sigue sin vender.
-- - Permisos: despacho_del_dia mantiene lectura para oficinista, cooperativa
--   y administrador; habilitar_viaje y quitar_habilitacion restringen escritura
--   a oficinista y administrador (quitar cooperativa). UI: quitar "Despacho"
--   del menú del gerente; oficinista lo conserva. Gerente sigue viendo
--   "Viajes de hoy" en su panel.
--
-- Esta migración:
-- - Es una sola migración, en transacción, ejecutable dos veces.
-- - Rehace cada función desde su definición actual más reciente.
-- - No cambia asignaciones existentes.
-- - Actualiza permisos y hace notify pgrst.
--
-- IMPORTANTE: revisar antes de aplicar.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Comprobaciones previas
-- ---------------------------------------------------------------------
do $$
declare
    v_faltan text[];
    v_nombre text;
begin
    foreach v_nombre in array array[
        'public.exigir_despachador(uuid)',
        'public.despacho_del_dia(uuid)',
        'public.quitar_habilitacion(uuid)',
        'public._cruce_usuario_bus(uuid, uuid)',
        'public._viajes_del_usuario_bus(uuid, date, date)',
        'public.validar_bus()',
        'public.validar_chofer_habitual_bus()',
        'public.validar_cambio_chofer_habitual()',
        'public._es_chofer_de_cooperativa(uuid, uuid)',
        'public._es_dueno_de_cooperativa(uuid, uuid)',
        'public.impedir_viaje_a_dueno()',
        'public._mi_viaje_asignado(uuid)',
        'public._exigir_lector_del_viaje(uuid)',
        'public.es_viaje_asignado_a_mi(uuid)',
        'public._datos_viaje_operacion(uuid)',
        'public.mis_viajes_de_hoy()',
        'public.iniciar_viaje(uuid)',
        'public.finalizar_viaje(uuid)',
        'public.mapa_del_viaje(uuid)',
        'public.manifiesto_del_viaje(uuid)',
        'public.validar_boleto(uuid, text, uuid)',
        'public.vender_en_ruta(uuid, jsonb, text)',
        'public.recaudacion_en_ruta(uuid)',
        'public.recaudacion_de_cooperativa(uuid, date, date)',
        'public.historial_viajes_bus(date, date)',
        'public.obtener_usuarios_bus_de_cooperativa(uuid)',
        'public.generar_hoja_ruta(uuid, date, date)',
        'public._generar_hoja_ruta(uuid, date, date)',
        'public.mi_panel_bus()',
        'public.recaudacion_dueno(date, date)',
        'public.resumen_panel_gerente(uuid)',
        'public.resumen_panel_oficinista(uuid)',
        'public.mis_avisos()'
    ]
    loop
        if to_regprocedure(v_nombre) is null then
            v_faltan := coalesce(v_faltan, array[]::text[]) || v_nombre;
        end if;
    end loop;

    -- habilitar_viaje: vale la versión de 2 argumentos (antes de esta
    -- migración) o la de 3 (después); así la migración se puede ejecutar dos veces.
    if to_regprocedure('public.habilitar_viaje(uuid, uuid)') is null
       and to_regprocedure('public.habilitar_viaje(uuid, uuid, uuid)') is null then
        v_faltan := coalesce(v_faltan, array[]::text[]) || 'public.habilitar_viaje(uuid, uuid)';
    end if;

    if v_faltan is not null then
        raise exception 'Faltan funciones requeridas antes de esta migración: %', array_to_string(v_faltan, ', ');
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Buses: año, estado operativo y controlador habitual
-- ---------------------------------------------------------------------
alter table public.buses
    add column if not exists anio smallint,
    add column if not exists estado_operativo text,
    add column if not exists controlador_bus_id uuid references public.perfiles (id) on delete set null;

-- Backfill conservador: no cambia asignaciones existentes.
-- Año: NULL en buses existentes queda permitido hasta que el gerente edite?
-- El requisito dice "Año obligatorio (1990 a año actual+1)". Para no romper
-- buses existentes, se asigna un valor por defecto conservador solo cuando
-- falta; la UI lo exigirá en futuras ediciones. Se usa 2000 como valor neutro
-- si no hay dato, pero mejor usar año actual para evitar datos absurdos? No:
-- no inventamos datos. Preferimos dejar NULL? No, la columna debe ser NOT NULL.
-- Usamos 2000 solo para filas existentes sin año; el gerente puede corregirlo.
update public.buses
set anio = 2000
where anio is null;

update public.buses
set estado_operativo = 'activo'
where estado_operativo is null or btrim(estado_operativo) = '';

alter table public.buses
    alter column anio set default 2000,
    alter column anio set not null,
    alter column estado_operativo set default 'activo',
    alter column estado_operativo set not null;

alter table public.buses drop constraint if exists buses_anio_check;
alter table public.buses
    add constraint buses_anio_check check (anio between 1990 and 2100);

alter table public.buses drop constraint if exists buses_estado_operativo_check;
alter table public.buses
    add constraint buses_estado_operativo_check
        check (estado_operativo in ('activo', 'en_mantenimiento', 'fuera_de_servicio'));

comment on column public.buses.anio is
    'Año del bus. Obligatorio; rango de negocio 1990 a año actual+1 (validado en trigger).';
comment on column public.buses.estado_operativo is
    'Estado operativo del bus: activo, en_mantenimiento, fuera_de_servicio. Solo activo se usa en hoja de ruta y despacho.';
comment on column public.buses.controlador_bus_id is
    'Usuario bus con función controlador, habitual del bus. Opcional; máximo un bus por controlador.';

create index if not exists buses_controlador_bus_id_idx
    on public.buses (controlador_bus_id)
    where controlador_bus_id is not null;

-- Un controlador habitual solo puede estar asignado a un bus.
create unique index if not exists buses_controlador_bus_unico
    on public.buses (controlador_bus_id)
    where controlador_bus_id is not null;

-- ---------------------------------------------------------------------
-- 2. Viajes: controlador
-- ---------------------------------------------------------------------
alter table public.viajes
    add column if not exists controlador_bus_id uuid references public.perfiles (id) on delete set null;

comment on column public.viajes.controlador_bus_id is
    'Usuario bus con función controlador asignado al viaje. Opcional.';

create index if not exists viajes_controlador_bus_id_idx
    on public.viajes (controlador_bus_id)
    where controlador_bus_id is not null;

-- ---------------------------------------------------------------------
-- 3. Helpers de tripulación
-- ---------------------------------------------------------------------
create or replace function public._es_controlador_de_cooperativa(p_perfil_id uuid, p_cooperativa_id uuid)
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
          and cu.funcion_bus = 'controlador'
    );
$$;

revoke all on function public._es_controlador_de_cooperativa(uuid, uuid) from public, anon, authenticated;

create or replace function public._es_tripulacion_de_cooperativa(
    p_perfil_id uuid,
    p_cooperativa_id uuid,
    p_funcion text
)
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
          and cu.funcion_bus = p_funcion
    );
$$;

revoke all on function public._es_tripulacion_de_cooperativa(uuid, uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. Validación de buses (def actual: 20261117090000_registro_buses.sql)
--    + año, estado operativo, controlador habitual, chofer/controlador
--    con función correcta y misma cooperativa.
-- ---------------------------------------------------------------------
create or replace function public.validar_bus()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_marca text;
    v_anio_max smallint := (extract(year from (now() at time zone 'America/Guayaquil'))::int + 1)::smallint;
begin
    -- Número interno: sin espacios sobrantes y en mayúsculas. Deja de ser
    -- provisional cuando se cambia.
    new.numero_interno := upper(pg_catalog.regexp_replace(btrim(coalesce(new.numero_interno, '')), '\s+', ' ', 'g'));

    if new.numero_interno = '' then
        raise exception 'Escribe el número interno del bus.' using errcode = '23502';
    end if;

    if tg_op = 'INSERT' then
        new.numero_interno_provisional := false;
    elsif new.numero_interno is distinct from old.numero_interno then
        new.numero_interno_provisional := false;
    end if;

    -- Año obligatorio.
    if new.anio is null then
        raise exception 'Escribe el año del bus.' using errcode = '23502';
    end if;

    if new.anio < 1990 or new.anio > v_anio_max then
        raise exception 'El año del bus debe estar entre 1990 y %.', v_anio_max using errcode = '22023';
    end if;

    -- Estado operativo.
    new.estado_operativo := lower(btrim(coalesce(new.estado_operativo, 'activo')));
    if new.estado_operativo not in ('activo', 'en_mantenimiento', 'fuera_de_servicio') then
        raise exception 'El estado operativo del bus no es válido.' using errcode = '22023';
    end if;

    -- Dueño o socio.
    new.dueno := pg_catalog.regexp_replace(btrim(coalesce(new.dueno, '')), '\s+', ' ', 'g');

    if length(new.dueno) < 2 then
        raise exception 'Escribe el dueño o socio del bus.' using errcode = '23502';
    end if;

    -- Marca de carrocería (obligatoria; "Otro" exige el texto).
    select m.nombre into v_marca
    from public.marcas_carroceria as m
    where m.id = new.marca_carroceria_id;

    if not found then
        raise exception 'Elige la marca de carrocería.' using errcode = '23502';
    end if;

    new.marca_carroceria_otra := nullif(btrim(coalesce(new.marca_carroceria_otra, '')), '');

    if lower(v_marca) = 'otro' then
        if new.marca_carroceria_otra is null then
            raise exception 'Escribe la marca de carrocería.' using errcode = '23502';
        end if;
    else
        new.marca_carroceria_otra := null;
    end if;

    -- La columna anterior conserva el nombre de la marca (reportes).
    new.carroceria := coalesce(new.marca_carroceria_otra, v_marca);

    -- Marca de chasis (opcional; "Otro" exige el texto).
    new.marca_chasis_otra := nullif(btrim(coalesce(new.marca_chasis_otra, '')), '');

    if new.marca_chasis_id is null then
        new.marca_chasis_otra := null;
    else
        select m.nombre into v_marca
        from public.marcas_chasis as m
        where m.id = new.marca_chasis_id;

        if not found then
            raise exception 'La marca de chasis no existe.' using errcode = '23503';
        end if;

        if lower(v_marca) = 'otro' then
            if new.marca_chasis_otra is null then
                raise exception 'Escribe la marca de chasis.' using errcode = '23502';
            end if;
        else
            new.marca_chasis_otra := null;
        end if;
    end if;

    -- Número de chasis (opcional).
    new.chasis := nullif(btrim(coalesce(new.chasis, '')), '');

    -- Plantilla: obligatoria en un bus nuevo y no se puede quitar.
    if new.plantilla_id is null
       and (tg_op = 'INSERT' or old.plantilla_id is not null) then
        raise exception 'Elige la plantilla de asientos del bus.' using errcode = '23502';
    end if;

    -- Usuario bus chofer habitual: rol 'bus' y de la misma cooperativa.
    if new.usuario_bus_id is not null
       and (tg_op = 'INSERT'
            or new.usuario_bus_id is distinct from old.usuario_bus_id
            or new.cooperativa_id is distinct from old.cooperativa_id)
       and not exists (
           select 1
           from public.perfiles as p
           join public.cooperativas_usuarios as cu
               on cu.perfil_id = p.id
              and cu.cooperativa_id = new.cooperativa_id
           where p.id = new.usuario_bus_id
             and p.rol = 'bus'
       ) then
        raise exception 'El usuario bus elegido no pertenece a la cooperativa.' using errcode = '23503';
    end if;

    -- Controlador habitual: rol 'bus' y de la misma cooperativa.
    if new.controlador_bus_id is not null
       and (tg_op = 'INSERT'
            or new.controlador_bus_id is distinct from old.controlador_bus_id
            or new.cooperativa_id is distinct from old.cooperativa_id)
       and not exists (
           select 1
           from public.perfiles as p
           join public.cooperativas_usuarios as cu
               on cu.perfil_id = p.id
              and cu.cooperativa_id = new.cooperativa_id
           where p.id = new.controlador_bus_id
             and p.rol = 'bus'
       ) then
        raise exception 'El controlador elegido no pertenece a la cooperativa.' using errcode = '23503';
    end if;

    -- No permitir la misma persona como chofer y controlador habitual del mismo bus.
    if new.usuario_bus_id is not null and new.controlador_bus_id is not null
       and new.usuario_bus_id = new.controlador_bus_id then
        raise exception 'El chofer y el controlador habitual del bus no pueden ser la misma persona.' using errcode = '23514';
    end if;

    -- Foto: dentro de la carpeta de la cooperativa del bus.
    new.foto_ruta := nullif(btrim(coalesce(new.foto_ruta, '')), '');

    if new.foto_ruta is not null
       and new.foto_ruta not like new.cooperativa_id::text || '/%' then
        raise exception 'La foto no pertenece a la cooperativa del bus.' using errcode = '42501';
    end if;

    return new;
end;
$function$;

-- ---------------------------------------------------------------------
-- 5. Chofer habitual: definición actual 20261209110000_chofer_habitual.sql
--    (sin cambios de lógica, se mantiene por idempotencia y claridad)
-- ---------------------------------------------------------------------
create or replace function public.validar_chofer_habitual_bus()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
    if new.usuario_bus_id is not null
       and (tg_op = 'INSERT'
            or new.usuario_bus_id is distinct from old.usuario_bus_id
            or new.cooperativa_id is distinct from old.cooperativa_id)
       and not public._es_chofer_de_cooperativa(new.usuario_bus_id, new.cooperativa_id) then
        raise exception 'El chofer habitual debe ser un usuario bus con función chofer de la cooperativa del bus.'
            using errcode = '23503';
    end if;

    return new;
end;
$function$;

revoke all on function public.validar_chofer_habitual_bus() from public, anon, authenticated;

drop trigger if exists buses_validar_chofer on public.buses;
create trigger buses_validar_chofer
    before insert or update of usuario_bus_id, cooperativa_id
    on public.buses
    for each row
    execute function public.validar_chofer_habitual_bus();

create or replace function public.validar_cambio_chofer_habitual()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_buses text;
begin
    if old.funcion_bus = 'chofer'
       and (new.funcion_bus is distinct from 'chofer'
            or new.cooperativa_id is distinct from old.cooperativa_id
            or new.perfil_id is distinct from old.perfil_id) then
        select string_agg(b.numero_interno || ' (' || b.placa || ')', ', ' order by b.numero_interno)
          into v_buses
        from public.buses as b
        where b.usuario_bus_id = old.perfil_id
          and b.cooperativa_id = old.cooperativa_id;

        if v_buses is not null then
            raise exception 'Es el chofer habitual del bus %. Primero quítalo de ese bus en «Buses» y luego cambia su función.', v_buses
                using errcode = '23503';
        end if;
    end if;

    return new;
end;
$function$;

revoke all on function public.validar_cambio_chofer_habitual() from public, anon, authenticated;

drop trigger if exists cooperativas_usuarios_chofer_habitual on public.cooperativas_usuarios;
create trigger cooperativas_usuarios_chofer_habitual
    before update of funcion_bus, cooperativa_id, perfil_id
    on public.cooperativas_usuarios
    for each row
    execute function public.validar_cambio_chofer_habitual();

-- ---------------------------------------------------------------------
-- 6. Controlador habitual: misma regla que chofer, por función controlador
-- ---------------------------------------------------------------------
create or replace function public.validar_controlador_habitual_bus()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
    if new.controlador_bus_id is not null
       and (tg_op = 'INSERT'
            or new.controlador_bus_id is distinct from old.controlador_bus_id
            or new.cooperativa_id is distinct from old.cooperativa_id)
       and not public._es_controlador_de_cooperativa(new.controlador_bus_id, new.cooperativa_id) then
        raise exception 'El controlador habitual debe ser un usuario bus con función controlador de la cooperativa del bus.'
            using errcode = '23503';
    end if;

    return new;
end;
$function$;

revoke all on function public.validar_controlador_habitual_bus() from public, anon, authenticated;

drop trigger if exists buses_validar_controlador on public.buses;
create trigger buses_validar_controlador
    before insert or update of controlador_bus_id, cooperativa_id
    on public.buses
    for each row
    execute function public.validar_controlador_habitual_bus();

create or replace function public.validar_cambio_controlador_habitual()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_buses text;
begin
    if old.funcion_bus = 'controlador'
       and (new.funcion_bus is distinct from 'controlador'
            or new.cooperativa_id is distinct from old.cooperativa_id
            or new.perfil_id is distinct from old.perfil_id) then
        select string_agg(b.numero_interno || ' (' || b.placa || ')', ', ' order by b.numero_interno)
          into v_buses
        from public.buses as b
        where b.controlador_bus_id = old.perfil_id
          and b.cooperativa_id = old.cooperativa_id;

        if v_buses is not null then
            raise exception 'Es el controlador habitual del bus %. Primero quítalo de ese bus en «Buses» y luego cambia su función.', v_buses
                using errcode = '23503';
        end if;
    end if;

    return new;
end;
$function$;

revoke all on function public.validar_cambio_controlador_habitual() from public, anon, authenticated;

drop trigger if exists cooperativas_usuarios_controlador_habitual on public.cooperativas_usuarios;
create trigger cooperativas_usuarios_controlador_habitual
    before update of funcion_bus, cooperativa_id, perfil_id
    on public.cooperativas_usuarios
    for each row
    execute function public.validar_cambio_controlador_habitual();

-- ---------------------------------------------------------------------
-- 7. Viajes: controlador no puede ser dueño; debe ser controlador de la coop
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
    if tg_op = 'UPDATE'
       and new.usuario_bus_id is not distinct from old.usuario_bus_id
       and new.controlador_bus_id is not distinct from old.controlador_bus_id then
        return new;
    end if;

    select b.cooperativa_id into v_cooperativa from public.buses as b where b.id = new.bus_id;

    if new.usuario_bus_id is not null
       and (tg_op = 'INSERT' or new.usuario_bus_id is distinct from old.usuario_bus_id)
       and public._es_dueno_de_cooperativa(new.usuario_bus_id, v_cooperativa) then
        raise exception 'El dueño no conduce ni vende: habilita el viaje a un chofer o un controlador.' using errcode = '23514';
    end if;

    if new.controlador_bus_id is not null
       and (tg_op = 'INSERT' or new.controlador_bus_id is distinct from old.controlador_bus_id) then
        if public._es_dueno_de_cooperativa(new.controlador_bus_id, v_cooperativa) then
            raise exception 'El dueño no puede ser controlador del viaje.' using errcode = '23514';
        end if;

        if not public._es_controlador_de_cooperativa(new.controlador_bus_id, v_cooperativa) then
            raise exception 'El controlador del viaje debe ser un usuario bus con función controlador de la cooperativa.' using errcode = '23514';
        end if;
    end if;

    if new.usuario_bus_id is not null and new.controlador_bus_id is not null
       and new.usuario_bus_id = new.controlador_bus_id then
        raise exception 'El chofer y el controlador del viaje no pueden ser la misma persona.' using errcode = '23514';
    end if;

    return new;
end;
$$;

drop trigger if exists viajes_no_a_dueno on public.viajes;
create trigger viajes_no_a_dueno
    before insert or update of usuario_bus_id, controlador_bus_id on public.viajes
    for each row execute function public.impedir_viaje_a_dueno();

-- ---------------------------------------------------------------------
-- 8. Permisos de despacho: lectura vs escritura
--    - exigir_lector_despacho: oficinista, cooperativa, administrador
--    - exigir_despachador: oficinista, administrador (escritura)
-- ---------------------------------------------------------------------
create or replace function public.exigir_lector_despacho(p_cooperativa_id uuid)
returns void
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
    if auth.uid() is null then
        raise exception 'Inicia sesión.' using errcode = '42501';
    end if;

    if public.rol_actual() is distinct from 'administrador'
       and not (
           public.rol_actual() in ('oficinista', 'cooperativa')
           and public.es_de_mi_cooperativa(p_cooperativa_id)
       ) then
        raise exception 'No tienes permiso para ver el despacho de esta cooperativa.' using errcode = '42501';
    end if;
end;
$function$;

create or replace function public.exigir_despachador(p_cooperativa_id uuid)
returns void
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
    if auth.uid() is null then
        raise exception 'Inicia sesión.' using errcode = '42501';
    end if;

    if public.rol_actual() is distinct from 'administrador'
       and not (
           public.rol_actual() = 'oficinista'
           and public.es_de_mi_cooperativa(p_cooperativa_id)
       ) then
        raise exception 'No tienes permiso para despachar los viajes de esta cooperativa.' using errcode = '42501';
    end if;
end;
$function$;

-- ---------------------------------------------------------------------
-- 9. Regla de asignación: aplica a chofer y controlador
--    Def actual: 20261214090000_duracion_y_regla_despacho.sql
-- ---------------------------------------------------------------------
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
    where (v.usuario_bus_id = p_usuario or v.controlador_bus_id = p_usuario)
      and v.estado_operativo in ('pendiente_inicio', 'en_curso', 'finalizado')
      and v.fecha between p_desde and p_hasta;
$$;

-- _cruce_usuario_bus mantiene la misma firma/lógica; al consultar
-- _viajes_del_usuario_bus ya considera chofer o controlador.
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
-- 10. habilitar_viaje(): chofer + controlador opcional, reglas, bus activo
--     Def actual: 20261214090000_duracion_y_regla_despacho.sql
--     Se borra la versión de 2 argumentos: con la nueva de 3 (con valores por
--     defecto) Postgres dejaría las dos y las llamadas de 2 argumentos podrían
--     resolverse a la vieja, sin controlador.
-- ---------------------------------------------------------------------
drop function if exists public.habilitar_viaje(uuid, uuid);

create or replace function public.habilitar_viaje(
    p_viaje_id uuid,
    p_usuario_bus_id uuid default null,
    p_controlador_bus_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_viaje public.viajes%rowtype;
    v_cooperativa uuid;
    v_chofer_habitual uuid;
    v_controlador_habitual uuid;
    v_estado_bus text;
    v_estado_hoja text;
    v_activa boolean;
    v_chofer uuid;
    v_controlador uuid;
    v_motivo text;
begin
    select v.* into v_viaje
    from public.viajes as v
    where v.id = p_viaje_id
    for update;

    if not found then
        raise exception 'El viaje no existe. Recarga la página.' using errcode = '40001';
    end if;

    select b.cooperativa_id, b.usuario_bus_id, b.controlador_bus_id, b.estado_operativo
      into v_cooperativa, v_chofer_habitual, v_controlador_habitual, v_estado_bus
    from public.buses as b
    where b.id = v_viaje.bus_id;

    perform public.exigir_despachador(v_cooperativa);

    if v_viaje.fecha <> public.fecha_hoy_ecuador() then
        raise exception 'Solo se pueden habilitar los viajes de hoy (%).', to_char(public.fecha_hoy_ecuador(), 'DD/MM/YYYY')
            using errcode = '23514';
    end if;

    if v_viaje.estado_operativo = 'en_curso' then
        raise exception 'El viaje ya está en curso: no se puede cambiar la tripulación.' using errcode = '23514';
    end if;

    if v_viaje.estado_operativo = 'finalizado' then
        raise exception 'El viaje ya terminó.' using errcode = '23514';
    end if;

    if v_estado_bus is distinct from 'activo' then
        raise exception 'El bus no está activo (%). Cámbialo a activo o asigna otro bus.',
            case v_estado_bus
                when 'en_mantenimiento' then 'en mantenimiento'
                when 'fuera_de_servicio' then 'fuera de servicio'
                else coalesce(v_estado_bus, 'sin estado')
            end
            using errcode = '23514';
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

    v_chofer := coalesce(p_usuario_bus_id, v_chofer_habitual);
    v_controlador := coalesce(p_controlador_bus_id, v_controlador_habitual);

    if v_chofer is null then
        raise exception 'Elige el chofer que hará este viaje (el bus no tiene chofer habitual).' using errcode = '23514';
    end if;

    if v_controlador is not null and v_chofer = v_controlador then
        raise exception 'El chofer y el controlador del viaje no pueden ser la misma persona.' using errcode = '23514';
    end if;

    if not exists (
        select 1
        from public.perfiles as p
        join public.cooperativas_usuarios as cu on cu.perfil_id = p.id
        where p.id = v_chofer
          and p.rol = 'bus'
          and p.estado = 'activo'
          and cu.cooperativa_id = v_cooperativa
          and cu.funcion_bus = 'chofer'
    ) then
        raise exception 'El chofer elegido no está activo con función chofer en la cooperativa del viaje.' using errcode = '23514';
    end if;

    if v_controlador is not null and not exists (
        select 1
        from public.perfiles as p
        join public.cooperativas_usuarios as cu on cu.perfil_id = p.id
        where p.id = v_controlador
          and p.rol = 'bus'
          and p.estado = 'activo'
          and cu.cooperativa_id = v_cooperativa
          and cu.funcion_bus = 'controlador'
    ) then
        raise exception 'El controlador elegido no está activo con función controlador en la cooperativa del viaje.' using errcode = '23514';
    end if;

    -- Regla de asignación: chofer y controlador. Candados por persona.
    perform pg_advisory_xact_lock(hashtextextended('habilitar_viaje:' || v_chofer::text, 0));
    v_motivo := public._cruce_usuario_bus(p_viaje_id, v_chofer);
    if v_motivo is not null then
        raise exception 'El chofer no está disponible para este viaje. %', v_motivo using errcode = '23514';
    end if;

    if v_controlador is not null then
        perform pg_advisory_xact_lock(hashtextextended('habilitar_viaje:' || v_controlador::text, 0));
        v_motivo := public._cruce_usuario_bus(p_viaje_id, v_controlador);
        if v_motivo is not null then
            raise exception 'El controlador no está disponible para este viaje. %', v_motivo using errcode = '23514';
        end if;
    end if;

    update public.viajes
    set estado_operativo = 'pendiente_inicio',
        usuario_bus_id = v_chofer,
        controlador_bus_id = v_controlador,
        habilitado_por = auth.uid(),
        habilitado_en = now()
    where id = p_viaje_id;

    return jsonb_build_object(
        'viaje_id', p_viaje_id,
        'estado_operativo', 'pendiente_inicio',
        'usuario_bus_id', v_chofer,
        'controlador_bus_id', v_controlador
    );
end;
$function$;

create or replace function public.quitar_habilitacion(p_viaje_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_estado text;
    v_cooperativa uuid;
begin
    select v.estado_operativo, b.cooperativa_id into v_estado, v_cooperativa
    from public.viajes as v
    join public.buses as b on b.id = v.bus_id
    where v.id = p_viaje_id
    for update of v;

    if not found then
        raise exception 'El viaje no existe. Recarga la página.' using errcode = '40001';
    end if;

    perform public.exigir_despachador(v_cooperativa);

    if v_estado <> 'pendiente_inicio' then
        raise exception 'Solo se puede quitar la habilitación de un viaje pendiente de inicio.' using errcode = '23514';
    end if;

    update public.viajes
    set estado_operativo = 'programado',
        usuario_bus_id = null,
        controlador_bus_id = null,
        habilitado_por = null,
        habilitado_en = null
    where id = p_viaje_id;

    return jsonb_build_object('viaje_id', p_viaje_id, 'estado_operativo', 'programado');
end;
$function$;

-- ---------------------------------------------------------------------
-- 11. despacho_del_dia(): lectura para gerente/oficinista/admin,
--     incluye controlador, bus activo solo para habilitar en UI (se filtran
--     buses no activos de la lista operable), y no_disponibles por persona.
--     Def actual: 20261214090000_duracion_y_regla_despacho.sql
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
    perform public.exigir_lector_despacho(p_cooperativa_id);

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
                'duracion_minutos', f.duracion_minutos,
                'llegada_estimada', case when f.duracion_minutos is null then null
                                         else to_char(f.hora + make_interval(mins => f.duracion_minutos), 'HH24:MI') end,
                'bus', jsonb_build_object(
                    'id', b.id, 'numero_interno', b.numero_interno, 'placa', b.placa,
                    'estado_operativo', b.estado_operativo,
                    'usuario_bus_id', b.usuario_bus_id,
                    'controlador_bus_id', b.controlador_bus_id
                ),
                'usuario_bus', case when ub.id is null then null else jsonb_build_object(
                    'id', ub.id, 'nombres', ub.nombres, 'apellidos', ub.apellidos
                ) end,
                'controlador_bus', case when cb.id is null then null else jsonb_build_object(
                    'id', cb.id, 'nombres', cb.nombres, 'apellidos', cb.apellidos
                ) end,
                'boletos', (
                    select count(*)
                    from public.boletos as bo
                    where bo.viaje_id = v.id and bo.estado <> 'anulado'
                ),
                'no_disponibles', case when v.estado_operativo in ('programado', 'pendiente_inicio') then coalesce((
                    select jsonb_object_agg(pu.id, m.motivo)
                    from public.perfiles as pu
                    join public.cooperativas_usuarios as cu on cu.perfil_id = pu.id
                    cross join lateral (select public._cruce_usuario_bus(v.id, pu.id) as motivo) as m
                    where cu.cooperativa_id = p_cooperativa_id
                      and pu.rol = 'bus'
                      and pu.estado = 'activo'
                      and cu.funcion_bus in ('chofer', 'controlador')
                      and m.motivo is not null
                ), '{}'::jsonb) else '{}'::jsonb end
            ) order by f.hora, b.numero_interno)
            from public.viajes as v
            join public.frecuencias as f on f.id = v.frecuencia_id
            join public.buses as b on b.id = v.bus_id
            left join public.grupos_bus as g on g.id = f.grupo_id
            left join public.hojas_ruta as h on h.id = v.hoja_ruta_id
            left join public.perfiles as ub on ub.id = v.usuario_bus_id
            left join public.perfiles as cb on cb.id = v.controlador_bus_id
            where b.cooperativa_id = p_cooperativa_id
              and v.fecha = v_hoy
              and f.activa
              and b.estado_operativo = 'activo'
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

create or replace function public.validar_boleto(
    p_viaje_id uuid,
    p_codigo text default null,
    p_boleto_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_viaje public.viajes%rowtype;
    v_codigo text := upper(regexp_replace(coalesce(p_codigo, ''), '\s', '', 'g'));
    v_boleto public.boletos%rowtype;
    v_compra public.compras%rowtype;
    v_cooperativa uuid;
    v_otro text;
    v_resultado text;
    v_mensaje text;
    v_datos jsonb;
begin
    v_viaje := public._mi_viaje_asignado(p_viaje_id);
    perform public._exigir_viaje_en_curso(v_viaje.estado_operativo);

    if p_boleto_id is null then
        if v_codigo = '' then
            raise exception 'Escanea el código QR o escribe el código del boleto.' using errcode = '23514';
        end if;

        if v_codigo ~ '^[0-9A-F]{10}$' then
            v_codigo := 'MP-' || v_codigo;
        end if;

        if length(v_codigo) > 40 then
            raise exception 'El código del boleto no es válido (ejemplo: MP-1A2B3C4D5E).' using errcode = '23514';
        end if;

        select bo.* into v_boleto from public.boletos as bo where bo.codigo = v_codigo for update;
    else
        select bo.* into v_boleto from public.boletos as bo where bo.id = p_boleto_id for update;
    end if;

    if not found then
        return jsonb_build_object(
            'resultado', 'no_existe',
            'mensaje', case when p_boleto_id is null
                then format('No existe un boleto con el código %s. Revisa el código o busca por cédula.', v_codigo)
                else 'Ese boleto ya no existe. Actualiza el manifiesto.' end,
            'boleto', null
        );
    end if;

    select co.* into v_compra from public.compras as co where co.id = v_boleto.compra_id;

    select b.cooperativa_id into v_cooperativa from public.buses as b where b.id = v_viaje.bus_id;

    if v_boleto.viaje_id <> p_viaje_id then
        select format('%s → %s, %s a las %s', f.origen, f.destino, to_char(v.fecha, 'DD/MM/YYYY'), to_char(f.hora, 'HH24:MI'))
          into v_otro
        from public.viajes as v
        join public.frecuencias as f on f.id = v.frecuencia_id
        where v.id = v_boleto.viaje_id;

        return jsonb_build_object(
            'resultado', 'otro_viaje',
            'mensaje', case when v_compra.cooperativa_id = v_cooperativa
                then format('Este boleto es de otro viaje: %s (asiento %s). No puede abordar este bus.', v_otro, v_boleto.numero_asiento)
                else 'Este boleto es de otro viaje de otra cooperativa. No puede abordar este bus.' end,
            'boleto', null
        );
    end if;

    if v_boleto.estado = 'anulado' then
        v_resultado := 'anulado';
        v_mensaje := 'Este boleto fue anulado'
            || case v_compra.estado
                   when 'vencida' then ' (la reserva venció sin pago)'
                   when 'rechazada' then ' (la oficina rechazó el pago)'
                   else '' end
            || '. No puede abordar.';
    elsif v_boleto.estado = 'reservado' or v_compra.estado <> 'aprobada' then
        v_resultado := 'no_pagado';
        v_mensaje := 'Este boleto no está pagado: '
            || case v_compra.estado
                   when 'pendiente_comprobante' then 'el cliente aún no sube el comprobante de pago.'
                   when 'pendiente_validacion' then 'la oficina aún no valida el comprobante.'
                   else 'el pago no fue aprobado.' end
            || ' No puede abordar hasta que se apruebe.';
    elsif v_boleto.estado = 'abordado' then
        v_resultado := 'ya_abordo';
        v_mensaje := format('Este pasajero ya abordó a las %s.',
            to_char(v_boleto.abordado_en at time zone 'America/Guayaquil', 'HH24:MI'));
    else
        update public.boletos
        set estado = 'abordado',
            abordado_en = now(),
            abordado_por = auth.uid()
        where id = v_boleto.id
        returning * into v_boleto;

        v_resultado := 'abordado';
        v_mensaje := format('Puede abordar. Asiento %s.', v_boleto.numero_asiento);
    end if;

    select jsonb_build_object(
        'id', v_boleto.id,
        'codigo', v_boleto.codigo,
        'numero_asiento', v_boleto.numero_asiento,
        'cedula', v_boleto.pasajero_cedula,
        'nombres', v_boleto.pasajero_nombres,
        'apellidos', v_boleto.pasajero_apellidos,
        'tipo', v_boleto.tipo_pasajero,
        'tarifa', tp.nombre,
        'descuento', tp.descuento,
        'precio', v_boleto.precio,
        'estado', v_boleto.estado,
        'abordado_en', v_boleto.abordado_en,
        'origen', v_compra.origen
    ) into v_datos
    from public.tipos_pasajero as tp
    where tp.codigo = v_boleto.tipo_pasajero;

    return jsonb_build_object('resultado', v_resultado, 'mensaje', v_mensaje, 'boleto', v_datos);
end;
$function$;

create or replace function public.vender_en_ruta(p_viaje_id uuid, p_pasajeros jsonb, p_parada text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_usuario uuid := auth.uid();
    v_viaje public.viajes%rowtype;
    v_cooperativa uuid;
    v_parada text := btrim(coalesce(p_parada, ''));
    v_parada_id bigint;
    v_parada_nombre text;
    v_preparado jsonb;
    v_compra uuid;
    v_pasajero jsonb;
    v_boletos jsonb;
begin
    v_viaje := public._mi_viaje_asignado(p_viaje_id);
    perform public._exigir_viaje_en_curso(v_viaje.estado_operativo);

    select b.cooperativa_id into v_cooperativa from public.buses as b where b.id = v_viaje.bus_id;

    if v_parada = '' then
        raise exception 'Elige la parada donde sube el pasajero.' using errcode = '23514';
    end if;

    if v_parada = 'origen' then
        select f.origen into v_parada_nombre from public.frecuencias as f where f.id = v_viaje.frecuencia_id;
    elsif v_parada ~ '^[0-9]{1,18}$' then
        select p.id, p.nombre into v_parada_id, v_parada_nombre
        from public.paradas as p
        where p.id = v_parada::bigint
          and p.frecuencia_id = v_viaje.frecuencia_id;
    end if;

    if v_parada_nombre is null then
        raise exception 'Esa parada no pertenece a la ruta de este viaje. Actualiza la página.' using errcode = '23514';
    end if;

    v_parada_nombre := left(btrim(v_parada_nombre), 80);

    v_preparado := public._preparar_pasajeros(p_viaje_id, p_pasajeros);

    insert into public.compras (
        viaje_id, cooperativa_id, vendedor_id, metodo_pago, estado, origen,
        subtotal, descuento, total, validado_por, validado_en
    )
    values (
        p_viaje_id, v_cooperativa, v_usuario, 'efectivo', 'aprobada', 'EN_RUTA',
        (v_preparado ->> 'subtotal')::numeric,
        (v_preparado ->> 'descuento')::numeric,
        (v_preparado ->> 'total')::numeric,
        v_usuario, now()
    )
    returning id into v_compra;

    v_boletos := '[]'::jsonb;

    for v_pasajero in select * from jsonb_array_elements(v_preparado -> 'pasajeros')
    loop
        insert into public.boletos (
            compra_id, viaje_id, numero_asiento, pasajero_cedula, pasajero_nombres,
            pasajero_apellidos, tipo_pasajero, precio, estado, codigo,
            abordado_en, abordado_por, parada_id, parada_subida
        )
        values (
            v_compra, p_viaje_id,
            (v_pasajero ->> 'numero_asiento')::smallint,
            v_pasajero ->> 'cedula',
            v_pasajero ->> 'nombres',
            v_pasajero ->> 'apellidos',
            v_pasajero ->> 'tipo',
            (v_pasajero ->> 'precio')::numeric,
            'abordado',
            public._codigo_boleto(),
            now(),
            v_usuario,
            v_parada_id,
            v_parada_nombre
        )
        returning jsonb_build_object(
            'id', id, 'codigo', codigo, 'numero_asiento', numero_asiento,
            'cedula', pasajero_cedula, 'nombres', pasajero_nombres, 'apellidos', pasajero_apellidos,
            'tipo', tipo_pasajero, 'precio', precio, 'estado', estado,
            'abordado_en', abordado_en, 'parada_subida', parada_subida
        ) into v_pasajero;

        v_boletos := v_boletos || jsonb_build_array(v_pasajero);
    end loop;

    return jsonb_build_object(
        'compra_id', v_compra,
        'total', (v_preparado ->> 'total')::numeric,
        'boletos', v_boletos
    );
exception
    when unique_violation then
        raise exception 'Uno o más asientos acaban de ser ocupados. Actualiza el mapa e inténtalo de nuevo.' using errcode = '23505';
end;
$function$;

create or replace function public.recaudacion_en_ruta(p_viaje_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
    v_viaje jsonb;
begin
    perform public._exigir_lector_del_viaje(p_viaje_id);
    v_viaje := public._datos_viaje_operacion(p_viaje_id);

    return jsonb_build_object(
        'viaje', v_viaje,
        'totales', jsonb_build_object(
            'boletos', coalesce((
                select count(*)
                from public.boletos as bo
                join public.compras as co on co.id = bo.compra_id
                where bo.viaje_id = p_viaje_id
                  and co.origen = 'EN_RUTA'
                  and co.estado = 'aprobada'
                  and bo.estado in ('emitido', 'abordado')
            ), 0),
            'efectivo', coalesce((
                select sum(bo.precio)
                from public.boletos as bo
                join public.compras as co on co.id = bo.compra_id
                where bo.viaje_id = p_viaje_id
                  and co.origen = 'EN_RUTA'
                  and co.estado = 'aprobada'
                  and bo.estado in ('emitido', 'abordado')
            ), 0)
        ),
        'boletos', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', bo.id,
                'codigo', bo.codigo,
                'numero_asiento', bo.numero_asiento,
                'cedula', bo.pasajero_cedula,
                'nombres', bo.pasajero_nombres,
                'apellidos', bo.pasajero_apellidos,
                'tipo', bo.tipo_pasajero,
                'tarifa', tp.nombre,
                'descuento', tp.descuento,
                'precio', bo.precio,
                'parada_subida', bo.parada_subida,
                'abordado_en', bo.abordado_en
            ) order by bo.abordado_en, bo.numero_asiento)
            from public.boletos as bo
            join public.compras as co on co.id = bo.compra_id
            left join public.tipos_pasajero as tp on tp.codigo = bo.tipo_pasajero
            where bo.viaje_id = p_viaje_id
              and co.origen = 'EN_RUTA'
              and co.estado = 'aprobada'
              and bo.estado in ('emitido', 'abordado')
        ), '[]'::jsonb)
    );
end;
$function$;

create or replace function public.recaudacion_de_cooperativa(p_cooperativa_id uuid, p_desde date, p_hasta date)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
    perform public.exigir_lector_despacho(p_cooperativa_id);
    perform public._revisar_rango_fechas(p_desde, p_hasta);

    return jsonb_build_object(
        'desde', p_desde,
        'hasta', p_hasta,
        'viajes', coalesce((
            select jsonb_agg(public._datos_viaje_operacion(v.id) order by v.fecha desc, f.hora desc)
            from public.viajes as v
            join public.frecuencias as f on f.id = v.frecuencia_id
            join public.buses as b on b.id = v.bus_id
            where b.cooperativa_id = p_cooperativa_id
              and v.fecha between p_desde and p_hasta
              and v.estado_operativo in ('en_curso', 'finalizado')
        ), '[]'::jsonb)
    );
end;
$function$;

create or replace function public.historial_viajes_bus(p_desde date, p_hasta date)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
    if auth.uid() is null or public.rol_actual() is distinct from 'bus' then
        raise exception 'Solo un usuario bus tiene historial de viajes.' using errcode = '42501';
    end if;

    perform public._revisar_rango_fechas(p_desde, p_hasta);

    return jsonb_build_object(
        'desde', p_desde,
        'hasta', p_hasta,
        'viajes', coalesce((
            select jsonb_agg(public._datos_viaje_operacion(v.id) order by v.fecha desc, f.hora desc)
            from public.viajes as v
            join public.frecuencias as f on f.id = v.frecuencia_id
            where (v.usuario_bus_id = auth.uid() or v.controlador_bus_id = auth.uid())
              and v.fecha between p_desde and p_hasta
              and v.estado_operativo <> 'programado'
        ), '[]'::jsonb)
    );
end;
$function$;

-- ---------------------------------------------------------------------
-- 13. Obtener usuarios bus: incluye habitual de controlador para UI
--     Def actual: 20261118090000_personal_cooperativa.sql
-- ---------------------------------------------------------------------
create or replace function public.obtener_usuarios_bus_de_cooperativa(p_cooperativa_id uuid)
returns table (
    id uuid, nombres text, apellidos text, cedula text, estado text,
    telefono text, funcion_bus text, buses_asignados text
)
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
    if public.rol_actual() is distinct from 'administrador'
       and not (
           public.rol_actual() = 'cooperativa'
           and public.es_de_mi_cooperativa(p_cooperativa_id)
       ) then
        raise exception 'No tienes permiso para ver este personal.'
            using errcode = '42501';
    end if;

    return query
    select p.id, p.nombres::text, p.apellidos::text, p.cedula::text, p.estado::text,
           p.telefono::text, cu.funcion_bus::text,
           (
             select string_agg(txt, ', ' order by txt)
             from (
               select b.numero_interno || ' (' || b.placa || ', chofer)' as txt
               from public.buses as b
               where b.usuario_bus_id = p.id and b.cooperativa_id = p_cooperativa_id
               union all
               select b.numero_interno || ' (' || b.placa || ', controlador)' as txt
               from public.buses as b
               where b.controlador_bus_id = p.id and b.cooperativa_id = p_cooperativa_id
             ) as t
           )
    from public.perfiles as p
    join public.cooperativas_usuarios as cu on cu.perfil_id = p.id
    where cu.cooperativa_id = p_cooperativa_id
      and p.rol = 'bus'
    order by p.apellidos, p.nombres;
end;
$function$;
-- ---------------------------------------------------------------------
-- 14. Hoja de ruta: excluir buses no activos
--     Def actual: 20261127090000_tareas_automaticas.sql
-- ---------------------------------------------------------------------
create or replace function public._generar_hoja_ruta(p_grupo_id uuid, p_desde date, p_hasta date)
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

revoke all on function public._generar_hoja_ruta(uuid, date, date) from public, anon, authenticated;

create or replace function public.generar_hoja_ruta(p_grupo_id uuid, p_desde date, p_hasta date)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
begin
    perform public.exigir_gestor_de_hoja_ruta(p_grupo_id);
    return public._generar_hoja_ruta(p_grupo_id, p_desde, p_hasta);
end;
$function$;

-- ---------------------------------------------------------------------
-- 15. mi_panel_bus(): incluye bus habitual como controlador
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
        return jsonb_build_object('funcion', null, 'cooperativa', null, 'bus_habitual', null, 'bus_habitual_controlador', null, 'buses_dueno', 0);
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
        'bus_habitual_controlador', (
            select jsonb_build_object('id', b.id, 'numero_interno', b.numero_interno, 'placa', b.placa)
            from public.buses as b
            where b.controlador_bus_id = v_usuario
            limit 1
        ),
        'buses_dueno', (
            select count(*) from public.buses as b where b.dueno_usuario_id = v_usuario
        )
    );
end;
$$;

-- ---------------------------------------------------------------------
-- 16. Operación del viaje: lo hacen su chofer o su controlador
--     Def actual: 20261126090000_app_usuario_bus.sql
--     Sin esto, el controlador del viaje no podría iniciarlo, validar QR,
--     vender en ruta, ver el manifiesto ni el reporte. El gerente conserva
--     la lectura (manifiesto y reporte) con exigir_lector_despacho.
-- ---------------------------------------------------------------------
create or replace function public._mi_viaje_asignado(p_viaje_id uuid)
returns public.viajes
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_viaje public.viajes%rowtype;
begin
    if auth.uid() is null then
        raise exception 'Inicia sesión.' using errcode = '42501';
    end if;

    if public.rol_actual() is distinct from 'bus' then
        raise exception 'Solo el usuario bus del viaje puede operarlo.' using errcode = '42501';
    end if;

    select v.* into v_viaje
    from public.viajes as v
    where v.id = p_viaje_id
    for update;

    if not found then
        raise exception 'El viaje no existe. Vuelve a Mis viajes.' using errcode = '40001';
    end if;

    if v_viaje.usuario_bus_id is distinct from auth.uid()
       and v_viaje.controlador_bus_id is distinct from auth.uid() then
        raise exception 'Este viaje no está asignado a tu cuenta. Consulta con la oficina.' using errcode = '42501';
    end if;

    return v_viaje;
end;
$function$;

-- El viaje está asignado a quien consulta (política de lectura de boletos).
create or replace function public.es_viaje_asignado_a_mi(p_viaje_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
    select auth.uid() is not null and exists (
        select 1
        from public.viajes as v
        where v.id = p_viaje_id
          and (v.usuario_bus_id = auth.uid() or v.controlador_bus_id = auth.uid())
    );
$function$;

-- Manifiesto y recaudación: chofer o controlador del viaje; para el resto,
-- los mismos roles que pueden leer el despacho (oficinista, gerente y admin).
create or replace function public._exigir_lector_del_viaje(p_viaje_id uuid)
returns void
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
    v_chofer uuid;
    v_controlador uuid;
    v_cooperativa uuid;
begin
    if auth.uid() is null then
        raise exception 'Inicia sesión.' using errcode = '42501';
    end if;

    select v.usuario_bus_id, v.controlador_bus_id, b.cooperativa_id
      into v_chofer, v_controlador, v_cooperativa
    from public.viajes as v
    join public.buses as b on b.id = v.bus_id
    where v.id = p_viaje_id;

    if not found then
        raise exception 'El viaje no existe.' using errcode = '40001';
    end if;

    if public.rol_actual() = 'bus' then
        if v_chofer is distinct from auth.uid()
           and v_controlador is distinct from auth.uid() then
            raise exception 'Este viaje no está asignado a tu cuenta.' using errcode = '42501';
        end if;
        return;
    end if;

    perform public.exigir_lector_despacho(v_cooperativa);
end;
$function$;

-- Datos del viaje para el panel del usuario bus: incluye al controlador.
create or replace function public._datos_viaje_operacion(p_viaje_id uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
    select jsonb_build_object(
        'id', v.id,
        'fecha', v.fecha,
        'hora', f.hora,
        'origen', f.origen,
        'destino', f.destino,
        'tipo', f.tipo,
        'precio', v.precio,
        'estado_operativo', v.estado_operativo,
        'habilitado_en', v.habilitado_en,
        'salida_real', v.salida_real,
        'llegada_real', v.llegada_real,
        'estado_hoja', h.estado,
        'cooperativa', jsonb_build_object('id', c.id, 'nombre', c.nombre),
        'bus', jsonb_build_object('id', b.id, 'numero_interno', b.numero_interno, 'placa', b.placa),
        'usuario_bus', case when ub.id is null then null else jsonb_build_object(
            'id', ub.id, 'nombres', ub.nombres, 'apellidos', ub.apellidos
        ) end,
        'controlador_bus', case when cb.id is null then null else jsonb_build_object(
            'id', cb.id, 'nombres', cb.nombres, 'apellidos', cb.apellidos
        ) end,
        'paradas', coalesce((
            select jsonb_agg(jsonb_build_object(
                'id', p.id, 'nombre', p.nombre, 'hora_estimada', p.hora_estimada, 'orden', p.orden
            ) order by p.orden, p.hora_estimada)
            from public.paradas as p
            where p.frecuencia_id = v.frecuencia_id
        ), '[]'::jsonb),
        'asientos', (
            select count(*)
            from public.asientos as a
            where a.bus_id = v.bus_id
              and coalesce(a.tipo, '') <> 'bloqueado'
        ),
        'ocupados', (
            select count(*) from public.boletos as bo
            where bo.viaje_id = v.id and bo.estado in ('reservado', 'emitido', 'abordado')
        ),
        'abordados', (
            select count(*) from public.boletos as bo
            where bo.viaje_id = v.id and bo.estado = 'abordado'
        ),
        'por_abordar', (
            select count(*) from public.boletos as bo
            where bo.viaje_id = v.id and bo.estado = 'emitido'
        ),
        'sin_pagar', (
            select count(*) from public.boletos as bo
            where bo.viaje_id = v.id and bo.estado = 'reservado'
        ),
        'en_ruta', (
            select jsonb_build_object('pasajeros', count(*), 'total', coalesce(sum(bo.precio), 0))
            from public.boletos as bo
            join public.compras as co on co.id = bo.compra_id
            where bo.viaje_id = v.id
              and co.origen = 'EN_RUTA'
              and bo.estado <> 'anulado'
        )
    )
    from public.viajes as v
    join public.frecuencias as f on f.id = v.frecuencia_id
    join public.buses as b on b.id = v.bus_id
    join public.cooperativas as c on c.id = b.cooperativa_id
    left join public.hojas_ruta as h on h.id = v.hoja_ruta_id
    left join public.perfiles as ub on ub.id = v.usuario_bus_id
    left join public.perfiles as cb on cb.id = v.controlador_bus_id
    where v.id = p_viaje_id;
$function$;

create or replace function public.mis_viajes_de_hoy()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
    v_hoy date := public.fecha_hoy_ecuador();
begin
    if auth.uid() is null or public.rol_actual() is distinct from 'bus' then
        raise exception 'Solo un usuario bus tiene viajes asignados.' using errcode = '42501';
    end if;

    return jsonb_build_object(
        'fecha', v_hoy,
        'viajes', coalesce((
            select jsonb_agg(public._datos_viaje_operacion(v.id) order by v.fecha, f.hora)
            from public.viajes as v
            join public.frecuencias as f on f.id = v.frecuencia_id
            where (v.usuario_bus_id = auth.uid() or v.controlador_bus_id = auth.uid())
              and v.estado_operativo <> 'programado'
              -- El viaje que sigue en curso pasada la medianoche también se ve.
              and (v.fecha = v_hoy or v.estado_operativo = 'en_curso')
        ), '[]'::jsonb)
    );
end;
$function$;

create or replace function public.iniciar_viaje(p_viaje_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_viaje public.viajes%rowtype;
    v_estado_hoja text;
    v_otro text;
begin
    v_viaje := public._mi_viaje_asignado(p_viaje_id);

    if v_viaje.estado_operativo = 'en_curso' then
        raise exception 'El viaje ya está en curso (salió a las %).',
            to_char(v_viaje.salida_real at time zone 'America/Guayaquil', 'HH24:MI')
            using errcode = '23514';
    end if;

    if v_viaje.estado_operativo = 'finalizado' then
        raise exception 'El viaje ya finalizó.' using errcode = '23514';
    end if;

    if v_viaje.estado_operativo <> 'pendiente_inicio' then
        raise exception 'El viaje ya no está habilitado. Consulta con la oficina.' using errcode = '23514';
    end if;

    if v_viaje.fecha <> public.fecha_hoy_ecuador() then
        raise exception 'Solo puedes iniciar los viajes de hoy (%).', to_char(public.fecha_hoy_ecuador(), 'DD/MM/YYYY')
            using errcode = '23514';
    end if;

    if v_viaje.hoja_ruta_id is not null then
        select h.estado into v_estado_hoja from public.hojas_ruta as h where h.id = v_viaje.hoja_ruta_id;
        if v_estado_hoja = 'Cancelado' then
            raise exception 'El viaje está cancelado en la hoja de ruta. Consulta con la oficina.' using errcode = '23514';
        end if;
    end if;

    -- Un usuario bus maneja un viaje a la vez (como chofer o como controlador).
    select format('%s → %s de las %s', f.origen, f.destino, to_char(f.hora, 'HH24:MI'))
      into v_otro
    from public.viajes as v
    join public.frecuencias as f on f.id = v.frecuencia_id
    where (v.usuario_bus_id = auth.uid() or v.controlador_bus_id = auth.uid())
      and v.estado_operativo = 'en_curso'
      and v.id <> p_viaje_id
    limit 1;

    if v_otro is not null then
        raise exception 'Primero finaliza el viaje en curso (%).', v_otro using errcode = '23514';
    end if;

    update public.viajes
    set estado_operativo = 'en_curso',
        salida_real = now()
    where id = p_viaje_id;

    return public._datos_viaje_operacion(p_viaje_id);
end;
$function$;

-- ---------------------------------------------------------------------
-- 17. Permisos
-- ---------------------------------------------------------------------
revoke all on function public._es_controlador_de_cooperativa(uuid, uuid) from public, anon, authenticated;
revoke all on function public._es_tripulacion_de_cooperativa(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.validar_controlador_habitual_bus() from public, anon, authenticated;
revoke all on function public.validar_cambio_controlador_habitual() from public, anon, authenticated;
revoke all on function public.exigir_lector_despacho(uuid) from public, anon, authenticated;

do $$
declare
    v_funcion text;
begin
    foreach v_funcion in array array[
        'public.despacho_del_dia(uuid)',
        'public.habilitar_viaje(uuid, uuid, uuid)',
        'public.quitar_habilitacion(uuid)',
        'public.mi_panel_bus()',
        'public.obtener_usuarios_bus_de_cooperativa(uuid)'
    ]
    loop
        execute format('revoke all on function %s from public, anon', v_funcion);
        execute format('grant execute on function %s to authenticated', v_funcion);
    end loop;
end;
$$;

notify pgrst, 'reload schema';

commit;
