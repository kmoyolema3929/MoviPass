// Ejecutar: node --test tests/mejorasBusquedaYPago.test.cjs
// Cambio 12, cinco mejoras:
//  1. Cuenta para transferencias obligatoria (paso de la configuración, el
//     cliente no ve formas de pago sin cuenta y la base rechaza la compra).
//  2. Fecha opcional en el buscador (portada y cliente: el mismo buscador).
//  3. Filtro «Tipo de viaje»: Todos, Directo o Con paradas.
//  4. Recorrido con las paradas en «Ver más» (detalle_viaje_publico).
//  5. La selección de asientos abre con los asientos del filtro.
// (La tarjeta y los filtros con DOM están en resultadosBusqueda.test.cjs; los
// pasos del gerente, en panelGerente.test.cjs y gerente.test.cjs.)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');
const filtros = () => import('../frontend/js/filtrosBusqueda.js');
const cuentaPago = () => import('../frontend/js/reglasCuentaPago.js');
const compra = () => import('../frontend/js/reglasCompra.js');
const rutas = () => import('../frontend/js/rutasCompra.js');

const M_CUENTA = 'supabase/migrations/20261212090000_cuenta_pago_obligatoria.sql';
const M_BUSQUEDA = 'supabase/migrations/20261212100000_busqueda_fecha_opcional_y_paradas.sql';
const HOY = '2026-11-30';

/** Cuerpo de una función de una migración (de su create hasta el $$; o $function$; que la cierra). */
function funcion(sql, nombre) {
    const inicio = sql.search(new RegExp(`create (or replace )?function public\\.${nombre}\\(`));
    assert.ok(inicio !== -1, `falta ${nombre}`);
    const resto = sql.slice(inicio);
    const fin = resto.search(/\n\$(function)?\$;/);
    return resto.slice(0, fin);
}

/** Sin los comentarios SQL (-- ...). */
const sinComentarios = sql => sql.replace(/--.*$/gm, '');

/* ---------- 1. Cuenta para transferencias obligatoria ---------- */

