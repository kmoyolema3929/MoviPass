// frontend/js/busqueda.js
// Formulario del buscador (cambio 1, parte B; cambio 12: filtro simple): el
// mismo en la portada sin sesión y en «Buscar viajes» del cliente
// (pages/cliente/buscar.html); las dos páginas lo cargan con buscador.js.
//  1. Origen y Destino: una lista cada uno, con las ciudades que tienen viajes
//     a la venta (ciudades_con_viajes(); si falla, todas), agrupadas por
//     provincia. Por dentro, el cantón (canton_id). ⇄ las intercambia.
//  2. Cuándo: Todos, Hoy, Mañana, Esta semana o Elegir fecha (se aplica al tocarlo).
//  3. Asientos: − y + (1 a 10).
//  4. Más filtros: Tipo de viaje y Cooperativa (los aplican
//     resultadosBusqueda.js y proximosViajes.js al cambiarlos).
// Nada es obligatorio: con origen y destino se busca la ruta (buscar_viajes,
// como antes); sin uno de los dos se ven los próximos viajes con los filtros.
// Los filtros se leen de la dirección y se guardan en ella
// (?origen=&destino=&fecha=|cuando=&asientos=&tipo=&cooperativa=): al volver
// o recargar se repite.
// Publica en el formulario: busqueda:validada, busqueda:cargando,
// busqueda:resultados (lista de viajes) y busqueda:error para una ruta, y
// busqueda:proximos para los próximos viajes con los filtros.

// Cambio 12 (buscador final): Origen y Destino son listas con buscador
// (comboCiudad.js) y dependen una de la otra (pares de ciudades_con_viajes):
// con un origen elegido, Destino muestra solo a dónde hay viajes desde ahí, y
// al revés. «Horario de salida» (Cualquiera, Madrugada, Por la mañana, Por la
// tarde, Por la noche) se combina con Cuándo y lo filtra la base.

import { buscarViajes, ciudadesConViajes } from './consultaBusqueda.js';
import { obtenerCantones, obtenerProvincias } from './catalogos.js';
import { fechaHoyEcuador } from './combos.js';
import { crearComboCiudad } from './comboCiudad.js';
import {
    MAX_ASIENTOS_BUSQUEDA, busquedaDesdeUrl, ciudadesPosibles, consultaConFiltros, criteriosBusqueda, diaSiguiente,
    fechaCorta, gruposCiudades, horarioValido, revisarBusqueda
} from './filtrosBusqueda.js';

const $ = id => document.getElementById(id);
const formulario = $('form-busqueda');
const campos = {
    origen: $('origen'),
    destino: $('destino'),
    fecha: $('fecha'),
    asientos: $('asientos')
};
const cuando = $('cuando');
const botonesCuando = $('filtros-cuando');
const horario = $('horario');
const botonesHorario = $('filtros-horario');
const zonaFecha = $('zona-fecha');
const avisoRuta = $('aviso-ruta');
const erroresBusqueda = $('errores-busqueda');
// «Más filtros»: los aplican resultadosBusqueda.js y proximosViajes.js al cambiarlos.
const tipoViaje = $('tipo-viaje');
const cooperativa = $('filtro-cooperativa');
const botonBuscar = $('buscar-viajes');

let consultando = false;
// Cantones del catálogo por id (para el intercambio ⇄ y los nombres).
let porId = new Map();
// Catálogos y ciudades con viajes (para rearmar las listas al elegir).
let lugares = null;
// Las listas con buscador (comboCiudad.js); sin su HTML, null.
const combos = { origen: crearComboCiudad('origen'), destino: crearComboCiudad('destino') };

const obtenerFechaHoy = () => fechaHoyEcuador();

/* ---------- Mensajes ---------- */

function mostrarErrores(errores) {
    if (!erroresBusqueda) return;

    erroresBusqueda.replaceChildren();
    erroresBusqueda.hidden = errores.length === 0;
    if (errores.length === 0) return;

    const lista = document.createElement('ul');
    lista.className = 'mb-0 ps-3';
    errores.forEach((mensaje) => {
        const elemento = document.createElement('li');
        elemento.textContent = mensaje;
        lista.appendChild(elemento);
    });
    erroresBusqueda.appendChild(lista);
    erroresBusqueda.focus();
}

