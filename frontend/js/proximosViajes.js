// frontend/js/proximosViajes.js
// Cambio 12: «Viajes disponibles» sin tener que buscar (portada y «Buscar
// viajes» del cliente, con buscador.js).
//  - Al cargar, los viajes a la venta desde ahora (hoy y los días siguientes),
//    por fecha y hora, de 10 en 10 con paginación numerada (paginacion.js).
//    proximos_viajes() trae el total (total_viajes) para saber cuántas
//    páginas hay; cada página se pide a la base.
//  - Filtros del buscador (cambio 12, filtro simple; los lee de busqueda.js):
//    Cuándo (Todos, Hoy, Mañana, Esta semana, Elegir fecha), Horario de
//    salida (lo filtra la base), Tipo de viaje y Cooperativa. Se mantienen al cambiar de página; al cambiar un filtro se
//    vuelve a la 1. Sin origen o sin destino, «Buscar» recarga esta lista
//    (busqueda:proximos).
//  - Al buscar una ruta, sus resultados reemplazan a esta sección.
// Funciona sin sesión: proximos_viajes() solo devuelve campos seguros. La
// tarjeta es la misma de los resultados (tarjetaViaje.js); «Elegir
// asientos» pide la sesión si no la hay y vuelve al mismo viaje; el cliente
// con sesión va directo a la selección.
// Cambio 12: la base arma las páginas con sus destacados antes de paginar:
// hasta 3 al inicio de cada página (en_bloque), una vez por frecuencia,
// intercalados por cooperativa y rotando cada día; luego los demás por fecha
// y hora. El total cuenta cada viaje una vez.
// La lógica pura (fechas y páginas) está en filtrosBusqueda.js y
// paginacion.js, y se prueba sin DOM.

import { proximosViajes } from './consultaBusqueda.js';
import { crearListaPorFecha } from './tarjetaViaje.js';
import { fechaHoyEcuador } from './combos.js';
import { opcionesFiltro, rangoProximos, textoContador, textoProximos } from './filtrosBusqueda.js';
import { valoresBusqueda } from './busqueda.js';
import {
    VIAJES_POR_PAGINA, desplazamientoPagina, irAlTitulo, pintarPaginacion
} from './paginacion.js';

const $ = id => document.getElementById(id);
const formulario = $('form-busqueda');
const seccion = $('proximos-viajes');
const titulo = $('titulo-proximos');
// Cambio 12: la «Cooperativa» de «Más filtros» (la misma de los resultados).
const selectorCooperativa = $('filtro-cooperativa');
const estado = $('estado-proximos');
const tarjetas = $('tarjetas-proximos');
const paginacion = $('paginacion-proximos');
const resultados = $('resultados-busqueda');
const contador = $('contador-proximos'); // cabecera de la portada (cambio 12)
// Cambio 12: «Tipo de viaje» del formulario (busqueda.js lo pone desde la dirección).
const tipoViaje = $('tipo-viaje');

let pedidoActual = 0;
// Cooperativas vistas en la lista completa (las opciones del selector).
const cooperativasVistas = new Map();

function el(etiqueta, clase = '', texto) {
    const e = document.createElement(etiqueta);
    if (clase) e.className = clase;
    if (texto !== undefined) e.textContent = texto;
    return e;
}

/* ---------- Filtros ---------- */

/** Visible: los filtros de «Más filtros» se aplican aquí (si no, a los resultados). */
const activa = () => !seccion.hidden;

function pintarCooperativas() {
    const elegida = valoresBusqueda().cooperativa;
    const opciones = opcionesFiltro([...cooperativasVistas].map(([cooperativaId, cooperativaNombre]) => ({ cooperativaId, cooperativaNombre })), 'cooperativa');
    const todas = el('option', '', 'Todas las cooperativas');
    todas.value = '';
    selectorCooperativa.replaceChildren(todas, ...opciones.map(([valor, nombre]) => {
        const opcion = el('option', '', nombre);
        opcion.value = valor;
        return opcion;
    }));
    if (opciones.some(([valor]) => valor === elegida)) {
        selectorCooperativa.value = elegida;
        delete selectorCooperativa.dataset.elegida;
    } else {
        selectorCooperativa.value = '';
    }
}

