// Ejecutar: node --test tests/busqueda.test.cjs
// Formulario del buscador (cambio 1; cambio 12: filtro simple): Origen y
// Destino en una lista cada uno (ciudades con viajes, por provincia) con ⇄,
// Cuándo, Asientos con − y +, nada obligatorio (sin ruta, los próximos
// viajes), errores junto al campo, sin envíos dobles, la dirección y
// "buscar mañana".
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
const sumarDia = (fecha, n = 1) => {
    const [a, m, d] = fecha.split('-').map(Number);
    return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
};

const PROVINCIAS = [{ id: 18, nombre: 'Tungurahua' }, { id: 17, nombre: 'Pichincha' }, { id: 9, nombre: 'Guayas' }];
const CANTONES = [
    { id: 1801, provincia_id: 18, nombre: 'Ambato', etiqueta: 'Ambato' },
    { id: 1701, provincia_id: 17, nombre: 'Quito', etiqueta: 'Quito' },
    { id: 1702, provincia_id: 17, nombre: 'Cayambe', etiqueta: 'Cayambe' },
    { id: 901, provincia_id: 9, nombre: 'Guayaquil', etiqueta: 'Guayaquil' }
];
// ciudades_con_viajes() (pares): Ambato → Quito, Ambato → Cayambe y Quito → Cayambe.
const PARES = [['1801', '1701'], ['1801', '1702'], ['1701', '1702']];
const CON_VIAJES = { origen: new Set(['1801', '1701']), destino: new Set(['1701', '1702']), pares: PARES };

/** Elemento de prueba con lo que usa busqueda.js. */
function elemento(etiqueta = 'div', id = '') {
    const e = {
        tagName: etiqueta.toUpperCase(), id, value: '', children: [], hidden: false, disabled: false,
        textContent: '', label: '', min: '', dataset: {}, atributos: {}, escuchas: {},
        classList: {
            clases: new Set(),
            toggle(c, si) { (si === undefined ? !this.clases.has(c) : si) ? this.clases.add(c) : this.clases.delete(c); },
            contains(c) { return this.clases.has(c); },
            add(c) { this.clases.add(c); }
        },
        appendChild(hijo) { this.children.push(hijo); return hijo; },
        append(...hijos) { this.children.push(...hijos); },
        replaceChildren(...hijos) { this.children = hijos; },
        addEventListener(tipo, f) { (this.escuchas[tipo] ??= []).push(f); },
        dispatchEvent(evento) { (this.escuchas[evento.type] ?? []).forEach(f => f(evento)); return true; },
        setAttribute(nombre, valor) { this.atributos[nombre] = String(valor); },
        removeAttribute(nombre) { delete this.atributos[nombre]; },
        closest() { return this; },
        focus() {},
        get options() {
            return this.children.flatMap(c => (c.tagName === 'OPTGROUP' ? c.children : [c])).filter(o => o.tagName === 'OPTION');
        },
        querySelectorAll(selector) {
            const todos = [];
            const recorrer = n => n.children.forEach(h => { todos.push(h); recorrer(h); });
            recorrer(this);
            if (selector === 'optgroup') return todos.filter(n => n.tagName === 'OPTGROUP');
            if (selector === '[data-cuando]') return todos.filter(n => n.dataset?.cuando);
            if (selector === '[data-horario]') return todos.filter(n => n.dataset?.horario !== undefined);
            return [];
        }
    };
    return e;
}