/** Mensaje junto al campo (elemento "<id>-error"); '' lo limpia. */
function marcarCampo(clave, mensaje) {
    campos[clave]?.classList?.toggle('is-invalid', Boolean(mensaje));
    const aviso = $(`${clave}-error`);
    if (aviso) aviso.textContent = mensaje;
}

/* ---------- Valores del formulario ---------- */

/** Lo elegido en el buscador (lo leen también proximosViajes.js y portadaDistribucion.js). */
export function valoresBusqueda() {
    return {
        origen: campos.origen?.value ?? '',
        destino: campos.destino?.value ?? '',
        cuando: cuando?.value || 'todos',
        fecha: cuando?.value === 'fecha' ? campos.fecha?.value ?? '' : '',
        horario: horarioValido(horario?.value),
        asientos: campos.asientos?.value ?? '1',
        tipo: tipoViaje?.value ?? '',
        // La cooperativa de la dirección espera a que lleguen sus opciones.
        cooperativa: cooperativa?.value || cooperativa?.dataset.elegida || ''
    };
}

/** Deja los filtros en la dirección (sin crear otra entrada en el historial). */
function recordarEnDireccion() {
    const { location: lugar, history: historial } = globalThis;
    if (!lugar?.pathname || !historial?.replaceState) return;
    historial.replaceState(historial.state ?? null, '',
        lugar.pathname + consultaConFiltros(lugar.search, valoresBusqueda()) + (lugar.hash ?? ''));
}

/* ---------- 1. Origen y destino ---------- */

function crearOpcion(texto, valor) {
    const opcion = document.createElement('option');
    opcion.value = valor;
    opcion.textContent = texto;
    return opcion;
}

/** «Cualquier ciudad» y las ciudades agrupadas por provincia (optgroup). */
function ponerCiudades(select, grupos, valor) {
    if (!select) return;
    select.replaceChildren(crearOpcion('Cualquier ciudad', ''), ...grupos.map(({ provincia, ciudades }) => {
        const grupo = document.createElement('optgroup');
        grupo.label = provincia;
        grupo.append(...ciudades.map(c => crearOpcion(c.texto, c.id)));
        return grupo;
    }));
    select.value = [...select.options].some(o => o.value === String(valor)) ? String(valor) : '';
}

/** Si la ciudad no está en la lista (sin viajes en ese sentido), se agrega en su provincia. */
function asegurarCiudad(select, id) {
    if (!id || [...select.options].some(o => o.value === String(id))) return;
    const canton = porId.get(String(id));
    if (!canton) return;
    const provincia = canton.provincia;
    let grupo = [...select.querySelectorAll('optgroup')].find(g => g.label === provincia);
    if (!grupo) {
        grupo = document.createElement('optgroup');
        grupo.label = provincia;
        select.appendChild(grupo);
    }
    grupo.appendChild(crearOpcion(canton.texto, String(id)));
}

async function cargarCiudades(inicial) {
    let cantones = null;
    let provincias = [];
    try {
        [cantones, provincias] = await Promise.all([obtenerCantones(), obtenerProvincias()]);
    } catch (error) {
        console.error('No se pudieron cargar las ciudades:', error);
    }
    if (!cantones) {
        marcarCampo('origen', 'No se pudieron cargar las ciudades. Recarga la página.');
        return;
    }
    lugares = { cantones, provincias, conViajes: await ciudadesConViajes() };

    // Nombres por id (para el intercambio ⇄ y las notas).
    porId = new Map(gruposCiudades(cantones, provincias).flatMap(g =>
        g.ciudades.map(c => [c.id, { texto: c.texto, provincia: g.provincia }])));

    // La ciudad de la dirección se conserva aunque ya no tenga viajes (se repite la búsqueda).
    campos.origen.value = '';
    campos.destino.value = '';
    armarLista('origen', { valor: inicial.origen, extra: [inicial.origen] });
    armarLista('destino', { valor: inicial.destino, extra: [inicial.destino] });
    actualizarAvisoRuta();
}

