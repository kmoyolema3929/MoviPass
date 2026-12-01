// frontend/js/panelOficinista.js
// Panel del oficinista (cambio 12, revisión final, parte 3). Sin DOM ni
// Supabase: se prueba con node --test (tests/panelOficinista.test.cjs).
// inicioOficinista.js lo dibuja con el estilo del panel del gerente.
// Las cifras llegan de resumen_panel_oficinista(); la lista de viajes de
// hoy, de despacho_del_dia() (la misma lógica que el gerente: viajesDeHoy).

import { dinero } from './reglasReporte.js';
import { formatoEntero } from './panelGerente.js';

const plural = (n, uno, varios) => `${formatoEntero(n)} ${Number(n) === 1 ? uno : varios}`;

/**
 * Textos de las 5 cifras de hoy. Un 0 se muestra como 0.
 * @param {{viajes?: number, ventanilla_boletos?: number, ventanilla_total?: number,
 *          mis_boletos?: number, mis_total?: number, comprobantes_por_aprobar?: number,
 *          en_ruta_boletos?: number, en_ruta_total?: number,
 *          app_boletos?: number, app_total?: number}} hoy
 */
export function cifrasOficinista(hoy = {}) {
    const h = hoy ?? {};
    const porAprobar = Math.max(0, Math.trunc(Number(h.comprobantes_por_aprobar) || 0));
    return {
        ventanilla: {
            valor: dinero(h.ventanilla_total ?? 0),
            detalle: `${plural(h.ventanilla_boletos, 'boleto', 'boletos')} · ${formatoEntero(h.mis_boletos)} ${Number(h.mis_boletos) === 1 ? 'tuyo' : 'tuyos'}`
        },
        comprobantes: {
            valor: formatoEntero(porAprobar),
            detalle: porAprobar === 0 ? 'Todo al día' : 'Esperan tu revisión',
            alerta: porAprobar > 0
        },
        viajes: {
            valor: formatoEntero(h.viajes),
            detalle: 'Ver despacho'
        },
        enRuta: {
            valor: dinero(h.en_ruta_total ?? 0),
            detalle: plural(h.en_ruta_boletos, 'boleto cobrado', 'boletos cobrados')
        },
        // Cambio 12 (corrección 4): boletos de la aplicación aprobados hoy.
        aplicacion: {
            valor: dinero(h.app_total ?? 0),
            detalle: plural(h.app_boletos, 'boleto aprobado', 'boletos aprobados')
        }
    };
}

/* ---------- Historial de ventas (cambio 12, corrección 4) ---------- */

/** Canales de venta (compras.origen), en el orden de los filtros. */
export const CANALES = {
    OFICINA: { texto: 'Ventanilla', clase: 'text-bg-primary', icono: 'shop' },
    APP: { texto: 'Aplicación', clase: 'text-bg-info', icono: 'phone' },
    EN_RUTA: { texto: 'En ruta', clase: 'text-bg-warning', icono: 'bus-front' }
};

/** Nombre del canal: «Ventanilla», «Aplicación», «En ruta». */
export function textoCanal(origen) {
    return CANALES[origen]?.texto ?? 'Aplicación';
}

/**
 * Quién la aprobó, vendió o cobró: «Aprobó: Ana Pérez». '' si todavía nadie
 * (pendiente o vencida).
 * @param {{accion?: string, nombre?: string}|null} responsable historial_ventas().ventas[].responsable
 */
export function textoResponsable(responsable) {
    if (!responsable?.accion) return '';
    return `${responsable.accion}: ${String(responsable.nombre ?? '').trim() || 'sin registro'}`;
}

/**
 * Lo aprobado por canal (historial_ventas().por_canal), siempre en el mismo
 * orden y con los canales sin ventas en $0.00.
 * @returns {{origen: string, texto: string, ventas: number, total: string}[]}
 */
export function resumenPorCanal(porCanal = {}) {
    return Object.keys(CANALES).map(origen => ({
        origen,
        texto: CANALES[origen].texto,
        ventas: Math.max(0, Math.trunc(Number(porCanal?.[origen]?.ventas) || 0)),
        total: dinero(porCanal?.[origen]?.total ?? 0)
    }));
}

/** Texto de la insignia de «Validar pagos» ('' si no hay). */
export function textoInsigniaPendientes(cantidad) {
    const n = Math.max(0, Math.trunc(Number(cantidad) || 0));
    return n > 99 ? '99+' : n > 0 ? String(n) : '';
}