test('1. migración: una transacción, comprobaciones previas y sin cambiar datos', () => {
    const sql = leer(M_CUENTA);
    const codigo = sinComentarios(sql);
    assert.match(codigo, /^\s*begin;/m);
    assert.match(codigo, /^\s*commit;/m);
    assert.match(codigo, /to_regclass\('public\.cooperativas_cuenta_pago'\) is null/);
    assert.match(codigo, /notify pgrst, 'reload schema';/);
    // No toca datos: ni update, ni delete, ni insert fuera de crear_compra_cliente.
    assert.doesNotMatch(codigo, /^\s*(update|delete from)\s/im);
    // La consulta de revisión de compras ya hechas va comentada (solo lectura).
    assert.match(sql, /-- Revisión \(SOLO LECTURA/);
    assert.match(sql, /-- where co\.metodo_pago in \('transferencia', 'deposito'\)/);
});

test('1. crear_compra_cliente: desde su definición actual y rechaza la compra si la cooperativa no tiene cuenta', () => {
    const nueva = funcion(leer(M_CUENTA), 'crear_compra_cliente');
    const actual = funcion(leer('supabase/migrations/20261206090000_gerente_datos_minimos.sql'), 'crear_compra_cliente');
    // Todo lo de la definición actual sigue igual (solo se agrega la revisión de la cuenta).
    const revision = /\n\n  -- Cambio 12: transferencia y depósito van a la cuenta de la cooperativa\.[\s\S]*?\n  end if;\n/;
    assert.match(nueva, revision);
    assert.equal(nueva.replace(revision, ''), actual);
    // Después de saber la cooperativa del viaje y antes de reservar asientos.
    assert.ok(nueva.indexOf('_viaje_para_venta') < nueva.indexOf('cooperativa_tiene_cuenta_pago'));
    assert.ok(nueva.indexOf('cooperativa_tiene_cuenta_pago') < nueva.indexOf('_preparar_pasajeros'));
    assert.match(nueva, /raise exception 'Esta cooperativa todavía no recibe transferencias ni depósitos en la aplicación\. Compra tu boleto en su ventanilla\.'\s+using errcode = '22023';/);
    assert.match(leer(M_CUENTA), /grant execute on function public\.crear_compra_cliente\(uuid, text, jsonb\) to authenticated;/);
});

test('1. metodos_pago_de_viaje: solo dice si hay cuenta (nunca sus datos) y solo con sesión', () => {
    const sql = leer(M_CUENTA);
    const cuerpo = funcion(sql, 'metodos_pago_de_viaje');
    assert.match(cuerpo, /security definer/);
    assert.match(cuerpo, /set search_path = ''/);
    assert.match(cuerpo, /'cuenta_registrada', true, 'metodos', jsonb_build_array\('transferencia', 'deposito'\)/);
    assert.match(cuerpo, /'cuenta_registrada', false, 'metodos', '\[\]'::jsonb/);
    assert.doesNotMatch(cuerpo, /numero_cuenta|titular|banco|identificacion/);
    assert.match(sql, /revoke all on function public\.metodos_pago_de_viaje\(uuid\) from public, anon, authenticated;\s+grant execute on function public\.metodos_pago_de_viaje\(uuid\) to authenticated;/);
    // La ayuda interna no se puede llamar desde la aplicación.
    assert.match(sql, /revoke all on function public\.cooperativa_tiene_cuenta_pago\(uuid\) from public, anon, authenticated;/);
    assert.doesNotMatch(sql, /grant execute on function public\.cooperativa_tiene_cuenta_pago/);
});

test('1. resumen_panel_gerente: desde su definición actual y con pasos.cuenta_pago', () => {
    const nueva = funcion(leer(M_CUENTA), 'resumen_panel_gerente');
    const actual = funcion(leer('supabase/migrations/20261208110000_resumen_panel_personal.sql'), 'resumen_panel_gerente');
    const agregado = /,\n            -- Cambio 12: cuenta para transferencias registrada \(paso obligatorio\)\.\n            'cuenta_pago', exists \([\s\S]*?\n            \)\n/;
    assert.match(nueva, agregado);
    assert.equal(nueva.replace(agregado, '\n'), actual);
});

test('1. al comprar: sin cuenta no hay «Transferencia» ni «Depósito», se explica y no se puede continuar', async () => {
    const { metodosDisponibles, METODOS_PAGO, MENSAJE_SIN_METODOS } = await cuentaPago();
    assert.deepEqual(Object.keys(METODOS_PAGO), ['transferencia', 'deposito']);
    assert.deepEqual(metodosDisponibles({ cuenta_registrada: true, metodos: ['transferencia', 'deposito'] }),
        { metodos: ['transferencia', 'deposito'], sinCuenta: false });
    assert.deepEqual(metodosDisponibles({ cuenta_registrada: false, metodos: [] }), { metodos: [], sinCuenta: true });
    // Solo los conocidos y en su orden.
    assert.deepEqual(metodosDisponibles({ cuenta_registrada: true, metodos: ['efectivo', 'deposito'] }),
        { metodos: ['deposito'], sinCuenta: false });
    // Sin respuesta (migración sin aplicar o error): las dos, como antes; la base revisa al reservar.
    assert.deepEqual(metodosDisponibles(null), { metodos: ['transferencia', 'deposito'], sinCuenta: false });
    assert.match(MENSAJE_SIN_METODOS, /no recibe transferencias ni depósitos/);
    assert.match(MENSAJE_SIN_METODOS, /ventanilla/);

    const js = leer('frontend/js/resumen-compra.js');
    assert.match(js, /supabase\.rpc\('metodos_pago_de_viaje', \{ p_viaje_id: borrador\.viaje\.id \}\)/);
    assert.match(js, /radio\.closest\('\.form-check'\)\.hidden = !disponible;/);
    assert.match(js, /radio\.disabled = !disponible;/);
    assert.match(js, /\$\('btnContinuarPago'\)\.disabled = sinCuenta;/);
    assert.match(js, /if \(reservando \|\| sinFormaDePago\) return;/);
    const html = leer('frontend/pages/compra/resumen-compra.html');
    assert.match(html, /id="avisoMetodosPago" class="alert alert-warning[^"]*" role="status" hidden/);
    // Sin d-flex: su display !important le ganaba a «hidden» y salía un recuadro vacío con cuenta.
    assert.doesNotMatch(html.match(/<div id="avisoMetodosPago"[^>]*>/)[0], /d-flex/);
    assert.match(html, /id="textoMetodosPago"/);
});

test('1. «Mi cooperativa»: el panel, el asistente y la campana llevan al formulario, y al guardar sale «Siguiente paso»', async () => {
    const { enlaceAviso } = await import('../frontend/js/menus.js');
    assert.equal(enlaceAviso('cuenta_pago_faltante', 'cooperativa'), 'cooperativa/mi-cooperativa.html#formCuenta');
    assert.match(leer('frontend/pages/cooperativa/mi-cooperativa.html'), /<form id="formCuenta"/);

    const js = leer('frontend/js/miCooperativa.js');
    assert.match(js, /import \{ prepararSiguientePaso, revisarSiguientePaso \} from '\.\/siguientePaso\.js';/);
    assert.match(js, /const rol = await exigirRoles\(\['cooperativa'\]\);\nvoid prepararSiguientePaso\(rol\);/);
    assert.match(js, /ponerCuenta\(data\);[\s\S]*?void revisarSiguientePaso\(\);/);
    assert.match(js, /if \(window\.location\.hash === '#formCuenta'\) irAFormularioCuenta\(\);/);
});

/* ---------- 2. Fecha opcional ---------- */

test('2. fecha opcional: en «Cuándo» («Elegir fecha» la muestra), sin «required», igual en la portada y en el cliente', () => {
    for (const pagina of ['frontend/index.html', 'frontend/pages/cliente/buscar.html']) {
        const html = leer(pagina);
        // Cambio 12: «Fecha (opcional)» y «Cuándo» se unieron.
        assert.doesNotMatch(html, /Fecha \(opcional\)/, pagina);
        assert.match(html, /data-cuando="fecha"/, pagina);
        assert.match(html, /<div id="zona-fecha" class="mt-2" hidden>/, pagina);
        assert.match(html, /<input id="fecha" type="date" class="form-control form-control-sm" aria-describedby="fecha-error">/, pagina);
    }
});

test('2. sin fecha: criterios con fecha null, la dirección sin fecha y el título «desde hoy»', async () => {
    const { criteriosBusqueda, consultaConBusqueda, busquedaDesdeUrl, revisarBusqueda } = await filtros();
    const valores = { provinciaOrigen: '18', origen: '1801', provinciaDestino: '17', destino: '1701', fecha: '', asientos: '2' };
    assert.deepEqual(revisarBusqueda(valores, HOY), {});
    const criterios = criteriosBusqueda(valores);
    assert.equal(criterios.fecha, null);
    assert.equal(consultaConBusqueda('?fecha=2026-12-01&tipo=directo', criterios), '?tipo=directo&origen=1801&destino=1701&asientos=2');
    assert.equal(busquedaDesdeUrl('?origen=1801&destino=1701', HOY).fecha, '');

    assert.match(leer('frontend/js/portadaDistribucion.js'), /const cuando = dia \? fechaCorta\(dia\) : hasta \? 'esta semana' : 'desde hoy';/);
    // «Limpiar» deja la fecha vacía (no hoy) y Cuándo en «Todos».
    assert.match(leer('frontend/js/portadaDistribucion.js'), /if \(fecha\) fecha\.value = '';/);
    assert.match(leer('frontend/js/portadaDistribucion.js'), /ponerCuando\('todos'\);/);
});

test('2. buscar_viajes: sin fecha, desde hoy y los mismos 14 días de proximos_viajes, por fecha y hora', () => {
    const sql = leer(M_BUSQUEDA);
    const cuerpo = funcion(sql, 'buscar_viajes');
    assert.match(cuerpo, /p_fecha date default null,/);
    assert.match(cuerpo, /and \(case when p_fecha is null then v\.fecha between hoy\.d and hoy\.d \+ 14\s+else v\.fecha = p_fecha and p_fecha >= hoy\.d end\)/);
    assert.match(cuerpo, /order by d\.fecha, d\.hora, d\.cooperativa;/);
    // Mismos permisos: sin sesión.
    assert.match(sql, /grant execute on function public\.buscar_viajes\(smallint, smallint, date, integer, uuid\) to anon, authenticated;/);
});

/* ---------- 3. «Tipo de viaje» ---------- */

test('3. TIPOS_VIAJE, etiqueta de la tarjeta y filtro (directo = sin paradas intermedias)', async () => {
    const { TIPOS_VIAJE, tipoViajeValido, textoParadas, cumpleTipoViaje, filtrarViajes, viajeDesdeFila } = await filtros();
    assert.deepEqual(TIPOS_VIAJE, { '': 'Todos', directo: 'Directo', paradas: 'Con paradas' });
    assert.equal(tipoViajeValido('directo'), 'directo');
    assert.equal(tipoViajeValido('<x>'), '');
    assert.equal(tipoViajeValido(null), '');

    assert.equal(textoParadas(0), 'Directo');
    assert.equal(textoParadas(1), '1 parada');
    assert.equal(textoParadas(4), '4 paradas');
    assert.equal(textoParadas(null), '');

    const directo = { paradas: 0 };
    const conParadas = { paradas: 2 };
    assert.equal(cumpleTipoViaje(directo, 'directo'), true);
    assert.equal(cumpleTipoViaje(conParadas, 'directo'), false);
    assert.equal(cumpleTipoViaje(conParadas, 'paradas'), true);
    assert.equal(cumpleTipoViaje(directo, ''), true);
    // Sin el dato (base anterior) no se descarta.
    assert.equal(cumpleTipoViaje({ paradas: null }, 'directo'), true);
    assert.equal(filtrarViajes([directo, conParadas], { tipo: 'paradas' }).length, 1);

    const fila = { viaje_id: 'v', fecha: HOY, hora: '08:00:00', precio: '5', paradas: 2 };
    assert.equal(viajeDesdeFila(fila).paradas, 2);
    assert.equal(viajeDesdeFila({ ...fila, paradas: undefined }).paradas, null);
});

test('3. el filtro está en el buscador de las dos páginas, con las mismas opciones', async () => {
    const { TIPOS_VIAJE } = await filtros();
    for (const pagina of ['frontend/index.html', 'frontend/pages/cliente/buscar.html']) {
        const html = leer(pagina);
        const select = html.match(/<select id="tipo-viaje"[\s\S]*?<\/select>/)?.[0] ?? '';
        const opciones = [...select.matchAll(/<option value="([^"]*)"[^>]*>([^<]+)<\/option>/g)].map(m => [m[1], m[2]]);
        assert.deepEqual(opciones, Object.entries(TIPOS_VIAJE), pagina);
        assert.match(html, /<label for="tipo-viaje" class="mp-etiqueta">Tipo de viaje<\/label>/, pagina);
    }
});

test('3. en la dirección como los demás filtros y «Limpiar» lo quita', async () => {
    const { consultaConTipo, busquedaDesdeUrl, resumenFiltros } = await filtros();
    assert.equal(consultaConTipo('?origen=1', 'directo'), '?origen=1&tipo=directo');
    assert.equal(consultaConTipo('?origen=1&tipo=directo', 'paradas'), '?origen=1&tipo=paradas');
    assert.equal(consultaConTipo('?origen=1&tipo=directo', ''), '?origen=1');
    assert.equal(consultaConTipo('?tipo=directo', ''), '');
    assert.equal(busquedaDesdeUrl('?tipo=paradas', HOY).tipo, 'paradas');
    assert.equal(busquedaDesdeUrl('?tipo=otro', HOY).tipo, '');
    assert.equal(resumenFiltros({ origen: 'Ambato', destino: 'Loja', fecha: '', asientos: '1', tipo: 'directo' }),
        'Ambato → Loja · 1 asiento · Directo');

    const busqueda = leer('frontend/js/busqueda.js');
    assert.match(busqueda, /tipoViaje\.value = inicial\.tipo;/);
    // Cambio 12: la dirección se guarda con todos los filtros al cambiar el tipo.
    assert.match(busqueda, /tipoViaje\?\.addEventListener\('change', recordarEnDireccion\);/);
    // «Limpiar»: el tipo vuelve a «Todos» y la dirección queda sin filtros.
    const distribucion = leer('frontend/js/portadaDistribucion.js');
    assert.match(distribucion, /for \(const select of \[origen, destino, tipoViaje, cooperativa\]\) if \(select\) select\.value = '';/);
    assert.match(distribucion, /history\.replaceState\(null, '', location\.pathname \+ location\.hash\)/);
});

test('3. «Viajes disponibles»: la base filtra por tipo antes de armar destacados y páginas', async () => {
    const sql = leer(M_BUSQUEDA);
    const cuerpo = funcion(sql, 'proximos_viajes');
    assert.match(cuerpo, /p_tipo text default null/);
    assert.match(cuerpo, /\(select count\(\*\) from public\.paradas as pa where pa\.frecuencia_id = f\.id\)::int as paradas/);
    // El filtro va en «disponibles», de donde salen los destacados, el total y las páginas.
    const disponibles = cuerpo.slice(cuerpo.indexOf('disponibles as ('), cuerpo.indexOf('primeros as ('));
    assert.match(disponibles, /p_tipo = 'directo' and d\.paradas = 0/);
    assert.match(disponibles, /p_tipo = 'paradas' and d\.paradas > 0/);
    assert.match(cuerpo, /from disponibles as x\s+where x\.destacada/);
    assert.match(sql, /drop function if exists public\.proximos_viajes\(date, date, uuid, integer, integer\);/);
    assert.match(sql, /grant execute on function public\.proximos_viajes\(date, date, uuid, integer, integer, text\) to anon, authenticated;/);
    // buscar_viajes devuelve las paradas (la pantalla filtra, como por cooperativa y grupo).
    assert.match(funcion(sql, 'buscar_viajes'), /paradas integer\n\)/);

    // Solo se envía p_tipo con un tipo elegido (funciona sin la migración).
    assert.match(leer('frontend/js/consultaBusqueda.js'), /\.\.\.\(tipo \? \{ p_tipo: tipo \} : \{\}\)/);
    // Cambio 12: con la lista a la vista (si no, lo aplican los resultados).
    assert.match(leer('frontend/js/proximosViajes.js'), /tipoViaje\?\.addEventListener\('change', \(\) => \{ if \(activa\(\)\) void cargar\(1\); \}\);/);
    const { textoProximos } = await filtros();
    assert.equal(textoProximos(0, 'todos', false, true), 'No hay viajes de ese tipo a la venta en los próximos días. Prueba con otro filtro.');
    assert.equal(textoProximos(0, 'fecha', false, false, '2026-12-05'), 'No hay viajes a la venta para el 05/12. Prueba con otro filtro.');
});

