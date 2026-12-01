// Ejecutar: node --test tests/busqueda.test.cjs
// Formulario del buscador (cambio 1): provincia -> cantón, fecha de Ecuador,
// asientos, errores junto al campo, sin envíos dobles y "buscar mañana".
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

const leer = archivo => readFileSync(require('node:path').join(__dirname, '../frontend/js', archivo), 'utf8');
const sinModulos = codigo => codigo.replace(/^import [\s\S]*?;\r?\n/gm, '').replace(/^export /gm, '');

// combos.js y filtrosBusqueda.js se cargan en el mismo contexto antes de busqueda.js.
const codigo = [leer('combos.js'), leer('filtrosBusqueda.js'), leer('busqueda.js')].map(sinModulos).join('\n');

const hoyEcuador = () => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());

const PROVINCIAS = [{ id: 18, nombre: 'Tungurahua' }, { id: 17, nombre: 'Pichincha' }];
const CANTONES = [
    { id: 1801, provincia_id: 18, nombre: 'Ambato', etiqueta: 'Ambato' },
    { id: 1701, provincia_id: 17, nombre: 'Quito', etiqueta: 'Quito' },
    { id: 1702, provincia_id: 17, nombre: 'Cayambe', etiqueta: 'Cayambe' }
];

function iniciar(consulta = async () => []) {
    const listeners = {};
    const resultados = [];
    const llamadas = [];
    const elemento = (id = '') => ({
        id, value: '', children: [], hidden: true, disabled: false, textContent: '',
        classList: { clases: new Set(), toggle(c, si) { si ? this.clases.add(c) : this.clases.delete(c); }, contains(c) { return this.clases.has(c); } },
        appendChild(hijo) { this.children.push(hijo); },
        append(...hijos) { this.children.push(...hijos); },
        replaceChildren(...hijos) { this.children = hijos; },
        addEventListener(tipo, callback) { ((this.escuchas ??= {})[tipo] ??= []).push(callback); },
        focus() {}, after() {}, remove() {},
    });
    const boton = { disabled: false };
    const ids = ['form-busqueda', 'provincia-origen', 'origen', 'provincia-destino', 'destino', 'fecha', 'asientos',
        'errores-busqueda', 'origen-error', 'destino-error', 'fecha-error', 'asientos-error'];
    const campos = Object.fromEntries(ids.map(id => [id, elemento(id)]));
    const formulario = campos['form-busqueda'];
    formulario.querySelector = () => boton;
    formulario.setAttribute = (nombre, valor) => { formulario[nombre] = valor; };
    formulario.removeAttribute = nombre => { delete formulario[nombre]; };
    formulario.addEventListener = (tipo, callback) => { listeners[tipo] = callback; };
    formulario.dispatchEvent = evento => {
        if (evento.type === 'busqueda:resultados') resultados.push(evento.detail);
        return listeners[evento.type]?.(evento);
    };
    formulario.requestSubmit = () => listeners.submit({ preventDefault() {} });

    const contexto = vm.createContext({
        document: { getElementById: id => campos[id], createElement: () => elemento() },
        console: { log() {}, table() {}, error() {}, warn() {} },
        CustomEvent: class {
            constructor(type, opciones = {}) { this.type = type; this.detail = opciones.detail; }
        },
        URLSearchParams,
        obtenerProvincias: async () => PROVINCIAS,
        obtenerCantones: async () => CANTONES,
        etiquetaCanton: c => c.etiqueta,
        buscarViajes: async criterios => {
            llamadas.push(criterios);
            return consulta(criterios);
        },
    });
    vm.runInContext(codigo, contexto, { filename: 'busqueda.js' });

    const enviar = () => listeners.submit({ preventDefault() {} });
    const mensajes = () => campos['errores-busqueda'].children
        .flatMap(lista => lista.children.map(item => item.textContent));
    const elegir = (id, valor) => {
        campos[id].value = String(valor);
        (campos[id].escuchas?.change ?? []).forEach(f => f());
    };
    const valido = () => {
        elegir('provincia-origen', 18); elegir('origen', 1801);
        elegir('provincia-destino', 17); elegir('destino', 1701);
        campos.fecha.value = campos.fecha.min;
        campos.asientos.value = '2';
    };
    return { campos, boton, formulario, resultados, llamadas, enviar, mensajes, valido, elegir };
}

const terminar = () => new Promise(resolve => setImmediate(resolve));
// La carga de provincias y cantones encadena varias promesas.
const cargarLugares = async () => { for (let i = 0; i < 6; i++) await terminar(); };

