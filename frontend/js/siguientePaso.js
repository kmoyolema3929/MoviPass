// frontend/js/siguientePaso.js
// Flujo entre los pasos de la configuración (cambio 12), solo la primera
// vez. En las páginas de los 7 pasos (grupos de bus, plantillas, personal,
// buses, frecuencias, cuenta para transferencias en «Mi cooperativa» y hoja de
// ruta), cuando un paso pasa de «pendiente» a «hecho»
// al guardar, se muestra UNA vez un aviso que se puede cerrar (no bloquea):
// «¡Listo! Siguiente: {paso} →» y «Volver al inicio».
//
// Uso en cada página:
//   prepararSiguientePaso(rol)   después de exigirRoles (solo el gerente)
//   revisarSiguientePaso()       después de guardar bien
//
// Las reglas son las del panel (panelGerente.js) y los datos, los de
// resumen_panel_gerente(). Lo ya avisado se recuerda en este navegador
// (localStorage, por cooperativa). Si algo falla, no se muestra nada: el
// aviso es una ayuda y nunca debe estorbar el guardado.

import { supabase } from './supabaseClient.js';
import { obtenerMiCooperativa } from './cuentasPersonal.js';
import {
    avisoSiguientePaso, debeAvisarPaso, idsAvisados, mostrarConfiguracion, pasoRecienCompletado, pasosConfiguracion
} from './panelGerente.js';

// Los href de los pasos son relativos a pages/cooperativa/ (como en el panel).
const BASE = new URL('../pages/cooperativa/', import.meta.url);

let preparacion = null;   // promesa de { cooperativaId, pasos } o null (no aplica)

const claveAvisados = cooperativaId => `mp-siguiente-paso:${cooperativaId}`;

function leerAvisados(cooperativaId) {
    try {
        const valor = JSON.parse(window.localStorage.getItem(claveAvisados(cooperativaId)) ?? '[]');
        return Array.isArray(valor) ? valor : [];
    } catch {
        return [];
    }
}

function guardarAvisados(cooperativaId, ids) {
    try {
        const todos = [...new Set([...leerAvisados(cooperativaId), ...ids])];
        window.localStorage.setItem(claveAvisados(cooperativaId), JSON.stringify(todos));
    } catch {
        // Sin almacenamiento (modo privado estricto): el aviso puede volver a salir.
    }
}

async function leerPasos(cooperativaId) {
    const { data, error } = await supabase.rpc('resumen_panel_gerente', { p_cooperativa_id: cooperativaId });
    if (error) throw error;
    return pasosConfiguracion(data?.pasos);
}

/**
 * Lee cómo están los pasos al abrir la página. Solo para el gerente y solo
 * mientras la configuración no esté completa.
 * @param {string|null} rol el que devolvió exigirRoles()
 */
export function prepararSiguientePaso(rol) {
    preparacion = (async () => {
        if (rol !== 'cooperativa') return null;
        try {
            const cooperativaId = await obtenerMiCooperativa();
            if (!cooperativaId) return null;
            const pasos = await leerPasos(cooperativaId);
            // Ya estaba completa: no se muestra nunca más.
            if (!mostrarConfiguracion(pasos)) return null;
            return { cooperativaId, pasos };
        } catch (error) {
            console.warn('No se pudo revisar la configuración de la cooperativa:', error);
            return null;
        }
    })();
    return preparacion;
}

/** Después de guardar: si un paso acaba de quedar hecho, muestra el aviso (una vez). */
export async function revisarSiguientePaso() {
    const estado = await preparacion;
    if (!estado) return;

    try {
        const despues = await leerPasos(estado.cooperativaId);
        const resultado = pasoRecienCompletado(estado.pasos, despues);
        estado.pasos = despues;
        if (!mostrarConfiguracion(despues)) preparacion = Promise.resolve(null);

        if (!debeAvisarPaso(resultado, leerAvisados(estado.cooperativaId))) return;
        guardarAvisados(estado.cooperativaId, idsAvisados(resultado));
        pintarAviso(avisoSiguientePaso(resultado));
    } catch (error) {
        console.warn('No se pudo revisar el siguiente paso:', error);
    }
}

function el(etiqueta, clases, texto) {
    const nodo = document.createElement(etiqueta);
    if (clases) nodo.className = clases;
    if (texto !== undefined) nodo.textContent = texto;
    return nodo;
}

/** El aviso arriba de la página: se cierra con la X, no bloquea nada. */
function pintarAviso(aviso) {
    document.getElementById('avisoSiguientePaso')?.remove();

    const caja = el('div', 'alert alert-success mp-siguiente-paso shadow-sm');
    caja.id = 'avisoSiguientePaso';
    caja.setAttribute('role', 'status');

    const icono = el('i', 'bi bi-check-circle-fill');
    icono.setAttribute('aria-hidden', 'true');

    const texto = el('div', 'mp-siguiente-paso__texto');
    texto.appendChild(el('strong', '', aviso.texto));
    if (aviso.siguiente) {
        const ir = el('a', 'alert-link', aviso.siguiente.texto);
        ir.href = new URL(aviso.siguiente.href, BASE).href;
        texto.append(' ', ir);
    }
    const inicio = el('a', 'mp-siguiente-paso__inicio', aviso.inicio.texto);
    inicio.href = new URL(aviso.inicio.href, BASE).href;

    const cerrar = el('button', 'btn-close');
    cerrar.type = 'button';
    cerrar.setAttribute('aria-label', 'Cerrar el aviso');
    cerrar.addEventListener('click', () => caja.remove());

    caja.append(icono, texto, inicio, cerrar);
    const destino = document.querySelector('main') ?? document.body;
    destino.prepend(caja);
    caja.scrollIntoView?.({ block: 'nearest' });
}