/* ---------- 4. Recorrido en «Ver más» ---------- */

test('4. recorrido: origen con la salida, paradas en orden con su hora estimada y destino; si es directo, lo dice', async () => {
    const { recorridoViaje, textoRecorrido } = await filtros();
    assert.deepEqual(recorridoViaje({
        origen: 'Ambato', destino: 'Quito', hora: '08:00:00',
        paradas: [{ nombre: 'Salcedo', hora_estimada: '08:25:00' }, { nombre: 'Latacunga', hora_estimada: null }]
    }), [
        { tipo: 'origen', lugar: 'Ambato', hora: '08:00', nota: 'salida' },
        { tipo: 'parada', lugar: 'Salcedo', hora: '08:25', nota: 'hora estimada' },
        { tipo: 'parada', lugar: 'Latacunga', hora: '', nota: '' },
        { tipo: 'destino', lugar: 'Quito', hora: '', nota: 'llegada' }
    ]);
    assert.equal(recorridoViaje({ origen: 'A', destino: 'B', hora: '06:00', paradas: [] }).length, 2);
    assert.equal(textoRecorrido([]), 'Viaje directo: sin paradas intermedias.');
    assert.equal(textoRecorrido([{}]), '1 parada intermedia.');
    assert.equal(textoRecorrido([{}, {}]), '2 paradas intermedias.');
});