function iniciar({ consulta = async () => [], conViajes = CON_VIAJES, search = '' } = {}) {
    const eventos = [];
    const llamadas = [];
    const ids = ['form-busqueda', 'origen', 'destino', 'fecha', 'asientos', 'cuando', 'filtros-cuando', 'zona-fecha',
        'horario', 'filtros-horario', 'origen-nota', 'destino-nota',
        'aviso-ruta', 'errores-busqueda', 'origen-error', 'destino-error', 'fecha-error', 'asientos-error',
        'tipo-viaje', 'filtro-cooperativa', 'buscar-viajes', 'intercambiar-ciudades', 'menos-asientos', 'mas-asientos',
        'estado-resultados', 'tarjetas-viajes', 'resultados-busqueda'];
    const campos = Object.fromEntries(ids.map(id => [id, elemento(['origen', 'destino', 'tipo-viaje', 'filtro-cooperativa'].includes(id) ? 'select' : 'div', id)]));
    campos.cuando.value = 'todos';
    // Los botones de «Cuándo» (en el HTML).
    for (const valor of ['todos', 'hoy', 'manana', 'semana', 'fecha']) {
        const boton = elemento('button');
        boton.dataset.cuando = valor;
        campos['filtros-cuando'].appendChild(boton);
    }
    // Los botones de «Horario de salida».
    for (const valor of ['', 'madrugada', 'manana', 'tarde', 'noche']) {
        const boton = elemento('button');
        boton.dataset.horario = valor;
        campos['filtros-horario'].appendChild(boton);
    }
    const formulario = campos['form-busqueda'];
    const despachar = formulario.dispatchEvent.bind(formulario);
    formulario.dispatchEvent = evento => {
        eventos.push({ tipo: evento.type, detalle: evento.detail });
        return despachar(evento);
    };
    formulario.setAttribute = (nombre, valor) => { formulario[nombre] = valor; };
    formulario.removeAttribute = nombre => { delete formulario[nombre]; };
    formulario.requestSubmit = () => despachar({ type: 'submit', preventDefault() {} });

    const historial = { state: null, url: '', replaceState(estado, titulo, url) { this.url = url; } };
    class Evento { constructor(type, opciones = {}) { this.type = type; this.detail = opciones.detail; } }
    const contexto = vm.createContext({
        document: { getElementById: id => campos[id], createElement: etiqueta => elemento(etiqueta) },
        console: { log() {}, table() {}, error() {}, warn() {} },
        Event: Evento,
        CustomEvent: Evento,
        URLSearchParams,
        Intl,
        location: { pathname: '/index.html', search, hash: '' },
        history: historial,
        obtenerProvincias: async () => PROVINCIAS,
        obtenerCantones: async () => CANTONES,
        ciudadesConViajes: async () => conViajes,
        // La lista con buscador (comboCiudad.js) se prueba aparte.
        crearComboCiudad: () => ({ actualizar() {} }),
        buscarViajes: async criterios => {
            llamadas.push(criterios);
            return consulta(criterios);
        },
    });
    vm.runInContext(codigo, contexto, { filename: 'busqueda.js' });

    const enviar = () => formulario.requestSubmit();
    const mensajes = () => campos['errores-busqueda'].children.flatMap(lista => lista.children.map(item => item.textContent));
    const elegir = (id, valor) => {
        campos[id].value = String(valor);
        campos[id].dispatchEvent({ type: 'change' });
    };
    const tocar = id => campos[id].dispatchEvent({ type: 'click' });
    const cuando = valor => campos['filtros-cuando'].dispatchEvent({
        type: 'click', target: campos['filtros-cuando'].children.find(b => b.dataset.cuando === valor)
    });
    const ruta = () => { elegir('origen', 1801); elegir('destino', 1701); campos.asientos.value = '2'; };
    const de = tipo => eventos.filter(e => e.tipo === tipo);
    return { campos, formulario, eventos, de, llamadas, historial, enviar, mensajes, elegir, tocar, cuando, ruta };
}

const terminar = () => new Promise(resolve => setImmediate(resolve));
// La carga de las ciudades encadena varias promesas.
const cargarCiudades = async () => { for (let i = 0; i < 6; i++) await terminar(); };
/** Ciudades de una lista: { provincia: [ciudades] }. */
const ciudades = select => Object.fromEntries(select.children.filter(n => n.tagName === 'OPTGROUP')
    .map(g => [g.label, g.children.map(o => o.textContent)]));

