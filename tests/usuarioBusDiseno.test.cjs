// Ejecutar: node --test tests/usuarioBusDiseno.test.cjs
// Cambio 12: el usuario bus (chofer, controlador y dueño) con el mismo diseño
// que los demás roles; la barra del menú ya no tapa las pestañas del viaje.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');
const PAGINAS = ['index', 'viaje', 'historial', 'recaudacion'];

test('sin barra negra, tarjetas gruesas ni letra propia: el tema de los demás roles', () => {
    const css = leer('frontend/css/movipass.css');
    assert.doesNotMatch(css, /\.app-bus \.mp-barra/);
    assert.doesNotMatch(css, /\.app-bus \{\s+font-size/);
    assert.doesNotMatch(css, /\.app-bus \.card \{ border: 2px solid #212529/);
    assert.doesNotMatch(css, /\.app-bus \.text-muted/);
    assert.match(css, /\.app-bus \.card \{ border: 1px solid var\(--mp-borde\); border-radius: var\(--mp-radio\); box-shadow: var\(--mp-sombra-sm\); \}/);
    // Las pestañas del viaje, blancas como la barra inferior del marco.
    const barra = css.slice(css.indexOf('.app-bus .barra-inferior {'), css.indexOf('.app-bus .con-barra-inferior'));
    assert.match(barra, /background: var\(--mp-superficie\);/);
    assert.match(barra, /\[aria-selected="true"\] \{ background: var\(--mp-marca-suave\); color: var\(--mp-marca\); \}/);
    assert.doesNotMatch(barra, /#111/);
});

test('las páginas del usuario bus usan los botones y el ancho de los demás paneles', () => {
    for (const nombre of PAGINAS) {
        const html = leer(`frontend/pages/usuario-bus/${nombre}.html`);
        const js = nombre === 'index' || nombre === 'viaje' || nombre === 'historial' ? leer(`frontend/pages/usuario-bus/${nombre}.js`) : '';
        assert.doesNotMatch(html + js, /btn-xl|btn-dark|btn-outline-dark|table-dark|border-dark/, nombre);
        assert.doesNotMatch(html, /style="max-width: (640|760)px;"/, nombre);
    }
    assert.match(leer('frontend/pages/usuario-bus/index.html'), /class="container my-4 flex-grow-1 mp-gerente mp-bus" style="max-width: 1100px;"/);
});

test('panel: franja como la del oficinista, accesos con su motivo y estado vacío del tema', async () => {
    const html = leer('frontend/pages/usuario-bus/index.html');
    const js = leer('frontend/pages/usuario-bus/index.js');
    assert.match(html, /<header class="mp-gerente__cabecera mp-franja-panel mb-3">/);
    for (const id of ['franjaTitulo', 'fechaHoy', 'franjaLogo', 'franjaUsuario', 'franjaRol']) assert.match(html, new RegExp(`id="${id}"`));

    // Validar y Vender: primarios; Reporte e Historial: contorno. Cuatro por fila desde md.
    assert.match(html, /<div class="col-6 col-md-3">\s+<a id="accesoValidar" class="btn btn-primary btn-lg/);
    assert.match(html, /<a id="accesoVender" class="btn btn-primary btn-lg/);
    assert.match(html, /<a id="accesoReporte" class="btn btn-outline-primary btn-lg/);
    assert.match(html, /<a class="btn btn-outline-primary btn-lg w-100 mp-bus__acceso" href="historial\.html">/);
    assert.doesNotMatch(html, /avisoAccesos/);
    // Bloqueado: sin enlace, aria-disabled y el motivo debajo.
    assert.match(js, /a\.removeAttribute\('href'\);\s+a\.setAttribute\('role', 'link'\);\s+a\.setAttribute\('aria-disabled', 'true'\);/);
    assert.match(js, /\$\(motivoId\)\.textContent = href \? '' : motivo;/);
    const css = leer('frontend/css/movipass.css');
    assert.match(css, /\.mp-bus__acceso\.disabled \{\s+background: var\(--mp-superficie-2\); border-color: var\(--mp-borde\); color: var\(--mp-texto-suave\); opacity: 1;/);

    const { accesosConMotivo, MOTIVO_SIN_VIAJE } = await import('../frontend/js/panelUsuarioBus.js');
    assert.equal(MOTIVO_SIN_VIAJE, 'Disponible cuando inicies un viaje');
    const nada = accesosConMotivo({ validar: null, vender: null, reporte: null, aviso: '' });
    assert.deepEqual([nada.validar.motivo, nada.vender.motivo, nada.reporte.motivo], Array(3).fill(MOTIVO_SIN_VIAJE));

    // «Hoy no tienes viajes» y «Aún no tienes buses»: tarjeta y estado vacío del tema.
    assert.match(js, /const tarjeta = el\('div', 'mp-tarjeta'\);\s+const vacio = el\('div', 'mp-vacio py-3'\);/);
    assert.match(js, /estadoVacio\('calendar-x', 'Hoy no tienes viajes', MENSAJES_BUS\.sinViajes\)/);
    assert.match(js, /estadoVacio\('bus-front', 'Aún no tienes buses', MENSAJES_BUS\.sinBuses\)/);
    // El dueño: sus buses en tarjetas, dos por fila desde md.
    assert.match(html, /<div id="listaBusesDueno" class="mp-bus__buses"><\/div>/);
});

test('menú lateral: bajo el nombre, la función del usuario bus (como en la franja)', () => {
    const js = leer('frontend/js/diseno.js');
    assert.match(js, /if \(rol === 'bus' && FUNCION_FRANJA\[funcionActual\]\) return FUNCION_FRANJA\[funcionActual\];/);
    assert.match(js, /el\('small', '', rolVisible\(rol\)\)/);
});

test('teléfono: la barra del menú no tapa las pestañas Validar, Vender y Manifiesto', () => {
    const js = leer('frontend/js/diseno.js');
    // El contenido aún no está en el documento cuando se revisa: se busca en él.
    assert.match(js, /const tieneBarraPropia = Boolean\(contenido\.querySelector\('\.barra-inferior'\)\);/);
    assert.doesNotMatch(js, /document\.querySelector\('\.barra-inferior'\)/);
    const viaje = leer('frontend/pages/usuario-bus/viaje.html');
    for (const [id, icono] of [['tabValidar', 'qr-code-scan'], ['tabVender', 'cash-stack'], ['tabManifiesto', 'people']]) {
        assert.match(viaje, new RegExp(`id="${id}"[^>]*><i class="bi bi-${icono}" aria-hidden="true"></i><span>`), id);
    }
});

test('flujo del viaje: iniciar, validar (cámara o código), vender con QR, finalizar y reporte', () => {
    const js = leer('frontend/pages/usuario-bus/viaje.js');
    assert.match(js, /rpc\('iniciar_viaje', \{ p_viaje_id: viajeId \}\)/);
    assert.match(js, /rpc\('validar_boleto', \{/);
    // Sin cámara (no https, sin lector o sin permiso): se escribe el código.
    assert.match(js, /La cámara solo funciona en una página segura \(https\)\. Escribe el código del boleto\./);
    assert.match(js, /No se pudo abrir la cámara\. Permite el uso de la cámara en el navegador o escribe el código\./);
    assert.match(leer('frontend/pages/usuario-bus/viaje.html'), /<form id="formCodigo"/);
    assert.match(js, /rpc\('vender_en_ruta', \{/);
    assert.match(js, /crearBoletoImpreso\(datosBoleto\(b, datosViaje, \{ tipos, origen: 'EN_RUTA' \}\), \{ descargar: true, grande: true \}\)/);
    assert.match(js, /rpc\('finalizar_viaje', \{ p_viaje_id: viajeId \}\)/);
    assert.match(leer('frontend/pages/usuario-bus/recaudacion.js'), /doc\.text\('MoviPass - Recaudación en ruta'/);
    assert.match(leer('frontend/pages/usuario-bus/historial.js'), /rpc\('historial_viajes_bus'/);
    // El recuadro de cada pasajero, como las tarjetas del tema.
    assert.match(js, /const tarjeta = el\('div', 'mp-tarjeta mb-3'\);/);
});

test('cliente: «Buscar viajes» sin la franja azul; la portada la conserva', () => {
    const cliente = leer('frontend/pages/cliente/buscar.html');
    assert.doesNotMatch(cliente, /mp-portada__encabezado|Elige tu viaje y tus asientos/);
    assert.match(cliente, /<h1 class="visually-hidden">Buscar viajes<\/h1>\s+<!-- buscador:inicio/);
    assert.match(leer('frontend/index.html'), /<header class="mp-portada__encabezado">[\s\S]*<!-- buscador:inicio/);
});

/* Cambio 12: pantalla del viaje (encabezado compacto, Validar en una tarjeta, pestañas). */

test('viaje: centrado con ancho máximo (también historial y recaudación); a lo ancho en el teléfono', () => {
    for (const nombre of ['viaje', 'historial', 'recaudacion']) {
        assert.match(leer(`frontend/pages/usuario-bus/${nombre}.html`), /<main class="container my-4 flex-grow-1[^"]*mp-bus-pagina">/, nombre);
    }
    assert.match(leer('frontend/css/movipass.css'), /\.app-bus \.mp-bus-pagina \{ max-width: 960px; \}/);
});

test('viaje: encabezado compacto con las cifras del tema; la recaudación es un dato; Finalizar aparte', () => {
    const js = leer('frontend/pages/usuario-bus/viaje.js');
    assert.match(js, /el\('div', `mp-cifra mp-viaje-bus__cifra/);
    for (const texto of ['Abordaron', 'Por abordar', 'Sin pagar', 'Libres', 'Recaudado en ruta']) assert.match(js, new RegExp(`'${texto}'`));
    // Ya no es un botón ni un enlace.
    assert.doesNotMatch(js, /`Recaudación en ruta: \$\{dinero/);
    // Finalizar: secundario, en su propio bloque y con confirmación.
    assert.match(js, /const cierre = el\('div', 'mp-viaje-bus__cierre'\);/);
    assert.match(js, /el\('button', 'btn btn-outline-secondary', 'Finalizar viaje'\)/);
    assert.match(js, /if \(!confirm\(mensaje\)\) return;/);
});

test('validar: una tarjeta con «Escanear código QR» arriba y el selector código / cédula debajo', async () => {
    const html = leer('frontend/pages/usuario-bus/viaje.html');
    assert.match(html, /<div id="zonaValidar" class="card mb-3">/);
    const tarjeta = html.slice(html.indexOf('id="zonaValidar"'), html.indexOf('<!-- VENDER'));
    assert.ok(tarjeta.indexOf('Escanear código QR') < tarjeta.indexOf('name="modoValidar"'));
    assert.match(tarjeta, />Escribir el código</);
    assert.match(tarjeta, />Buscar por cédula</);
    assert.match(tarjeta, /<form id="formCedula" class="mt-3 d-none" novalidate>/);
    // Resultado: un aviso grande, verde (puede abordar) o rojo.
    const { RESULTADOS_VALIDACION } = await import('../frontend/js/reglasOperacion.js');
    const clases = new Set(Object.values(RESULTADOS_VALIDACION).map((r) => r.clase));
    assert.deepEqual([...clases].sort(), ['resultado-error', 'resultado-ok']);
});

test('pestañas Validar / Vender / Manifiesto: arriba en pantallas grandes, barra inferior en el teléfono', () => {
    const html = leer('frontend/pages/usuario-bus/viaje.html');
    // Dentro del contenido, antes de las secciones.
    assert.ok(html.indexOf('class="barra-inferior') < html.indexOf('id="secValidar"'));
    assert.ok(html.indexOf('class="barra-inferior') < html.indexOf('</main>'));
    const css = leer('frontend/css/movipass.css');
    assert.match(css, /@media \(min-width: 992px\) \{\s+\.app-bus \.barra-inferior \{\s+position: static;/);
});
