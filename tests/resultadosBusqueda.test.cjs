// Ejecutar: node --test tests/resultadosBusqueda.test.cjs
// Resultados del buscador (cambio 1): tarjetas con cooperativa, ruta, hora,
// precio y asientos libres; texto seguro; enlace propio; «Ver más» abre un
// panel aparte con el detalle del bus; lista agrupada por fecha; filtros por
// cooperativa y grupo de bus; paginación.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const leer = archivo => readFileSync(join(__dirname, '../frontend/js', archivo), 'utf8');
const sinModulos = codigo => codigo.replace(/^import [\s\S]*?;\r?\n/gm, '').replace(/^export /gm, '');
const codigo = ['duracionViaje.js', 'filtrosBusqueda.js', 'marcaCooperativa.js', 'marcaViaje.js', 'tarjetaViaje.js', 'paginacion.js', 'resultadosBusqueda.js'].map(leer).map(sinModulos).join('\n');

function iniciar({ detalle = async () => null } = {}) {
    const listeners = {};
    const pedidos = [];
    const mapas = [];
    const elemento = () => ({
        children: [], hidden: false, value: '', listeners: {}, style: { props: {}, setProperty(n, v) { this.props[n] = v; } },
        appendChild(hijo) { this.children.push(hijo); },
        append(...hijos) { this.children.push(...hijos); },
        replaceChildren(...hijos) { this.children = hijos; },
        setAttribute(nombre, valor) { this[nombre] = valor; },
        removeAttribute(nombre) { delete this[nombre]; },
        addEventListener(tipo, callback) {
            this.listeners[tipo] = callback;
            listeners[tipo] = callback;
        },
    });
    const campos = Object.fromEntries([
        'form-busqueda', 'resultados-busqueda', 'estado-resultados', 'tarjetas-viajes',
        'filtros-resultados', 'filtro-cooperativa', 'filtro-grupo', 'paginacion-resultados',
        // Cambio 12: «Tipo de viaje» y asientos del formulario.
        'tipo-viaje', 'asientos',
    ].map(id => [id, Object.assign(elemento(), { hidden: true })]));
    const body = elemento();
    vm.runInNewContext(codigo, {
        document: { getElementById: id => campos[id], createElement: elemento, body },
        URLSearchParams,
        console: { error() {}, warn() {} },
        detalleViaje: async id => { pedidos.push(id); return detalle(id); },
        urlFotoBus: ruta => `https://fotos/${ruta}`,
        dibujarMapaSoloLectura: (contenedor, datos) => mapas.push(datos),
    });
    return { campos, body, pedidos, mapas, emitir: (tipo, detail) => listeners[tipo]({ detail }) };
}

/** Tarjetas de la lista (sin los encabezados por día ni el título «Destacados»). */
const tarjetas = app => app.campos['tarjetas-viajes'].children
    .filter(n => n.dataset?.parte !== 'dia' && n.dataset?.parte !== 'titulo-destacados');
/** Encabezados por día de la lista. */
const dias = app => app.campos['tarjetas-viajes'].children.filter(n => n.dataset?.parte === 'dia');

/** Busca dentro de una tarjeta el elemento con data-parte = nombre. */
function parte(nodo, nombre) {
    if (nodo?.dataset?.parte === nombre) return nodo;
    for (const hijo of nodo?.children ?? []) {
        const encontrado = parte(hijo, nombre);
        if (encontrado) return encontrado;
    }
    return null;
}

const terminar = () => new Promise(resolve => setImmediate(resolve));

const viaje = {
    id: 'viaje-1', origen: 'Ambato', destino: 'Quito', fecha: '2026-11-03', hora: '08:00:00', precio: 8.5,
    tipoBusNombre: 'Interprovincial', cooperativaNombre: '<img src=x onerror=alert(1)>', cooperativaId: 'coop-1',
    logoUrl: '', colorPrimario: '#198754', colorSecundario: '', grupoId: 'g1', grupoNombre: 'Grupo A',
    asientosLibres: 3, asientosTotal: 40, tieneFoto: true, tipo: 'compartida'
};

