// Ejecutar: node --test tests/resultadosBusqueda.test.cjs
// Resultados del buscador (cambio 1): tarjetas con cooperativa, ruta, hora,
// precio y asientos libres; texto seguro; enlace propio; «Mostrar más» con el
// detalle del bus; filtros por cooperativa y grupo de bus.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const leer = archivo => readFileSync(join(__dirname, '../frontend/js', archivo), 'utf8');
const sinModulos = codigo => codigo.replace(/^import [\s\S]*?;\r?\n/gm, '').replace(/^export /gm, '');
const codigo = [leer('filtrosBusqueda.js'), leer('resultadosBusqueda.js')].map(sinModulos).join('\n');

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
        'filtros-resultados', 'filtro-cooperativa', 'filtro-grupo',
    ].map(id => [id, Object.assign(elemento(), { hidden: true })]));
    vm.runInNewContext(codigo, {
        document: { getElementById: id => campos[id], createElement: elemento },
        URLSearchParams,
        console: { error() {}, warn() {} },
        detalleViaje: async id => { pedidos.push(id); return detalle(id); },
        urlFotoBus: ruta => `https://fotos/${ruta}`,
        dibujarMapaSoloLectura: (contenedor, datos) => mapas.push(datos),
        iniciales: nombre => String(nombre).slice(0, 2).toUpperCase(),
        variablesMarca: c => ({ '--mp-marca': c.color_primario || '#0d6efd' }),
    });
    return { campos, pedidos, mapas, emitir: (tipo, detail) => listeners[tipo]({ detail }) };
}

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
    asientosLibres: 3, asientosTotal: 40, tieneFoto: true
};

test('cada viaje genera una tarjeta con cooperativa, ruta, hora, precio, asientos y enlace propio', () => {
    const app = iniciar();
    app.emitir('busqueda:resultados', [viaje, { ...viaje, id: 'viaje-2' }]);
    const columnas = app.campos['tarjetas-viajes'].children;
    assert.equal(columnas.length, 2);
    assert.match(columnas[0].className, /col-12 col-md-6 col-xl-4/);

    const tarjeta = columnas[0];
    // Texto seguro: el nombre se pone como texto, nunca como HTML.
    assert.equal(parte(tarjeta, 'nombre').textContent, viaje.cooperativaNombre);
    assert.equal(parte(tarjeta, 'ruta').textContent, 'Ambato → Quito');
    assert.equal(parte(tarjeta, 'hora').textContent, '08:00');
    assert.equal(parte(tarjeta, 'fecha').textContent, '03/11/2026');
    assert.equal(parte(tarjeta, 'precio').textContent, '$8.50');
    assert.equal(parte(tarjeta, 'libres').textContent, '¡Últimos 3 asientos libres!');
    assert.equal(parte(tarjeta, 'enlace').href, 'seleccion-asientos.html?viaje_id=viaje-1');
    assert.equal(parte(columnas[1], 'enlace').href, 'seleccion-asientos.html?viaje_id=viaje-2');
    // Colores de la cooperativa solo en su tarjeta.
    assert.equal(tarjeta.children[0].style.props['--mp-marca'], '#198754');
});

test('«Mostrar más» carga una sola vez la foto del bus y su plantilla de solo lectura', async () => {
    const app = iniciar({
        detalle: async () => ({
            viaje: { paradas: [{ nombre: 'Latacunga' }] },
            bus: { numero_interno: '12', tipo_bus: 'Interprovincial', foto_ruta: 'c1/b1.jpg' },
            asientos: [{ numero: 1, piso: 1, fila: 1, columna: 1, tipo: 'normal' }],
            distribucion: [{ formato: '2' }],
            ocupados: [1]
        })
    });
    app.emitir('busqueda:resultados', [viaje]);
    const tarjeta = app.campos['tarjetas-viajes'].children[0];
    const boton = parte(tarjeta, 'mostrar-mas');
    const zona = parte(tarjeta, 'detalle');

    assert.equal(zona.hidden, true);
    assert.equal(boton['aria-expanded'], 'false');
    boton.listeners.click();
    await terminar();

    assert.equal(zona.hidden, false);
    assert.equal(boton['aria-expanded'], 'true');
    assert.equal(boton.textContent, 'Mostrar menos');
    assert.deepEqual(app.pedidos, ['viaje-1']);
    assert.equal(zona.children[0].src, 'https://fotos/c1/b1.jpg');
    assert.deepEqual(app.mapas[0].ocupados, [1]);
    assert.deepEqual(app.mapas[0].distribucion, [{ formato: '2' }]);

    boton.listeners.click(); // cerrar
    boton.listeners.click(); // abrir otra vez: no vuelve a pedir
    await terminar();
    assert.deepEqual(app.pedidos, ['viaje-1']);
});