test('carga: fecha opcional (mínima hoy en Ecuador, vacía), 1 asiento, Cuándo en «Todos»', () => {
    const { campos } = iniciar();
    assert.equal(campos.fecha.min, hoyEcuador());
    assert.equal(campos.fecha.value, '');
    assert.equal(campos.asientos.value, '1');
    assert.equal(campos.cuando.value, 'todos');
    assert.equal(campos['zona-fecha'].hidden, true);
    assert.equal(campos['menos-asientos'].disabled, true);
    assert.equal(campos['mas-asientos'].disabled, false);
});

test('Origen y Destino: una lista cada uno, ciudades con viajes por provincia (A-Z) y «Cualquier ciudad» primero', async () => {
    const app = iniciar();
    await cargarCiudades();
    assert.equal(app.campos.origen.children[0].textContent, 'Cualquier ciudad');
    assert.equal(app.campos.origen.children[0].value, '');
    assert.deepEqual(ciudades(app.campos.origen), { Pichincha: ['Quito'], Tungurahua: ['Ambato'] });
    assert.deepEqual(ciudades(app.campos.destino), { Pichincha: ['Cayambe', 'Quito'] });
    // Por dentro, el cantón.
    assert.deepEqual(app.campos.destino.options.map(o => o.value), ['', '1702', '1701']);

    // Sin ciudades_con_viajes (base sin la migración): todas.
    const todas = iniciar({ conViajes: null });
    await cargarCiudades();
    assert.deepEqual(ciudades(todas.campos.origen), { Guayas: ['Guayaquil'], Pichincha: ['Cayambe', 'Quito'], Tungurahua: ['Ambato'] });
});

test('nada es obligatorio: sin origen o sin destino, «Buscar» muestra los próximos viajes (sin consultar la ruta)', async () => {
    const app = iniciar();
    await cargarCiudades();
    app.enviar();
    assert.equal(app.de('busqueda:proximos').length, 1);
    assert.equal(app.llamadas.length, 0);
    assert.deepEqual(app.mensajes(), []);
    assert.equal(app.campos['errores-busqueda'].hidden, true);

    // Con una sola ciudad se avisa que hacen falta las dos para una ruta.
    app.elegir('origen', 1801);
    assert.equal(app.campos['aviso-ruta'].hidden, false);
    app.enviar();
    assert.equal(app.de('busqueda:proximos').length, 2);
    app.elegir('destino', 1701);
    assert.equal(app.campos['aviso-ruta'].hidden, true);
});

test('rechaza el mismo cantón, «Elegir fecha» sin fecha, fechas pasadas y más de 10 asientos antes de consultar', async () => {
    // Sin pares (base sin la migración final) las listas no dependen una de otra.
    const app = iniciar({ conViajes: null });
    await cargarCiudades();
    app.elegir('origen', 1701);
    app.elegir('destino', 1701);
    app.campos.cuando.value = 'fecha';
    app.campos.asientos.value = '11';
    app.enviar();
    assert.equal(app.mensajes().length, 3);
    assert.equal(app.campos['destino-error'].textContent, 'El origen y el destino deben ser diferentes.');
    assert.equal(app.campos['fecha-error'].textContent, 'Elige la fecha del viaje.');
    assert.equal(app.campos.destino.classList.contains('is-invalid'), true);
    app.campos.fecha.value = '2000-01-01';
    app.enviar();
    assert.match(app.campos['fecha-error'].textContent, /anterior a hoy/);
    assert.equal(app.llamadas.length, 0);
    // Al corregir un campo se quita su mensaje.
    app.elegir('destino', 1702);
    assert.equal(app.campos['destino-error'].textContent, '');
});

