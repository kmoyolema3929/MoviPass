// frontend/js/portadaDistribucion.js
// Distribución de la búsqueda (cambio 12): la de la portada, que usa también
// «Buscar viajes» del cliente (buscador.js). No cambia la búsqueda ni las
// consultas: solo acomoda lo que ya hacen busqueda.js, resultadosBusqueda.js
// y proximosViajes.js.
//  - «Limpiar»: deja el formulario como al entrar y avisa con
//    busqueda:limpiar (las secciones vuelven a «Viajes disponibles»).
//  - «Más filtros · N»: cuántos de Tipo de viaje y Cooperativa están activos.
//  - Título de los resultados: «Resultados: Origen → Destino, fecha».
//  - «Ver todos los viajes»: quita origen y destino y vuelve a la lista.
//  - Teléfono: resumen de lo elegido junto al botón «Filtros» y el panel se
//    cierra al buscar (los viajes salen primero).
//  - Si la búsqueda falla: mensaje amable con «Reintentar».

import { cantidadMasFiltros, fechaCorta, resumenFiltros, textoMasFiltros } from './filtrosBusqueda.js';
import { ponerCuando, ponerHorario, valoresBusqueda } from './busqueda.js';

const $ = id => document.getElementById(id);
const formulario = $('form-busqueda');
const origen = $('origen');
const destino = $('destino');
const fecha = $('fecha');
const asientos = $('asientos');
const tipoViaje = $('tipo-viaje');
const cooperativa = $('filtro-cooperativa');
const botonLimpiar = $('limpiar-busqueda');
const panelFiltros = $('panelFiltros');
const resumen = $('resumen-filtros');
const proximos = $('proximos-viajes');
const verTodos = $('ver-todos-viajes');
const textoMas = $('texto-mas-filtros');
const tituloResultados = $('titulo-resultados');
const estadoResultados = $('estado-resultados');

/** Texto de la opción elegida en un select ('' si no hay). */
const textoElegido = select => (select?.value ? select.selectedOptions?.[0]?.textContent?.trim() ?? '' : '');

function actualizarResumen() {
    const v = valoresBusqueda();
    if (resumen) {
        resumen.textContent = resumenFiltros({
            origen: textoElegido(origen),
            destino: textoElegido(destino),
            cuando: v.cuando,
            fecha: v.fecha,
            horario: v.horario,
            asientos: v.asientos,
            tipo: v.tipo
        });
    }
    if (textoMas) textoMas.textContent = textoMasFiltros(cantidadMasFiltros(v));
}

function cerrarPanelMovil() {
    if (!panelFiltros || !window.bootstrap) return;
    bootstrap.Offcanvas.getInstance(panelFiltros)?.hide();
}

/* ---------- Limpiar ---------- */

function limpiar() {
    for (const select of [origen, destino, tipoViaje, cooperativa]) if (select) select.value = '';
    if (cooperativa) delete cooperativa.dataset.elegida;
    if (fecha) fecha.value = '';
    if (asientos) asientos.value = '1';
    ponerCuando('todos');
    ponerHorario('');
    for (const lado of ['origen', 'destino']) {
        const nota = $(`${lado}-nota`);
        if (nota) nota.hidden = true;
    }
    // busqueda.js quita los mensajes y actualiza los botones al cambiar los campos.
    for (const campo of [origen, destino, asientos]) campo?.dispatchEvent(new Event('change', { bubbles: true }));
    asientos?.dispatchEvent(new Event('input', { bubbles: true }));

    const errores = $('errores-busqueda');
    if (errores) {
        errores.replaceChildren();
        errores.hidden = true;
    }
    // Sin los parámetros de una búsqueda anterior en la dirección.
    if (location.search) history.replaceState(null, '', location.pathname + location.hash);

    formulario.dispatchEvent(new CustomEvent('busqueda:limpiar'));
    actualizarResumen();
    cerrarPanelMovil();
}

/* ---------- Eventos ---------- */

if (formulario) {
    botonLimpiar?.addEventListener('click', limpiar);
    formulario.addEventListener('change', actualizarResumen);
    formulario.addEventListener('input', actualizarResumen);
    formulario.addEventListener('click', (evento) => {
        if (evento.target.closest('[data-cuando], [data-horario]')) actualizarResumen();
    });

    // «Ver todos los viajes»: sin origen ni destino, la lista con los demás filtros.
    verTodos?.addEventListener('click', () => {
        for (const select of [origen, destino]) {
            if (!select) continue;
            select.value = '';
            select.dispatchEvent(new Event('change', { bubbles: true }));
        }
        formulario.requestSubmit();
    });

    formulario.addEventListener('busqueda:validada', (evento) => {
        const { fecha: dia, hasta } = evento.detail;
        if (tituloResultados) {
            // Cambio 12: sin fecha, los próximos viajes desde hoy (o esta semana).
            const cuando = dia ? fechaCorta(dia) : hasta ? 'esta semana' : 'desde hoy';
            tituloResultados.textContent = `Resultados: ${textoElegido(origen)} → ${textoElegido(destino)}, ${cuando}`;
        }
    });

    formulario.addEventListener('busqueda:cargando', () => {
        if (botonLimpiar) botonLimpiar.disabled = true;
        if (verTodos) verTodos.hidden = false;
        cerrarPanelMovil();
    });
    formulario.addEventListener('busqueda:proximos', () => {
        if (verTodos) verTodos.hidden = true;
        cerrarPanelMovil();
    });
    formulario.addEventListener('busqueda:limpiar', () => {
        if (verTodos) verTodos.hidden = true;
    });

    const terminar = () => { if (botonLimpiar) botonLimpiar.disabled = false; };
    formulario.addEventListener('busqueda:resultados', terminar);

    formulario.addEventListener('busqueda:error', () => {
        terminar();
        // busqueda.js escribe su mensaje después de avisar: se completa al terminar.
        setTimeout(() => {
            if (proximos) proximos.hidden = true;
            if (!estadoResultados) return;
            estadoResultados.textContent = 'No pudimos completar la búsqueda. Revisa tu conexión e inténtalo de nuevo.';
            const reintentar = document.createElement('button');
            reintentar.type = 'button';
            reintentar.className = 'btn btn-outline-primary btn-sm ms-2';
            reintentar.textContent = 'Reintentar';
            reintentar.addEventListener('click', () => formulario.requestSubmit());
            estadoResultados.appendChild(reintentar);
        });
    });

    // Las ciudades y las cooperativas llegan después de cargar la página.
    for (const select of [origen, destino, cooperativa]) {
        if (select) new MutationObserver(actualizarResumen).observe(select, { childList: true });
    }
    actualizarResumen();
}