test('4. las paradas llegan de detalle_viaje_publico (segura, sin abrir la tabla) en su orden', () => {
    const sql = leer('supabase/migrations/20261203100000_proximos_viajes_total.sql');
    const cuerpo = funcion(sql, 'detalle_viaje_publico');
    assert.match(cuerpo, /security definer/);
    assert.match(cuerpo, /jsonb_build_object\('nombre', p\.nombre, 'hora_estimada', p\.hora_estimada\)\s+order by p\.orden, p\.hora_estimada/);
    assert.match(cuerpo, /select case when public\.viaje_a_la_venta\(v\.id\)/);
    // Ninguna migración nueva abre permisos de la tabla paradas.
    for (const m of [M_CUENTA, M_BUSQUEDA]) assert.doesNotMatch(sinComentarios(leer(m)), /grant [^;]* on (table )?public\.paradas/i);
    // La pantalla usa esa función (consultaBusqueda.detalleViaje).
    assert.match(leer('frontend/js/consultaBusqueda.js'), /supabase\.rpc\('detalle_viaje_publico', \{ p_viaje_id: viajeId \}\)/);
});

/* ---------- 5. Asientos del filtro en la selección ---------- */

test('5. urlSeleccion pasa los asientos del filtro (2 a 10) y leerAsientosPedidos los lee', async () => {
    const { urlSeleccion } = await filtros();
    assert.equal(urlSeleccion('s.html', 'v1', '2'), 's.html?viaje_id=v1&asientos=2');
    assert.equal(urlSeleccion('s.html', 'v1', 10), 's.html?viaje_id=v1&asientos=10');
    for (const valor of ['1', '', null, undefined, '0', '11', 'dos', '2.5']) {
        assert.equal(urlSeleccion('s.html', 'v1', valor), 's.html?viaje_id=v1', String(valor));
    }
    const { leerAsientosPedidos } = await rutas();
    assert.equal(leerAsientosPedidos('?viaje_id=v1&asientos=2'), '2');
    assert.equal(leerAsientosPedidos('?viaje_id=v1'), null);
});