test('cada viaje genera una tarjeta de una línea con cooperativa, ruta, hora, precio, asientos y enlace propio', () => {
    const app = iniciar();
    app.emitir('busqueda:resultados', [viaje, { ...viaje, id: 'viaje-2' }]);
    const columnas = tarjetas(app);
    assert.equal(columnas.length, 2);
    // Cambio 12: tarjeta de una línea, una por fila, bajo el encabezado del día.
    assert.equal(columnas[0].className, 'col-12');
    assert.match(columnas[0].children[0].className, /mp-viaje-linea/);
    assert.equal(app.campos['tarjetas-viajes'].children[0].dataset.parte, 'dia');
    assert.deepEqual(dias(app).map(d => d.textContent), ['Martes 03/11']);

    const tarjeta = columnas[0];
    // Texto seguro: el nombre se pone como texto, nunca como HTML.
    assert.equal(parte(tarjeta, 'nombre').textContent, viaje.cooperativaNombre);
    // El nombre va en el primer bloque, junto al logo (no en el medio de la
    // fila), con el nombre completo en title. Cambio 12: sin la etiqueta
    // «COOPERATIVA» (logo y nombre bastan).
    const bloque = parte(tarjeta, 'cooperativa');
    assert.equal(tarjeta.children[0].children[0].children[0], bloque);
    assert.equal(parte(bloque, 'nombre').title, viaje.cooperativaNombre);
    assert.equal(parte(bloque, 'etiqueta-coop'), null);
    assert.ok(!tarjeta.children[0].children[0].children.some(n => n.dataset?.parte === 'nombre'));
    // Logo con nombre: «Logo de la cooperativa …».
    assert.equal(bloque.children[0].title, `Logo de la cooperativa ${viaje.cooperativaNombre}`);
    assert.equal(bloque.children[0]['aria-label'], `Logo de la cooperativa ${viaje.cooperativaNombre}`);
    // #198754 se lee sobre blanco: el nombre usa el color de la cooperativa.
    assert.equal(tarjeta.children[0].style.props['--mp-marca-nombre'], '#198754');
    assert.equal(parte(tarjeta, 'ruta').textContent, 'Ambato → Quito');
    // Cambio 12: sin duración, solo la salida.
    assert.deepEqual(parte(tarjeta, 'hora').children.map(n => n.textContent), ['08:00']);
    assert.equal(parte(tarjeta, 'precio').textContent, '$8.50');
    assert.equal(parte(tarjeta, 'libres').textContent, '¡Últimos 3!');
    // Fecha, tipo y grupo ya no van en la tarjeta (la fecha está en el encabezado; lo demás, en el panel).
    assert.equal(parte(tarjeta, 'fecha'), null);
    assert.equal(parte(tarjeta, 'tipo'), null);
    assert.equal(parte(tarjeta, 'grupo'), null);
    assert.equal(parte(tarjeta, 'enlace').href, 'seleccion-asientos.html?viaje_id=viaje-1');
    assert.equal(parte(columnas[1], 'enlace').href, 'seleccion-asientos.html?viaje_id=viaje-2');
    // Colores de la cooperativa solo en su tarjeta.
    assert.equal(tarjeta.children[0].style.props['--mp-marca'], '#198754');
});