const OTRA = { origen: 'destino', destino: 'origen' };

/**
 * Cambio 12 (buscador final): arma la lista de un lado con las ciudades
 * posibles según lo elegido en el otro (pares de ciudades_con_viajes). Sin
 * pares (base sin la migración) o con «Cualquier ciudad» en el otro lado:
 * todas las de ese lado. Si la ciudad elegida ya no es posible, vuelve a
 * «Cualquier ciudad» y se dice en una nota corta.
 * @returns {boolean} true si la ciudad elegida se quitó
 */
function armarLista(lado, { valor = campos[lado].value, extra = [] } = {}) {
    if (!lugares) return false;
    const { cantones, provincias, conViajes } = lugares;
    const otra = campos[OTRA[lado]].value;
    const ids = ciudadesPosibles(conViajes?.pares ?? null, lado, otra) ?? conViajes?.[lado] ?? null;
    ponerCiudades(campos[lado], gruposCiudades(cantones, provincias, ids, extra), valor);
    combos[lado]?.actualizar();
    return Boolean(valor) && campos[lado].value !== String(valor);
}

/** Nota corta junto a una lista ('' la quita). */
function nota(lado, texto) {
    const p = $(`${lado}-nota`);
    if (!p) return;
    p.textContent = texto;
    p.hidden = !texto;
}

/** Al elegir en un lado, la otra lista muestra solo lo posible desde ahí. */
function alElegirCiudad(lado) {
    const otra = OTRA[lado];
    const antes = campos[otra].value;
    nota(lado, '');
    nota(otra, '');
    if (armarLista(otra)) {
        const elegida = porId.get(campos[lado].value)?.texto ?? '';
        const quitada = porId.get(antes)?.texto ?? '';
        nota(otra, lado === 'origen'
            ? `No hay viajes de ${elegida} a ${quitada}: el destino volvió a «Cualquier ciudad».`
            : `No hay viajes de ${quitada} a ${elegida}: el origen volvió a «Cualquier ciudad».`);
    }
    // La lista de este lado depende ahora de la otra (que pudo cambiar).
    armarLista(lado);
}

/** Con una sola ciudad elegida se ven todos los próximos viajes: se dice. */
function actualizarAvisoRuta() {
    if (avisoRuta) avisoRuta.hidden = Boolean(campos.origen?.value) === Boolean(campos.destino?.value);
}

function intercambiar() {
    const { origen, destino } = campos;
    const [a, b] = [origen.value, destino.value];
    nota('origen', '');
    nota('destino', '');
    marcarCampo('origen', '');
    marcarCampo('destino', '');
    if (lugares?.conViajes?.pares) {
        // El nuevo origen se conserva; el destino, solo si hay viajes desde él.
        origen.value = '';
        destino.value = '';
        armarLista('origen', { valor: b, extra: [b] });
        if (armarLista('destino', { valor: a }) && a) {
            nota('destino', `No hay viajes de ${porId.get(b)?.texto ?? ''} a ${porId.get(a)?.texto ?? ''}: el destino volvió a «Cualquier ciudad».`);
        }
        armarLista('origen', { valor: b, extra: [b] });
    } else {
        asegurarCiudad(origen, b);
        asegurarCiudad(destino, a);
        origen.value = b;
        destino.value = a;
    }
    combos.origen?.actualizar();
    combos.destino?.actualizar();
    actualizarAvisoRuta();
    // El resumen del teléfono (portadaDistribucion.js) escucha «input».
    formulario.dispatchEvent(new Event('input'));
}

/* ---------- Horario de salida ---------- */

/** Marca el botón de «Horario de salida» elegido ('' = Cualquiera). */
export function ponerHorario(valor) {
    const elegido = horarioValido(valor);
    if (horario) horario.value = elegido;
    botonesHorario?.querySelectorAll('[data-horario]').forEach((boton) => {
        const activo = boton.dataset.horario === elegido;
        boton.classList.toggle('btn-primary', activo);
        boton.classList.toggle('btn-outline-primary', !activo);
        boton.setAttribute('aria-pressed', String(activo));
    });
}

