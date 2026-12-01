// Ejecutar: node --test tests/buscadorCompartido.test.cjs
// «Buscar viajes» del cliente (pages/cliente/buscar.html) es la MISMA búsqueda
// de la portada (index.html): mismo HTML del buscador, mismos módulos, misma
// tarjeta, destacados y páginas. Solo cambia el marco (el del panel del
// cliente: menú lateral, barra inferior y campana). Todos los enlaces
// «Buscar viajes» llevan ahí y conservan los filtros de la dirección.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');

const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');
const menus = () => import('../frontend/js/menus.js');
const filtros = () => import('../frontend/js/filtrosBusqueda.js');

const PORTADA = 'frontend/index.html';
const CLIENTE = 'frontend/pages/cliente/buscar.html';
const MODULOS = ['busqueda.js', 'resultadosBusqueda.js', 'proximosViajes.js', 'portadaDistribucion.js'];

/** HTML entre <!-- buscador:inicio ... --> y <!-- buscador:fin -->, sin sangría ni saltos de Windows. */
function bloqueBuscador(ruta) {
    const html = leer(ruta).replace(/\r\n/g, '\n');
    const inicio = html.indexOf('<!-- buscador:inicio');
    const fin = html.indexOf('<!-- buscador:fin -->');
    assert.ok(inicio !== -1 && fin > inicio, `${ruta}: faltan los comentarios del buscador`);
    assert.equal(html.indexOf('<!-- buscador:inicio', inicio + 1), -1, `${ruta}: un solo buscador`);
    return html.slice(inicio, fin).split('\n').map(l => l.trim()).filter(Boolean).join('\n');
}

/** src de los <script type="module" src="..."> de una página (solo el nombre del archivo). */
const modulosDe = html => [...html.matchAll(/<script type="module" src="([^"]+)"/g)].map(m => m[1].split('/').pop());

/* ---------- Misma página ---------- */

test('la portada y «Buscar viajes» del cliente tienen el mismo HTML del buscador', () => {
    const portada = bloqueBuscador(PORTADA);
    assert.equal(bloqueBuscador(CLIENTE), portada);

    // Lo que la portada muestra está en el bloque: filtros a la izquierda,
    // «Viajes disponibles» y resultados a la derecha, con su paginación.
    // Cambio 12 (filtro simple): Origen ⇄ Destino, Cuándo, Asientos, «Más filtros» y Buscar.
    for (const id of ['form-busqueda', 'origen', 'intercambiar-ciudades', 'destino', 'cuando', 'filtros-cuando', 'fecha',
        'asientos', 'menos-asientos', 'mas-asientos', 'boton-mas-filtros', 'mas-filtros', 'tipo-viaje', 'filtro-cooperativa',
        'buscar-viajes', 'limpiar-busqueda', 'panelFiltros', 'resumen-filtros', 'proximos-viajes', 'tarjetas-proximos',
        'paginacion-proximos', 'contador-proximos', 'resultados-busqueda', 'tarjetas-viajes', 'paginacion-resultados',
        'contador-resultados', 'ver-todos-viajes']) {
        assert.match(portada, new RegExp(`id="${id}"`), id);
    }
    assert.match(portada, /mp-portada__col-filtros/);
    assert.match(portada, /mp-portada__col-lista/);
    // Sin las listas de provincia y cantón ni los filtros repetidos de antes.
    for (const id of ['provincia-origen', 'provincia-destino', 'filtros-proximos', 'filtro-cooperativa-proximos',
        'filtros-resultados', 'filtro-grupo', 'filtros-lista-inicial']) {
        assert.doesNotMatch(portada, new RegExp(`id="${id}"`), id);
    }
});

