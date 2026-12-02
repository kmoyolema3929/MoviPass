-- =====================================================================
-- Asignar una oficinista a un grupo de bus
--
-- - grupos_bus.oficinista_id: oficinista responsable del grupo.
-- - Oficinista solo ve grupos/buses asignados a ella.
-- - Gerente/admin siguen viendo todos los de la cooperativa.
-- =====================================================================

begin;

alter table public.grupos_bus
    add column if not exists oficinista_id uuid references public.perfiles(id) on delete set null;

create index if not exists grupos_bus_oficinista_idx on public.grupos_bus (oficinista_id);

comment on column public.grupos_bus.oficinista_id is
    'Oficinista asignada al grupo. Solo ella ve este grupo y sus buses cuando inicia sesión como oficinista.';

-- Validar que la oficinista pertenezca a la misma cooperativa y tenga rol oficinista.
create or replace function public.validar_oficinista_de_grupo()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
    v_ok boolean;
begin
    if new.oficinista_id is null then
        return new;
    end if;

    select exists (
        select 1
        from public.perfiles as p
        join public.cooperativas_usuarios as cu on cu.perfil_id = p.id
        where p.id = new.oficinista_id
          and p.rol = 'oficinista'
          and p.estado = 'activo'
          and cu.cooperativa_id = new.cooperativa_id
    ) into v_ok;

    if not coalesce(v_ok, false) then
        raise exception 'La oficinista elegida no pertenece a esta cooperativa o no está activa.'
            using errcode = '23514';
    end if;

    return new;
end;
$$;

drop trigger if exists grupos_bus_validar_oficinista on public.grupos_bus;
create trigger grupos_bus_validar_oficinista
    before insert or update of oficinista_id, cooperativa_id on public.grupos_bus
    for each row
    execute function public.validar_oficinista_de_grupo();

-- ---------------------------------------------------------------------
-- RLS grupos_bus: oficinista solo ve sus grupos asignados.
-- ---------------------------------------------------------------------
drop policy if exists "grupos_bus lectura" on public.grupos_bus;
create policy "grupos_bus lectura"
    on public.grupos_bus
    for select
    to authenticated
    using (
        (select public.rol_actual()) = 'administrador'
        or (
            public.es_de_mi_cooperativa(cooperativa_id)
            and (
                (select public.rol_actual()) <> 'oficinista'
                or oficinista_id = auth.uid()
            )
        )
    );

-- ---------------------------------------------------------------------
-- RLS buses: oficinista solo ve buses de grupos asignados.
-- ---------------------------------------------------------------------
drop policy if exists "oficinista consulta los buses de su cooperativa" on public.buses;
create policy "oficinista consulta los buses de su cooperativa"
    on public.buses
    for select
    to authenticated
    using (
        (select public.rol_actual()) = 'oficinista'
        and public.es_de_mi_cooperativa(cooperativa_id)
        and exists (
            select 1
            from public.grupos_bus as g
            where g.id = buses.grupo_id
              and g.oficinista_id = auth.uid()
        )
    );

notify pgrst, 'reload schema';

commit;