test('Cuándo se aplica al tocarlo: consulta la ruta por cantón con esa fecha y evita envíos simultáneos', async () => {
    let completar;
    const viajes = [{ id: 'viaje-prueba' }];
    const app = iniciar({ consulta: () => new Promise(resolve => { completar = resolve; }) });
    await cargarCiudades();
    app.ruta();
    app.cuando('hoy');
    app.enviar();
    assert.equal(app.llamadas.length, 1);
    assert.deepEqual({ ...app.llamadas[0] }, { origenCantonId: 1801, destinoCantonId: 1701, fecha: hoyEcuador(), asientos: 2 });
    assert.equal(app.campos['buscar-viajes'].disabled, true);
    assert.equal(app.campos.cuando.value, 'hoy');
    // El botón elegido queda marcado.
    const hoy = app.campos['filtros-cuando'].children.find(b => b.dataset.cuando === 'hoy');
    assert.equal(hoy.atributos['aria-pressed'], 'true');
    assert.equal(hoy.classList.contains('btn-primary'), true);
    // La dirección guarda los filtros.
    assert.equal(app.historial.url, '/index.html?origen=1801&destino=1701&cuando=hoy&asientos=2');
    completar(viajes);
    await terminar();
    assert.equal(app.de('busqueda:resultados').at(-1).detalle, viajes);
    assert.equal(app.campos['buscar-viajes'].disabled, false);
    assert.equal(app.formulario['aria-busy'], undefined);
});

test('«Esta semana» busca sin fecha y hasta el domingo; «Elegir fecha» muestra la fecha y busca al elegirla', async () => {
    const app = iniciar();
    await cargarCiudades();
    app.ruta();
    app.cuando('semana');
    await terminar();
    assert.equal(app.llamadas[0].fecha, null);
    assert.match(app.llamadas[0].hasta, /^\d{4}-\d{2}-\d{2}$/);

    app.cuando('fecha');
    assert.equal(app.campos['zona-fecha'].hidden, false);
    assert.equal(app.llamadas.length, 1, 'sin fecha todavía no busca');
    app.elegir('fecha', sumarDia(hoyEcuador(), 3));
    await terminar();
    assert.equal(app.llamadas[1].fecha, sumarDia(hoyEcuador(), 3));
});

test('⇄ intercambia origen y destino; si no hay viaje de vuelta, el destino vuelve a «Cualquier ciudad» con una nota', async () => {
    // Con viaje de vuelta (Ambato ⇄ Cayambe).
    const ida = [['1801', '1702'], ['1702', '1801']];
    const app = iniciar({ conViajes: { origen: new Set(['1801', '1702']), destino: new Set(['1702', '1801']), pares: ida } });
    await cargarCiudades();
    app.elegir('origen', 1801);
    app.elegir('destino', 1702);
    app.tocar('intercambiar-ciudades');
    assert.equal(app.campos.origen.value, '1702');
    assert.equal(app.campos.destino.value, '1801');
    assert.equal(app.campos['destino-nota'].hidden, true);

    // Sin viaje de vuelta (Quito → Cayambe, pero no Cayambe → Quito).
    const otra = iniciar();
    await cargarCiudades();
    otra.elegir('origen', 1701);
    otra.elegir('destino', 1702);
    otra.tocar('intercambiar-ciudades');
    assert.equal(otra.campos.origen.value, '1702');
    assert.equal(otra.campos.destino.value, '');
    assert.equal(otra.campos['destino-nota'].hidden, false);
    assert.equal(otra.campos['destino-nota'].textContent, 'No hay viajes de Cayambe a Quito: el destino volvió a «Cualquier ciudad».');
    // Sin pares, ⇄ intercambia tal cual (aunque la ciudad no esté en la otra lista).
    const sinPares = iniciar({ conViajes: { origen: new Set(['1801']), destino: new Set(['1702']), pares: null } });
    await cargarCiudades();
    sinPares.elegir('origen', 1801);
    sinPares.elegir('destino', 1702);
    sinPares.tocar('intercambiar-ciudades');
    assert.deepEqual([sinPares.campos.origen.value, sinPares.campos.destino.value], ['1702', '1801']);
});