test('«Mostrar más» de un viaje que ya no está a la venta lo dice', async () => {
    const app = iniciar({ detalle: async () => null });
    app.emitir('busqueda:resultados', [viaje]);
    const tarjeta = app.campos['tarjetas-viajes'].children[0];
    parte(tarjeta, 'mostrar-mas').listeners.click();
    await terminar();
    assert.match(parte(tarjeta, 'detalle').children[0].textContent, /ya no está a la venta/);
});

test('la carga limpia tarjetas y no anuncia prematuramente cero coincidencias', () => {
    const app = iniciar();
    app.emitir('busqueda:resultados', [viaje]);
    app.emitir('busqueda:cargando');
    assert.equal(app.campos['tarjetas-viajes'].children.length, 0);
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
    assert.equal(app.campos['tarjetas-viajes'].children.length, 0);
    assert.equal(app.campos['resultados-busqueda'].hidden, true);
    app.emitir('busqueda:cargando');
    app.emitir('busqueda:resultados', [viaje]);
    assert.equal(app.campos['resultados-busqueda'].hidden, false);
    assert.equal(app.campos['estado-resultados'].textContent, '1 viaje encontrado.');
});

const viajesFiltros = [
    viaje,
    { ...viaje, id: 'viaje-2', grupoId: 'g2', grupoNombre: 'Grupo B' },
    { ...viaje, id: 'viaje-3', cooperativaId: 'coop-2', cooperativaNombre: 'Otra', grupoId: 'g3', grupoNombre: 'Norte' },
];

function filtrar(app, id, valor) {
    app.campos[id].value = valor;
    app.campos[id].listeners.change();
}

test('filtros por cooperativa y grupo de bus: únicos, independientes y combinados', () => {
    const app = iniciar();
    app.emitir('busqueda:resultados', viajesFiltros);
    assert.equal(app.campos['filtro-cooperativa'].children.length, 3); // "Todas" + 2
    assert.equal(app.campos['filtro-grupo'].children.length, 4);       // "Todos" + 3
    filtrar(app, 'filtro-cooperativa', 'coop-1');
    assert.equal(app.campos['tarjetas-viajes'].children.length, 2);
    filtrar(app, 'filtro-grupo', 'g2');
    assert.equal(app.campos['tarjetas-viajes'].children.length, 1);
    assert.match(parte(app.campos['tarjetas-viajes'].children[0], 'enlace').href, /viaje_id=viaje-2$/);
    filtrar(app, 'filtro-cooperativa', '');
    assert.equal(app.campos['tarjetas-viajes'].children.length, 1);
    filtrar(app, 'filtro-grupo', '');
    assert.equal(app.campos['tarjetas-viajes'].children.length, 3);
});

test('una combinación sin coincidencias conserva los controles para cambiar la selección', () => {
    const app = iniciar();
    app.emitir('busqueda:resultados', viajesFiltros);
    filtrar(app, 'filtro-cooperativa', 'coop-2');
    filtrar(app, 'filtro-grupo', 'g2');
    assert.equal(app.campos['tarjetas-viajes'].children.length, 0);
    assert.match(app.campos['estado-resultados'].textContent, /filtros seleccionados/);
    assert.equal(app.campos['filtros-resultados'].hidden, false);
    filtrar(app, 'filtro-grupo', '');
    assert.equal(app.campos['tarjetas-viajes'].children.length, 1);
});

test('nueva búsqueda y errores reinician selecciones y opciones anteriores', () => {
    const app = iniciar();
    app.emitir('busqueda:resultados', viajesFiltros);
    filtrar(app, 'filtro-cooperativa', 'coop-2');
    app.emitir('busqueda:cargando');
    assert.equal(app.campos['filtro-cooperativa'].value, '');
    assert.equal(app.campos['filtros-resultados'].hidden, true);
    app.emitir('busqueda:resultados', [viaje]);
    assert.equal(app.campos['filtro-cooperativa'].children.length, 2);
    assert.equal(app.campos['tarjetas-viajes'].children.length, 1);
    app.emitir('busqueda:error');
    assert.equal(app.campos['filtro-cooperativa'].children.length, 1);
    assert.equal(app.campos['filtros-resultados'].hidden, true);
    app.emitir('busqueda:resultados', []);
    assert.equal(app.campos['filtros-resultados'].hidden, true);
});
