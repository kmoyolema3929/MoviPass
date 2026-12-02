// frontend/js/panelUsuarioBus.js
// Panel del usuario bus (cambio 12, revisión final, parte 4). Sin DOM ni
// Supabase: se prueba con node --test (tests/panelUsuarioBus.test.cjs).
// Cada función ve lo suyo (cooperativas_usuarios.funcion_bus):
//  - chofer y controlador: su viaje de hoy (el actual o el próximo arriba,
//    con un botón grande según el estado), validan y venden en ruta.
//  - dueño: sus buses y lo recaudado (recaudacion_dueno); no vende.
// Los datos llegan de mi_panel_bus(), mis_viajes_de_hoy() y recaudacion_dueno().

import { formatearHora, sumarDias } from './validaciones.js';
import { dinero } from './reglasReporte.js';

export const FUNCIONES_BUS = { chofer: 'Chofer', controlador: 'Controlador', dueno: 'Dueño' };

/** Nombre de la función («Usuario bus» si no tiene). */
export function nombreFuncion(funcion) {
    return FUNCIONES_BUS[funcion] ?? 'Usuario bus';
}

export const esDueno = (funcion) => funcion === 'dueno';

/** Mensajes claros en lugar de errores. */
export const MENSAJES_BUS = {
    suspendida: 'Tu cooperativa está suspendida: no se venden boletos. Puedes validar a los pasajeros que ya compraron.',
    suspendidaDueno: 'Tu cooperativa está suspendida: sus viajes no se venden. Lo recaudado antes sigue aquí.',
    sinCooperativa: 'Tu cuenta no está asignada a una cooperativa. Pide al gerente que te agregue en «Mi personal».',
    sinViajes: 'Hoy no tienes viajes habilitados. Cuando la oficina te habilite uno en «Despacho», aparecerá aquí.',
    sinBuses: 'Aún no tienes buses a tu nombre. Pide al gerente que te elija como dueño del bus en «Buses».',
    duenoNoVende: 'El dueño no conduce ni vende en ruta. En tu panel ves tus buses y lo recaudado.'
};

/**
 * Qué muestra el panel según mi_panel_bus().
 * @returns {{modo: 'dueno'|'operador'|'sin_cooperativa', suspendida: boolean, aviso: string}}
 */
export function modoPanelBus(panel) {
    if (!panel?.cooperativa) return { modo: 'sin_cooperativa', suspendida: false, aviso: MENSAJES_BUS.sinCooperativa };
    const suspendida = panel.cooperativa.estado === 'suspendida';
    if (esDueno(panel.funcion)) {
        return { modo: 'dueno', suspendida, aviso: suspendida ? MENSAJES_BUS.suspendidaDueno : '' };
    }
    return { modo: 'operador', suspendida, aviso: suspendida ? MENSAJES_BUS.suspendida : '' };
}

/**
 * El viaje que va arriba: el que está en curso; si no, el próximo por
 * iniciar (no cancelado); si no, el último finalizado. null si no hay.
 * @param {object[]} viajes mis_viajes_de_hoy().viajes (ya en orden de hora)
 */
export function viajePrincipal(viajes) {
    const lista = viajes ?? [];
    return lista.find(v => v.estado_operativo === 'en_curso')
        ?? lista.find(v => v.estado_operativo === 'pendiente_inicio' && v.estado_hoja !== 'Cancelado')
        ?? lista.find(v => v.estado_operativo === 'pendiente_inicio')
        ?? [...lista].reverse().find(v => v.estado_operativo === 'finalizado')
        ?? null;
}

/**
 * Botón grande del viaje principal según su estado.
 *  - pendiente de inicio: «Iniciar viaje».
 *  - en curso: «Validar boletos» (y, aparte, «Finalizar viaje»).
 *  - finalizado: «Ver reporte».
 * @returns {{principal: {texto, tipo, href?}|null, finalizar: boolean}}
 */
export function botonDelViaje(viaje) {
    const id = encodeURIComponent(viaje?.id ?? '');
    switch (viaje?.estado_operativo) {
        case 'pendiente_inicio':
            return viaje.estado_hoja === 'Cancelado'
                ? { principal: null, finalizar: false }
                : { principal: { texto: 'Iniciar viaje', tipo: 'iniciar', icono: 'play-circle' }, finalizar: false };
        case 'en_curso':
            return { principal: { texto: 'Validar boletos', tipo: 'enlace', icono: 'qr-code-scan', href: `viaje.html?viaje=${id}#validar` }, finalizar: true };
        case 'finalizado':
            return { principal: { texto: 'Ver reporte', tipo: 'enlace', icono: 'receipt', href: `recaudacion.html?viaje=${id}` }, finalizar: false };
        default:
            return { principal: null, finalizar: false };
    }
}

/**
 * Accesos grandes con el motivo cuando están bloqueados. Vender también se
 * bloquea si la cooperativa está suspendida (validar no: los que ya
 * compraron siguen subiendo).
 * @param {{validar: string|null, vender: string|null, reporte: string|null, aviso: string}} accesos accesosRapidosBus()
 */
export function accesosConMotivo(accesos, { suspendida = false } = {}) {
    const a = accesos ?? {};
    // Cambio 12: el motivo va debajo de cada botón, corto.
    return {
        validar: { href: a.validar ?? null, motivo: a.validar ? '' : MOTIVO_SIN_VIAJE },
        vender: suspendida
            ? { href: null, motivo: 'No disponible: tu cooperativa está suspendida.' }
            : { href: a.vender ?? null, motivo: a.vender ? '' : MOTIVO_SIN_VIAJE },
        reporte: { href: a.reporte ?? null, motivo: a.reporte ? '' : MOTIVO_SIN_VIAJE }
    };
}

/** Motivo de los accesos bloqueados sin viaje en curso (ni terminado, para el reporte). */
export const MOTIVO_SIN_VIAJE = 'Disponible cuando inicies un viaje';

/** «07:30 · Quito → Ibarra». */
export function tituloViaje(viaje) {
    return `${formatearHora(viaje?.hora ?? '')} · ${viaje?.origen ?? ''} → ${viaje?.destino ?? ''}`;
}

/* ---------- Dueño ---------- */

/** Rangos de la recaudación del dueño (fechas de Ecuador, AAAA-MM-DD). */
export function rangoDueno(clave, hoy) {
    switch (clave) {
        case 'semana': return { desde: sumarDias(hoy, -6), hasta: hoy, texto: 'Últimos 7 días' };
        case 'mes': return { desde: `${hoy.slice(0, 7)}-01`, hasta: hoy, texto: 'Este mes' };
        default: return { desde: hoy, hasta: hoy, texto: 'Hoy' };
    }
}

/** Totales de todos los buses del dueño. */
export function totalesDueno(buses) {
    return (buses ?? []).reduce((t, b) => ({
        buses: t.buses + 1,
        viajes: t.viajes + (Number(b.viajes) || 0),
        boletos: t.boletos + (Number(b.boletos) || 0),
        total: Math.round((t.total + (Number(b.total) || 0)) * 100) / 100
    }), { buses: 0, viajes: 0, boletos: 0, total: 0 });
}

/** Detalle de lo recaudado por canal: «App $9.25 · Ventanilla $9.25 · En ruta $2.50». */
export function detalleCanales(bus) {
    return [['App', bus?.app], ['Ventanilla', bus?.ventanilla], ['En ruta', bus?.en_ruta]]
        .map(([nombre, valor]) => `${nombre} ${dinero(valor ?? 0)}`).join(' · ');
}