test('«Ver más» abre el panel aparte y carga una sola vez el bus, las paradas y la plantilla', async () => {
    const app = iniciar({
        detalle: async () => ({
            viaje: { tipo: 'compartida', paradas: [{ nombre: 'Latacunga', hora_estimada: '09:15:00' }] },
            bus: { numero_interno: '12', marca: 'Marcopolo', grupo: 'Grupo A', tipo_bus: 'Interprovincial', foto_ruta: 'c1/b1.jpg' },
            asientos: [{ numero: 1, piso: 1, fila: 1, columna: 1, tipo: 'normal' }],
            distribucion: [{ formato: '2' }],
            ocupados: [1]
        })
    });
    app.emitir('busqueda:resultados', [viaje]);
    const tarjeta = tarjetas(app)[0];
    const boton = parte(tarjeta, 'mostrar-mas');
    assert.equal(boton.textContent, 'Ver más');
    assert.equal(boton['aria-haspopup'], 'dialog');
    // Nada del detalle dentro de la tarjeta.
    assert.equal(parte(tarjeta, 'detalle'), null);

    boton.listeners.click();
    await terminar();

    const panel = app.body.children[0];
    assert.equal(panel.id, 'panel-viaje');
    assert.equal(panel['aria-labelledby'], 'panel-viaje-titulo');
    assert.equal(parte(panel, 'panel-titulo').id, 'panel-viaje-titulo');
    assert.equal(parte(panel, 'panel-titulo').textContent, `Cooperativa ${viaje.cooperativaNombre}`);
    assert.equal(parte(panel, 'panel-ruta').textContent, 'Ambato → Quito');
    assert.equal(parte(panel, 'panel-cuando').textContent, 'Martes 03/11/2026 · 08:00');
    assert.deepEqual(app.pedidos, ['viaje-1']);
    assert.equal(parte(panel, 'foto').src, 'https://fotos/c1/b1.jpg');
    const datos = parte(panel, 'datos-bus').children.map(n => n.textContent);
    // Cambio 12: el tipo (directo o con paradas) sale de las paradas, en «Recorrido».
    assert.deepEqual(datos, ['Bus', 'N.º 12', 'Marca', 'Marcopolo', 'Grupo', 'Grupo A']);
    // Recorrido: del origen (con la salida) al destino, con la parada y su hora estimada.
    assert.equal(parte(panel, 'tipo-recorrido').textContent, '1 parada intermedia.');
    assert.deepEqual(parte(panel, 'lista-recorrido').children.map(li => li.children.map(n => n.textContent)), [
        ['Ambato', '08:00 · salida'], ['Latacunga', '09:15 · hora estimada'], ['Quito', 'llegada']
    ]);
    assert.deepEqual(parte(panel, 'leyenda').children.map(li => li.children[1].textContent),
        ['Libre', 'Ocupado', 'VIP', 'Cama', 'Baño', 'Bloqueado']);
    assert.deepEqual(app.mapas[0].ocupados, [1]);
    assert.deepEqual(app.mapas[0].distribucion, [{ formato: '2' }]);
    assert.equal(parte(panel, 'panel-precio').textContent, '$8.50');
    assert.equal(parte(panel, 'panel-enlace').href, 'seleccion-asientos.html?viaje_id=viaje-1');

    // Abrir otra vez el mismo viaje no vuelve a pedirlo.
    boton.listeners.click();
    await terminar();
    assert.deepEqual(app.pedidos, ['viaje-1']);
    assert.equal(app.body.children.length, 1); // un solo panel en la página
});

test('«Ver más» de un viaje que ya no está a la venta lo dice y deshabilita «Elegir asientos»', async () => {
    const app = iniciar({ detalle: async () => null });
    app.emitir('busqueda:resultados', [viaje]);
    parte(tarjetas(app)[0], 'mostrar-mas').listeners.click();
    await terminar();
    const panel = app.body.children[0];
    assert.match(parte(panel, 'panel-estado').children[0].textContent, /ya no está a la venta/);
    const enlace = parte(panel, 'panel-enlace');
    assert.equal(enlace.href, undefined);
    assert.equal(enlace['aria-disabled'], 'true');
    assert.match(enlace.className, /disabled/);
});

test('la carga limpia tarjetas y no anuncia prematuramente cero coincidencias', () => {
    const app = iniciar();
    app.emitir('busqueda:resultados', [viaje]);
    app.emitir('busqueda:cargando');
    assert.equal(tarjetas(app).length, 0);
    assert.equal(app.campos['estado-resultados'].textContent, 'Buscando viajes…');
    assert.equal(app.campos['resultados-busqueda']['aria-busy'], 'true');
    app.emitir('busqueda:resultados', []);
    assert.match(app.campos['estado-resultados'].textContent, /No se encontraron/);
    assert.equal(app.campos['resultados-busqueda']['aria-busy'], undefined);
});

test('un fallo retira los resultados previos y una búsqueda posterior se recupera', () => {
    const app = iniciar();
    app.emitir('busqueda:resultados', [viaje]);
    app.emitir('busqueda:error');
    assert.equal(tarjetas(app).length, 0);
    assert.equal(app.campos['resultados-busqueda'].hidden, true);
    app.emitir('busqueda:cargando');
    app.emitir('busqueda:resultados', [viaje]);
    assert.equal(app.campos['resultados-busqueda'].hidden, false);
    assert.equal(app.campos['estado-resultados'].textContent, '1 viaje encontrado.');
});

