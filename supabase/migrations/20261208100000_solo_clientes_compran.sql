-- =====================================================================
-- Cambio 12: solo las cuentas de CLIENTE compran boletos
--
-- El gerente, el oficinista, el usuario bus y el superadministrador son
-- cuentas de trabajo y no compran. Quien quiera comprar crea su propia
-- cuenta de cliente con otro correo.
--
-- puede_comprar_en_app(): solo rol 'cliente'. Es la definición ACTUAL
-- (20261202090000_solo_cliente_compra.sql), que ya lo hacía; aquí se deja
-- explícito y se recarga el esquema (aquella migración no llamaba a
-- notify pgrst). La usan crear_compra_cliente() y pasajero_de_mis_compras(),
-- que rechazan a cualquier otro rol. La venta en oficina y en ruta
-- (oficinista y usuario bus) no usa esta función y sigue igual.
--
-- No se borran mis_compras() (cada uno ve solo las suyas: para el personal
-- queda vacía) ni el trigger compras_no_validar_propia: no estorban.
--
-- Se aplica a mano en el SQL Editor. Se puede ejecutar dos veces. Todo en
-- una sola transacción. create or replace conserva los permisos; se repiten
-- para dejarlos explícitos (los mismos de 20261130090200_personal_que_compra.sql).
-- =====================================================================

begin;

do $$
begin
    if to_regprocedure('public.rol_actual()') is null then
        raise exception 'Falta la función rol_actual() de cambios anteriores.';
    end if;
end;
$$;

create or replace function public.puede_comprar_en_app()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select auth.uid() is not null
       and public.rol_actual() = 'cliente';
$$;

-- Mismos permisos de siempre.
revoke all on function public.puede_comprar_en_app() from public, anon, authenticated;
grant execute on function public.puede_comprar_en_app() to authenticated;

notify pgrst, 'reload schema';

commit;