/* ---------- 2. Cuándo ---------- */

/** Marca el botón de «Cuándo» elegido y muestra la fecha con «Elegir fecha». */
export function ponerCuando(valor) {
    if (cuando) cuando.value = valor;
    botonesCuando?.querySelectorAll('[data-cuando]').forEach((boton) => {
        const activo = boton.dataset.cuando === valor;
        boton.classList.toggle('btn-primary', activo);
        boton.classList.toggle('btn-outline-primary', !activo);
        boton.setAttribute('aria-pressed', String(activo));
    });
    if (zonaFecha) zonaFecha.hidden = valor !== 'fecha';
    if (valor !== 'fecha') marcarCampo('fecha', '');
}

function elegirCuando(valor) {
    ponerCuando(valor);
    if (valor !== 'fecha') {
        formulario.requestSubmit();
        return;
    }
    // «Elegir fecha» abre el selector; se busca al elegir el día.
    campos.fecha.focus();
    try {
        campos.fecha.showPicker?.();
    } catch {
        /* algunos navegadores solo lo abren con un toque directo */
    }
    if (campos.fecha.value) formulario.requestSubmit();
}

/* ---------- 3. Asientos ---------- */

function cambiarAsientos(paso) {
    const actual = Number.parseInt(campos.asientos.value, 10);
    const n = Math.min(MAX_ASIENTOS_BUSQUEDA, Math.max(1, (Number.isFinite(actual) ? actual : 1) + paso));
    campos.asientos.value = String(n);
    marcarCampo('asientos', '');
    actualizarBotonesAsientos();
    campos.asientos.dispatchEvent(new Event('change', { bubbles: true }));
}

function actualizarBotonesAsientos() {
    const n = Number(campos.asientos?.value);
    const menos = $('menos-asientos');
    const mas = $('mas-asientos');
    if (menos) menos.disabled = !(n > 1);
    if (mas) mas.disabled = !(n < MAX_ASIENTOS_BUSQUEDA);
}

/* ---------- Sin viajes hoy: ofrecer mañana ---------- */

/** Cambio 4: si para hoy ya no queda ningún viaje, se dice y se ofrece buscar mañana. */
function mostrarSinViajesHoy() {
    const estado = $('estado-resultados');
    const tarjetas = $('tarjetas-viajes');
    if (!estado || !tarjetas) return;

    const manana = diaSiguiente(obtenerFechaHoy());
    estado.textContent = 'Ya no quedan viajes para hoy con este origen y destino.';

    const columna = document.createElement('div');
    columna.className = 'col-12';
    const sugerencia = document.createElement('p');
    sugerencia.className = 'mb-2';
    sugerencia.textContent = 'Los viajes de hoy ya salieron o están llenos. Puedes buscar el mismo origen y destino para mañana.';
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'btn btn-outline-primary';
    boton.textContent = `Buscar mañana (${fechaCorta(manana)})`;
    boton.addEventListener('click', () => elegirCuando('manana'));
    columna.append(sugerencia, boton);
    tarjetas.replaceChildren(columna);
}

/* ---------- Inicio ---------- */