const viajesFiltros = [
    { ...viaje, paradas: 2 },
    { ...viaje, id: 'viaje-2', grupoId: 'g2', grupoNombre: 'Grupo B', paradas: 1 },
    { ...viaje, id: 'viaje-3', cooperativaId: 'coop-2', cooperativaNombre: 'Otra', grupoId: 'g3', grupoNombre: 'Norte', paradas: 0 },
];

function filtrar(app, id, valor) {
    app.campos[id].value = valor;
    app.campos[id].listeners.change();
}

test('cambio 12: «Más filtros» (Cooperativa y Tipo de viaje) sobre los resultados, independientes y combinados', () => {
    const app = iniciar();
    app.emitir('busqueda:resultados', viajesFiltros);
    assert.equal(app.campos['filtro-cooperativa'].children.length, 3); // "Todas" + 2
    filtrar(app, 'filtro-cooperativa', 'coop-1');
    assert.equal(tarjetas(app).length, 2);
    filtrar(app, 'tipo-viaje', 'directo');
    assert.equal(tarjetas(app).length, 0);
    assert.match(app.campos['estado-resultados'].textContent, /filtros seleccionados/);
    filtrar(app, 'filtro-cooperativa', '');
    assert.equal(tarjetas(app).length, 1);
    assert.match(parte(tarjetas(app)[0], 'enlace').href, /viaje_id=viaje-3$/);
    filtrar(app, 'tipo-viaje', '');
    assert.equal(tarjetas(app).length, 3);
    // El filtro de grupo de bus ya no está en el buscador.
    assert.equal(app.campos['filtro-grupo'].listeners.change, undefined);
});

test('cambio 12: una búsqueda nueva conserva la cooperativa elegida si está en los resultados', () => {
    const app = iniciar();
    app.emitir('busqueda:resultados', viajesFiltros);
    filtrar(app, 'filtro-cooperativa', 'coop-2');
    app.emitir('busqueda:cargando');
    assert.equal(tarjetas(app).length, 0);
    app.emitir('busqueda:resultados', viajesFiltros);
    assert.equal(app.campos['filtro-cooperativa'].value, 'coop-2');
    assert.equal(tarjetas(app).length, 1);
    // Si la cooperativa no está en los nuevos resultados, vuelve a «Todas».
    app.emitir('busqueda:cargando');
    app.emitir('busqueda:resultados', [viaje]);
    assert.equal(app.campos['filtro-cooperativa'].value, '');
    assert.equal(app.campos['filtro-cooperativa'].children.length, 2);
    assert.equal(tarjetas(app).length, 1);
    app.emitir('busqueda:error');
    assert.equal(app.campos['resultados-busqueda'].hidden, true);
});

test('cambio 12: «Esta semana» deja solo los viajes hasta el domingo', () => {
    const app = iniciar();
    app.emitir('busqueda:validada', { fecha: null, hasta: '2026-11-08' });
    app.emitir('busqueda:resultados', [viaje, { ...viaje, id: 'tarde', fecha: '2026-11-10' }]);
    assert.deepEqual(tarjetas(app).map(t => parte(t, 'enlace').href.split('=')[1]), ['viaje-1']);
    app.emitir('busqueda:validada', { fecha: null, hasta: '2026-11-01' });
    app.emitir('busqueda:resultados', [viaje]);
    assert.match(app.campos['estado-resultados'].textContent, /esta semana/);
});

test('la tarjeta usa la marca de la compra: tono legible, color secundario y logo de respaldo', () => {
    const app = iniciar();
    app.emitir('busqueda:resultados', [{ ...viaje, colorPrimario: '#ffc107', colorSecundario: '#198754' }]);
    const tarjeta = tarjetas(app)[0].children[0];
    assert.match(tarjeta.className, /mp-marca-viaje/);
    assert.equal(tarjeta.style.props['--mp-marca'], '#ffc107');
    // Amarillo como texto sobre blanco no se lee: la tinta se oscurece.
    assert.notEqual(tarjeta.style.props['--mp-marca-tinta'], '#ffc107');
    assert.equal(tarjeta.style.props['--mp-marca-2'], '#198754');
    // Amarillo no se lee sobre blanco: el nombre queda con el color de texto normal.
    assert.equal(tarjeta.style.props['--mp-marca-nombre'], undefined);
    // Sin logo, las iniciales.
    const logo = parte(tarjeta, 'cooperativa').children[0];
    assert.equal(logo.children.length, 0);
    assert.ok(logo.textContent);
});