test('5. cantidadInicial: la del filtro; inválida o mayor a lo posible, el máximo posible y un aviso', async () => {
    const { cantidadInicial } = await compra();
    assert.deepEqual(cantidadInicial(null, 40), { cantidad: 1, aviso: '' });
    assert.deepEqual(cantidadInicial('2', 40), { cantidad: 2, aviso: '' });
    assert.deepEqual(cantidadInicial('10', 10), { cantidad: 10, aviso: '' });

    const pocos = cantidadInicial('4', 3);
    assert.equal(pocos.cantidad, 3);
    assert.equal(pocos.aviso, 'Pediste 4 asientos, pero este viaje tiene 3 asientos libres. Te dejamos 3 asientos; puedes cambiarlo.');
    assert.equal(cantidadInicial('2', 1).aviso, 'Pediste 2 asientos, pero este viaje tiene 1 asiento libre. Te dejamos 1 asiento; puedes cambiarlo.');

    const demasiados = cantidadInicial('15', 40);
    assert.equal(demasiados.cantidad, 10);
    assert.match(demasiados.aviso, /el máximo por compra es 10/);

    for (const valor of ['dos', '0', '-1', '2.5']) {
        const r = cantidadInicial(valor, 6);
        assert.equal(r.cantidad, 6, valor);
        assert.match(r.aviso, /no es válida\. Te dejamos 6 asientos, el máximo posible/, valor);
    }
    // Sin asientos libres: la pantalla ya avisa que no hay; no se inventa otro aviso.
    assert.deepEqual(cantidadInicial('3', 0), { cantidad: 1, aviso: '' });
});

test('5. la selección de asientos abre con esa cantidad y avisa si la cambió', () => {
    const js = leer('frontend/js/seleccionAsientos.js');
    assert.match(js, /cantidadInicial\(leerAsientosPedidos\(window\.location\.search\), asientosLibres\(\)\)/);
    // El aviso se queda hasta que lo cierre (no desaparece a los 5 segundos).
    assert.match(js, /\$\('cantidadAsientos'\)\.value = String\(inicial\);[\s\S]*?if \(aviso\) mostrarAlerta\(aviso, 'warning', \{ duracion: 0 \}\);/);
    // Antes de aplicar la cantidad (así el mapa espera esa cantidad de asientos).
    assert.ok(js.indexOf("$('cantidadAsientos').value = String(inicial);") < js.lastIndexOf('aplicarCantidad({ avisar: false });'));
});