if (formulario) {
    const hoy = obtenerFechaHoy();
    const inicial = busquedaDesdeUrl(globalThis.location?.search ?? '', hoy);

    // Antes que proximosViajes.js lea los filtros para su primera página (buscador.js lo carga después).
    if (campos.fecha) {
        campos.fecha.min = hoy;
        campos.fecha.value = inicial.fecha;
    }
    ponerCuando(inicial.cuando);
    ponerHorario(inicial.horario);
    if (campos.asientos) campos.asientos.value = inicial.asientos;
    actualizarBotonesAsientos();
    if (tipoViaje) tipoViaje.value = inicial.tipo;
    if (cooperativa && inicial.cooperativa) cooperativa.dataset.elegida = inicial.cooperativa;

    void cargarCiudades(inicial).then(() => {
        // Con origen y destino en la dirección (por ejemplo, al volver), se busca sola.
        if (inicial.origen && inicial.destino && campos.origen.value && campos.destino.value) formulario.requestSubmit?.();
    });

    $('intercambiar-ciudades')?.addEventListener('click', intercambiar);
    for (const clave of ['origen', 'destino']) {
        campos[clave]?.addEventListener('change', () => {
            marcarCampo(clave, '');
            alElegirCiudad(clave);
            actualizarAvisoRuta();
        });
    }

    botonesCuando?.addEventListener('click', (evento) => {
        const boton = evento.target.closest('[data-cuando]');
        if (boton) elegirCuando(boton.dataset.cuando);
    });
    // «Horario de salida»: se aplica al tocarlo (como Cuándo).
    botonesHorario?.addEventListener('click', (evento) => {
        const boton = evento.target.closest('[data-horario]');
        if (!boton) return;
        ponerHorario(boton.dataset.horario);
        formulario.requestSubmit();
    });
    campos.fecha?.addEventListener('change', () => {
        marcarCampo('fecha', '');
        if (cuando?.value === 'fecha' && campos.fecha.value) formulario.requestSubmit();
    });

    $('menos-asientos')?.addEventListener('click', () => cambiarAsientos(-1));
    $('mas-asientos')?.addEventListener('click', () => cambiarAsientos(1));
    campos.asientos?.addEventListener('input', () => {
        marcarCampo('asientos', '');
        actualizarBotonesAsientos();
    });

    // Tipo y Cooperativa se aplican al cambiarlos (sus módulos); aquí solo la dirección.
    tipoViaje?.addEventListener('change', recordarEnDireccion);
    cooperativa?.addEventListener('change', () => {
        delete cooperativa.dataset.elegida;
        recordarEnDireccion();
    });

    formulario.addEventListener('submit', (evento) => {
        evento.preventDefault();
        if (consultando) return;

        const hoyAhora = obtenerFechaHoy();
        if (campos.fecha) campos.fecha.min = hoyAhora;

        const valores = valoresBusqueda();
        const errores = revisarBusqueda(valores, hoyAhora);

        for (const clave of Object.keys(campos)) marcarCampo(clave, errores[clave] ?? '');
        mostrarErrores(Object.values(errores));
        if (Object.keys(errores).length > 0) return;

        recordarEnDireccion();
        // Sin origen o sin destino: los próximos viajes con los filtros (como al entrar).
        if (!valores.origen || !valores.destino) {
            formulario.dispatchEvent(new CustomEvent('busqueda:proximos'));
            return;
        }
        formulario.dispatchEvent(new CustomEvent('busqueda:validada', { detail: criteriosBusqueda(valores, hoyAhora) }));
    });

    formulario.addEventListener('busqueda:validada', async (evento) => {
        if (consultando) return;

        consultando = true;
        if (botonBuscar) botonBuscar.disabled = true;
        formulario.setAttribute('aria-busy', 'true');
        mostrarErrores([]);
        formulario.dispatchEvent(new CustomEvent('busqueda:cargando'));

        try {
            const viajes = await buscarViajes(evento.detail);

            formulario.dispatchEvent(new CustomEvent('busqueda:resultados', { detail: viajes }));

            if (viajes.length === 0 && evento.detail.fecha === obtenerFechaHoy()) mostrarSinViajesHoy();
        } catch (error) {
            console.error('Error al buscar viajes:', error);
            formulario.dispatchEvent(new CustomEvent('busqueda:error'));
            mostrarErrores(['No se pudo completar la búsqueda. Revisa tu conexión e inténtalo nuevamente.']);

            const seccion = $('resultados-busqueda');
            const estado = $('estado-resultados');
            if (seccion) seccion.hidden = false;
            if (estado) estado.textContent = 'No se pudo completar la búsqueda.';
        } finally {
            consultando = false;
            if (botonBuscar) botonBuscar.disabled = false;
            formulario.removeAttribute('aria-busy');
        }
    });
}
