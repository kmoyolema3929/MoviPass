-- =====================================================================
-- Cambio 1, parte 2 (4 de 4): avisos, reportes del gerente y usuarios para
-- el superadministrador
--
--   1. mis_avisos(): avisos calculados al momento (no hay tabla de
--      notificaciones): perfil incompleto, contraseña temporal, compras
--      propias esperando comprobante, comprobantes por aprobar (oficinista y
--      gerente, sin contar los propios) y cupo de destacadas por vencer o
--      vencido (gerente).
--   2. reporte_cooperativa(): ingresos, boletos vendidos, recaudación por bus
--      y por socio, y pasajeros embarcados y vendidos en ruta, por fecha de
--      viaje. El gerente solo su cooperativa; el administrador cualquiera; el
--      oficinista no.
--   3. usuarios_para_admin(): perfiles con correo, rol, estado y cooperativa.
--      Solo el administrador.
--
-- Se puede ejecutar dos veces. Todo en una sola transacción.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Comprobaciones previas
-- ---------------------------------------------------------------------
do $$
begin
    if to_regprocedure('public._revisar_rango_fechas(date, date)') is null
       or to_regprocedure('public.cedula_ecuatoriana_valida(text)') is null
       or to_regprocedure('public.texto_de_nombre_valido(text)') is null then
        raise exception 'Faltan funciones de cambios anteriores (_revisar_rango_fechas, cedula_ecuatoriana_valida o texto_de_nombre_valido).';
    end if;

    if not exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'perfiles' and column_name = 'debe_cambiar_contrasena'
    ) then
        raise exception 'Primero aplica 20261130090100_contrasena_temporal_y_asistente.sql.';
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Avisos
--    nivel: info | warning | danger. La pantalla decide el enlace según el código.
-- ---------------------------------------------------------------------
create or replace function public.mis_avisos()
returns table (codigo text, nivel text, mensaje text, cantidad integer)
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
    v_n integer;
    v_coop record;
begin
    if v_usuario is null or v_rol is null then
        return;
    end if;

    select p.* into v_perfil from public.perfiles as p where p.id = v_usuario;

    if v_perfil.debe_cambiar_contrasena then
        return query select 'contrasena_temporal'::text, 'danger'::text,
            'Cambia tu contraseña temporal por una propia.'::text, 1;
    end if;

    if not public.cedula_ecuatoriana_valida(coalesce(v_perfil.cedula, ''))
       or not public.texto_de_nombre_valido(coalesce(v_perfil.nombres, ''))
       or not public.texto_de_nombre_valido(coalesce(v_perfil.apellidos, ''))
       or v_perfil.fecha_nacimiento is null then
        return query select 'perfil_incompleto'::text, 'warning'::text,
            'Completa tu perfil (cédula, nombres, apellidos y fecha de nacimiento) para poder comprar boletos.'::text, 1;
    end if;

    -- Compras propias esperando el comprobante (vencen a las 3 horas).
    select count(*) into v_n
    from public.compras as c
    where c.comprador_id = v_usuario
      and c.estado = 'pendiente_comprobante'
      and (c.vence_en is null or c.vence_en > now());

    if v_n > 0 then
        return query select 'compra_sin_comprobante'::text, 'warning'::text,
            case when v_n = 1 then 'Tienes una compra esperando el comprobante de pago.'
                 else 'Tienes ' || v_n || ' compras esperando el comprobante de pago.' end, v_n;
    end if;

    -- Comprobantes por aprobar de su cooperativa (sin contar los propios).
    if v_rol in ('oficinista', 'cooperativa') then
        select count(*) into v_n
        from public.compras as c
        where c.estado = 'pendiente_validacion'
          and c.comprador_id is distinct from v_usuario
          and public.es_de_mi_cooperativa(c.cooperativa_id);

        if v_n > 0 then
            return query select 'comprobantes_por_aprobar'::text, 'info'::text,
                case when v_n = 1 then 'Hay un comprobante de pago por aprobar.'
                     else 'Hay ' || v_n || ' comprobantes de pago por aprobar.' end, v_n;
        end if;
    end if;

    -- Cupo de destacadas (cambio 5): vence en 7 días o ya venció con destacadas marcadas.
    if v_rol = 'cooperativa' then
        for v_coop in
            select c.nombre, c.destacadas_hasta,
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
                        || ': ya no salen en la portada. Solicita la renovación al administrador.', v_coop.usadas;
                end if;
            else
                return query select 'destacadas_por_vencer'::text, 'info'::text,
                    'Tu periodo de frecuencias destacadas vence el ' || to_char(v_coop.destacadas_hasta, 'DD/MM/YYYY')
                    || '. Solicita la renovación al administrador.', v_coop.usadas;
            end if;
        end loop;
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 2. Reporte del gerente (por fecha de viaje)
-- ---------------------------------------------------------------------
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
        raise exception 'Solo el gerente de la cooperativa o el administrador ven este reporte.' using errcode = '42501';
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

-- ---------------------------------------------------------------------
-- 3. Usuarios para el superadministrador (una fila por cooperativa asignada)
-- ---------------------------------------------------------------------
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
        raise exception 'Solo el administrador ve la lista de usuarios.' using errcode = '42501';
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

-- ---------------------------------------------------------------------
-- 4. Permisos
-- ---------------------------------------------------------------------
revoke all on function public.mis_avisos() from public, anon, authenticated;
grant execute on function public.mis_avisos() to authenticated;

revoke all on function public.reporte_cooperativa(uuid, date, date) from public, anon, authenticated;
grant execute on function public.reporte_cooperativa(uuid, date, date) to authenticated;

revoke all on function public.usuarios_para_admin() from public, anon, authenticated;
grant execute on function public.usuarios_para_admin() to authenticated;

-- ---------------------------------------------------------------------
-- 5. Privilegios que la API no necesita (como en el cambio 5 con frecuencias
--    y viajes). En la nube aún los tienen perfiles, plantillas_bus,
--    plantilla_asientos, hojas_ruta, paradas, grupos_bus y hojas_ruta_paradas.
--    SELECT, INSERT, UPDATE y DELETE no cambian.
-- ---------------------------------------------------------------------
revoke truncate, trigger, references on all tables in schema public from anon, authenticated;

notify pgrst, 'reload schema';

commit;
