-- =====================================================================
-- Cambio 1, parte 2 (2 de 4): contraseña temporal del personal y asistente
-- de primera vez del gerente
--
-- Las cuentas del personal se siguen creando igual (signUp desde la pantalla
-- + asignar_usuario_a_cooperativa). Después, la pantalla llama a
-- marcar_contrasena_temporal(): el empleado debe cambiar la contraseña en su
-- primer ingreso.
--
-- Primer ingreso (Confirm email activado):
--   1. Confirma el correo con el código de 6 dígitos (verificar-correo.html,
--      con «Reenviar código» si venció).
--   2. Entra con la contraseña temporal.
--   3. guardas.js ve perfiles.debe_cambiar_contrasena y lo lleva a cambiarla.
--   4. confirmar_contrasena_cambiada() quita la marca SOLO si la contraseña
--      de auth.users ya no es la temporal. Para comparar se guarda un sha256
--      (extensions.digest) de encrypted_password, nunca una copia del hash.
--      La fila se borra al quitar la marca.
--
-- authenticated no tiene UPDATE sobre perfiles: nadie puede quitarse la
-- marca a mano.
--
-- Asistente del gerente: perfiles.asistente_cerrado_en (se salta o se
-- termina y no vuelve a salir) y progreso_asistente() para marcar los pasos.
--
-- Se puede ejecutar dos veces. Todo en una sola transacción.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Comprobaciones previas
-- ---------------------------------------------------------------------
do $$
begin
    if to_regprocedure('extensions.digest(bytea, text)') is null then
        raise exception 'Falta la extensión pgcrypto en el esquema extensions.';
    end if;

    if to_regprocedure('public.asignar_usuario_a_cooperativa(uuid, uuid, text, text, text)') is null
       or to_regprocedure('public.es_personal_de_mi_cooperativa(uuid)') is null then
        raise exception 'Faltan funciones del personal de la cooperativa (cambio 3).';
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Columnas del perfil
-- ---------------------------------------------------------------------
alter table public.perfiles
    add column if not exists debe_cambiar_contrasena boolean not null default false,
    add column if not exists asistente_cerrado_en timestamptz;

comment on column public.perfiles.debe_cambiar_contrasena is 'La cuenta se creó con contraseña temporal: debe cambiarla antes de usar la aplicación.';
comment on column public.perfiles.asistente_cerrado_en is 'Cuándo el gerente terminó o saltó el asistente de primera vez.';

-- ---------------------------------------------------------------------
-- 2. Huella de la contraseña temporal (tabla privada)
-- ---------------------------------------------------------------------
create table if not exists public.contrasenas_temporales (
    perfil_id uuid primary key references public.perfiles (id) on delete cascade,
    huella text not null,
    creado_por uuid references public.perfiles (id) on delete set null,
    creado_en timestamptz not null default now(),
    constraint contrasenas_temporales_huella_check check (huella ~ '^[0-9a-f]{64}$')
);

comment on table public.contrasenas_temporales is 'sha256 de encrypted_password al crear la cuenta con contraseña temporal. Sin acceso para la API.';

alter table public.contrasenas_temporales enable row level security;
revoke all on public.contrasenas_temporales from public, anon, authenticated;