/** Botones de la paginación (recorre el componente dibujado). */
function botonesPaginacion(nodo, lista = []) {
    if (nodo?.type === 'button') lista.push(nodo);
    for (const hijo of nodo?.children ?? []) botonesPaginacion(hijo, lista);
    return lista;
}

test('paginación en la pantalla: 10 por página, cambiar de página y volver a la 1 al filtrar', () => {
    const app = iniciar();
    const muchos = Array.from({ length: 23 }, (_, i) => ({
        ...viaje, id: `viaje-${i + 1}`, cooperativaId: i < 15 ? 'coop-1' : 'coop-2', cooperativaNombre: i < 15 ? 'Uno' : 'Dos'
    }));
    app.emitir('busqueda:resultados', muchos);
    const pag = app.campos['paginacion-resultados'];
    assert.equal(tarjetas(app).length, 10);
    assert.equal(pag.hidden, false);
    assert.equal(pag.children[0].textContent, 'Mostrando 1–10 de 23 viajes');

    const botones = botonesPaginacion(pag);
    const anterior = botones.find(b => b.textContent === 'Anterior');
    assert.equal(anterior.disabled, true);
    assert.equal(botones.find(b => b.textContent === '1')['aria-current'], 'page');
    assert.equal(pag.children[1]['aria-label'], 'Paginación de viajes');

    botones.find(b => b.textContent === '3').listeners.click();
    assert.equal(tarjetas(app).length, 3);
    assert.equal(pag.children[0].textContent, 'Mostrando 21–23 de 23 viajes');
    const siguiente = botonesPaginacion(pag).find(b => b.textContent === 'Siguiente');
    assert.equal(siguiente.disabled, true);

    // Un filtro vuelve a la página 1 (15 viajes de coop-1: 2 páginas).
    filtrar(app, 'filtro-cooperativa', 'coop-1');
    assert.equal(tarjetas(app).length, 10);
    assert.equal(pag.children[0].textContent, 'Mostrando 1–10 de 15 viajes');

    // Con una sola página no se muestra.
    filtrar(app, 'filtro-cooperativa', 'coop-2');
    assert.equal(tarjetas(app).length, 8);
    assert.equal(pag.hidden, true);

    // Una búsqueda nueva vuelve a la página 1.
    filtrar(app, 'filtro-cooperativa', '');
    botonesPaginacion(pag).find(b => b.textContent === '2').listeners.click();
    app.emitir('busqueda:resultados', muchos);
    assert.equal(pag.children[0].textContent, 'Mostrando 1–10 de 23 viajes');
});

test('lista agrupada por fecha: un encabezado por día y se repite al empezar otra página', () => {
    const app = iniciar();
    // 12 viajes: 7 el 03/11 y 5 el 04/11. La página 2 empieza a mitad del 04/11.
    const lista = Array.from({ length: 12 }, (_, i) => ({ ...viaje, id: `v-${i}`, fecha: i < 7 ? '2026-11-03' : '2026-11-04' }));
    app.emitir('busqueda:resultados', lista);
    assert.deepEqual(dias(app).map(d => d.textContent), ['Martes 03/11', 'Miércoles 04/11']);
    assert.equal(tarjetas(app).length, 10);
    botonesPaginacion(app.campos['paginacion-resultados']).find(b => b.textContent === '2').listeners.click();
    assert.deepEqual(dias(app).map(d => d.textContent), ['Miércoles 04/11']);
    assert.equal(tarjetas(app).length, 2);
});

/* ---------- Destacados dentro de la lista (cambio 12) ---------- */

/**
 * 15 viajes de un día, por hora. 5 frecuencias destacadas de coop-1 (2, 4, 6,
 * 8 y 10) más un 2.º viaje de la frecuencia 4 (v-12), que NO debe salir como
 * destacado; los demás, normales.
 */
