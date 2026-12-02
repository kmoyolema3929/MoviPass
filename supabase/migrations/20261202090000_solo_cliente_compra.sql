-- =====================================================================
-- Solo el cliente compra boletos desde la aplicación
--
-- Las cuentas del personal (gerente, oficinista, usuario bus) y del
-- superadministrador son cuentas de trabajo: ya no compran para sí mismas.
-- Quien quiera comprar crea su propia cuenta de cliente.
--
-- puede_comprar_en_app() la usan crear_compra_cliente() y
-- pasajero_de_mis_compras(); con este cambio rechazan a cualquier rol que no
-- sea cliente. La venta en oficina y en ruta (oficinista y usuario bus) no
-- usa esta función y sigue igual.
--
-- Se aplica a mano en el SQL Editor. Se puede ejecutar dos veces.
-- create or replace conserva los permisos.
-- =====================================================================

begin;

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

commit;
