-- =====================================================================
-- Cambio 1, parte 2 (1 de 4): logo y colores de la cooperativa, foto de perfil
--
-- Parte del estado de la nube descrito en cambio1-base-nube.txt.
--   1. cooperativas: logo_url, color_primario y color_secundario.
--      Las políticas de UPDATE de cooperativas solo dejan al administrador,
--      así que el gerente los cambia con actualizar_marca_cooperativa()
--      (security definer), que solo toca esas tres columnas de SU cooperativa.
--      El nombre no se edita.
--   2. Bucket público "logos-cooperativas" (2 MB, jpg/png/webp). Cada gerente
--      escribe solo en la carpeta <id de su cooperativa>/; el administrador en todas.
--   3. mi_cooperativa_marca(): nombre, logo y colores de las cooperativas del
--      personal (gerente, oficinista y usuario bus) para el diseño de sus pantallas.
--   4. perfiles.foto_ruta + bucket PRIVADO "fotos-perfil" (2 MB): cada uno
--      sube y ve solo lo suyo (carpeta <auth.uid()>/); el gerente ve las de su
--      personal. Se muestran con URL firmada. authenticated no tiene UPDATE
--      sobre perfiles: la ruta se guarda con actualizar_mi_foto().
--   5. destacadas_inicio() devuelve también el logo y los colores. Cambia lo
--      que devuelve, así que se borra y se vuelve a crear (con sus permisos).
--
-- Se puede ejecutar dos veces. Todo en una sola transacción.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Comprobaciones previas
-- ---------------------------------------------------------------------
do $$
begin
    if to_regprocedure('public.es_de_mi_cooperativa(uuid)') is null
       or to_regprocedure('public.rol_actual()') is null
       or to_regprocedure('public.fecha_hoy_ecuador()') is null
       or to_regprocedure('public.viaje_a_la_venta(uuid)') is null
       or to_regprocedure('public.es_personal_de_mi_cooperativa(uuid)') is null then
        raise exception 'Faltan funciones de cambios anteriores (es_de_mi_cooperativa, rol_actual, fecha_hoy_ecuador, viaje_a_la_venta o es_personal_de_mi_cooperativa).';
    end if;

    if not exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'frecuencias' and column_name = 'destacada'
    ) then
        raise exception 'Primero aplica la migración del cambio 5 (20261129090000_destacadas_publicidad.sql).';
    end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Cooperativas: logo y colores
-- ---------------------------------------------------------------------
alter table public.cooperativas
    add column if not exists logo_url text,
    add column if not exists color_primario varchar(7),
    add column if not exists color_secundario varchar(7);

alter table public.cooperativas drop constraint if exists cooperativas_logo_url_check;
alter table public.cooperativas
    add constraint cooperativas_logo_url_check
    check (logo_url is null or (logo_url ~ '^https://\S+$' and length(logo_url) <= 500));

alter table public.cooperativas drop constraint if exists cooperativas_colores_check;
alter table public.cooperativas
    add constraint cooperativas_colores_check
    check ((color_primario is null or color_primario ~ '^#[0-9a-f]{6}$')
       and (color_secundario is null or color_secundario ~ '^#[0-9a-f]{6}$'));

comment on column public.cooperativas.logo_url is 'URL pública del logo (bucket logos-cooperativas). Lo cambia el gerente.';
comment on column public.cooperativas.color_primario is 'Color principal de la cooperativa (#rrggbb). Vacío = color de MoviPass.';
comment on column public.cooperativas.color_secundario is 'Color secundario de la cooperativa (#rrggbb). Vacío = color de MoviPass.';