function conDestacados() {
    const destacadas = { 'v-02': 2, 'v-04': 4, 'v-06': 6, 'v-08': 8, 'v-10': 10, 'v-12': 4 };
    return Array.from({ length: 15 }, (_, i) => {
        const id = `v-${String(i).padStart(2, '0')}`;
        const destacado = id in destacadas;
        return {
            ...viaje, id, hora: `${String(6 + i).padStart(2, '0')}:00:00`,
            cooperativaId: i % 2 ? 'coop-2' : 'coop-1', cooperativaNombre: i % 2 ? 'Baños' : 'Amazonas',
            frecuenciaId: String(destacado ? destacadas[id] : 100 + i),
            destacada: destacado, ordenDestacado: null, enBloque: false
        };
    });
}
const ids = app => tarjetas(app).map(t => parte(t, 'enlace').href.split('=')[1]);
/** Lo que debe salir, con la misma lógica pura y la fecha de hoy (el orden rota cada día). */
async function esperado(lista) {
    const { fechaEcuador, ordenarConDestacados } = await import('../frontend/js/filtrosBusqueda.js');
    return ordenarConDestacados(lista, { hoy: fechaEcuador(), porPagina: 10 });
}
const etiquetados = app => tarjetas(app).filter(t => parte(t, 'destacado')).map(t => parte(t, 'enlace').href.split('=')[1]);

test('destacados: hasta 3 al inicio de la página, con «⭐ Destacado» y el día; los demás sin etiqueta', async () => {
    const app = iniciar();
    const lista = conDestacados();
    app.emitir('busqueda:resultados', lista);
    const orden = await esperado(lista);
    const nodos = app.campos['tarjetas-viajes'].children;

    // El bloque va antes de los encabezados por día.
    assert.equal(nodos[0].dataset.parte, 'titulo-destacados');
    assert.equal(nodos[0].textContent, 'Destacados');
    assert.equal(nodos[4].dataset.parte, 'dia');
    assert.deepEqual(ids(app).slice(0, 3), orden.slice(0, 3).map(x => x.id));
    // Solo esas 3 tarjetas llevan la etiqueta.
    assert.deepEqual(etiquetados(app), orden.slice(0, 3).map(x => x.id));

    const primera = tarjetas(app)[0];
    // La etiqueta va en la tarjeta (pestaña sobre el borde), fuera de la fila: no le quita ancho a la ruta.
    const articulo = primera.children[0];
    assert.equal(articulo.children[1].dataset.parte, 'destacado');
    assert.equal(parte(primera, 'destacado').textContent, '⭐ Destacado');
    assert.equal(parte(primera, 'etiqueta-coop'), null);
    // El día va encima de la hora, en la misma columna.
    assert.equal(parte(primera, 'dia-viaje').textContent, 'Mar 03/11');
    assert.match(articulo.className, /mp-viaje--destacado/);
    assert.match(articulo['aria-label'], /^Destacado\. /);

    // Uno normal: sin etiqueta ni día.
    const normal = tarjetas(app).find(t => parte(t, 'enlace').href.endsWith('v-01'));
    assert.equal(parte(normal, 'destacado'), null);
    assert.equal(parte(normal, 'dia-viaje'), null);
    assert.doesNotMatch(normal.children[0].className, /mp-viaje--destacado/);
    assert.equal(parte(normal, 'etiqueta-coop'), null);
    // La ruta completa en title (por si de verdad no cabe).
    assert.equal(parte(normal, 'ruta').title, 'Ambato → Quito');
});

