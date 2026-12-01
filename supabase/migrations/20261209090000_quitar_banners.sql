-- =====================================================================
-- Cambio 12: quitar los banners de publicidad
--
-- «Publicidad» en MoviPass es que la cooperativa destaque sus frecuencias en
-- «Viajes destacados» de la portada (cupo y vigencia que da el
-- superadministrador). No hay banners. Esta migración quita lo que creó la
-- parte 4 y banners_inicio() de 20261129090000_destacadas_publicidad.sql:
--   - la función banners_inicio() (portada);
--   - las 4 políticas de storage.objects del bucket 'publicidad';
--   - la tabla publicidad_banners (sus políticas se van con ella).
--
-- NO se toca: frecuencias destacadas, cupo_destacadas, destacadas_hasta,
-- marcar_frecuencia_destacada() ni destacadas_inicio().
--
-- El BUCKET 'publicidad' y sus archivos NO se borran aquí: Supabase no deja
-- borrar archivos de Storage con SQL. Se borra a mano en el panel:
-- Storage → publicidad → vaciar y eliminar. Sin políticas, nadie lee ni
-- escribe en él desde la API mientras tanto (las URL públicas de imágenes ya
-- subidas siguen abriendo hasta que se borre).
--
-- Se aplica a mano en el SQL Editor. Se puede ejecutar dos veces. Todo en
-- una sola transacción.
-- =====================================================================

begin;

-- 1. Portada: ya no hay carrusel.
drop function if exists public.banners_inicio();

-- 2. Políticas del bucket 'publicidad' (los nombres de 20261129090000).
drop policy if exists "publicidad administrador lee" on storage.objects;
drop policy if exists "publicidad administrador sube" on storage.objects;
drop policy if exists "publicidad administrador cambia" on storage.objects;
drop policy if exists "publicidad administrador borra" on storage.objects;

-- 3. La tabla (con sus políticas, restricciones e índices).
drop table if exists public.publicidad_banners;

notify pgrst, 'reload schema';

commit;