test('listas dependientes: con un origen, Destino muestra solo a dónde hay viajes; si ya no es posible, vuelve a «Cualquier ciudad»', async () => {
    const app = iniciar();
    await cargarCiudades();
    // Sin elegir: todos los destinos con viajes.
    assert.deepEqual(ciudades(app.campos.destino), { Pichincha: ['Cayambe', 'Quito'] });
    // Origen Quito: solo Cayambe.
    app.elegir('origen', 1701);
    assert.deepEqual(ciudades(app.campos.destino), { Pichincha: ['Cayambe'] });
    // Y al revés: destino Quito → solo los orígenes con viajes a Quito (Ambato).
    app.elegir('origen', '');
    app.elegir('destino', 1701);
    assert.deepEqual(ciudades(app.campos.origen), { Tungurahua: ['Ambato'] });
    // Ambato → Quito; luego origen Quito: Quito → Quito no existe, el destino vuelve a «Cualquier ciudad».
    app.elegir('origen', 1801);
    assert.equal(app.campos.destino.value, '1701');
    app.elegir('destino', '');
    app.elegir('destino', 1701);
    app.elegir('origen', '');
    assert.deepEqual(ciudades(app.campos.origen), { Tungurahua: ['Ambato'] });
    // Con «Cualquier ciudad» en los dos, se ven todas otra vez.
    app.elegir('destino', '');
    assert.deepEqual(ciudades(app.campos.origen), { Pichincha: ['Quito'], Tungurahua: ['Ambato'] });
    assert.deepEqual(ciudades(app.campos.destino), { Pichincha: ['Cayambe', 'Quito'] });
});

test('listas dependientes: cambiar el origen quita un destino imposible, con una nota corta', async () => {
    const app = iniciar();
    await cargarCiudades();
    app.elegir('origen', 1801);
    app.elegir('destino', 1701); // Ambato → Quito
    app.elegir('origen', 1701);  // Quito → Quito no existe
    assert.equal(app.campos.destino.value, '');
    assert.equal(app.campos['destino-nota'].hidden, false);
    assert.equal(app.campos['destino-nota'].textContent, 'No hay viajes de Quito a Quito: el destino volvió a «Cualquier ciudad».');
    app.elegir('destino', 1702);
    assert.equal(app.campos['destino-nota'].hidden, true);
});

test('Horario de salida: se aplica al tocarlo, se combina con Cuándo, va en la dirección y a la base', async () => {
    const app = iniciar();
    await cargarCiudades();
    app.ruta();
    app.cuando('manana');
    await terminar();
    const horario = valor => app.campos['filtros-horario'].dispatchEvent({
        type: 'click', target: app.campos['filtros-horario'].children.find(b => b.dataset.horario === valor)
    });
    horario('noche');
    await terminar();
    assert.equal(app.campos.horario.value, 'noche');
    assert.deepEqual({ ...app.llamadas.at(-1) },
        { origenCantonId: 1801, destinoCantonId: 1701, fecha: sumarDia(hoyEcuador()), asientos: 2, horario: 'noche' });
    assert.equal(app.historial.url, '/index.html?origen=1801&destino=1701&cuando=manana&horario=noche&asientos=2');
    const noche = app.campos['filtros-horario'].children.find(b => b.dataset.horario === 'noche');
    assert.equal(noche.atributos['aria-pressed'], 'true');
    // «Cualquiera» lo quita.
    horario('');
    await terminar();
    assert.equal(app.llamadas.at(-1).horario, undefined);
    // Desde la dirección.
    const otra = iniciar({ search: '?horario=madrugada' });
    assert.equal(otra.campos.horario.value, 'madrugada');
});