create or replace function public._huella_contrasena(p_usuario_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
    select encode(extensions.digest(convert_to(coalesce(u.encrypted_password, ''), 'UTF8'), 'sha256'), 'hex')
    from auth.users as u
    where u.id = p_usuario_id;
$$;

-- La llama el gerente (para su personal) o el administrador (para un gerente)
-- justo después de crear la cuenta con contraseña temporal.
create or replace function public.marcar_contrasena_temporal(p_usuario_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_rol_llamador text := public.rol_actual();
    v_rol text;
    v_ingreso timestamptz;
    v_huella text;
begin
    select p.rol into v_rol from public.perfiles as p where p.id = p_usuario_id;

    if not found then
        raise exception 'El usuario no existe.' using errcode = '22023';
    end if;

    if not (
        v_rol_llamador = 'administrador'
        or (v_rol_llamador = 'cooperativa' and v_rol in ('oficinista', 'bus')
            and public.es_personal_de_mi_cooperativa(p_usuario_id))
    ) then
        raise exception 'No tienes permiso para dar una contraseña temporal a esta cuenta.' using errcode = '42501';
    end if;

    if v_rol not in ('oficinista', 'bus', 'cooperativa') then
        raise exception 'Solo el personal de una cooperativa recibe contraseña temporal.' using errcode = '22023';
    end if;

    select u.last_sign_in_at into v_ingreso from auth.users as u where u.id = p_usuario_id;

    if v_ingreso is not null then
        raise exception 'Esta cuenta ya inició sesión: no se le puede poner una contraseña temporal.' using errcode = '23514';
    end if;

    v_huella := public._huella_contrasena(p_usuario_id);

    insert into public.contrasenas_temporales (perfil_id, huella, creado_por)
    values (p_usuario_id, v_huella, auth.uid())
    on conflict (perfil_id) do update
    set huella = excluded.huella,
        creado_por = excluded.creado_por,
        creado_en = now();

    update public.perfiles set debe_cambiar_contrasena = true where id = p_usuario_id;
end;
$$;

-- La llama el empleado después de updateUser({ password }). Quita la marca solo
-- si la contraseña ya cambió. Devuelve true si la marca quedó quitada.
create or replace function public.confirmar_contrasena_cambiada()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_usuario uuid := auth.uid();
    v_debe boolean;
    v_huella text;
begin
    if v_usuario is null then
        raise exception 'Inicia sesión.' using errcode = '42501';
    end if;

    select p.debe_cambiar_contrasena into v_debe
    from public.perfiles as p
    where p.id = v_usuario
    for update;

    if not coalesce(v_debe, false) then
        delete from public.contrasenas_temporales where perfil_id = v_usuario;
        return true;
    end if;

    select t.huella into v_huella
    from public.contrasenas_temporales as t
    where t.perfil_id = v_usuario;

    if v_huella is not null and v_huella = public._huella_contrasena(v_usuario) then
        raise exception 'Todavía no cambiaste la contraseña temporal. Escribe una contraseña nueva.' using errcode = '23514';
    end if;

    update public.perfiles set debe_cambiar_contrasena = false where id = v_usuario;
    delete from public.contrasenas_temporales where perfil_id = v_usuario;
    return true;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Asistente de primera vez del gerente
-- ---------------------------------------------------------------------
create or replace function public.progreso_asistente(p_cooperativa_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    v_cooperativa text;
begin
    if public.rol_actual() is distinct from 'cooperativa' or not public.es_de_mi_cooperativa(p_cooperativa_id) then
        raise exception 'Solo el gerente de la cooperativa ve el asistente.' using errcode = '42501';
    end if;

    select c.nombre into v_cooperativa from public.cooperativas as c where c.id = p_cooperativa_id;

    return jsonb_build_object(
        'cooperativa', v_cooperativa,
        'cerrado', (select p.asistente_cerrado_en is not null from public.perfiles as p where p.id = auth.uid()),
        'grupos', (select count(*) from public.grupos_bus as g where g.cooperativa_id = p_cooperativa_id),
        'plantillas', (select count(*) from public.plantillas_bus as pb where pb.cooperativa_id = p_cooperativa_id),
        'buses', (select count(*) from public.buses as b where b.cooperativa_id = p_cooperativa_id),
        'frecuencias', (select count(*) from public.frecuencias as f where f.cooperativa_id = p_cooperativa_id),
        'personal', (
            select count(*)
            from public.cooperativas_usuarios as cu
            join public.perfiles as p on p.id = cu.perfil_id
            where cu.cooperativa_id = p_cooperativa_id
              and p.rol in ('oficinista', 'bus')
        )
    );
end;
$$;

create or replace function public.cerrar_asistente()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if public.rol_actual() is distinct from 'cooperativa' then
        raise exception 'Solo el gerente usa el asistente.' using errcode = '42501';
    end if;

    update public.perfiles
    set asistente_cerrado_en = now()
    where id = auth.uid()
      and asistente_cerrado_en is null;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Permisos
-- ---------------------------------------------------------------------
revoke all on function public._huella_contrasena(uuid) from public, anon, authenticated;

revoke all on function public.marcar_contrasena_temporal(uuid) from public, anon, authenticated;
grant execute on function public.marcar_contrasena_temporal(uuid) to authenticated;

revoke all on function public.confirmar_contrasena_cambiada() from public, anon, authenticated;
grant execute on function public.confirmar_contrasena_cambiada() to authenticated;

revoke all on function public.progreso_asistente(uuid) from public, anon, authenticated;
grant execute on function public.progreso_asistente(uuid) to authenticated;

revoke all on function public.cerrar_asistente() from public, anon, authenticated;
grant execute on function public.cerrar_asistente() to authenticated;

notify pgrst, 'reload schema';

commit;