test('carga sin ReferenceError; fecha de Ecuador (mínima y por defecto) y 1 asiento', () => {
    const { campos } = iniciar();
    assert.equal(campos.fecha.min, hoyEcuador());
    assert.equal(campos.fecha.value, hoyEcuador());
    assert.equal(campos.asientos.value, '1');
});

test('provincias cargadas y el cantón depende de la provincia elegida', async () => {
    const app = iniciar();
    await cargarLugares();
    for (const id of ['provincia-origen', 'provincia-destino']) {
        assert.equal(app.campos[id].disabled, false);
        assert.deepEqual(app.campos[id].children.map(o => o.textContent), ['Provincia...', 'Tungurahua', 'Pichincha']);
    }
    assert.equal(app.campos.origen.disabled, true);
    assert.equal(app.campos.origen.children[0].textContent, 'Primero elige la provincia');

    app.elegir('provincia-destino', 17);
    assert.equal(app.campos.destino.disabled, false);
    assert.deepEqual(app.campos.destino.children.map(o => o.textContent), ['Elige el cantón...', 'Quito', 'Cayambe']);
    assert.equal(app.campos.destino.value, '', 'no se elige solo');
});

test('campos vacíos: un error junto a cada campo y sin consultar', async () => {
    const app = iniciar();
    await terminar();
    app.campos.fecha.value = '';
    app.campos.asientos.value = '';
    app.enviar();
    assert.equal(app.mensajes().length, 4);
    assert.equal(app.campos['origen-error'].textContent, 'Elige la provincia y el cantón de origen.');
    assert.equal(app.campos['asientos-error'].textContent, 'Indica cuántos asientos necesitas.');
    assert.equal(app.campos.origen.classList.contains('is-invalid'), true);
    assert.equal(app.llamadas.length, 0);
});

test('rechaza fechas pasadas, el mismo cantón y más de 10 asientos antes de consultar', async () => {
    const app = iniciar();
    await cargarLugares();
    app.valido();
    app.campos.fecha.value = '2000-01-01';
    app.campos.destino.value = app.campos.origen.value;
    app.campos.asientos.value = '11';
    app.enviar();
    assert.equal(app.mensajes().length, 3);
    assert.equal(app.llamadas.length, 0);
});

test('consulta por cantón, publica resultados y evita envíos simultáneos', async () => {
    let completar;
    const viajes = [{ id: 'viaje-prueba' }];
    const app = iniciar(() => new Promise(resolve => { completar = resolve; }));
    await cargarLugares();
    app.valido();
    app.enviar(); app.enviar();
    assert.equal(app.llamadas.length, 1);
    assert.deepEqual({ ...app.llamadas[0] },
        { origenCantonId: 1801, destinoCantonId: 1701, fecha: app.campos.fecha.min, asientos: 2 });
    assert.equal(app.boton.disabled, true);
    completar(viajes);
    await terminar();
    assert.equal(app.resultados.at(-1), viajes);
    assert.equal(app.boton.disabled, false);
    assert.equal(app.formulario['aria-busy'], undefined);
});

test('al corregir un campo se quita su mensaje', async () => {
    const app = iniciar();
    await cargarLugares();
    app.enviar();
    assert.notEqual(app.campos['origen-error'].textContent, '');
    app.elegir('provincia-origen', 18);
    assert.equal(app.campos['origen-error'].textContent, '');
});

test('un fallo de red muestra el error y permite reintentar', async () => {
    const app = iniciar(async () => { throw new Error('Sin conexión'); });
    await cargarLugares();
    app.valido(); app.enviar();
    await terminar();
    assert.match(app.mensajes()[0], /No se pudo completar/);
    assert.equal(app.boton.disabled, false);
    assert.equal(app.formulario['aria-busy'], undefined);
    app.enviar();
    await terminar();
    assert.equal(app.llamadas.length, 2);
});

test('sin viajes para hoy: lo dice y ofrece buscar mañana', async () => {
    const app = iniciar(async () => []);
    const crear = () => ({ children: [], textContent: '', replaceChildren(...h) { this.children = h; } });
    const estado = crear();
    const tarjetas = crear();
    app.campos['estado-resultados'] = estado;
    app.campos['tarjetas-viajes'] = tarjetas;
    await cargarLugares();

    app.valido(); // fecha = hoy
    app.enviar();
    await terminar();

    assert.equal(estado.textContent, 'Ya no quedan viajes para hoy con este origen y destino.');
    const boton = tarjetas.children[0].children[1];
    assert.match(boton.textContent, /^Buscar mañana \(\d{2}\/\d{2}\/\d{4}\)$/);
});
