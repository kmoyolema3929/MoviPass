-- =====================================================================
-- Cambio 12: un usuario bus solo puede estar asignado a UN bus
--
-- buses.usuario_bus_id (20261117090000_registro_buses.sql) es el usuario bus
-- habitual del bus. Hasta ahora solo la pantalla impedía asignarlo a dos
-- buses; desde aquí lo impide la base con un índice único parcial (los buses
-- sin usuario bus asignado no cuentan).
--
-- Antes se comprueba que no haya ya usuarios bus en más de un bus. Si los
-- hay, la migración se DETIENE y dice cuáles (usuario y placas): no cambia
-- datos sola. Corrígelos en «Buses» (deja cada usuario bus en un solo bus)
-- y vuelve a ejecutarla.
--
-- Al guardar un bus con un usuario bus que ya está en otro, la base responde
-- 23505 con el nombre del índice (buses_usuario_bus_unico); el formulario
-- muestra «Ese usuario bus ya está asignado a otro bus».
--
-- Se aplica a mano en el SQL Editor. Se puede ejecutar dos veces. Todo en
-- una sola transacción.
-- =====================================================================

begin;

do $$
declare
    v_repetidos text;
begin
    select string_agg(
               format('%s (%s): buses %s',
                      coalesce(nullif(btrim(concat_ws(' ', p.nombres, p.apellidos)), ''), 'sin nombre'),
                      r.usuario_bus_id,
                      r.placas),
               E'\n' order by r.usuario_bus_id)
      into v_repetidos
    from (
        select b.usuario_bus_id, string_agg(b.placa, ', ' order by b.placa) as placas
        from public.buses as b
        where b.usuario_bus_id is not null
        group by b.usuario_bus_id
        having count(*) > 1
    ) as r
    left join public.perfiles as p on p.id = r.usuario_bus_id;

    if v_repetidos is not null then
        raise exception E'Hay usuarios bus asignados a más de un bus. Deja cada uno en un solo bus y vuelve a ejecutar esta migración:\n%', v_repetidos;
    end if;
end;
$$;

create unique index if not exists buses_usuario_bus_unico
    on public.buses (usuario_bus_id)
    where usuario_bus_id is not null;

comment on index public.buses_usuario_bus_unico is
    'Un usuario bus solo puede estar asignado a un bus (cambio 12).';

notify pgrst, 'reload schema';

commit;
