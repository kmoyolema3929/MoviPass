-- =====================================================================
-- Hoja de ruta: cambiar manualmente el bus de un turno o parada
--
-- Permite reasignar un bus en una celda de la hoja de ruta. Si el bus
-- nuevo ya está asignado ese día en el mismo grupo, se intercambian.
-- Se validan asientos vendidos cuando un bus entra a una frecuencia.
-- =====================================================================

-- Los swaps de bus dentro del mismo día pueden violar unique(bus_id,fecha)
-- temporalmente; se difieren al commit de la transacción.
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'hojas_ruta_bus_fecha_unique') then
    alter table public.hojas_ruta drop constraint hojas_ruta_bus_fecha_unique;
    alter table public.hojas_ruta add constraint hojas_ruta_bus_fecha_unique unique (bus_id, fecha) deferrable initially immediate;
  end if;
  if exists (select 1 from pg_constraint where conname = 'hojas_ruta_paradas_bus_fecha_unique') then
    alter table public.hojas_ruta_paradas drop constraint hojas_ruta_paradas_bus_fecha_unique;
    alter table public.hojas_ruta_paradas add constraint hojas_ruta_paradas_bus_fecha_unique unique (bus_id, fecha) deferrable initially immediate;
  end if;
end $$;

create or replace function public._asientos_vendidos_compatibles(p_hoja_ruta_id bigint, p_bus_nuevo_id uuid)
returns text
language sql
stable
security definer
set search_path to ''
as $function$
    select string_agg(distinct bo.numero_asiento::text, ', ' order by bo.numero_asiento::text)
    from public.boletos as bo
    join public.viajes as v on v.id = bo.viaje_id
    where v.hoja_ruta_id = p_hoja_ruta_id
      and bo.estado in ('reservado', 'emitido', 'abordado')
      and not exists (
          select 1
          from public.buses as br
          join public.plantilla_asientos as pa on pa.plantilla_id = br.plantilla_id
          where br.id = p_bus_nuevo_id
            and pa.numero = bo.numero_asiento
            and pa.tipo <> 'bloqueado'
      );
$function$;

revoke all on function public._asientos_vendidos_compatibles(bigint, uuid) from public, anon, authenticated;

