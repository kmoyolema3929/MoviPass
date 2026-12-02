-- =====================================================================
-- Fotos de perfil del personal en «Mi personal»
--
-- «Mi perfil» dice que el gerente ve la foto de su personal y el bucket
-- privado fotos-perfil ya se lo permite (puede_ver_foto_perfil), pero la
-- página no tenía de dónde leer la ruta de cada foto.
--
-- fotos_de_mi_personal() devuelve la ruta de la foto de los oficinistas y
-- usuarios bus de la cooperativa del gerente (solo los que tienen foto).
-- La imagen se sigue mostrando con URL firmada; la lectura del archivo la
-- controla la política del bucket.
--
-- Se aplica a mano en el SQL Editor. Se puede ejecutar dos veces.
-- =====================================================================

begin;

create or replace function public.fotos_de_mi_personal(p_cooperativa_id uuid)
returns table (perfil_id uuid, foto_ruta text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if not (
        public.rol_actual() = 'cooperativa'
        and public.es_de_mi_cooperativa(p_cooperativa_id)
    ) then
        raise exception 'No tienes permiso para ver este personal.'
            using errcode = '42501';
    end if;

    return query
    select p.id, p.foto_ruta::text
    from public.perfiles as p
    join public.cooperativas_usuarios as cu on cu.perfil_id = p.id
    where cu.cooperativa_id = p_cooperativa_id
      and p.rol in ('oficinista', 'bus')
      and p.foto_ruta is not null;
end;
$$;

revoke all on function public.fotos_de_mi_personal(uuid) from public, anon, authenticated;
grant execute on function public.fotos_de_mi_personal(uuid) to authenticated;

commit;