test('caso real: Guayaquil → Ambato con «Cuándo: Todos» busca sin fecha (de hoy a 14 días) y muestra el de mañana 11:00', async () => {
    const manana = sumarDia(hoyEcuador());
    // La base (20261215100000_buscador_final.sql): sin fecha, de hoy a 14 días.
    // El de hoy 11:00 está «En curso» (no está a la venta): no llega.
    const deMañana = { id: 'v-gye-amb', fecha: manana, hora: '11:00:00', origen: 'Guayaquil', destino: 'Ambato' };
    const app = iniciar({
        conViajes: { origen: new Set(['901']), destino: new Set(['1801']), pares: [['901', '1801']] },
        consulta: async c => (c.fecha === null || c.fecha === manana ? [deMañana] : [])
    });
    await cargarCiudades();
    app.elegir('origen', 901);
    app.elegir('destino', 1801);
    app.cuando('todos');
    await terminar();
    assert.deepEqual({ ...app.llamadas.at(-1) }, { origenCantonId: 901, destinoCantonId: 1801, fecha: null, asientos: 1 });
    assert.deepEqual(app.de('busqueda:resultados').at(-1).detalle, [deMañana]);
    // Con «Mañana», la misma ruta con la fecha.
    app.cuando('manana');
    await terminar();
    assert.equal(app.llamadas.at(-1).fecha, manana);
});

test('Asientos: − y + de 1 a 10', () => {
    const app = iniciar();
    app.tocar('menos-asientos');
    assert.equal(app.campos.asientos.value, '1');
    for (let i = 0; i < 12; i++) app.tocar('mas-asientos');
    assert.equal(app.campos.asientos.value, '10');
    assert.equal(app.campos['mas-asientos'].disabled, true);
    app.tocar('menos-asientos');
    assert.equal(app.campos.asientos.value, '9');
    assert.equal(app.campos['menos-asientos'].disabled, false);
});

test('la dirección: repite la búsqueda al volver (con Cuándo, tipo y cooperativa)', async () => {
    const coop = '8a9f2969-3d1f-45c4-bf5c-8ec3a627ff7a';
    const app = iniciar({ search: `?origen=1801&destino=1701&cuando=manana&asientos=3&tipo=directo&cooperativa=${coop}` });
    assert.equal(app.campos.cuando.value, 'manana');
    assert.equal(app.campos['tipo-viaje'].value, 'directo');
    assert.equal(app.campos['filtro-cooperativa'].dataset.elegida, coop);
    await cargarCiudades();
    assert.equal(app.llamadas.length, 1);
    assert.deepEqual({ ...app.llamadas[0] }, { origenCantonId: 1801, destinoCantonId: 1701, fecha: sumarDia(hoyEcuador()), asientos: 3 });
    assert.equal(app.historial.url, `/index.html?origen=1801&destino=1701&cuando=manana&asientos=3&tipo=directo&cooperativa=${coop}`);
});

test('un fallo de red muestra el error y permite reintentar', async () => {
    const app = iniciar({ consulta: async () => { throw new Error('Sin conexión'); } });
    await cargarCiudades();
    app.ruta();
    app.enviar();
    await terminar();
    assert.match(app.mensajes()[0], /No se pudo completar/);
    assert.equal(app.campos['buscar-viajes'].disabled, false);
    assert.equal(app.formulario['aria-busy'], undefined);
    app.enviar();
    await terminar();
    assert.equal(app.llamadas.length, 2);
});

test('sin viajes para hoy: lo dice y ofrece buscar mañana (Cuándo pasa a «Mañana»)', async () => {
    const app = iniciar({ consulta: async () => [] });
    await cargarCiudades();
    app.ruta();
    app.cuando('hoy');
    await terminar();

    assert.equal(app.campos['estado-resultados'].textContent, 'Ya no quedan viajes para hoy con este origen y destino.');
    const boton = app.campos['tarjetas-viajes'].children[0].children[1];
    assert.match(boton.textContent, /^Buscar mañana \(\d{2}\/\d{2}\/\d{4}\)$/);
    boton.dispatchEvent({ type: 'click' });
    await terminar();
    assert.equal(app.campos.cuando.value, 'manana');
    assert.equal(app.llamadas.at(-1).fecha, sumarDia(hoyEcuador()));
});