test('destacados: una vez por frecuencia, 3 por página y las páginas no repiten ni pierden viajes', async () => {
    const app = iniciar();
    const lista = conDestacados();
    app.emitir('busqueda:resultados', lista);
    const orden = await esperado(lista);
    const pag = app.campos['paginacion-resultados'];
    assert.equal(pag.children[0].textContent, 'Mostrando 1–10 de 15 viajes');
    const pagina1 = ids(app);
    const etiquetas1 = etiquetados(app);
    assert.equal(etiquetas1.length, 3);

    // La página 2 también empieza con sus destacados: los 2 que faltan.
    botonesPaginacion(pag).find(b => b.textContent === '2').listeners.click();
    const nodos = app.campos['tarjetas-viajes'].children;
    assert.equal(nodos[0].dataset.parte, 'titulo-destacados');
    const pagina2 = ids(app);
    const etiquetas2 = etiquetados(app);
    assert.deepEqual(etiquetas2, pagina2.slice(0, 2));
    assert.equal(pagina2.length, 5);
    assert.deepEqual([...pagina1, ...pagina2], orden.map(x => x.id));

    // Las 5 frecuencias destacadas, una vez cada una; el 2.º viaje de la frecuencia 4 (v-12) sin etiqueta.
    const todas = [...etiquetas1, ...etiquetas2];
    assert.deepEqual(todas.map(id => lista.find(x => x.id === id).frecuenciaId).sort(), ['10', '2', '4', '6', '8']);
    assert.ok(!todas.includes('v-12'));
    assert.ok(pagina1.concat(pagina2).includes('v-12'));
    // Entre las dos páginas, los 15 viajes, cada uno una vez.
    assert.deepEqual([...pagina1, ...pagina2].sort(), lista.map(v => v.id).sort());
});

test('destacados: respetan los filtros (el que no los cumple no aparece; la frecuencia sale con su siguiente viaje)', async () => {
    const app = iniciar();
    // v-04 (frecuencia 4) es con paradas: con «Directo», la frecuencia 4 sale con v-12.
    const lista = conDestacados().map(v => ({ ...v, paradas: v.id === 'v-04' ? 2 : 0 }));
    app.emitir('busqueda:resultados', lista);
    // Sin filtro, la frecuencia 4 sale como destacada con v-04 (su primer viaje) y v-12 no.
    const sinFiltro = await esperado(lista);
    assert.ok(sinFiltro.find(x => x.id === 'v-04').enBloque);
    assert.ok(!sinFiltro.find(x => x.id === 'v-12').enBloque);

    filtrar(app, 'tipo-viaje', 'directo');
    const filtrada = lista.filter(v => v.paradas === 0);
    assert.ok(!ids(app).includes('v-04'));
    assert.deepEqual(ids(app), (await esperado(filtrada)).slice(0, 10).map(x => x.id));
    assert.ok((await esperado(filtrada)).find(x => x.id === 'v-12').enBloque);
    assert.equal(app.campos['paginacion-resultados'].children[0].textContent, 'Mostrando 1–10 de 14 viajes');

    // Los destacados son todos de coop-1 (ids pares): con coop-2 no hay bloque ni etiquetas.
    filtrar(app, 'tipo-viaje', '');
    filtrar(app, 'filtro-cooperativa', 'coop-2');
    assert.ok(!app.campos['tarjetas-viajes'].children.some(n => n.dataset?.parte === 'titulo-destacados'));
    assert.ok(tarjetas(app).every(t => parte(t, 'destacado') === null));
});

/* ---------- Cambio 12: «Tipo de viaje», etiqueta y asientos del filtro ---------- */

test('cambio 12: la tarjeta muestra «Directo» o «N paradas» junto a la ruta (sin el dato, nada)', () => {
    const app = iniciar();
    app.emitir('busqueda:resultados', [
        { ...viaje, id: 'd', paradas: 0 },
        { ...viaje, id: 'u', paradas: 1 },
        { ...viaje, id: 'v', paradas: 3 },
        { ...viaje, id: 's', paradas: null }
    ]);
    const [directo, una, varias, sinDato] = tarjetas(app);
    assert.equal(parte(directo, 'tipo-viaje').textContent, 'Directo');
    assert.match(parte(directo, 'tipo-viaje').className, /mp-viaje__tipo--directo/);
    assert.equal(parte(una, 'tipo-viaje').textContent, '1 parada');
    assert.equal(parte(una, 'tipo-viaje').title, 'Con 1 parada intermedia');
    assert.equal(parte(varias, 'tipo-viaje').textContent, '3 paradas');
    assert.equal(parte(sinDato, 'tipo-viaje'), null);
    // La ruta sigue completa, dentro del trayecto, con la etiqueta al lado.
    assert.equal(parte(directo, 'ruta').textContent, 'Ambato → Quito');
    assert.equal(parte(directo, 'trayecto').children[0], parte(directo, 'ruta'));
});

