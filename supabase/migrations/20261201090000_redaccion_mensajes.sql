-- =====================================================================
-- Cambio 2: redacción y ortografía de los mensajes de la base
--
-- Solo cambia el TEXTO de 29 mensajes en 22 funciones. Cada función se
-- vuelve a crear con su definición actual completa (volcado del cambio 1 y
-- migración 20261130090300); la firma, la lógica, los errcode y los permisos
-- no cambian (create or replace conserva los permisos).
--
--   - «administrador» pasa a «superadministrador».
--   - Sin «turno»: se habla de la hoja de ruta y de la frecuencia.
--   - Sin datos internos en el mensaje: se quitan «(estado: %)», «Detalle: %»
--     (error técnico de PostgreSQL) y «p_dias» / «campo ultima_fila_5».
--   - Términos únicos: «frecuencias con paradas», «este viaje».
--   - Misma forma en todos: «Inicia sesión.», «Recarga la página.», «Mi perfil».
--
-- Se aplica a mano en el SQL Editor. Se puede ejecutar dos veces. Todo en una
-- sola transacción.
-- =====================================================================

begin;

-- _exigir_cupo_destacada: 3 mensaje(s)
CREATE OR REPLACE FUNCTION public._exigir_cupo_destacada(p_cooperativa_id uuid, p_frecuencia_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    v_coop public.cooperativas%rowtype;
    v_usadas int;
begin
    select c.* into v_coop
    from public.cooperativas as c
    where c.id = p_cooperativa_id
    for update;

    if not found then
        raise exception 'La cooperativa de la frecuencia ya no existe. Recarga la página.' using errcode = '40001';
    end if;

    if v_coop.estado is distinct from 'activa' then
        raise exception 'La cooperativa está suspendida: no puede destacar frecuencias nuevas.' using errcode = '23514';
    end if;

    if v_coop.cupo_destacadas = 0 then
        raise exception 'Tu cupo es 0: solicita frecuencias destacadas al superadministrador.' using errcode = '23514';
    end if;

    if v_coop.destacadas_hasta is not null and v_coop.destacadas_hasta < public.fecha_hoy_ecuador() then
        raise exception 'Tu periodo de frecuencias destacadas venció el %: solicita la renovación al superadministrador.',
            pg_catalog.to_char(v_coop.destacadas_hasta, 'DD/MM/YYYY')
            using errcode = '23514';
    end if;

    select count(*) into v_usadas
    from public.frecuencias as f
    where f.cooperativa_id = p_cooperativa_id
      and f.destacada
      and f.id is distinct from p_frecuencia_id;

    if v_usadas >= v_coop.cupo_destacadas then
        raise exception 'Ya usas tus % frecuencias destacadas: desmarca una o solicita más cupo al superadministrador.',
            v_coop.cupo_destacadas
            using errcode = '23514';
    end if;
end;
$function$;

-- marcar_frecuencia_destacada: 2 mensaje(s)
CREATE OR REPLACE FUNCTION public.marcar_frecuencia_destacada(p_frecuencia_id bigint, p_destacada boolean)
 RETURNS TABLE(usadas integer, cupo integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    v_frecuencia public.frecuencias%rowtype;
begin
    if p_destacada is null then
        raise exception 'Indica si la frecuencia queda destacada o no.' using errcode = '22023';
    end if;

    select f.* into v_frecuencia
    from public.frecuencias as f
    where f.id = p_frecuencia_id
    for update;

    if not found then
        raise exception 'La frecuencia ya no existe. Recarga la página.' using errcode = '40001';
    end if;

    perform public.exigir_gestor_de_frecuencias(v_frecuencia.cooperativa_id);

    if p_destacada and not v_frecuencia.destacada then
        if public.rol_actual() = 'administrador' then
            raise exception 'El superadministrador solo puede quitar el destacado de una frecuencia.' using errcode = '42501';
        end if;

        if public.rol_actual() is distinct from 'cooperativa' then
            raise exception 'Solo el gerente de la cooperativa puede destacar sus frecuencias.' using errcode = '42501';
        end if;

        if not v_frecuencia.activa then
            raise exception 'Activa la frecuencia antes de destacarla.' using errcode = '23514';
        end if;

        -- Suspendida, cupo, vigencia (bloquea la cooperativa). El trigger lo repite.
        perform public._exigir_cupo_destacada(v_frecuencia.cooperativa_id, v_frecuencia.id);
    elsif not p_destacada and v_frecuencia.destacada
          and public.rol_actual() not in ('administrador', 'cooperativa') then
        raise exception 'Solo el gerente de la cooperativa o el superadministrador pueden quitar el destacado.' using errcode = '42501';
    end if;

    update public.frecuencias as f
    set destacada = p_destacada
    where f.id = p_frecuencia_id
      and f.destacada is distinct from p_destacada;

    return query
    select (select count(*)::int
            from public.frecuencias as f
            where f.cooperativa_id = c.id and f.destacada),
           c.cupo_destacadas
    from public.cooperativas as c
    where c.id = v_frecuencia.cooperativa_id;
end;
$function$;

-- validar_destacada_frecuencia: 2 mensaje(s)
CREATE OR REPLACE FUNCTION public.validar_destacada_frecuencia()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    v_marcando boolean;
    v_desmarcando boolean;
    v_rol text := public.rol_actual();
    v_sin_api boolean := public._sin_peticion_api();
begin
    v_marcando := new.destacada and (
        tg_op = 'INSERT'
        or not old.destacada
        or new.cooperativa_id is distinct from old.cooperativa_id
    );
    v_desmarcando := tg_op = 'UPDATE' and old.destacada and not new.destacada;

    -- Frecuencia inactiva: no puede estar destacada.
    if new.activa is not true then
        if v_marcando then
            raise exception 'Activa la frecuencia antes de destacarla.' using errcode = '23514';
        end if;
        new.destacada := false;
        return new;
    end if;

    if v_marcando then
        if not v_sin_api then
            if v_rol = 'administrador' then
                raise exception 'El superadministrador solo puede quitar el destacado de una frecuencia.' using errcode = '42501';
            end if;

            if v_rol is distinct from 'cooperativa' or not public.es_de_mi_cooperativa(new.cooperativa_id) then
                raise exception 'Solo el gerente de la cooperativa puede destacar sus frecuencias.' using errcode = '42501';
            end if;
        end if;

        perform public._exigir_cupo_destacada(new.cooperativa_id, new.id);
    elsif v_desmarcando and not v_sin_api then
        if v_rol is distinct from 'administrador'
           and not (v_rol = 'cooperativa' and public.es_de_mi_cooperativa(old.cooperativa_id)) then
            raise exception 'Solo el gerente de la cooperativa o el superadministrador pueden quitar el destacado.' using errcode = '42501';
        end if;
    end if;

    return new;
end;
$function$;

-- reporte_cooperativa: 1 mensaje(s)
create or replace function public.reporte_cooperativa(p_cooperativa_id uuid, p_desde date, p_hasta date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if public.rol_actual() is distinct from 'administrador'
       and not (public.rol_actual() = 'cooperativa' and public.es_de_mi_cooperativa(p_cooperativa_id)) then
        raise exception 'Solo el gerente de la cooperativa o el superadministrador ven este reporte.' using errcode = '42501';
    end if;

    perform public._revisar_rango_fechas(p_desde, p_hasta);

    return (
        with vendidos as (
            -- Boletos pagados (emitidos o abordados) de compras aprobadas, en viajes del rango.
            select bo.id, bo.precio, bo.estado as estado_boleto, co.origen, co.id as compra_id,
                   v.id as viaje_id, v.fecha, b.id as bus_id, b.numero_interno, b.placa, b.dueno
            from public.boletos as bo
            join public.compras as co on co.id = bo.compra_id
            join public.viajes as v on v.id = bo.viaje_id
            join public.buses as b on b.id = v.bus_id
            where b.cooperativa_id = p_cooperativa_id
              and v.fecha between p_desde and p_hasta
              and co.estado = 'aprobada'
              and bo.estado in ('emitido', 'abordado')
        )
        select jsonb_build_object(
            'desde', p_desde,
            'hasta', p_hasta,
            'totales', jsonb_build_object(
                'ingresos', coalesce((select sum(precio) from vendidos), 0),
                'boletos', (select count(*) from vendidos),
                'compras', (select count(distinct compra_id) from vendidos),
                'viajes', (select count(distinct viaje_id) from vendidos),
                'abordados', (select count(*) from vendidos where estado_boleto = 'abordado'),
                'en_ruta_pasajeros', (select count(*) from vendidos where origen = 'EN_RUTA'),
                'en_ruta_ingresos', coalesce((select sum(precio) from vendidos where origen = 'EN_RUTA'), 0)
            ),
            'por_origen', coalesce((
                select jsonb_agg(jsonb_build_object('origen', o.origen, 'boletos', o.boletos, 'ingresos', o.ingresos) order by o.origen)
                from (
                    select origen, count(*) as boletos, sum(precio) as ingresos
                    from vendidos group by origen
                ) as o
            ), '[]'::jsonb),
            'por_dia', coalesce((
                select jsonb_agg(jsonb_build_object('fecha', d.fecha, 'boletos', d.boletos, 'ingresos', d.ingresos) order by d.fecha)
                from (
                    select fecha, count(*) as boletos, sum(precio) as ingresos
                    from vendidos group by fecha
                ) as d
            ), '[]'::jsonb),
            'por_bus', coalesce((
                select jsonb_agg(jsonb_build_object(
                    'bus_id', x.bus_id, 'numero_interno', x.numero_interno, 'placa', x.placa, 'socio', x.dueno,
                    'viajes', x.viajes, 'boletos', x.boletos, 'abordados', x.abordados,
                    'en_ruta', x.en_ruta, 'ingresos', x.ingresos
                ) order by x.ingresos desc, x.numero_interno)
                from (
                    select bus_id, numero_interno, placa, dueno,
                           count(distinct viaje_id) as viajes,
                           count(*) as boletos,
                           count(*) filter (where estado_boleto = 'abordado') as abordados,
                           count(*) filter (where origen = 'EN_RUTA') as en_ruta,
                           sum(precio) as ingresos
                    from vendidos
                    group by bus_id, numero_interno, placa, dueno
                ) as x
            ), '[]'::jsonb),
            'por_socio', coalesce((
                select jsonb_agg(jsonb_build_object(
                    'socio', s.dueno, 'buses', s.buses, 'boletos', s.boletos, 'ingresos', s.ingresos
                ) order by s.ingresos desc, s.dueno)
                from (
                    select dueno, count(distinct bus_id) as buses, count(*) as boletos, sum(precio) as ingresos
                    from vendidos
                    group by dueno
                ) as s
            ), '[]'::jsonb)
        )
    );
end;
$$;

-- usuarios_para_admin: 1 mensaje(s)
create or replace function public.usuarios_para_admin()
returns table (
    id uuid,
    cedula text,
    nombres text,
    apellidos text,
    correo text,
    telefono text,
    rol text,
    estado text,
    cooperativa_id uuid,
    cooperativa text,
    funcion_bus text,
    ubicacion_oficina text,
    creado_en timestamptz,
    ultimo_ingreso timestamptz,
    correo_confirmado boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if public.rol_actual() is distinct from 'administrador' then
        raise exception 'Solo el superadministrador ve la lista de usuarios.' using errcode = '42501';
    end if;

    return query
    select p.id, p.cedula, p.nombres, p.apellidos, u.email::text, p.telefono, p.rol, p.estado::text,
           c.id, c.nombre::text, cu.funcion_bus::text, cu.ubicacion_oficina::text,
           p.creado_en, u.last_sign_in_at, u.email_confirmed_at is not null
    from public.perfiles as p
    join auth.users as u on u.id = p.id
    left join public.cooperativas_usuarios as cu on cu.perfil_id = p.id
    left join public.cooperativas as c on c.id = cu.cooperativa_id
    order by p.apellidos, p.nombres, c.nombre;
end;
$$;

-- _generar_hoja_ruta: 1 mensaje(s)
CREATE OR REPLACE FUNCTION public._generar_hoja_ruta(p_grupo_id uuid, p_desde date, p_hasta date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    -- Un grupo se genera de a uno (evita dos generaciones a la vez).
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

    -- Frecuencias activas del grupo, en el orden de la hoja de ruta.
    select coalesce(array_agg(f.id order by f.orden_hoja_ruta nulls last, f.hora, f.id), '{}')
      into v_frecuencias
    from public.frecuencias as f
    where f.grupo_id = p_grupo_id and f.activa;

    select coalesce(array_agg(f.id), '{}') into v_todas_frecuencias
    from public.frecuencias as f where f.grupo_id = p_grupo_id;

    -- Buses del grupo con plantilla, por número interno (numérico si lo es).
    select coalesce(array_agg(b.id order by substring(b.numero_interno from '^[0-9]+')::int nulls last, b.numero_interno), '{}')
      into v_buses
    from public.buses as b
    where b.grupo_id = p_grupo_id and b.plantilla_id is not null;

    select coalesce(array_agg(b.id), '{}') into v_todos_buses
    from public.buses as b where b.grupo_id = p_grupo_id;

    v_f := cardinality(v_frecuencias);
    v_b := cardinality(v_buses);

    if v_f = 0 then
        raise exception 'El grupo no tiene frecuencias activas.' using errcode = '23514';
    end if;

    if v_b < v_f + 2 then
        raise exception 'Faltan % %: el grupo tiene % % con plantilla y % % activa%; se necesitan al menos % (frecuencias + descanso + retén).',
            v_f + 2 - v_b, case when v_f + 2 - v_b = 1 then 'bus' else 'buses' end,
            v_b, case when v_b = 1 then 'bus' else 'buses' end,
            v_f, case when v_f = 1 then 'frecuencia' else 'frecuencias' end, case when v_f = 1 then '' else 's' end,
            v_f + 2
            using errcode = '23514';
    end if;

    -- Último día ya generado antes del rango: la rotación continúa desde él.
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

        -- Día con boletos: se conserva y la rotación sigue desde él.
        if v_boletos > 0 then
            v_conservados := v_conservados || jsonb_build_object('fecha', v_dia, 'boletos', v_boletos);
            v_existente := public.orden_dia_hoja_ruta(p_grupo_id, v_dia);

            if cardinality(v_existente) > 0 then
                v_orden := v_existente;
                v_ultimo := v_dia;
            end if;

            continue;
        end if;

        -- Orden del día: inicial, o el anterior (sin los que salieron, con los
        -- nuevos al final) rotado un día por cada día de diferencia.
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

        -- Se rehace el día (sin boletos): hojas del grupo (con sus viajes) y paradas.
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

    -- Cambio 4.4: la generación salió bien, el aviso ya no aplica.
    update public.grupos_bus as g
    set aviso_hoja_ruta = null,
        aviso_hoja_ruta_en = null
    where g.id = p_grupo_id
      and g.aviso_hoja_ruta is not null;

    return jsonb_build_object('generados', v_generados, 'conservados', v_conservados);
exception
    when unique_violation then
        raise exception 'Un bus del grupo ya está asignado a otra frecuencia en esos días. Revisa la hoja de ruta.'
            using errcode = '23505';
end;
$function$;

-- reemplazar_con_reten: 1 mensaje(s)
CREATE OR REPLACE FUNCTION public.reemplazar_con_reten(p_hoja_ruta_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    v_hoy date := (now() at time zone 'America/Guayaquil')::date;
    v_hoja public.hojas_ruta%rowtype;
    v_grupo uuid;
    v_reten public.hojas_ruta_paradas%rowtype;
    v_faltan text;
begin
    select h.* into v_hoja from public.hojas_ruta as h where h.id = p_hoja_ruta_id for update;

    if not found then
        raise exception 'Ese día de la hoja de ruta ya no existe. Recarga la página.' using errcode = '40001';
    end if;

    select f.grupo_id into v_grupo from public.frecuencias as f where f.id = v_hoja.frecuencia_id;
    perform public.exigir_gestor_de_hoja_ruta(v_grupo);

    if v_hoja.fecha < v_hoy then
        raise exception 'No se puede cambiar un día pasado.' using errcode = '23514';
    end if;

    select p.* into v_reten
    from public.hojas_ruta_paradas as p
    where p.grupo_id = v_grupo and p.fecha = v_hoja.fecha and p.tipo = 'reten'
    for update;

    if not found then
        raise exception 'Ese día no tiene bus de retén.' using errcode = '23514';
    end if;

    -- Boletos vendidos: sus asientos deben existir (y no estar bloqueados) en el bus del retén.
    select string_agg(distinct bo.numero_asiento::text, ', ')
      into v_faltan
    from public.boletos as bo
    join public.viajes as v on v.id = bo.viaje_id
    where v.hoja_ruta_id = v_hoja.id
      and bo.estado in ('reservado', 'emitido', 'abordado')
      and not exists (
          select 1
          from public.buses as br
          join public.plantilla_asientos as pa on pa.plantilla_id = br.plantilla_id
          where br.id = v_reten.bus_id
            and pa.numero = bo.numero_asiento
            and pa.tipo <> 'bloqueado'
      );

    if v_faltan is not null then
        raise exception 'No se puede usar el retén: los asientos vendidos % no existen o están bloqueados en el bus del retén.', v_faltan
            using errcode = '55006';
    end if;

    perform set_config('movipass.intercambio_reten', 'si', true);

    update public.hojas_ruta set bus_id = v_reten.bus_id where id = v_hoja.id;
    update public.hojas_ruta_paradas set bus_id = v_hoja.bus_id where id = v_reten.id;

    perform set_config('movipass.intercambio_reten', '', true);

    return jsonb_build_object('bus_frecuencia', v_reten.bus_id, 'bus_reten', v_hoja.bus_id);
end;
$function$;

-- validar_parada_hoja_ruta: 1 mensaje(s)
CREATE OR REPLACE FUNCTION public.validar_parada_hoja_ruta()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    v_hoy date := (now() at time zone 'America/Guayaquil')::date;
begin
    if tg_op = 'INSERT' and (new.fecha < v_hoy or new.fecha > v_hoy + 14) then
        raise exception 'Solo se puede programar desde hoy y hasta 14 días.' using errcode = '23514';
    end if;

    if tg_op = 'UPDATE' and old.fecha < v_hoy then
        raise exception 'No se puede cambiar un día pasado.' using errcode = '23514';
    end if;

    if not exists (
        select 1 from public.buses as b
        where b.id = new.bus_id and b.grupo_id = new.grupo_id
    ) then
        raise exception 'El bus no pertenece al grupo de la hoja de ruta.' using errcode = '23514';
    end if;

    if coalesce(current_setting('movipass.intercambio_reten', true), '') <> 'si'
       and exists (
           select 1 from public.hojas_ruta as h
           where h.bus_id = new.bus_id and h.fecha = new.fecha
       ) then
        raise exception 'Ese bus ya está asignado a otra frecuencia ese día.' using errcode = '23505';
    end if;

    return new;
end;
$function$;

-- aprobar_pago: 1 mensaje(s)
CREATE OR REPLACE FUNCTION public.aprobar_pago(p_compra_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_usuario uuid := auth.uid();
  v_cooperativa uuid;
  v_estado text;
begin
  if v_usuario is null or public.rol_actual() is distinct from 'oficinista' then
    raise exception 'Solo un oficinista puede aprobar pagos.' using errcode = '42501';
  end if;

  select c.cooperativa_id, c.estado
    into v_cooperativa, v_estado
  from public.compras as c
  where c.id = p_compra_id
  for update;

  if not found or not public.es_de_mi_cooperativa(v_cooperativa) then
    raise exception 'No se encontró la compra en tu cooperativa.' using errcode = '42501';
  end if;

  if v_estado <> 'pendiente_validacion' then
    raise exception 'Esta compra ya no está pendiente de validación: ya fue revisada o venció. Actualiza la lista.';
  end if;

  update public.compras
  set estado = 'aprobada',
      validado_por = v_usuario,
      validado_en = now(),
      motivo_rechazo = null
  where id = p_compra_id;

  update public.boletos
  set estado = 'emitido',
      codigo = public._codigo_boleto()
  where compra_id = p_compra_id
    and estado = 'reservado';

  return jsonb_build_object('compra_id', p_compra_id, 'estado', 'aprobada');
end;
$function$;

-- rechazar_pago: 1 mensaje(s)
CREATE OR REPLACE FUNCTION public.rechazar_pago(p_compra_id uuid, p_motivo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_usuario uuid := auth.uid();
  v_cooperativa uuid;
  v_estado text;
  v_motivo text := pg_catalog.regexp_replace(btrim(coalesce(p_motivo, '')), '\s+', ' ', 'g');
begin
  if v_usuario is null or public.rol_actual() is distinct from 'oficinista' then
    raise exception 'Solo un oficinista puede rechazar pagos.' using errcode = '42501';
  end if;

  if length(v_motivo) < 3 then
    raise exception 'Escribe el motivo del rechazo (mínimo 3 caracteres).' using errcode = '23514';
  end if;

  if length(v_motivo) > 300 then
    raise exception 'El motivo del rechazo puede tener máximo 300 caracteres.' using errcode = '23514';
  end if;

  select c.cooperativa_id, c.estado
    into v_cooperativa, v_estado
  from public.compras as c
  where c.id = p_compra_id
  for update;

  if not found or not public.es_de_mi_cooperativa(v_cooperativa) then
    raise exception 'No se encontró la compra en tu cooperativa.' using errcode = '42501';
  end if;

  if v_estado <> 'pendiente_validacion' then
    raise exception 'Esta compra ya no está pendiente de validación: ya fue revisada o venció. Actualiza la lista.';
  end if;

  update public.compras
  set estado = 'rechazada',
      validado_por = v_usuario,
      validado_en = now(),
      motivo_rechazo = v_motivo
  where id = p_compra_id;

  update public.boletos
  set estado = 'anulado'
  where compra_id = p_compra_id
    and estado = 'reservado';

  return jsonb_build_object('compra_id', p_compra_id, 'estado', 'rechazada');
end;
$function$;

-- registrar_comprobante: 2 mensaje(s)
CREATE OR REPLACE FUNCTION public.registrar_comprobante(p_compra_id uuid, p_ruta text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_usuario uuid := auth.uid();
  v_comprador uuid;
  v_estado text;
begin
  if v_usuario is null then
    raise exception 'Inicia sesión.' using errcode = '42501';
  end if;

  perform public.expirar_compras_vencidas();

  select c.comprador_id, c.estado
    into v_comprador, v_estado
  from public.compras as c
  where c.id = p_compra_id
  for update;

  if not found or v_comprador is distinct from v_usuario then
    raise exception 'No se encontró la compra.' using errcode = '42501';
  end if;

  if v_estado = 'vencida' then
    raise exception 'Pasaron las 3 horas para subir el comprobante. La reserva se canceló.';
  end if;

  if v_estado <> 'pendiente_comprobante' then
    raise exception 'Esta compra ya no admite comprobante. Revisa su estado en «Mis compras».';
  end if;

  -- Carpeta <cliente>/<compra>/ y extensión permitida (lo que arma pago.js).
  if p_ruta is null
     or p_ruta not like v_usuario::text || '/' || p_compra_id::text || '/%'
     or p_ruta ~ '\.\.'
     or p_ruta !~* '\.(jpe?g|png|webp|pdf)$' then
    raise exception 'El comprobante debe ser una imagen JPG, PNG o WebP, o un PDF.' using errcode = '23514';
  end if;

  -- El archivo tiene que estar subido en el bucket (tipo y tamaño los limita el bucket).
  if not exists (
    select 1
    from storage.objects as o
    where o.bucket_id = 'comprobantes'
      and o.name = p_ruta
  ) then
    raise exception 'No se encontró el archivo del comprobante. Vuelve a subirlo.' using errcode = '23514';
  end if;

  update public.compras
  set comprobante_ruta = p_ruta,
      comprobante_subido_en = now(),
      estado = 'pendiente_validacion',
      vence_en = null
  where id = p_compra_id;
end;
$function$;

-- _viaje_para_venta: 1 mensaje(s)
CREATE OR REPLACE FUNCTION public._viaje_para_venta(p_viaje_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_fecha date;
  v_hora time;
  v_cooperativa uuid;
  v_hoja bigint;
  v_activa boolean;
  v_estado_hoja text;
  v_operativo text;
begin
  select v.fecha, f.hora, b.cooperativa_id, v.hoja_ruta_id, f.activa, v.estado_operativo
    into v_fecha, v_hora, v_cooperativa, v_hoja, v_activa, v_operativo
  from public.viajes as v
  join public.frecuencias as f on f.id = v.frecuencia_id
  join public.buses as b on b.id = v.bus_id
  where v.id = p_viaje_id
  for update of v;

  if not found then
    raise exception 'El viaje no existe.';
  end if;

  if v_activa is not true then
    raise exception 'La frecuencia de este viaje está desactivada.';
  end if;

  if v_hoja is not null then
    select h.estado into v_estado_hoja
    from public.hojas_ruta as h
    where h.id = v_hoja;

    if v_estado_hoja is distinct from 'Programado' then
      raise exception 'Este viaje no está disponible para la venta. Busca otro viaje.';
    end if;
  end if;

  if v_operativo = 'finalizado' then
    raise exception 'Este viaje ya terminó.';
  end if;

  if v_operativo = 'en_curso' or (v_fecha + v_hora) < (now() at time zone 'America/Guayaquil') then
    raise exception 'Este viaje ya salió.';
  end if;

  return v_cooperativa;
end;
$function$;

-- asientos_ocupados: 1 mensaje(s)
CREATE OR REPLACE FUNCTION public.asientos_ocupados(p_viaje_id uuid)
 RETURNS smallint[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión.' using errcode = '42501';
  end if;

  perform public.expirar_compras_vencidas();

  return coalesce(
    (
      select array_agg(b.numero_asiento order by b.numero_asiento)
      from public.boletos as b
      where b.viaje_id = p_viaje_id
        and b.estado in ('reservado', 'emitido', 'abordado')
    ),
    '{}'::smallint[]
  );
end;
$function$;

-- generar_hojas_ruta_automaticas: 1 mensaje(s)
CREATE OR REPLACE FUNCTION public.generar_hojas_ruta_automaticas(p_dias integer DEFAULT 6)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    v_hoy date := (now() at time zone 'America/Guayaquil')::date;
    v_hasta date;
    v_grupo record;
    v_ultimo date;
    v_desde date;
    v_resultado jsonb;
    v_aviso text;
    v_detalle jsonb := '[]'::jsonb;
begin
    if p_dias is null or p_dias < 0 or p_dias > 14 then
        raise exception 'Los días por generar deben estar entre 0 y 14.' using errcode = '22023';
    end if;

    v_hasta := v_hoy + p_dias;

    -- Grupos sin frecuencias activas: no hay nada que generar ni que avisar.
    update public.grupos_bus as g
    set aviso_hoja_ruta = null,
        aviso_hoja_ruta_en = null
    where g.aviso_hoja_ruta is not null
      and not exists (
          select 1 from public.frecuencias as f
          where f.grupo_id = g.id and f.activa
      );

    for v_grupo in
        select g.id, g.nombre, g.cooperativa_id
        from public.grupos_bus as g
        where exists (
            select 1 from public.frecuencias as f
            where f.grupo_id = g.id and f.activa
        )
        order by g.cooperativa_id, g.nombre
    loop
        -- Último día generado del grupo (sus frecuencias o sus paradas).
        select max(x.fecha) into v_ultimo
        from (
            select h.fecha
            from public.hojas_ruta as h
            join public.frecuencias as f on f.id = h.frecuencia_id
            where f.grupo_id = v_grupo.id
            union all
            select p.fecha
            from public.hojas_ruta_paradas as p
            where p.grupo_id = v_grupo.id
        ) as x;

        v_desde := greatest(v_hoy, coalesce(v_ultimo + 1, v_hoy));

        if v_desde > v_hasta then
            v_detalle := v_detalle || jsonb_build_object(
                'grupo', v_grupo.nombre, 'grupo_id', v_grupo.id,
                'resultado', 'al_dia', 'hasta', v_ultimo);
            continue;
        end if;

        begin
            v_resultado := public._generar_hoja_ruta(v_grupo.id, v_desde, v_hasta);

            -- Corrección: el detalle (generados y conservados) va dentro del
            -- objeto del grupo. jsonb_build_array evita que || lo agregue a la
            -- lista como un elemento suelto (|| se evalúa de izquierda a derecha).
            v_detalle := v_detalle || jsonb_build_array(
                jsonb_build_object(
                    'grupo', v_grupo.nombre, 'grupo_id', v_grupo.id,
                    'resultado', 'generado', 'desde', v_desde, 'hasta', v_hasta)
                || v_resultado
            );
        exception
            when others then
                v_aviso := left('La hoja de ruta automática no se pudo generar del '
                    || to_char(v_desde, 'DD/MM/YYYY') || ' al ' || to_char(v_hasta, 'DD/MM/YYYY')
                    || ': ' || sqlerrm, 500);

                update public.grupos_bus as g
                set aviso_hoja_ruta = v_aviso,
                    aviso_hoja_ruta_en = now()
                where g.id = v_grupo.id;

                v_detalle := v_detalle || jsonb_build_object(
                    'grupo', v_grupo.nombre, 'grupo_id', v_grupo.id,
                    'resultado', 'aviso', 'aviso', v_aviso);
        end;
    end loop;

    return jsonb_build_object('fecha', v_hoy, 'hasta', v_hasta, 'grupos', v_detalle);
end;
$function$;

-- validar_distribucion_antigua: 3 mensaje(s)
CREATE OR REPLACE FUNCTION public.validar_distribucion_antigua(p_distribucion jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
    v_numero_pisos int;
    v_indice int;
    v_piso jsonb;
    v_campo text;
    v_valor numeric;
    v_limite int;
    v_cantidad int;
    v_filas int;
    v_columnas int;
    v_central boolean;
    v_total int := 0;
    v_distribucion jsonb := '[]'::jsonb;
    v_celda jsonb;
    v_celdas jsonb;
    v_fila_celda int;
    v_columna_celda int;
    v_tipo_celda text;
    v_existe boolean;
    v_objeto jsonb;
begin
    v_numero_pisos := jsonb_array_length(p_distribucion);

    for v_indice in 0..(v_numero_pisos - 1) loop
        v_piso := p_distribucion -> v_indice;

        foreach v_campo in array array['cantidad', 'filas', 'columnas']
        loop
            if jsonb_typeof(v_piso -> v_campo) is distinct from 'number' then
                raise exception 'El dato «%» del piso % debe ser un número.',
                    v_campo, v_indice + 1
                    using errcode = '22023';
            end if;

            v_valor := (v_piso ->> v_campo)::numeric;
            v_limite := case when v_campo = 'columnas' then 4 else 60 end;

            if v_valor <> trunc(v_valor)
               or v_valor < 1
               or v_valor > v_limite then
                raise exception
                    'El dato «%» del piso % debe ser un número entero entre 1 y %.',
                    v_campo, v_indice + 1, v_limite
                    using errcode = '22023';
            end if;
        end loop;

        if (v_piso -> 'ultima_fila_5') is not null
           and jsonb_typeof(v_piso -> 'ultima_fila_5') <> 'boolean' then
            raise exception 'La opción «última fila de 5 asientos» del piso % no es válida.',
                v_indice + 1
                using errcode = '22023';
        end if;

        v_cantidad := (v_piso ->> 'cantidad')::numeric::integer;
        v_filas := (v_piso ->> 'filas')::numeric::integer;
        v_columnas := (v_piso ->> 'columnas')::numeric::integer;
        v_central := coalesce((v_piso ->> 'ultima_fila_5')::boolean, false);

        if v_central then
            if v_columnas <> 4
               or v_cantidad < 5
               or (v_cantidad - 1) % 4 <> 0
               or v_filas <> (v_cantidad - 1) / 4 then
                raise exception
                    'La última fila de 5 asientos (piso %) requiere 4 asientos por fila y una cantidad de 5, 9, 13... (4 × filas + 1).',
                    v_indice + 1
                    using errcode = '22023';
            end if;
        elsif v_filas <> (v_cantidad + v_columnas - 1) / v_columnas then
            raise exception
                'Las filas del piso % no corresponden a su cantidad de asientos y columnas.',
                v_indice + 1
                using errcode = '22023';
        end if;

        if (v_piso -> 'celdas_especiales') is not null
           and jsonb_typeof(v_piso -> 'celdas_especiales') <> 'array' then
            raise exception 'Las celdas especiales del piso % deben ser una lista.',
                v_indice + 1
                using errcode = '22023';
        end if;

        v_celdas := '[]'::jsonb;

        for v_celda in
            select e.value
            from jsonb_array_elements(
                coalesce(v_piso -> 'celdas_especiales', '[]'::jsonb)
            ) as e
        loop
            if jsonb_typeof(v_celda) is distinct from 'object'
               or jsonb_typeof(v_celda -> 'fila') is distinct from 'number'
               or jsonb_typeof(v_celda -> 'columna') is distinct from 'number'
               or jsonb_typeof(v_celda -> 'tipo') is distinct from 'string'
               or (v_celda ->> 'fila')::numeric <> trunc((v_celda ->> 'fila')::numeric)
               or (v_celda ->> 'columna')::numeric <> trunc((v_celda ->> 'columna')::numeric) then
                raise exception 'Una celda especial del piso % no es válida.',
                    v_indice + 1
                    using errcode = '22023';
            end if;

            v_fila_celda := (v_celda ->> 'fila')::numeric::integer;
            v_columna_celda := (v_celda ->> 'columna')::numeric::integer;
            v_tipo_celda := v_celda ->> 'tipo';

            -- En el formato antiguo solo existía el baño.
            if v_tipo_celda not in ('bano') then
                raise exception 'El tipo de celda «%» del piso % no es válido.',
                    v_tipo_celda, v_indice + 1
                    using errcode = '22023';
            end if;

            if v_central then
                v_existe := v_fila_celda between 1 and v_filas
                    and v_columna_celda between 1 and
                        case when v_fila_celda = v_filas then 5 else 4 end;
            else
                v_existe := v_fila_celda >= 1
                    and v_columna_celda between 1 and v_columnas
                    and (v_fila_celda - 1) * v_columnas + v_columna_celda <= v_cantidad;
            end if;

            if not v_existe then
                raise exception
                    'El baño del piso % (fila %, columna %) está fuera de la distribución.',
                    v_indice + 1, v_fila_celda, v_columna_celda
                    using errcode = '22023';
            end if;

            if exists (
                select 1
                from jsonb_array_elements(v_celdas) as x
                where (x.value ->> 'fila')::int = v_fila_celda
                  and (x.value ->> 'columna')::int = v_columna_celda
            ) then
                raise exception
                    'La celda de la fila %, columna % del piso % está repetida.',
                    v_fila_celda, v_columna_celda, v_indice + 1
                    using errcode = '22023';
            end if;

            v_celdas := v_celdas || jsonb_build_array(
                jsonb_build_object(
                    'fila', v_fila_celda,
                    'columna', v_columna_celda,
                    'tipo', v_tipo_celda
                )
            );
        end loop;

        if jsonb_array_length(v_celdas) >= v_cantidad then
            raise exception 'El piso % debe tener al menos un asiento.',
                v_indice + 1
                using errcode = '22023';
        end if;

        select coalesce(
                   jsonb_agg(x.value order by (x.value ->> 'fila')::int,
                                              (x.value ->> 'columna')::int),
                   '[]'::jsonb
               )
          into v_celdas
        from jsonb_array_elements(v_celdas) as x;

        v_total := v_total + v_cantidad - jsonb_array_length(v_celdas);

        v_objeto := jsonb_build_object(
            'numero', v_indice + 1,
            'cantidad', v_cantidad,
            'filas', v_filas,
            'columnas', v_columnas,
            'ultima_fila_5', v_central
        );

        if jsonb_array_length(v_celdas) > 0 then
            v_objeto := v_objeto || jsonb_build_object('celdas_especiales', v_celdas);
        end if;

        v_distribucion := v_distribucion || jsonb_build_array(v_objeto);
    end loop;

    if v_total > 60
       or (v_numero_pisos = 2 and v_total < 40) then
        raise exception
            'Capacidad inválida: máximo 60 asientos; en dos pisos, entre 40 y 60 (el baño no cuenta).'
            using errcode = '22023';
    end if;

    return v_distribucion;
end;
$function$;

-- validar_distribucion_plantilla: 1 mensaje(s)
CREATE OR REPLACE FUNCTION public.validar_distribucion_plantilla(p_distribucion jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
    v_numero_pisos int;
    v_formato2 int;
    v_indice int;
    v_piso jsonb;
    v_filas int;
    v_columnas int;
    v_campo text;
    v_valor numeric;
    v_limite int;
    v_elemento jsonb;
    v_fila int;
    v_columna int;
    v_tipo text;
    v_numero int;
    v_ocupadas text[];
    v_especiales jsonb;
    v_asientos jsonb;
    v_numeros int[] := '{}';
    v_total int := 0;
    v_resultado jsonb := '[]'::jsonb;
begin
    if jsonb_typeof(p_distribucion) is distinct from 'array' then
        raise exception 'La distribución debe ser una lista de pisos.'
            using errcode = '22023';
    end if;

    v_numero_pisos := jsonb_array_length(p_distribucion);

    if v_numero_pisos not in (1, 2) then
        raise exception 'El bus debe tener uno o dos pisos.'
            using errcode = '22023';
    end if;

    for v_indice in 0..(v_numero_pisos - 1) loop
        if jsonb_typeof(p_distribucion -> v_indice) is distinct from 'object' then
            raise exception 'La configuración del piso % no es válida.',
                v_indice + 1
                using errcode = '22023';
        end if;
    end loop;

    select count(*) into v_formato2
    from jsonb_array_elements(p_distribucion) as d
    where (d.value ->> 'formato') = '2';

    -- Formato antiguo: mismas reglas de siempre y se convierte.
    if v_formato2 = 0 then
        return public.convertir_distribucion_antigua(
            public.validar_distribucion_antigua(p_distribucion)
        );
    end if;

    if v_formato2 <> v_numero_pisos then
        raise exception 'Todos los pisos deben usar el mismo formato.'
            using errcode = '22023';
    end if;

    for v_indice in 0..(v_numero_pisos - 1) loop
        v_piso := p_distribucion -> v_indice;

        foreach v_campo in array array['filas', 'columnas']
        loop
            v_limite := case when v_campo = 'columnas' then 8 else 20 end;

            if jsonb_typeof(v_piso -> v_campo) is distinct from 'number' then
                raise exception 'El dato «%» del piso % debe ser un número.',
                    v_campo, v_indice + 1
                    using errcode = '22023';
            end if;

            v_valor := (v_piso ->> v_campo)::numeric;

            if v_valor <> trunc(v_valor) or v_valor < 1 or v_valor > v_limite then
                raise exception 'El piso % debe tener entre 1 y % %.',
                    v_indice + 1, v_limite, v_campo
                    using errcode = '22023';
            end if;
        end loop;

        v_filas := (v_piso ->> 'filas')::numeric::int;
        v_columnas := (v_piso ->> 'columnas')::numeric::int;
        v_ocupadas := '{}';
        v_especiales := '[]'::jsonb;
        v_asientos := '[]'::jsonb;

        if jsonb_typeof(coalesce(v_piso -> 'celdas_especiales', '[]'::jsonb)) <> 'array'
           or jsonb_typeof(coalesce(v_piso -> 'asientos', 'null'::jsonb)) <> 'array' then
            raise exception 'El piso % debe tener la lista de asientos y de celdas especiales.',
                v_indice + 1
                using errcode = '22023';
        end if;

        -- Celdas que no son asiento.
        for v_elemento in
            select e.value
            from jsonb_array_elements(coalesce(v_piso -> 'celdas_especiales', '[]'::jsonb)) as e
        loop
            if jsonb_typeof(v_elemento) is distinct from 'object'
               or jsonb_typeof(v_elemento -> 'fila') is distinct from 'number'
               or jsonb_typeof(v_elemento -> 'columna') is distinct from 'number'
               or jsonb_typeof(v_elemento -> 'tipo') is distinct from 'string'
               or (v_elemento ->> 'fila')::numeric <> trunc((v_elemento ->> 'fila')::numeric)
               or (v_elemento ->> 'columna')::numeric <> trunc((v_elemento ->> 'columna')::numeric) then
                raise exception 'Una celda especial del piso % no es válida.',
                    v_indice + 1
                    using errcode = '22023';
            end if;

            v_fila := (v_elemento ->> 'fila')::numeric::int;
            v_columna := (v_elemento ->> 'columna')::numeric::int;
            v_tipo := v_elemento ->> 'tipo';

            if v_tipo not in ('bano', 'puerta', 'escalera', 'cabina', 'pasillo', 'vacio') then
                raise exception 'El tipo de celda «%» del piso % no es válido.',
                    v_tipo, v_indice + 1
                    using errcode = '22023';
            end if;

            if v_fila not between 1 and v_filas or v_columna not between 1 and v_columnas then
                raise exception 'La celda (fila %, columna %) del piso % está fuera de la cuadrícula.',
                    v_fila, v_columna, v_indice + 1
                    using errcode = '22023';
            end if;

            if (v_fila || '-' || v_columna) = any (v_ocupadas) then
                raise exception 'La celda de la fila %, columna % del piso % está repetida.',
                    v_fila, v_columna, v_indice + 1
                    using errcode = '22023';
            end if;

            v_ocupadas := v_ocupadas || (v_fila || '-' || v_columna);
            v_especiales := v_especiales || jsonb_build_array(
                jsonb_build_object('fila', v_fila, 'columna', v_columna, 'tipo', v_tipo)
            );
        end loop;

        -- Asientos.
        for v_elemento in
            select e.value from jsonb_array_elements(v_piso -> 'asientos') as e
        loop
            if jsonb_typeof(v_elemento) is distinct from 'object'
               or jsonb_typeof(v_elemento -> 'fila') is distinct from 'number'
               or jsonb_typeof(v_elemento -> 'columna') is distinct from 'number'
               or jsonb_typeof(v_elemento -> 'numero') is distinct from 'number'
               or jsonb_typeof(v_elemento -> 'tipo') is distinct from 'string'
               or (v_elemento ->> 'fila')::numeric <> trunc((v_elemento ->> 'fila')::numeric)
               or (v_elemento ->> 'columna')::numeric <> trunc((v_elemento ->> 'columna')::numeric)
               or (v_elemento ->> 'numero')::numeric <> trunc((v_elemento ->> 'numero')::numeric) then
                raise exception 'Un asiento del piso % no es válido.',
                    v_indice + 1
                    using errcode = '22023';
            end if;

            v_fila := (v_elemento ->> 'fila')::numeric::int;
            v_columna := (v_elemento ->> 'columna')::numeric::int;
            v_numero := (v_elemento ->> 'numero')::numeric::int;
            v_tipo := v_elemento ->> 'tipo';

            if v_tipo not in ('normal', 'vip', 'cama', 'bloqueado') then
                raise exception 'El tipo de asiento «%» del piso % no es válido.',
                    v_tipo, v_indice + 1
                    using errcode = '22023';
            end if;

            if v_fila not between 1 and v_filas or v_columna not between 1 and v_columnas then
                raise exception 'El asiento % del piso % está fuera de la cuadrícula.',
                    v_numero, v_indice + 1
                    using errcode = '22023';
            end if;

            if (v_fila || '-' || v_columna) = any (v_ocupadas) then
                raise exception 'La celda de la fila %, columna % del piso % está repetida.',
                    v_fila, v_columna, v_indice + 1
                    using errcode = '22023';
            end if;

            if v_numero not between 1 and 60 then
                raise exception 'El número de asiento % no es válido: usa números del 1 al 60.',
                    v_numero
                    using errcode = '22023';
            end if;

            if v_numero = any (v_numeros) then
                raise exception 'El número de asiento % está repetido.',
                    v_numero
                    using errcode = '22023';
            end if;

            v_ocupadas := v_ocupadas || (v_fila || '-' || v_columna);
            v_numeros := v_numeros || v_numero;
            v_asientos := v_asientos || jsonb_build_array(
                jsonb_build_object('fila', v_fila, 'columna', v_columna, 'numero', v_numero, 'tipo', v_tipo)
            );
        end loop;

        if jsonb_array_length(v_asientos) = 0 then
            raise exception 'El piso % debe tener al menos un asiento.',
                v_indice + 1
                using errcode = '22023';
        end if;

        if cardinality(v_ocupadas) <> v_filas * v_columnas then
            raise exception 'Hay celdas sin definir en el piso %.',
                v_indice + 1
                using errcode = '22023';
        end if;

        -- Solo los asientos a la venta cuentan en la capacidad.
        select v_total + count(*) into v_total
        from jsonb_array_elements(v_asientos) as x
        where x.value ->> 'tipo' <> 'bloqueado';

        -- Orden fijo para que dos distribuciones iguales se comparen iguales.
        select coalesce(jsonb_agg(x.value order by (x.value ->> 'fila')::int, (x.value ->> 'columna')::int), '[]'::jsonb)
          into v_especiales
        from jsonb_array_elements(v_especiales) as x;

        select coalesce(jsonb_agg(x.value order by (x.value ->> 'fila')::int, (x.value ->> 'columna')::int), '[]'::jsonb)
          into v_asientos
        from jsonb_array_elements(v_asientos) as x;

        v_resultado := v_resultado || jsonb_build_array(
            jsonb_build_object(
                'numero', v_indice + 1,
                'formato', 2,
                'filas', v_filas,
                'columnas', v_columnas,
                'cantidad', v_filas * v_columnas,
                'celdas_especiales', v_especiales,
                'asientos', v_asientos
            )
        );
    end loop;

    if v_total = 0 then
        raise exception 'La plantilla debe tener al menos un asiento a la venta.'
            using errcode = '22023';
    end if;

    if v_total > 60
       or (v_numero_pisos = 2 and v_total < 40) then
        raise exception
            'Capacidad inválida: máximo 60 asientos; en dos pisos, entre 40 y 60 (solo cuentan los asientos a la venta).'
            using errcode = '22023';
    end if;

    return v_resultado;
end;
$function$;

-- vender_en_ruta: 1 mensaje(s)
CREATE OR REPLACE FUNCTION public.vender_en_ruta(p_viaje_id uuid, p_pasajeros jsonb, p_parada text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        raise exception 'Esa parada no pertenece a este viaje. Actualiza la página.' using errcode = '23514';
    end if;

    v_parada_nombre := left(btrim(v_parada_nombre), 80);

    -- De 1 a 10 pasajeros, tarifa activa, cédula y nombres válidos.
    -- Precio: el completo del viaje con el descuento de la tarifa (opción A).
    v_preparado := public._preparar_pasajeros(p_viaje_id, p_pasajeros);

    insert into public.compras (
        viaje_id, cooperativa_id, vendedor_id, metodo_pago, estado, origen,
        subtotal, descuento, total, validado_por, validado_en
    )
    values (
        p_viaje_id, v_cooperativa, v_usuario, 'efectivo', 'aprobada', 'EN_RUTA',
        (v_preparado ->> 'subtotal')::numeric,
        (v_preparado ->> 'subtotal')::numeric - (v_preparado ->> 'total')::numeric,
        (v_preparado ->> 'total')::numeric,
        v_usuario, now()
    )
    returning id into v_compra;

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
            -- El pasajero ya está en el bus.
            'abordado',
            public._codigo_boleto(),
            now(), v_usuario, v_parada_id, v_parada_nombre
        );
    end loop;

    select coalesce(jsonb_agg(
               jsonb_build_object(
                   'codigo', b.codigo,
                   'numero_asiento', b.numero_asiento,
                   'pasajero', b.pasajero_nombres || ' ' || b.pasajero_apellidos,
                   'cedula', b.pasajero_cedula,
                   'tipo', b.tipo_pasajero,
                   'precio', b.precio
               )
               order by b.numero_asiento
           ), '[]'::jsonb)
      into v_boletos
    from public.boletos as b
    where b.compra_id = v_compra;

    return jsonb_build_object(
        'compra_id', v_compra,
        'origen', 'EN_RUTA',
        'emitido_en', now(),
        'parada', v_parada_nombre,
        'subtotal', (v_preparado ->> 'subtotal')::numeric,
        'total', (v_preparado ->> 'total')::numeric,
        'boletos', v_boletos
    );
exception
    when unique_violation then
        raise exception 'Uno o más asientos acaban de ser ocupados. Revisa el mapa e inténtalo de nuevo.'
            using errcode = '23505';
end;
$function$;

-- validar_parada_en_compartida: 1 mensaje(s)
CREATE OR REPLACE FUNCTION public.validar_parada_en_compartida()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not exists (
    select 1
    from public.frecuencias as f
    where f.id = new.frecuencia_id
      and f.tipo = 'compartida'
  ) then
    raise exception 'Una frecuencia directa no tiene paradas. Cambia su tipo a «Con paradas» para agregarlas.'
      using errcode = '23514';
  end if;

  return new;
end;
$function$;

-- asignar_cuenta_existente: 1 mensaje(s)
CREATE OR REPLACE FUNCTION public.asignar_cuenta_existente(p_cedula text, p_correo text, p_cooperativa_id uuid, p_rol text, p_ubicacion_oficina text DEFAULT NULL::text, p_funcion_bus text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    v_id uuid;
    v_rol text;
    v_estado text;
    v_fecha date;
    v_confirmado timestamptz;
begin
    if public.rol_actual() is null or public.rol_actual() not in ('administrador', 'cooperativa') then
        raise exception 'No tienes permiso para asignar personal.' using errcode = '42501';
    end if;

    select p.id, p.rol, p.estado, p.fecha_nacimiento, u.email_confirmed_at
      into v_id, v_rol, v_estado, v_fecha, v_confirmado
    from public.perfiles as p
    join auth.users as u on u.id = p.id
    where p.cedula = btrim(coalesce(p_cedula, ''))
      and lower(u.email) = lower(btrim(coalesce(p_correo, '')));

    -- Mismo mensaje si no existe o si ya es del personal: no revela cuentas ajenas.
    if v_id is null or v_rol is distinct from 'cliente' then
        raise exception 'No hay una cuenta de cliente con esa cédula y ese correo.' using errcode = '22023';
    end if;

    if v_estado is distinct from 'activo' then
        raise exception 'Esa cuenta está suspendida.' using errcode = '22023';
    end if;

    if v_confirmado is null then
        raise exception 'Esa cuenta todavía no verificó su correo. Pídele que ingrese el código que le llegó.'
            using errcode = '22023';
    end if;

    if v_fecha is null or public.edad_cumplida(v_fecha) < 18 then
        raise exception 'La persona debe completar su fecha de nacimiento en «Mi perfil» (mayor de 18 años).'
            using errcode = '23514';
    end if;

    perform public.asignar_usuario_a_cooperativa(
        v_id, p_cooperativa_id, p_rol, p_ubicacion_oficina, p_funcion_bus
    );
end;
$function$;

-- eliminar_plantilla: 1 mensaje(s)
CREATE OR REPLACE FUNCTION public.eliminar_plantilla(p_cooperativa_id uuid, p_plantilla_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    v_plantilla public.plantillas_bus%rowtype;
    v_cantidad int;
    v_placas text;
begin
    perform public.exigir_gestor_de_plantillas(p_cooperativa_id);

    select pb.* into v_plantilla
    from public.plantillas_bus as pb
    where pb.id = p_plantilla_id
      and pb.cooperativa_id = p_cooperativa_id
    for update;

    if not found then
        raise exception 'La plantilla ya no existe. Recarga la página.'
            using errcode = '40001';
    end if;

    select count(*), string_agg(b.placa, ', ' order by b.placa)
      into v_cantidad, v_placas
    from public.buses as b
    where b.plantilla_id = p_plantilla_id;

    if v_cantidad > 0 then
        raise exception 'No se puede eliminar «%» porque la usa% % (%).',
            v_plantilla.nombre,
            case when v_cantidad = 1 then '' else 'n' end,
            case when v_cantidad = 1 then '1 bus' else v_cantidad || ' buses' end,
            v_placas
            using errcode = '23503',
                  hint = 'Asigna otra plantilla a esos buses antes de eliminarla.';
    end if;

    delete from public.plantillas_bus as pb where pb.id = p_plantilla_id;
end;
$function$;

-- guardar_plantilla: 1 mensaje(s)
CREATE OR REPLACE FUNCTION public.guardar_plantilla(p_cooperativa_id uuid, p_plantilla_id uuid, p_nombre text, p_distribucion jsonb, p_actualizado_en_esperado timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    v_nombre text := pg_catalog.regexp_replace(btrim(coalesce(p_nombre, '')), '\s+', ' ', 'g');
    v_distribucion jsonb;
    v_numero_pisos int;
    v_total int;
    v_plantilla public.plantillas_bus%rowtype;
    v_cambio boolean := true;
    v_ahora timestamptz;
    v_buses int;
begin
    perform public.exigir_gestor_de_plantillas(p_cooperativa_id);

    if length(v_nombre) = 0 or length(v_nombre) > 60 then
        raise exception 'Escribe el nombre de la plantilla (máximo 60 caracteres).'
            using errcode = '22023';
    end if;

    if exists (
        select 1 from public.plantillas_bus as pb
        where pb.cooperativa_id = p_cooperativa_id
          and lower(pb.nombre) = lower(v_nombre)
          and pb.id is distinct from p_plantilla_id
    ) then
        raise exception 'Ya tienes una plantilla llamada «%».', v_nombre
            using errcode = '23505';
    end if;

    v_distribucion := public.validar_distribucion_plantilla(p_distribucion);
    v_numero_pisos := jsonb_array_length(v_distribucion);

    -- Capacidad = asientos a la venta (los bloqueados no cuentan).
    select count(*) into v_total
    from public.asientos_de_distribucion(v_distribucion) as a
    where a.tipo <> 'bloqueado';

    if p_plantilla_id is null then
        insert into public.plantillas_bus (
            cooperativa_id, nombre, tipo_bus, numero_pisos,
            total_asientos, distribucion, actualizado_en
        )
        values (
            p_cooperativa_id, v_nombre, v_nombre, v_numero_pisos,
            v_total, v_distribucion, clock_timestamp()
        )
        returning * into v_plantilla;
    else
        select pb.* into v_plantilla
        from public.plantillas_bus as pb
        where pb.id = p_plantilla_id
          and pb.cooperativa_id = p_cooperativa_id
        for update;

        if not found then
            raise exception 'La plantilla ya no existe. Recarga la página.'
                using errcode = '40001';
        end if;

        if p_actualizado_en_esperado is null
           or v_plantilla.actualizado_en is distinct from p_actualizado_en_esperado then
            raise exception
                'La plantilla cambió desde que la abriste. Vuelve a cargarla antes de guardar.'
                using errcode = '40001';
        end if;

        v_cambio := not (
            v_plantilla.numero_pisos = v_numero_pisos
            and v_plantilla.total_asientos = v_total
            and v_plantilla.distribucion = v_distribucion
        );

        -- Ningún boleto vendido de un viaje pendiente puede quedar fuera de
        -- un asiento ni cambiar de lugar en los buses que la usan.
        if v_cambio then
            perform public.exigir_boletos_sin_cambios(v_plantilla.id, null, v_distribucion);
        end if;

        if v_cambio or v_plantilla.nombre <> v_nombre then
            v_ahora := clock_timestamp();

            if v_ahora <= v_plantilla.actualizado_en then
                v_ahora := v_plantilla.actualizado_en + interval '1 microsecond';
            end if;

            update public.plantillas_bus as pb
            set nombre = v_nombre,
                numero_pisos = v_numero_pisos,
                total_asientos = v_total,
                distribucion = v_distribucion,
                actualizado_en = v_ahora
            where pb.id = v_plantilla.id
            returning pb.* into v_plantilla;
        end if;
    end if;

    if v_cambio then
        perform public.generar_asientos_plantilla(v_plantilla.id, v_distribucion);
    end if;

    select count(*) into v_buses
    from public.buses as b
    where b.plantilla_id = v_plantilla.id;

    return to_jsonb(v_plantilla) || jsonb_build_object('buses_asignados', v_buses);
exception
    when unique_violation then
        raise exception 'Ya tienes una plantilla llamada «%».', v_nombre
            using errcode = '23505';
end;
$function$;

-- validar_hoja_ruta: 1 mensaje(s)
CREATE OR REPLACE FUNCTION public.validar_hoja_ruta()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_activa boolean;
  v_coop_frecuencia uuid;
  v_coop_bus uuid;
  v_tipo_bus text;
  v_hoy date;
begin
  v_hoy := (now() at time zone 'America/Guayaquil')::date;

  select f.activa, f.cooperativa_id
    into v_activa, v_coop_frecuencia
  from public.frecuencias as f
  where f.id = new.frecuencia_id;

  select b.cooperativa_id, b.tipo_bus
    into v_coop_bus, v_tipo_bus
  from public.buses as b
  where b.id = new.bus_id;

  if tg_op = 'INSERT' then
    if new.fecha < v_hoy then
      raise exception 'No se pueden crear hojas de ruta con fechas pasadas.'
        using errcode = '23514';
    end if;

    if new.fecha > v_hoy + 14 then
      raise exception 'No se pueden crear hojas de ruta con más de 14 días de anticipación.'
        using errcode = '23514';
    end if;

    if v_activa is not true then
      raise exception 'La frecuencia está desactivada.'
        using errcode = '23514';
    end if;
  else
    -- Una hoja de un día pasado ya no se reasigna.
    if old.fecha < v_hoy
       and (
         new.bus_id is distinct from old.bus_id
         or new.frecuencia_id is distinct from old.frecuencia_id
         or new.fecha is distinct from old.fecha
       ) then
      raise exception 'No se puede cambiar una hoja de ruta de un día pasado.'
        using errcode = '23514';
    end if;
  end if;

  if v_coop_frecuencia is not null
     and v_coop_frecuencia is distinct from v_coop_bus then
    raise exception 'El bus no pertenece a la cooperativa de la frecuencia.'
      using errcode = '23514';
  end if;

  -- Solo buses que ya tienen plantilla de asientos (cambio 6: cada bus
  -- tiene la suya en buses.plantilla_id).
  if tg_op = 'INSERT' or new.bus_id is distinct from old.bus_id then
    if not exists (
      select 1
      from public.buses as bp
      where bp.id = new.bus_id
        and bp.plantilla_id is not null
    ) then
      raise exception 'El bus no tiene plantilla de asientos. Configúrala antes de asignarlo.'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$function$;

commit;
