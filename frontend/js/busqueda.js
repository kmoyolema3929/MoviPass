// frontend/js/busqueda.js
// Formulario del buscador (cambio 1, parte B): en la portada sin sesión y en
// el buscador del cliente y del personal (pages/cliente/buscar.html).
//  - Origen y destino: provincia -> cantón (catálogo; anon puede leerlo).
//  - Fecha (hoy en Ecuador o después) y cuántos asientos se necesitan.
//  - Errores junto a cada campo y resumidos arriba.
// Publica en el formulario: busqueda:validada, busqueda:cargando,
// busqueda:resultados (lista de viajes) y busqueda:error; las tarjetas las
// dibuja resultadosBusqueda.js.

import { buscarViajes } from './consultaBusqueda.js';
import { obtenerCantones, obtenerProvincias } from './catalogos.js';
import { llenarCombo, ponerOpciones, vaciarCombo, fechaHoyEcuador } from './combos.js';
import { etiquetaCanton } from './lugares.js';
import { busquedaDesdeUrl, criteriosBusqueda, diaSiguiente, fechaCorta, revisarBusqueda } from './filtrosBusqueda.js';

const formulario = document.getElementById('form-busqueda');
const campos = {
    provinciaOrigen: document.getElementById('provincia-origen'),
    origen: document.getElementById('origen'),
    provinciaDestino: document.getElementById('provincia-destino'),
    destino: document.getElementById('destino'),
    fecha: document.getElementById('fecha'),
    asientos: document.getElementById('asientos')
};
// id del campo en la página para cada clave (los mensajes van en "<id>-error").
const IDS = {
    provinciaOrigen: 'provincia-origen', origen: 'origen', provinciaDestino: 'provincia-destino',
    destino: 'destino', fecha: 'fecha', asientos: 'asientos'
};
const erroresBusqueda = document.getElementById('errores-busqueda');
const botonBuscar = formulario?.querySelector('button[type="submit"], input[type="submit"]');

let consultando = false;
let cantones = null;

const obtenerFechaHoy = () => fechaHoyEcuador();

/* ---------- Mensajes ---------- */

function mostrarErrores(errores) {
    if (!erroresBusqueda) return;

    erroresBusqueda.replaceChildren();
    erroresBusqueda.hidden = errores.length === 0;
    if (errores.length === 0) return;

    const lista = document.createElement('ul');
    lista.className = 'mb-0';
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
    const campo = campos[clave];
    const aviso = document.getElementById(`${IDS[clave]}-error`);
    campo?.classList?.toggle('is-invalid', Boolean(mensaje));
    if (aviso) aviso.textContent = mensaje;
}

/* ---------- Provincia -> cantón ---------- */

function ponerCantones(selectProvincia, selectCanton, porDefecto = '') {
    if (!selectProvincia?.value || !cantones) {
        vaciarCombo(selectCanton, 'Primero elige la provincia');
        return;
    }
    ponerOpciones(selectCanton, cantones.filter(c => String(c.provincia_id) === String(selectProvincia.value)), {
        inicial: 'Elige el cantón...',
        texto: etiquetaCanton,
        porDefecto,
        unica: false
    });
}

async function cargarLugares(inicial) {
    if (!campos.provinciaOrigen || !campos.provinciaDestino) return;

    vaciarCombo(campos.origen, 'Primero elige la provincia');
    vaciarCombo(campos.destino, 'Primero elige la provincia');

    try {
        cantones = await obtenerCantones();
    } catch (error) {
        console.error('No se pudieron cargar los cantones:', error);
        cantones = null;
    }

    // Provincia de los cantones que llegan en la dirección (repetir una búsqueda).
    const provinciaDe = id => cantones?.find(c => String(c.id) === String(id))?.provincia_id ?? '';
    const comun = {
        cargar: obtenerProvincias,
        unica: false,
        vacio: 'No hay provincias disponibles',
        error: 'No se pudieron cargar las provincias.'
    };

    await Promise.all([
        llenarCombo(campos.provinciaOrigen, { ...comun, inicial: 'Provincia...', porDefecto: provinciaDe(inicial.origen) }),
        llenarCombo(campos.provinciaDestino, { ...comun, inicial: 'Provincia...', porDefecto: provinciaDe(inicial.destino) })
    ]);

    ponerCantones(campos.provinciaOrigen, campos.origen, inicial.origen);
    ponerCantones(campos.provinciaDestino, campos.destino, inicial.destino);
}

/* ---------- Sin viajes hoy: ofrecer mañana ---------- */

/** Cambio 4: si para hoy ya no queda ningún viaje, se dice y se ofrece buscar mañana. */
function mostrarSinViajesHoy() {
    const estado = document.getElementById('estado-resultados');
    const tarjetas = document.getElementById('tarjetas-viajes');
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
    boton.addEventListener('click', () => {
        campos.fecha.value = manana;
        marcarCampo('fecha', '');
        formulario.requestSubmit();
    });
    columna.append(sugerencia, boton);
    tarjetas.replaceChildren(columna);
}

/* ---------- Inicio ---------- */

if (formulario) {
    const hoy = obtenerFechaHoy();
    const inicial = busquedaDesdeUrl(globalThis.location?.search ?? '', hoy);

    if (campos.fecha) {
        campos.fecha.min = hoy;
        if (!campos.fecha.value) campos.fecha.value = inicial.fecha;
    }
    if (campos.asientos && !campos.asientos.value) campos.asientos.value = inicial.asientos;

    void cargarLugares(inicial).then(() => {
        // Con origen y destino en la dirección (por ejemplo, al volver), se busca sola.
        if (inicial.origen && inicial.destino && campos.origen.value && campos.destino.value) formulario.requestSubmit?.();
    });

    campos.provinciaOrigen?.addEventListener('change', () => {
        marcarCampo('origen', '');
        ponerCantones(campos.provinciaOrigen, campos.origen);
    });
    campos.provinciaDestino?.addEventListener('change', () => {
        marcarCampo('destino', '');
        ponerCantones(campos.provinciaDestino, campos.destino);
    });

    // Al corregir un campo se quita su mensaje.
    Object.keys(campos).forEach((clave) => {
        campos[clave]?.addEventListener?.('change', () => marcarCampo(clave, ''));
    });

    formulario.addEventListener('submit', (evento) => {
        evento.preventDefault();
        if (consultando) return;

        const hoyAhora = obtenerFechaHoy();
        if (campos.fecha) campos.fecha.min = hoyAhora;

        const valores = Object.fromEntries(Object.entries(campos).map(([clave, campo]) => [clave, campo?.value ?? '']));
        const errores = revisarBusqueda(valores, hoyAhora);

        Object.keys(campos).forEach(clave => marcarCampo(clave, errores[clave] ?? ''));
        mostrarErrores(Object.values(errores));
        if (Object.keys(errores).length > 0) return;

        formulario.dispatchEvent(new CustomEvent('busqueda:validada', { detail: criteriosBusqueda(valores) }));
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

            const seccion = document.getElementById('resultados-busqueda');
            const estado = document.getElementById('estado-resultados');
            if (seccion) seccion.hidden = false;
            if (estado) estado.textContent = 'No se pudo completar la búsqueda.';
        } finally {
            consultando = false;
            if (botonBuscar) botonBuscar.disabled = false;
            formulario.removeAttribute('aria-busy');
        }
    });
}
