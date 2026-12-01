-- =====================================================================
-- Cambio 12 (revisión final, parte 5): boleto con QR al correo del cliente
--
-- Cuando una compra de la aplicación pasa a 'aprobada', un Database Webhook
-- llama a la Edge Function «enviar-boleto» (supabase/functions/enviar-boleto),
-- que envía el correo con Brevo. Esta migración guarda el estado del envío
-- y da a la función (con la service_role) lo que necesita:
--
--   1. compras: boleto_enviado_en (cuándo se envió; si tiene fecha, no se
--      vuelve a enviar), boleto_envio_intentos, boleto_envio_intento_en
--      (envío en curso) y boleto_envio_error (el último error, para
--      reintentar). Si Brevo falla, la compra SIGUE aprobada: el cliente ve
--      y descarga su boleto en «Mis compras».
--   2. reclamar_envio_boleto(p_compra_id): toma la compra para enviarla, de
--      forma atómica (si el webhook llega dos veces, solo una llamada la
--      toma). Solo si está aprobada, es de la aplicación, tiene comprador,
--      no se envió todavía y nadie la está enviando (o el intento anterior
--      quedó colgado más de 10 minutos). Devuelve los datos del correo
--      (correo del comprador desde auth.users, cooperativa, viaje y
--      boletos con su código) o null si no hay que enviar.
--   3. marcar_boleto_enviado(p_compra_id) y
--      registrar_error_envio_boleto(p_compra_id, p_error).
--   4. compras_boleto_sin_enviar: vista para ver qué falló y reintentar.
--
-- Las funciones de envío las ejecuta SOLO la service_role (la Edge
-- Function). anon y authenticated no pueden llamarlas.
--
-- Se aplica a mano en el SQL Editor. Se puede ejecutar dos veces. Todo en
-- una sola transacción.
-- =====================================================================

begin;

do $$
begin
    if not exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'compras' and column_name = 'origen'
    ) then
        raise exception 'Primero aplica 20261123090000_operacion_oficina.sql (compras.origen).';
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Estado del envío
-- ---------------------------------------------------------------------
alter table public.compras
    add column if not exists boleto_enviado_en timestamptz,
    add column if not exists boleto_envio_intentos integer not null default 0,
    add column if not exists boleto_envio_intento_en timestamptz,
    add column if not exists boleto_envio_error text;

alter table public.compras drop constraint if exists compras_boleto_envio_error_check;
alter table public.compras
    add constraint compras_boleto_envio_error_check
    check (boleto_envio_error is null or length(boleto_envio_error) <= 500);

comment on column public.compras.boleto_enviado_en is 'Cuándo se envió el boleto con QR al correo del comprador (Edge Function enviar-boleto). Con fecha, no se reenvía.';
comment on column public.compras.boleto_envio_intentos is 'Cuántas veces se intentó enviar el boleto por correo.';
comment on column public.compras.boleto_envio_intento_en is 'Envío por correo en curso (evita dos envíos si el webhook llega dos veces).';
comment on column public.compras.boleto_envio_error is 'Último error al enviar el boleto por correo (para reintentar). La compra sigue aprobada.';