test('cambio 12: filtro simple, en orden, sin asteriscos ni «Campo obligatorio»', () => {
    const html = bloqueBuscador(PORTADA);
    const orden = ['id="origen"', 'id="intercambiar-ciudades"', 'id="destino"', 'id="filtros-cuando"', 'id="asientos"',
        'id="boton-mas-filtros"', 'id="buscar-viajes"', 'id="limpiar-busqueda"'].map(t => html.indexOf(t));
    assert.ok(orden.every(i => i > 0), 'están todos');
    assert.deepEqual([...orden].sort((a, b) => a - b), orden, 'en este orden');
    // Una lista por ciudad (para elegir, no para escribir), con «Cualquier ciudad» primero.
    assert.equal((html.match(/<option value="" selected>Cualquier ciudad<\/option>/g) ?? []).length, 2);
    assert.doesNotMatch(html, /<datalist|list="/);
    // Cuándo: Todos, Hoy, Mañana, Esta semana y Elegir fecha.
    assert.deepEqual([...html.matchAll(/data-cuando="([a-z]+)"/g)].map(m => m[1]), ['todos', 'hoy', 'manana', 'semana', 'fecha']);
    assert.match(html, /<input id="asientos" type="number" class="form-control text-center" min="1" max="10"/);
    // «Más filtros», plegado por defecto, con Tipo de viaje y Cooperativa.
    assert.match(html, /<div id="mas-filtros" class="collapse">/);
    assert.match(html, /aria-expanded="false" aria-controls="mas-filtros"/);
    const mas = html.slice(html.indexOf('id="mas-filtros"'), html.indexOf('id="buscar-viajes"'));
    assert.match(mas, /id="tipo-viaje"/);
    assert.match(mas, /id="filtro-cooperativa"/);
    // Nada obligatorio.
    assert.doesNotMatch(html, /Campo obligatorio|required|(Origen|Destino|Asientos) \*/);
    assert.doesNotMatch(html, /Desde hoy, por fecha y hora\./);
    // «Limpiar» como enlace pequeño junto a «Buscar».
    assert.match(html, /<button id="limpiar-busqueda" type="button" class="btn btn-link btn-sm mp-filtros__limpiar">Limpiar<\/button>/);
});

test('las dos páginas cargan la búsqueda solo con buscador.js', () => {
    const portada = leer(PORTADA);
    const cliente = leer(CLIENTE);
    assert.ok(modulosDe(portada).includes('buscador.js'));
    assert.ok(modulosDe(cliente).includes('buscador.js'));
    for (const html of [portada, cliente]) {
        for (const modulo of MODULOS) assert.ok(!modulosDe(html).includes(modulo), `${modulo} va por buscador.js`);
    }
    // El cliente no tiene lógica propia de búsqueda: solo la guarda de su rol.
    assert.deepEqual(modulosDe(cliente), ['buscador.js']);
    const enLinea = [...cliente.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].map(m => m[1]);
    assert.equal(enLinea.length, 1);
    assert.match(enLinea[0], /await exigirRoles\(ROLES_COMPRADORES\);/);
    assert.doesNotMatch(enLinea[0], /busqueda|buscarViajes|proximosViajes|getElementById/);
    // Sin el buscador viejo del cliente.
    assert.doesNotMatch(cliente, /tarjeta-busqueda|¿A dónde quieres viajar\?/);
    assert.doesNotMatch(leer('frontend/css/movipass.css'), /\.tarjeta-busqueda/);
});

test('buscador.js usa los módulos de la portada, en orden, y ellos la misma tarjeta y paginación', () => {
    const codigo = leer('frontend/js/buscador.js');
    const importados = [...codigo.matchAll(/^import '\.\/([^']+)';/gm)].map(m => m[1]);
    assert.deepEqual(importados, MODULOS);

    const js = archivo => leer(`frontend/js/${archivo}`);
    assert.match(js('busqueda.js'), /from '\.\/filtrosBusqueda\.js'/);
    for (const archivo of ['resultadosBusqueda.js', 'proximosViajes.js']) {
        assert.match(js(archivo), /import \{ crearListaPorFecha \} from '\.\/tarjetaViaje\.js'/, archivo);
        assert.match(js(archivo), /from '\.\/paginacion\.js'/, archivo);
        assert.match(js(archivo), /from '\.\/filtrosBusqueda\.js'/, archivo);
    }
    // Destacados arriba de cada página en los resultados (los de «Viajes disponibles» los arma la base).
    assert.match(js('resultadosBusqueda.js'), /ordenarConDestacados\(/);
    assert.ok(!existsSync(join(__dirname, '..', 'frontend/js/buscarCliente.js')));
});

test('solo cambia el marco: el cliente tiene su panel; la portada, su barra con la sesión', () => {
    const cliente = leer(CLIENTE);
    // El marco (menú lateral, barra inferior y campana) lo arma guardas.js con diseno.js.
    assert.match(cliente, /import \{ exigirRoles \} from '\.\.\/\.\.\/js\/guardas\.js'/);
    assert.match(cliente, /ocultarPagina\.js/);
    assert.doesNotMatch(cliente, /<nav class="navbar|navSesion/);
    // Cambio 12: el cliente no lleva la franja azul (el título está en la barra
    // de arriba); la portada pública sí. La franja está fuera de buscador:inicio/fin.
    assert.match(cliente, /<h1 class="visually-hidden">Buscar viajes<\/h1>/);
    assert.doesNotMatch(cliente, /mp-portada__encabezado/);
    assert.match(leer(PORTADA), /<header class="mp-portada__encabezado">/);

    // Con sesión, la portada muestra la misma búsqueda y «Mi panel».
    const portada = leer(PORTADA);
    assert.match(portada, /<script type="module" src="js\/navSesion\.js"><\/script>/);
    assert.match(leer('frontend/js/navSesion.js'), /crearBoton\('Mi panel'/);
    assert.match(leer('frontend/js/navSesion.js'), /cliente: new URL\('\.\.\/pages\/cliente\/index\.html'/);
});

test('«Elegir asientos» desde cliente/buscar.html va directo a la selección (sin pedir sesión de nuevo)', () => {
    const tarjeta = leer('frontend/js/tarjetaViaje.js');
    // Dentro de /pages/ la selección es ../seleccion-asientos.html: desde pages/cliente/ queda en pages/.
    assert.match(tarjeta, /\/\\\/pages\\\/\/\.test\(url\.pathname\) \? '\.\.\/seleccion-asientos\.html'/);
    const destino = new URL('../seleccion-asientos.html', 'https://movipass.ec/pages/cliente/buscar.html');
    assert.equal(destino.pathname, '/pages/seleccion-asientos.html');
    // La selección deja pasar al cliente (solo pide sesión si no la hay).
    assert.match(leer('frontend/js/seleccionAsientos.js'), /exigirRoles\(ROLES_COMPRADORES\)/);
});

/* ---------- Enlaces «Buscar viajes» ---------- */

test('rutaConFiltros: «Buscar viajes» conserva los filtros de búsqueda de la dirección', async () => {
    const { RUTA_BUSCAR, rutaConFiltros } = await menus();
    assert.equal(RUTA_BUSCAR, 'cliente/buscar.html');
    assert.equal(rutaConFiltros(RUTA_BUSCAR, ''), 'cliente/buscar.html');
    assert.equal(rutaConFiltros(RUTA_BUSCAR, undefined), 'cliente/buscar.html');
    assert.equal(rutaConFiltros(RUTA_BUSCAR, '?origen=1801&destino=1701&fecha=2026-12-05&asientos=2'),
        'cliente/buscar.html?origen=1801&destino=1701&fecha=2026-12-05&asientos=2');
    // Solo los filtros de búsqueda; los demás parámetros no se pasan.
    assert.equal(rutaConFiltros(RUTA_BUSCAR, '?compra_id=9&origen=1801&redirect=/x'), 'cliente/buscar.html?origen=1801');
    // Las demás páginas del menú quedan igual.
    assert.equal(rutaConFiltros('compra/historial.html', '?origen=1801'), 'compra/historial.html');
});

test('todos los «Buscar viajes» del cliente llevan a la misma búsqueda con los filtros', async () => {
    const { menuDe, RUTA_BUSCAR } = await menus();
    const comprar = menuDe('cliente').find(i => i.texto === 'Buscar viajes');
    assert.equal(comprar.ruta, RUTA_BUSCAR);
    assert.ok(comprar.principal, 'también en la barra inferior del teléfono');

    // Menú lateral y barra inferior (diseno.js): con los filtros de la dirección, al dibujar y al pulsar.
    const diseno = leer('frontend/js/diseno.js');
    assert.equal((diseno.match(/ponerEnlaceMenu\(a, item\.ruta\);/g) ?? []).length, 2);
    assert.match(diseno, /a\.href = rutaPagina\(rutaConFiltros\(ruta, window\.location\.search\)\);/);
    assert.match(diseno, /document\.addEventListener\(tipo, actualizarEnlaceMenu, true\)/);

    // Panel del cliente: botón del encabezado y «No tienes viajes próximos».
    assert.match(leer('frontend/pages/cliente/index.html'), /<a id="btnBuscarViajes" href="buscar\.html"/);
    const inicio = leer('frontend/js/inicioCliente.js');
    assert.match(inicio, /const enlaceBuscar = \(\) => `\.\.\/\$\{rutaConFiltros\(RUTA_BUSCAR, window\.location\.search\)\}`;/);
    assert.match(inicio, /botonBuscar\.href = enlaceBuscar\(\);/);
    assert.match(inicio, /enlaceBoton\('Buscar viajes', enlaceBuscar\(\),/);

    // «Mis compras» vacío y el boleto.
    assert.match(leer('frontend/js/historial.js'), /enlace\('Buscar viajes', `\.\.\/\$\{rutaConFiltros\(RUTA_BUSCAR, window\.location\.search\)\}`/);
    assert.match(leer('frontend/pages/compra/boleto.html'), /href="\.\.\/cliente\/buscar\.html"/);
});

test('la búsqueda hecha queda en la dirección y se repite al volver o recargar', async () => {
    const { busquedaDesdeUrl, consultaConBusqueda, criteriosBusqueda } = await filtros();
    const criterios = criteriosBusqueda({ origen: '1801', destino: '1701', fecha: '2026-12-05', asientos: '3' });
    const consulta = consultaConBusqueda('', criterios);
    assert.equal(consulta, '?origen=1801&destino=1701&fecha=2026-12-05&asientos=3');
    assert.deepEqual(busquedaDesdeUrl(consulta, '2026-11-30'),
        { origen: '1801', destino: '1701', fecha: '2026-12-05', asientos: '3', tipo: '', cuando: 'fecha', cooperativa: '', horario: '' });
    // Reemplaza una búsqueda anterior y conserva otros parámetros.
    assert.equal(consultaConBusqueda('?x=1&origen=5&fecha=2026-12-01', criterios),
        '?x=1&origen=1801&fecha=2026-12-05&destino=1701&asientos=3');

    const busqueda = leer('frontend/js/busqueda.js');
    // Cambio 12: con todos los filtros (consultaConFiltros), antes de buscar.
    assert.match(busqueda, /consultaConFiltros\(lugar\.search, valoresBusqueda\(\)\)/);
    assert.match(busqueda, /recordarEnDireccion\(\);\s+\/\/ Sin origen o sin destino/);
    // «Buscar viajes» del menú lleva también Cuándo, Tipo y Cooperativa.
    const { PARAMETROS_BUSQUEDA } = await menus();
    assert.deepEqual(PARAMETROS_BUSQUEDA, ['origen', 'destino', 'fecha', 'cuando', 'horario', 'asientos', 'tipo', 'cooperativa']);
    assert.match(busqueda, /historial\.replaceState\(/);
    // «Limpiar» la quita (portadaDistribucion.js).
    assert.match(leer('frontend/js/portadaDistribucion.js'), /history\.replaceState\(null, '', location\.pathname \+ location\.hash\)/);
});

/* ---------- Cambio 12: ciudades del buscador ---------- */

test('migración ciudades_con_viajes: solo cantón y provincia, los viajes a la venta de proximos_viajes, sin sesión', () => {
    const sql = leer('supabase/migrations/20261215090000_ciudades_con_viajes.sql');
    assert.match(sql, /^begin;/m);
    assert.match(sql, /^commit;/m);
    assert.match(sql, /create or replace function public\.ciudades_con_viajes\(\)\s+returns table \(canton_id smallint, provincia_id smallint, como_origen boolean, como_destino boolean\)/);
    assert.match(sql, /security definer\s+set search_path = ''/);
    // Los mismos viajes que proximos_viajes(): de hoy a 14 días, cooperativa activa y a la venta.
    assert.match(sql, /v\.fecha between hoy\.d and hoy\.d \+ 14/);
    assert.match(sql, /c\.estado = 'activa'\s+and public\.viaje_a_la_venta\(v\.id\)/);
    assert.match(sql, /grant execute on function public\.ciudades_con_viajes\(\) to anon, authenticated;/);
    assert.match(sql, /notify pgrst, 'reload schema';/);
    // No abre tablas ni cambia datos.
    assert.doesNotMatch(sql, /create policy|grant select|^\s*(update|insert|delete)\s/im);

    // La pantalla la usa; si falla (base sin la migración), muestra todas las ciudades.
    const consulta = leer('frontend/js/consultaBusqueda.js');
    assert.match(consulta, /supabase\.rpc\('ciudades_con_viajes'\)/);
    assert.match(consulta, /return null;/);
    assert.match(leer('frontend/js/busqueda.js'), /gruposCiudades\(cantones, provincias, ids, extra\)/);
});