create or replace function public.cambiar_bus_frecuencia_hoja_ruta(p_hoja_ruta_id bigint, p_bus_nuevo_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_hoy date := (now() at time zone 'America/Guayaquil')::date;
    v_hoja public.hojas_ruta%rowtype;
    v_grupo uuid;
    v_origen_frecuencia bigint;
    v_origen_parada bigint;
    v_faltan text;
    v_bus_actual uuid;
begin
    select h.* into v_hoja from public.hojas_ruta as h where h.id = p_hoja_ruta_id for update;
    if not found then
        raise exception 'Ese turno ya no existe. Recarga la página.' using errcode = '40001';
    end if;

    v_bus_actual := v_hoja.bus_id;
    if v_bus_actual = p_bus_nuevo_id then
        return jsonb_build_object('ok', true, 'sin_cambio', true);
    end if;

    select f.grupo_id into v_grupo from public.frecuencias as f where f.id = v_hoja.frecuencia_id;
    perform public.exigir_gestor_de_hoja_ruta(v_grupo);

    if v_hoja.fecha < v_hoy then
        raise exception 'No se puede cambiar un día pasado.' using errcode = '23514';
    end if;

    perform 1 from public.buses as b
    where b.id = p_bus_nuevo_id and b.grupo_id = v_grupo and b.estado_operativo = 'activo' and b.plantilla_id is not null;
    if not found then
        raise exception 'El bus elegido no está disponible para esta hoja de ruta.' using errcode = '23514';
    end if;

    -- ¿Dónde está el bus nuevo ese día?
    select h.id into v_origen_frecuencia
    from public.hojas_ruta as h
    join public.frecuencias as f on f.id = h.frecuencia_id
    where f.grupo_id = v_grupo and h.fecha = v_hoja.fecha and h.bus_id = p_bus_nuevo_id and h.id <> v_hoja.id
    for update;

    select p.id into v_origen_parada
    from public.hojas_ruta_paradas as p
    where p.grupo_id = v_grupo and p.fecha = v_hoja.fecha and p.bus_id = p_bus_nuevo_id
    for update;

    if v_origen_frecuencia is null and v_origen_parada is null then
        raise exception 'El bus elegido no está asignado a este día en el grupo. Recarga la página.' using errcode = '23514';
    end if;

    -- Compatibilidad de asientos: bus nuevo entra a la frecuencia objetivo.
    v_faltan := public._asientos_vendidos_compatibles(v_hoja.id, p_bus_nuevo_id);
    if v_faltan is not null then
        raise exception 'No se puede asignar ese bus: los asientos vendidos % no existen o están bloqueados en el bus elegido.', v_faltan
            using errcode = '55006';
    end if;

    -- Si el bus actual va a una frecuencia origen, también debe ser compatible.
    if v_origen_frecuencia is not null then
        v_faltan := public._asientos_vendidos_compatibles(v_origen_frecuencia, v_bus_actual);
        if v_faltan is not null then
            raise exception 'No se puede intercambiar: los asientos vendidos % no existen o están bloqueados en el bus que quedaría en la otra frecuencia.', v_faltan
                using errcode = '55006';
        end if;
    end if;

    perform set_config('movipass.intercambio_reten', 'si', true);
    begin
        set constraints public.hojas_ruta_bus_fecha_unique, public.hojas_ruta_paradas_bus_fecha_unique deferred;
    exception when others then
        null; -- compatibilidad si el nombre de constraint difiere
    end;

    update public.hojas_ruta set bus_id = p_bus_nuevo_id where id = v_hoja.id;

    if v_origen_frecuencia is not null then
        update public.hojas_ruta set bus_id = v_bus_actual where id = v_origen_frecuencia;
    elsif v_origen_parada is not null then
        update public.hojas_ruta_paradas set bus_id = v_bus_actual where id = v_origen_parada;
    end if;

    perform set_config('movipass.intercambio_reten', '', true);

    return jsonb_build_object('ok', true);
end;
$function$;

create or replace function public.cambiar_bus_parada_hoja_ruta(
    p_grupo_id uuid,
    p_fecha date,
    p_tipo text,
    p_posicion int,
    p_bus_nuevo_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_hoy date := (now() at time zone 'America/Guayaquil')::date;
    v_parada public.hojas_ruta_paradas%rowtype;
    v_origen_frecuencia bigint;
    v_origen_parada bigint;
    v_faltan text;
    v_bus_actual uuid;
begin
    perform public.exigir_gestor_de_hoja_ruta(p_grupo_id);

    if p_fecha < v_hoy then
        raise exception 'No se puede cambiar un día pasado.' using errcode = '23514';
    end if;

    select p.* into v_parada
    from public.hojas_ruta_paradas as p
    where p.grupo_id = p_grupo_id and p.fecha = p_fecha and p.tipo = p_tipo and p.posicion = p_posicion
    for update;

    if not found then
        raise exception 'Esa parada ya no existe. Recarga la página.' using errcode = '40001';
    end if;

    v_bus_actual := v_parada.bus_id;
    if v_bus_actual = p_bus_nuevo_id then
        return jsonb_build_object('ok', true, 'sin_cambio', true);
    end if;

    perform 1 from public.buses as b
    where b.id = p_bus_nuevo_id and b.grupo_id = p_grupo_id and b.estado_operativo = 'activo' and b.plantilla_id is not null;
    if not found then
        raise exception 'El bus elegido no está disponible para esta hoja de ruta.' using errcode = '23514';
    end if;

    select h.id into v_origen_frecuencia
    from public.hojas_ruta as h
    join public.frecuencias as f on f.id = h.frecuencia_id
    where f.grupo_id = p_grupo_id and h.fecha = p_fecha and h.bus_id = p_bus_nuevo_id
    for update;

    select p.id into v_origen_parada
    from public.hojas_ruta_paradas as p
    where p.grupo_id = p_grupo_id and p.fecha = p_fecha and p.bus_id = p_bus_nuevo_id and p.id <> v_parada.id
    for update;

    if v_origen_frecuencia is null and v_origen_parada is null then
        raise exception 'El bus elegido no está asignado a este día en el grupo. Recarga la página.' using errcode = '23514';
    end if;

    -- Si el bus actual va a una frecuencia, debe ser compatible con sus boletos vendidos.
    if v_origen_frecuencia is not null then
        v_faltan := public._asientos_vendidos_compatibles(v_origen_frecuencia, v_bus_actual);
        if v_faltan is not null then
            raise exception 'No se puede intercambiar: los asientos vendidos % no existen o están bloqueados en el bus que quedaría en la frecuencia.', v_faltan
                using errcode = '55006';
        end if;
    end if;

    perform set_config('movipass.intercambio_reten', 'si', true);
    begin
        set constraints public.hojas_ruta_bus_fecha_unique, public.hojas_ruta_paradas_bus_fecha_unique deferred;
    exception when others then
        null; -- compatibilidad si el nombre de constraint difiere
    end;

    update public.hojas_ruta_paradas set bus_id = p_bus_nuevo_id where id = v_parada.id;

    if v_origen_frecuencia is not null then
        update public.hojas_ruta set bus_id = v_bus_actual where id = v_origen_frecuencia;
    elsif v_origen_parada is not null then
        update public.hojas_ruta_paradas set bus_id = v_bus_actual where id = v_origen_parada;
    end if;

    perform set_config('movipass.intercambio_reten', '', true);

    return jsonb_build_object('ok', true);
end;
$function$;

revoke all on function public.cambiar_bus_frecuencia_hoja_ruta(bigint, uuid) from public, anon;
grant execute on function public.cambiar_bus_frecuencia_hoja_ruta(bigint, uuid) to authenticated;

revoke all on function public.cambiar_bus_parada_hoja_ruta(uuid, date, text, int, uuid) from public, anon;
grant execute on function public.cambiar_bus_parada_hoja_ruta(uuid, date, text, int, uuid) to authenticated;

notify pgrst, 'reload schema';
