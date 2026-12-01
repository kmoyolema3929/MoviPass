-- =====================================================================
-- Cambio 12: el usuario bus asignado al bus es su CHOFER HABITUAL
--
-- buses.usuario_bus_id (20261117090000_registro_buses.sql) es el chofer
-- habitual del bus: el despacho lo propone para sus viajes. Hasta ahora
-- validar_bus() solo revisaba que fuera un usuario con rol 'bus' de la misma
-- cooperativa; podía ser un controlador o un dueño (el dueño ya tiene su
-- campo «Dueño o socio»). Desde aquí la base exige, si no es nulo:
--   - rol 'bus' y de la cooperativa del bus,
--   - función 'chofer' (cooperativas_usuarios.funcion_bus) en esa cooperativa.
--
-- 1. Comprobación: si ya hay buses con un chofer habitual que no cumple, la
--    migración se DETIENE y dice cuáles (bus, usuario y su función). No cambia
--    datos sola: corrígelos en «Buses» (elige un chofer o «Sin asignar») y
--    vuelve a ejecutarla.
-- 2. Trigger buses_validar_chofer (después de buses_validar, por orden
--    alfabético): al guardar un bus con otro chofer o en otra cooperativa.
-- 3. Trigger cooperativas_usuarios_chofer_habitual: no deja cambiar la
--    función de un chofer (ni moverlo de cooperativa) mientras sea el chofer
--    habitual de un bus. Quitarlo de la cooperativa ya estaba impedido
--    (20261121090000_registro_acceso_perfil.sql).
--
-- Despacho NO cambia: se puede habilitar el viaje a cualquier usuario bus
-- activo de la cooperativa (viajes.usuario_bus_id no se toca aquí).
--
-- Se aplica a mano en el SQL Editor. Se puede ejecutar dos veces. Todo en
-- una sola transacción.
-- =====================================================================

begin;

do $$
begin
    if to_regprocedure('public.validar_bus()') is null then
        raise exception 'Falta validar_bus() de 20261117090000_registro_buses.sql.';
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 0. ¿Es chofer (usuario bus con función 'chofer') de esa cooperativa?
-- ---------------------------------------------------------------------
create or replace function public._es_chofer_de_cooperativa(p_perfil_id uuid, p_cooperativa_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.perfiles as p
        join public.cooperativas_usuarios as cu
            on cu.perfil_id = p.id
           and cu.cooperativa_id = p_cooperativa_id
        where p.id = p_perfil_id
          and p.rol = 'bus'
          and cu.funcion_bus = 'chofer'
    );
$$;

revoke all on function public._es_chofer_de_cooperativa(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 1. Datos que ya no cumplen: se detiene y dice cuáles
-- ---------------------------------------------------------------------
do $$
declare
    v_malos text;
begin
    select string_agg(
               format('bus %s (%s): %s, %s',
                      b.numero_interno,
                      b.placa,
                      coalesce(nullif(btrim(concat_ws(' ', p.nombres, p.apellidos)), ''), b.usuario_bus_id::text),
                      case
                          when p.id is null then 'la cuenta ya no existe'
                          when p.rol is distinct from 'bus' then format('no es usuario bus (rol %s)', p.rol)
                          when cu.perfil_id is null then 'no es de la cooperativa del bus'
                          else format('función %s', coalesce(cu.funcion_bus, 'sin función'))
                      end),
               E'\n' order by b.placa)
      into v_malos
    from public.buses as b
    left join public.perfiles as p on p.id = b.usuario_bus_id
    left join public.cooperativas_usuarios as cu
        on cu.perfil_id = b.usuario_bus_id
       and cu.cooperativa_id = b.cooperativa_id
    where b.usuario_bus_id is not null
      and not public._es_chofer_de_cooperativa(b.usuario_bus_id, b.cooperativa_id);

    if v_malos is not null then
        raise exception E'Hay buses cuyo chofer habitual no es un usuario bus con función chofer de su cooperativa. Corrígelos en «Buses» (elige un chofer o «Sin asignar») y vuelve a ejecutar esta migración:\n%', v_malos;
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 2. Al guardar un bus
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

-- ---------------------------------------------------------------------
-- 3. Al cambiar la función (o la cooperativa) de un chofer habitual
-- ---------------------------------------------------------------------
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

notify pgrst, 'reload schema';

commit;