-- ---------------------------------------------------------------------
-- 2. Tomar la compra para enviarla (atómico) y devolver los datos
-- ---------------------------------------------------------------------
create or replace function public.reclamar_envio_boleto(p_compra_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_compra public.compras%rowtype;
begin
    update public.compras as co
    set boleto_envio_intento_en = now(),
        boleto_envio_intentos = co.boleto_envio_intentos + 1
    where co.id = p_compra_id
      and co.estado = 'aprobada'
      and co.origen = 'APP'
      and co.comprador_id is not null
      and co.boleto_enviado_en is null
      and (co.boleto_envio_intento_en is null or co.boleto_envio_intento_en < now() - interval '10 minutes')
    returning co.* into v_compra;

    if not found then
        return null;
    end if;

    return (
        select jsonb_build_object(
            'compra_id', v_compra.id,
            'total', v_compra.total,
            'metodo_pago', v_compra.metodo_pago,
            'correo', u.email,
            'nombre', coalesce(nullif(btrim(p.nombres), ''), split_part(u.email, '@', 1)),
            'cooperativa', jsonb_build_object(
                'nombre', c.nombre, 'logo_url', c.logo_url,
                'color_primario', c.color_primario, 'color_secundario', c.color_secundario
            ),
            'viaje', jsonb_build_object(
                'fecha', v.fecha, 'hora', f.hora, 'origen', f.origen, 'destino', f.destino,
                'bus', jsonb_build_object('numero_interno', b.numero_interno, 'placa', b.placa)
            ),
            'boletos', coalesce((
                select jsonb_agg(jsonb_build_object(
                    'numero_asiento', bo.numero_asiento,
                    'pasajero', btrim(concat_ws(' ', bo.pasajero_nombres, bo.pasajero_apellidos)),
                    'cedula', bo.pasajero_cedula,
                    'tipo_pasajero', bo.tipo_pasajero,
                    'precio', bo.precio,
                    'codigo', bo.codigo
                ) order by bo.numero_asiento)
                from public.boletos as bo
                where bo.compra_id = v_compra.id
                  and bo.estado in ('emitido', 'abordado')
                  and bo.codigo is not null
            ), '[]'::jsonb)
        )
        from auth.users as u
        join public.viajes as v on v.id = v_compra.viaje_id
        join public.frecuencias as f on f.id = v.frecuencia_id
        join public.buses as b on b.id = v.bus_id
        join public.cooperativas as c on c.id = v_compra.cooperativa_id
        left join public.perfiles as p on p.id = v_compra.comprador_id
        where u.id = v_compra.comprador_id
    );
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Resultado del envío
-- ---------------------------------------------------------------------
create or replace function public.marcar_boleto_enviado(p_compra_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
    update public.compras
    set boleto_enviado_en = now(),
        boleto_envio_intento_en = null,
        boleto_envio_error = null
    where id = p_compra_id
      and boleto_enviado_en is null;
$$;

create or replace function public.registrar_error_envio_boleto(p_compra_id uuid, p_error text)
returns void
language sql
security definer
set search_path = ''
as $$
    -- Se libera el intento: la próxima llamada (reintento) puede tomarla otra vez.
    update public.compras
    set boleto_envio_intento_en = null,
        boleto_envio_error = left(coalesce(nullif(btrim(p_error), ''), 'Error desconocido'), 500)
    where id = p_compra_id
      and boleto_enviado_en is null;
$$;

-- ---------------------------------------------------------------------
-- 4. Qué falta enviar (para revisar y reintentar desde el SQL Editor)
-- ---------------------------------------------------------------------
create or replace view public.compras_boleto_sin_enviar
with (security_invoker = true)
as
select co.id, co.validado_en, co.boleto_envio_intentos, co.boleto_envio_intento_en, co.boleto_envio_error
from public.compras as co
where co.estado = 'aprobada'
  and co.origen = 'APP'
  and co.comprador_id is not null
  and co.boleto_enviado_en is null;

comment on view public.compras_boleto_sin_enviar is
    'Compras de la aplicación aprobadas cuyo boleto aún no salió por correo (con el último error). Solo para el SQL Editor.';

-- ---------------------------------------------------------------------
-- 5. Permisos: solo la service_role (la Edge Function)
-- ---------------------------------------------------------------------
revoke all on function public.reclamar_envio_boleto(uuid) from public, anon, authenticated;
revoke all on function public.marcar_boleto_enviado(uuid) from public, anon, authenticated;
revoke all on function public.registrar_error_envio_boleto(uuid, text) from public, anon, authenticated;
grant execute on function public.reclamar_envio_boleto(uuid) to service_role;
grant execute on function public.marcar_boleto_enviado(uuid) to service_role;
grant execute on function public.registrar_error_envio_boleto(uuid, text) to service_role;

revoke all on table public.compras_boleto_sin_enviar from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;