test('cambio 12: «Tipo de viaje» filtra los resultados (Todos, Directo, Con paradas) y vuelve a la página 1', () => {
    const app = iniciar();
    app.emitir('busqueda:validada', { fecha: null });
    app.emitir('busqueda:resultados', [
        { ...viaje, id: 'd1', paradas: 0 }, { ...viaje, id: 'p1', paradas: 2 }, { ...viaje, id: 'd2', paradas: 0 }
    ]);
    const ids = () => tarjetas(app).map(t => parte(t, 'enlace').href.split('viaje_id=')[1]);
    assert.deepEqual(ids(), ['d1', 'p1', 'd2']);
    filtrar(app, 'tipo-viaje', 'directo');
    assert.deepEqual(ids(), ['d1', 'd2']);
    filtrar(app, 'tipo-viaje', 'paradas');
    assert.deepEqual(ids(), ['p1']);
    filtrar(app, 'tipo-viaje', '');
    assert.deepEqual(ids(), ['d1', 'p1', 'd2']);

    // Sin ninguno de ese tipo: el mensaje de los filtros.
    app.emitir('busqueda:resultados', [{ ...viaje, id: 'p9', paradas: 1 }]);
    filtrar(app, 'tipo-viaje', 'directo');
    assert.equal(app.campos['estado-resultados'].textContent, 'No hay viajes que coincidan con los filtros seleccionados.');
});

test('cambio 12: sin fecha y sin viajes, el mensaje habla de los próximos 14 días', () => {
    const app = iniciar();
    app.emitir('busqueda:validada', { fecha: null });
    app.emitir('busqueda:resultados', []);
    assert.equal(app.campos['estado-resultados'].textContent,
        'No se encontraron viajes para el origen, destino y asientos elegidos en los próximos 14 días.');
    app.emitir('busqueda:validada', { fecha: '2026-12-05' });
    app.emitir('busqueda:resultados', []);
    assert.match(app.campos['estado-resultados'].textContent, /Prueba con otra fecha\.$/);
});

test('cambio 12: «Elegir asientos» lleva los asientos del filtro (&asientos=) y se actualiza al pulsarlo', () => {
    const app = iniciar();
    app.campos.asientos.value = '2';
    app.emitir('busqueda:resultados', [viaje]);
    const enlace = parte(tarjetas(app)[0], 'enlace');
    assert.equal(enlace.href, 'seleccion-asientos.html?viaje_id=viaje-1&asientos=2');
    // Si cambia el número después de dibujar la tarjeta, el enlace lo toma al pulsarlo.
    app.campos.asientos.value = '4';
    enlace.listeners.click();
    assert.equal(enlace.href, 'seleccion-asientos.html?viaje_id=viaje-1&asientos=4');
    // Con 1 (lo normal) no se agrega nada.
    app.campos.asientos.value = '1';
    enlace.listeners.click();
    assert.equal(enlace.href, 'seleccion-asientos.html?viaje_id=viaje-1');
});

test('cambio 12: horas juntas «20:00 → 02:00» y «+1» si llega al día siguiente; sin duración, solo la salida', () => {
    const app = iniciar();
    app.emitir('busqueda:resultados', [
        { ...viaje, id: 'noche', hora: '20:00:00', llegada: { hora: '02:00', diaSiguiente: true } },
        { ...viaje, id: 'dia', hora: '08:00:00', llegada: { hora: '14:30', diaSiguiente: false } },
        { ...viaje, id: 'sin', hora: '09:00:00', llegada: null }
    ]);
    const [noche, dia, sin] = tarjetas(app).map(t => parte(t, 'hora'));
    assert.deepEqual(noche.children.map(n => n.textContent), ['20:00', ' → ', '02:00', '+1']);
    assert.equal(noche.children[3].title, 'Llega al día siguiente');
    assert.equal(noche.children[3]['aria-label'], 'llega al día siguiente');
    assert.deepEqual(dia.children.map(n => n.textContent), ['08:00', ' → ', '14:30']);
    assert.deepEqual(sin.children.map(n => n.textContent), ['09:00']);
    // Ya no va «Llegada aprox.» suelto junto a la ruta.
    assert.equal(parte(tarjetas(app)[0], 'llegada'), null);
    assert.match(tarjetas(app)[0].children[0]['aria-label'], /llega 02:00 del día siguiente$/);
});
