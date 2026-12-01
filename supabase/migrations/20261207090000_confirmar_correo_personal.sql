-- =====================================================================
-- Cambio 12: las cuentas que crean el superadministrador y el gerente
-- quedan con el correo ya confirmado (sin Edge Functions)
--
-- confirmar_correo_personal(p_usuario_id): la pantalla la llama justo
-- después de crear la cuenta (signUp), asignarla a la cooperativa
-- (asignar_usuario_a_cooperativa) y marcar la contraseña temporal
-- (marcar_contrasena_temporal). Así el empleado entra directo con su correo y
-- la contraseña temporal, sin el código de verificación.
--
--   - Quién: el superadministrador, o un gerente si la cuenta es de su
--     cooperativa (es_personal_de_mi_cooperativa) y no es él mismo.
--   - Qué cuentas: solo nuevas del personal: rol 'cooperativa', 'oficinista'
--     o 'bus', que nunca iniciaron sesión (auth.users.last_sign_in_at vacío)
--     y creadas hace menos de 1 hora.
--   - Qué hace: solo auth.users.email_confirmed_at = now() (si estaba vacío).
--     No toca confirmed_at (Supabase lo calcula) ni ninguna otra columna.
--
-- Los clientes que se registran solos siguen confirmando su correo con el
-- código: esta función no sirve para el rol 'cliente'.
--
-- Se aplica a mano en el SQL Editor. Se puede ejecutar dos veces. Todo en
-- una sola transacción.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Requisitos
-- ---------------------------------------------------------------------
do $$
begin
    if to_regprocedure('public.rol_actual()') is null
       or to_regprocedure('public.es_personal_de_mi_cooperativa(uuid)') is null then
        raise exception 'Faltan funciones de cambios anteriores (rol_actual o es_personal_de_mi_cooperativa).';
    end if;

    if not exists (select 1 from information_schema.columns
                   where table_schema = 'auth' and table_name = 'users' and column_name = 'email_confirmed_at') then
        raise exception 'Falta la columna auth.users.email_confirmed_at.';
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Confirmar el correo de una cuenta nueva del personal
-- ---------------------------------------------------------------------
create or replace function public.confirmar_correo_personal(p_usuario_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_rol_llamador text := public.rol_actual();
    v_rol text;
    v_creado timestamptz;
    v_ingreso timestamptz;
    v_confirmado timestamptz;
begin
    if auth.uid() is null then
        raise exception 'Inicia sesión.' using errcode = '42501';
    end if;

    if p_usuario_id is null then
        raise exception 'Falta la cuenta.' using errcode = '22023';
    end if;

    -- Quién puede: el superadministrador, o el gerente con una cuenta de su
    -- cooperativa que no sea la suya.
    if not (
        v_rol_llamador = 'administrador'
        or (v_rol_llamador = 'cooperativa'
            and p_usuario_id is distinct from auth.uid()
            and public.es_personal_de_mi_cooperativa(p_usuario_id))
    ) then
        raise exception 'No tienes permiso para confirmar el correo de esta cuenta.' using errcode = '42501';
    end if;

    select p.rol, u.created_at, u.last_sign_in_at, u.email_confirmed_at
      into v_rol, v_creado, v_ingreso, v_confirmado
    from public.perfiles as p
    join auth.users as u on u.id = p.id
    where p.id = p_usuario_id
    for update of u;

    if not found then
        raise exception 'La cuenta no existe.' using errcode = '22023';
    end if;

    -- Qué cuentas: solo nuevas del personal.
    if v_rol is null or v_rol not in ('cooperativa', 'oficinista', 'bus') then
        raise exception 'Solo se confirma el correo de las cuentas del personal (gerente, oficinista o usuario bus).'
            using errcode = '23514';
    end if;

    if v_ingreso is not null then
        raise exception 'Esta cuenta ya inició sesión: su correo no se confirma desde aquí.' using errcode = '23514';
    end if;

    if v_creado is null or v_creado <= now() - interval '1 hour' then
        raise exception 'Solo se confirma el correo de una cuenta creada hace menos de una hora.' using errcode = '23514';
    end if;

    -- Solo email_confirmed_at, y solo si estaba vacío.
    update auth.users
    set email_confirmed_at = now()
    where id = p_usuario_id
      and email_confirmed_at is null;

    select u.email_confirmed_at into v_confirmado
    from auth.users as u
    where u.id = p_usuario_id;

    return v_confirmado;
end;
$function$;

-- ---------------------------------------------------------------------
-- 2. Permisos
-- ---------------------------------------------------------------------
revoke all on function public.confirmar_correo_personal(uuid) from public, anon;
grant execute on function public.confirmar_correo_personal(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