// Cambiar Tipo o Cooperativa vuelve a la página 1 (Cuándo pasa por «Buscar»: busqueda:proximos).
tipoViaje?.addEventListener('change', () => { if (activa()) void cargar(1); });
selectorCooperativa?.addEventListener('change', () => { if (activa()) void cargar(1); });

/* ---------- Carga por páginas ---------- */

function mostrarError(pagina) {
    estado.textContent = 'No se pudieron cargar los viajes.';
    const reintentar = el('button', 'btn btn-outline-primary btn-sm ms-2', 'Reintentar');
    reintentar.type = 'button';
    reintentar.addEventListener('click', () => void cargar(pagina));
    estado.appendChild(reintentar);
}

/**
 * Carga una página (1, 2, 3...) con los filtros elegidos.
 * @param {number} pagina
 * @param {{irArriba?: boolean}} opciones irArriba: al cambiar de página, ir al título.
 */
async function cargar(pagina, { irArriba = false } = {}) {
    const numero = ++pedidoActual;

    tarjetas.replaceChildren();
    if (paginacion) paginacion.hidden = true;
    if (contador) contador.textContent = '';
    seccion.setAttribute('aria-busy', 'true');
    estado.textContent = 'Cargando viajes…';
    if (irArriba) irAlTitulo(titulo);

    // Cambio 12: los filtros del buscador.
    const { cuando: filtro, fecha, tipo, cooperativa, horario } = valoresBusqueda();
    try {
        const { desde, hasta } = rangoProximos(filtro, fechaHoyEcuador(), fecha);
        const { viajes, total } = await proximosViajes({
            desde, hasta, cooperativaId: cooperativa, tipo, horario,
            limite: VIAJES_POR_PAGINA, desplazamiento: desplazamientoPagina(pagina)
        });
        if (numero !== pedidoActual) return; // llegó la respuesta de otro pedido

        // Entre un pedido y otro se pudieron vender los últimos asientos y la
        // página quedar vacía (sin filas tampoco llega el total): se vuelve a la 1.
        if (viajes.length === 0 && pagina > 1) {
            void cargar(1);
            return;
        }

        // Opciones de «Cooperativa»: las vistas en la lista (con una elegida, también ella).
        for (const v of viajes) cooperativasVistas.set(v.cooperativaId, v.cooperativaNombre);
        if (activa()) pintarCooperativas();

        tarjetas.replaceChildren(...crearListaPorFecha(viajes, fechaHoyEcuador()));
        estado.textContent = textoProximos(total, filtro, Boolean(cooperativa), Boolean(tipo), fecha, Boolean(horario));
        if (contador) contador.textContent = total ? textoContador(total) : '';
        pintarPaginacion(paginacion, {
            pagina, total, alCambiar: destino => void cargar(destino, { irArriba: true })
        });
    } catch (error) {
        if (numero !== pedidoActual) return;
        console.error('No se pudieron cargar los viajes disponibles:', error);
        mostrarError(pagina);
    } finally {
        if (numero === pedidoActual) seccion.removeAttribute('aria-busy');
    }
}

/* ---------- Buscador: sus resultados reemplazan a esta sección ---------- */

function mostrarProximos({ enfocar = false } = {}) {
    if (resultados) resultados.hidden = true;
    seccion.hidden = false;
    if (enfocar) irAlTitulo(titulo);
}

formulario?.addEventListener('busqueda:cargando', () => {
    seccion.hidden = true;
});

// Si la búsqueda falla, resultadosBusqueda.js oculta los resultados: se vuelve a la lista.
formulario?.addEventListener('busqueda:error', () => mostrarProximos());

// Cambio 12: «Buscar» sin origen o sin destino (o «Ver todos los viajes»): la lista con los filtros.
formulario?.addEventListener('busqueda:proximos', () => {
    const volvio = seccion.hidden;
    mostrarProximos({ enfocar: volvio });
    void cargar(1);
});

// «Limpiar» (portadaDistribucion.js): la lista inicial de nuevo.
formulario?.addEventListener('busqueda:limpiar', () => {
    mostrarProximos();
    void cargar(1);
});

/* ---------- Inicio ---------- */

pintarCooperativas();
void cargar(1);
