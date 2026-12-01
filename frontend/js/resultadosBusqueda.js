// frontend/js/resultadosBusqueda.js
// Resultados del buscador (cambio 1, parte B): una tarjeta por viaje
// (tarjetaViaje.js: logo y colores de la cooperativa, ruta, hora, precio,
// asientos libres y «Ver más»). Cambio 12 (filtro simple): «Cooperativa» y
// «Tipo de viaje» de «Más filtros» se aplican sobre los resultados (las
// mismas listas que usa proximosViajes.js cuando no hay ruta) y «Esta semana»
// deja solo hasta el domingo. Todo con createElement y textContent (sin innerHTML).
// Cambio 12: paginación numerada (paginacion.js), 10 por página. buscar_viajes()
// trae todos los viajes de esa ruta y fecha (suelen ser pocos): se paginan en
// la pantalla. Una búsqueda nueva o un filtro nuevo vuelven a la página 1.
// Cambio 12: cada frecuencia destacada que cumple los filtros sale una vez
// como destacada (su próximo viaje, con «⭐ Destacado»), hasta 3 al inicio de
// cada página, intercalados por cooperativa y rotando cada día
// (ordenarConDestacados). Los demás viajes, sin etiqueta. Cada viaje una vez.

import { crearListaPorFecha } from './tarjetaViaje.js';
import { fechaEcuador, filtrarViajes, opcionesFiltro, ordenarConDestacados, textoContador, textoEstado } from './filtrosBusqueda.js';
import { VIAJES_POR_PAGINA, elementosPagina, irAlTitulo, pintarPaginacion } from './paginacion.js';

const formulario = document.getElementById('form-busqueda');
const seccion = document.getElementById('resultados-busqueda');
const titulo = document.getElementById('titulo-resultados');
const estado = document.getElementById('estado-resultados');
const tarjetas = document.getElementById('tarjetas-viajes');
const paginacion = document.getElementById('paginacion-resultados');
// Cambio 12: la «Cooperativa» de «Más filtros» (la misma de «Viajes disponibles»).
const filtroCooperativa = document.getElementById('filtro-cooperativa');
// Cambio 12: «Tipo de viaje» (del formulario: vale para estos resultados y para «Viajes disponibles»).
const filtroTipo = document.getElementById('tipo-viaje');
// Contador de la cabecera (cambio 12; portada y cliente/buscar.html).
const contador = document.getElementById('contador-resultados');
let viajesEncontrados = [];
let pagina = 1;
// ¿La búsqueda tenía fecha? Sin fecha (cambio 12) son los próximos viajes desde hoy.
let conFecha = true;
// Cambio 12: «Esta semana» (hasta el domingo); '' = sin límite.
let hasta = '';
// Cooperativa elegida antes de llegar los resultados (se conserva si está en ellos).
let cooperativaDeseada = '';

function ponerContador(texto) {
    if (contador) contador.textContent = texto;
}

function ocultarPaginacion() {
    if (!paginacion) return;
    paginacion.replaceChildren();
    paginacion.hidden = true;
}

function crearOpcion(texto, valor) {
    const opcion = document.createElement('option');
    opcion.textContent = texto;
    opcion.value = valor;
    return opcion;
}

/* ---------- Filtros ---------- */

function llenarSelector(selector, opciones, titulo, valor = '') {
    if (!selector) return;
    selector.replaceChildren(crearOpcion(titulo, ''), ...opciones.map(([v, nombre]) => crearOpcion(nombre, v)));
    selector.value = opciones.some(([v]) => v === valor) ? valor : '';
    if (selector.value && selector.dataset) delete selector.dataset.elegida;
}

function reiniciarFiltros() {
    viajesEncontrados = [];
    pagina = 1;
}

/** Dibuja la página actual de los viajes que cumplen los filtros. */
function mostrarFiltrados() {
    // Primero se filtra y después se arman las páginas con sus destacados:
    // un destacado que no cumple los filtros no sale.
    const visibles = ordenarConDestacados(filtrarViajes(viajesEncontrados, {
        cooperativa: filtroCooperativa?.value ?? '',
        tipo: filtroTipo?.value ?? '',
        hasta
    }), { hoy: fechaEcuador(), porPagina: VIAJES_POR_PAGINA });
    tarjetas.replaceChildren(...crearListaPorFecha(elementosPagina(visibles, pagina)));
    estado.textContent = textoEstado(viajesEncontrados.length, visibles.length, { conFecha, semana: Boolean(hasta) });
    ponerContador(viajesEncontrados.length ? textoContador(visibles.length) : '');
    pintarPaginacion(paginacion, {
        pagina,
        total: visibles.length,
        alCambiar: (destino) => {
            pagina = destino;
            mostrarFiltrados();
            // El título del panel (en la portada es un <span> dentro del <h2>).
            irAlTitulo(titulo?.closest?.('h2') ?? titulo);
        }
    });
}

// Cambiar un filtro vuelve a la página 1 (solo con los resultados a la vista).
const alFiltrar = () => {
    if (seccion.hidden) return;
    pagina = 1;
    mostrarFiltrados();
};
filtroCooperativa?.addEventListener('change', alFiltrar);
filtroTipo?.addEventListener('change', alFiltrar);

/* ---------- Eventos del formulario ---------- */

formulario.addEventListener('busqueda:validada', (evento) => {
    conFecha = Boolean(evento.detail?.fecha);
    hasta = evento.detail?.hasta ?? '';
});

formulario.addEventListener('busqueda:cargando', () => {
    cooperativaDeseada = filtroCooperativa?.value || filtroCooperativa?.dataset?.elegida || '';
    reiniciarFiltros();
    seccion.hidden = false;
    seccion.setAttribute('aria-busy', 'true');
    tarjetas.replaceChildren();
    ocultarPaginacion();
    estado.textContent = 'Buscando viajes…';
    ponerContador('');
});

formulario.addEventListener('busqueda:resultados', (evento) => {
    reiniciarFiltros();
    viajesEncontrados = evento.detail;
    llenarSelector(filtroCooperativa, opcionesFiltro(viajesEncontrados, 'cooperativa'), 'Todas las cooperativas', cooperativaDeseada);
    seccion.hidden = false;
    seccion.removeAttribute('aria-busy');
    mostrarFiltrados();
});

function ocultarResultados() {
    reiniciarFiltros();
    tarjetas.replaceChildren();
    ocultarPaginacion();
    estado.textContent = '';
    ponerContador('');
    seccion.removeAttribute('aria-busy');
    seccion.hidden = true;
}

formulario.addEventListener('busqueda:error', ocultarResultados);

// «Limpiar» de la portada (cambio 12): se vuelve a la lista inicial.
formulario.addEventListener('busqueda:limpiar', ocultarResultados);