-- Bucket público de logos.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('logos-cooperativas', 'logos-cooperativas', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- ¿Puede escribir en la carpeta (primer segmento de la ruta) de esa cooperativa?
create or replace function public.puede_gestionar_logo(p_carpeta text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select public.rol_actual() = 'administrador'
        or (
            public.rol_actual() = 'cooperativa'
            and exists (
                select 1
                from public.cooperativas_usuarios as cu
                where cu.perfil_id = (select auth.uid())
                  and cu.cooperativa_id::text = p_carpeta
            )
        );
$$;

drop policy if exists "logos gerente lee" on storage.objects;
drop policy if exists "logos gerente sube" on storage.objects;
drop policy if exists "logos gerente cambia" on storage.objects;
drop policy if exists "logos gerente borra" on storage.objects;

-- SELECT: Storage lo necesita para reemplazar y borrar. Las imágenes se ven por URL pública.
create policy "logos gerente lee" on storage.objects
    for select to authenticated
    using (bucket_id = 'logos-cooperativas' and public.puede_gestionar_logo((storage.foldername(name))[1]));

create policy "logos gerente sube" on storage.objects
    for insert to authenticated
    with check (bucket_id = 'logos-cooperativas' and public.puede_gestionar_logo((storage.foldername(name))[1]));

create policy "logos gerente cambia" on storage.objects
    for update to authenticated
    using (bucket_id = 'logos-cooperativas' and public.puede_gestionar_logo((storage.foldername(name))[1]))
    with check (bucket_id = 'logos-cooperativas' and public.puede_gestionar_logo((storage.foldername(name))[1]));

create policy "logos gerente borra" on storage.objects
    for delete to authenticated
    using (bucket_id = 'logos-cooperativas' and public.puede_gestionar_logo((storage.foldername(name))[1]));

-- El gerente cambia el logo y los colores de SU cooperativa (el administrador, de cualquiera).
-- p_logo_url null = sin logo; colores null = los de MoviPass.
create or replace function public.actualizar_marca_cooperativa(
    p_cooperativa_id uuid,
    p_logo_url text,
    p_color_primario text,
    p_color_secundario text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_logo text := nullif(btrim(coalesce(p_logo_url, '')), '');
    v_primario text := nullif(lower(btrim(coalesce(p_color_primario, ''))), '');
    v_secundario text := nullif(lower(btrim(coalesce(p_color_secundario, ''))), '');
    v_prefijo text;
begin
    if public.rol_actual() is distinct from 'administrador'
       and not (public.rol_actual() = 'cooperativa' and public.es_de_mi_cooperativa(p_cooperativa_id)) then
        raise exception 'Solo el gerente puede cambiar el logo y los colores de su cooperativa.' using errcode = '42501';
    end if;

    if not exists (select 1 from public.cooperativas as c where c.id = p_cooperativa_id) then
        raise exception 'La cooperativa ya no existe. Recarga la página.' using errcode = '40001';
    end if;

    if v_primario is not null and v_primario !~ '^#[0-9a-f]{6}$' then
        raise exception 'El color principal no es válido. Elige un color de la paleta.' using errcode = '23514';
    end if;

    if v_secundario is not null and v_secundario !~ '^#[0-9a-f]{6}$' then
        raise exception 'El color secundario no es válido. Elige un color de la paleta.' using errcode = '23514';
    end if;

    -- El logo tiene que estar en la carpeta de esa cooperativa en el bucket.
    if v_logo is not null then
        v_prefijo := '/storage/v1/object/public/logos-cooperativas/' || p_cooperativa_id::text || '/';

        if v_logo !~ '^https://\S+$' or length(v_logo) > 500 or position(v_prefijo in v_logo) = 0
           or v_logo ~ '\.\.' then
            raise exception 'El logo debe subirse desde la página «Mi cooperativa».' using errcode = '23514';
        end if;

        if not exists (
            select 1 from storage.objects as o
            where o.bucket_id = 'logos-cooperativas'
              and o.name = split_part(substr(v_logo, position(v_prefijo in v_logo) + length('/storage/v1/object/public/logos-cooperativas/')), '?', 1)
        ) then
            raise exception 'No se encontró el archivo del logo. Vuelve a subirlo.' using errcode = '23514';
        end if;
    end if;

    update public.cooperativas
    set logo_url = v_logo,
        color_primario = v_primario,
        color_secundario = v_secundario
    where id = p_cooperativa_id;

    return jsonb_build_object(
        'logo_url', v_logo,
        'color_primario', v_primario,
        'color_secundario', v_secundario
    );
end;
$$;

-- Nombre, logo y colores de las cooperativas del personal (para el diseño).
create or replace function public.mi_cooperativa_marca()
returns table (id uuid, nombre text, logo_url text, color_primario text, color_secundario text, estado text)
language sql
stable
security definer
set search_path = ''
as $$
    select c.id, c.nombre::text, c.logo_url, c.color_primario::text, c.color_secundario::text, c.estado::text
    from public.cooperativas as c
    join public.cooperativas_usuarios as cu on cu.cooperativa_id = c.id
    where cu.perfil_id = (select auth.uid())
      and public.rol_actual() in ('cooperativa', 'oficinista', 'bus')
    order by c.nombre;
$$;

-- ---------------------------------------------------------------------
-- 2. Foto de perfil (bucket privado)
-- ---------------------------------------------------------------------
alter table public.perfiles
    add column if not exists foto_ruta text;

alter table public.perfiles drop constraint if exists perfiles_foto_ruta_check;
alter table public.perfiles
    add constraint perfiles_foto_ruta_check
    check (foto_ruta is null or (foto_ruta = id::text || '/' || split_part(foto_ruta, '/', 2)
                                 and split_part(foto_ruta, '/', 2) ~ '^[A-Za-z0-9_-]{1,80}\.(jpg|png|webp)$'));

comment on column public.perfiles.foto_ruta is 'Ruta de la foto en el bucket privado fotos-perfil (<id>/<archivo>). Se muestra con URL firmada.';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos-perfil', 'fotos-perfil', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- El gerente ve la foto de su personal (carpeta = id del perfil).
create or replace function public.puede_ver_foto_perfil(p_carpeta text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select p_carpeta = (select auth.uid())::text
        or (
            public.rol_actual() = 'cooperativa'
            and exists (
                select 1
                from public.cooperativas_usuarios as cu
                where cu.perfil_id::text = p_carpeta
                  and public.es_de_mi_cooperativa(cu.cooperativa_id)
            )
        );
$$;

drop policy if exists "fotos-perfil dueno o gerente lee" on storage.objects;
drop policy if exists "fotos-perfil dueno sube" on storage.objects;
drop policy if exists "fotos-perfil dueno cambia" on storage.objects;
drop policy if exists "fotos-perfil dueno borra" on storage.objects;

create policy "fotos-perfil dueno o gerente lee" on storage.objects
    for select to authenticated
    using (bucket_id = 'fotos-perfil' and public.puede_ver_foto_perfil((storage.foldername(name))[1]));

create policy "fotos-perfil dueno sube" on storage.objects
    for insert to authenticated
    with check (bucket_id = 'fotos-perfil' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "fotos-perfil dueno cambia" on storage.objects
    for update to authenticated
    using (bucket_id = 'fotos-perfil' and (storage.foldername(name))[1] = (select auth.uid())::text)
    with check (bucket_id = 'fotos-perfil' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "fotos-perfil dueno borra" on storage.objects
    for delete to authenticated
    using (bucket_id = 'fotos-perfil' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Guarda (o quita, con null) la ruta de la foto propia. Devuelve la ruta anterior
-- para que la pantalla borre el archivo viejo.
create or replace function public.actualizar_mi_foto(p_ruta text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_usuario uuid := auth.uid();
    v_ruta text := nullif(btrim(coalesce(p_ruta, '')), '');
    v_anterior text;
begin
    if v_usuario is null then
        raise exception 'Inicia sesión.' using errcode = '42501';
    end if;

    if v_ruta is not null then
        if v_ruta !~ ('^' || v_usuario::text || '/[A-Za-z0-9_-]{1,80}\.(jpg|png|webp)$') then
            raise exception 'La foto debe ser JPG, PNG o WEBP y subirse desde «Mi perfil».' using errcode = '23514';
        end if;

        if not exists (
            select 1 from storage.objects as o
            where o.bucket_id = 'fotos-perfil' and o.name = v_ruta
        ) then
            raise exception 'No se encontró el archivo de la foto. Vuelve a subirla.' using errcode = '23514';
        end if;
    end if;

    select p.foto_ruta into v_anterior
    from public.perfiles as p
    where p.id = v_usuario
    for update;

    if not found then
        raise exception 'No se encontró tu perfil.' using errcode = '42501';
    end if;

    update public.perfiles set foto_ruta = v_ruta where id = v_usuario;

    return case when v_anterior is distinct from v_ruta then v_anterior end;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. destacadas_inicio() con logo y colores (mismo orden rotativo del cambio 5)
-- ---------------------------------------------------------------------
drop function if exists public.destacadas_inicio();

create function public.destacadas_inicio()
returns table (
    cooperativa text,
    origen text,
    destino text,
    hora time,
    precio_base numeric,
    fecha date,
    viaje_id uuid,
    logo_url text,
    color_primario text,
    color_secundario text
)
language sql
stable
security definer
set search_path = ''
as $$
    with hoy as (
        select public.fecha_hoy_ecuador() as d
    ),
    candidatas as (
        select f.id, c.nombre, f.origen, f.destino, f.hora, f.precio_base, prox.fecha, prox.id as viaje_id,
               c.logo_url, c.color_primario, c.color_secundario
        from public.frecuencias as f
        join public.cooperativas as c on c.id = f.cooperativa_id
        cross join hoy
        join lateral (
            select v.id, v.fecha
            from public.viajes as v
            where v.frecuencia_id = f.id
              and v.fecha between hoy.d and hoy.d + 1
              and public.viaje_a_la_venta(v.id)
            order by v.fecha
            limit 1
        ) as prox on true
        where f.destacada
          and f.activa
          and c.estado = 'activa'
          and (c.destacadas_hasta is null or c.destacadas_hasta >= hoy.d)
    ),
    numeradas as (
        select cand.*,
               row_number() over (order by cand.id) - 1 as pos,
               count(*) over () as total
        from candidatas as cand
    )
    select n.nombre::text, n.origen::text, n.destino::text, n.hora, n.precio_base, n.fecha, n.viaje_id,
           n.logo_url, n.color_primario::text, n.color_secundario::text
    from numeradas as n
    cross join hoy
    order by (((n.pos - (hoy.d - date '2026-01-01')) % n.total) + n.total) % n.total;
$$;

-- ---------------------------------------------------------------------
-- 4. Permisos
-- ---------------------------------------------------------------------
revoke all on function public.puede_gestionar_logo(text) from public, anon, authenticated;
grant execute on function public.puede_gestionar_logo(text) to authenticated;

revoke all on function public.puede_ver_foto_perfil(text) from public, anon, authenticated;
grant execute on function public.puede_ver_foto_perfil(text) to authenticated;

revoke all on function public.actualizar_marca_cooperativa(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.actualizar_marca_cooperativa(uuid, text, text, text) to authenticated;

revoke all on function public.mi_cooperativa_marca() from public, anon, authenticated;
grant execute on function public.mi_cooperativa_marca() to authenticated;

revoke all on function public.actualizar_mi_foto(text) from public, anon, authenticated;
grant execute on function public.actualizar_mi_foto(text) to authenticated;

revoke all on function public.destacadas_inicio() from public, anon, authenticated;
grant execute on function public.destacadas_inicio() to anon, authenticated;

notify pgrst, 'reload schema';

commit;
