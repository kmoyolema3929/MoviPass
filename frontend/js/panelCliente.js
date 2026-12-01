// frontend/js/panelCliente.js
// Panel del cliente (cambio 12, revisión final, parte 1). Sin DOM ni
// Supabase: se prueba con node --test (tests/panelCliente.test.cjs).
// inicioCliente.js lo dibuja con el mismo estilo que el panel del gerente.
// Todo sale de mis_compras() (solo las compras propias, con el viaje, la
// cooperativa y los boletos).

import { formatearHora, dinero } from './validaciones.js';
import { fechaLarga } from './panelGerente.js';

/** Texto y color de cada estado de compra (los mismos de «Mis compras»). */
export const ESTADOS_COMPRA = {
    pendiente_comprobante: { texto: 'Esperando comprobante', clase: 'text-bg-warning' },
    pendiente_validacion: { texto: 'En validación', clase: 'text-bg-info' },
    aprobada: { texto: 'Aprobada', clase: 'text-bg-success' },
    rechazada: { texto: 'Rechazada', clase: 'text-bg-danger' },
    vencida: { texto: 'Vencida', clase: 'text-bg-secondary' }
};

/** Máximo de compras en cada lista del panel; las demás, en «Mis compras». */
export const MAX_POR_LISTA = 3;

/** Una compra «por pagar» se marca urgente cuando le quedan menos de 30 min. */
export const MINUTOS_URGENTE = 30;

/** «Quito → Ambato» o «Viaje». */
export function rutaDeCompra(compra) {
    const f = compra?.viaje?.frecuencia;
    return f?.origen && f?.destino ? `${f.origen} → ${f.destino}` : 'Viaje';
}

/** «2026-12-01 07:30» para ordenar y comparar (hora Ecuador del viaje). */
export function claveViaje(compra) {
    const fecha = String(compra?.viaje?.fecha ?? '');
    const hora = formatearHora(compra?.viaje?.frecuencia?.hora ?? '');
    return `${fecha} ${hora}`.trim();
}

/** «Hoy», «Mañana» o «lunes, 1 de diciembre». */
export function diaDelViaje(fecha, hoy) {
    if (!fecha) return '';
    if (fecha === hoy) return 'Hoy';
    const [a, m, d] = String(hoy ?? '').split('-').map(Number);
    if (a && m && d) {
        const manana = new Date(Date.UTC(a, m - 1, d + 1)).toISOString().slice(0, 10);
        if (fecha === manana) return 'Mañana';
    }
    return fechaLarga(fecha);
}

/** «Hoy · 07:30» (fecha del viaje y hora de salida). */
export function cuandoDeCompra(compra, hoy) {
    const dia = diaDelViaje(compra?.viaje?.fecha, hoy);
    const hora = compra?.viaje?.frecuencia?.hora ? formatearHora(compra.viaje.frecuencia.hora) : '';
    return [dia, hora].filter(Boolean).join(' · ');
}

/** Asientos de la compra, en orden: «4, 5» (sin los boletos anulados). */
export function asientosDeCompra(compra) {
    return (compra?.boletos ?? [])
        .filter(b => b?.estado !== 'anulado')
        .map(b => Number(b.numero_asiento))
        .filter(n => Number.isFinite(n))
        .sort((a, b) => a - b)
        .join(', ');
}

/**
 * Tiempo que le queda a una reserva para subir el comprobante.
 * @param {string|null} venceEn  marca de tiempo (vence_en de la compra)
 * @param {number} ahora         Date.now()
 * @returns {{ms: number, texto: string, urgente: boolean, vencida: boolean}|null}
 */
export function cuentaRegresiva(venceEn, ahora = Date.now()) {
    const fin = Date.parse(venceEn ?? '');
    if (!Number.isFinite(fin)) return null;
    const ms = Math.max(0, fin - ahora);
    const total = Math.floor(ms / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const dos = n => String(n).padStart(2, '0');
    return {
        ms,
        texto: `${h}:${dos(m)}:${dos(s)}`,
        urgente: ms > 0 && ms < MINUTOS_URGENTE * 60 * 1000,
        vencida: ms === 0
    };
}

/** «Te quedan 2:05:09 para subir tu comprobante» (o que ya venció). */
export function textoCuentaRegresiva(cuenta) {
    if (!cuenta) return '';
    return cuenta.vencida
        ? 'La reserva venció: los asientos se liberaron.'
        : `Te quedan ${cuenta.texto} para subir tu comprobante`;
}

/**
 * El próximo viaje del cliente: la compra aprobada con la salida más cercana
 * que todavía no pasó (hoy cuenta si la hora no pasó).
 * @param {object[]} compras  mis_compras()
 * @param {{hoy: string, hora: string}} ahora  fecha y hora de Ecuador
 */
export function proximoViaje(compras, { hoy, hora }) {
    const desde = `${hoy} ${hora ?? '00:00'}`;
    return (compras ?? [])
        .filter(c => c?.estado === 'aprobada' && c.viaje?.fecha && claveViaje(c) >= desde)
        .filter(c => asientosDeCompra(c) !== '')
        .sort((a, b) => claveViaje(a).localeCompare(claveViaje(b)))[0] ?? null;
}

/**
 * Las compras que piden algo al cliente o que debe conocer, para el panel.
 *  - porPagar: esperan el comprobante (la que vence primero, arriba). Las
 *    que ya vencieron por tiempo no salen: mis_compras() las pasa a
 *    «vencida» la próxima vez que se lee.
 *  - porAprobar: el oficinista revisa el comprobante (la más antigua arriba).
 *  - rechazadas: con su motivo, solo las de viajes que aún no salen.
 */
export function comprasDelPanel(compras, { hoy, ahora = Date.now() }) {
    const lista = compras ?? [];
    const porPagar = lista
        .filter(c => c?.estado === 'pendiente_comprobante')
        .filter(c => !cuentaRegresiva(c.vence_en, ahora)?.vencida)
        .sort((a, b) => String(a.vence_en ?? '').localeCompare(String(b.vence_en ?? '')));
    const porAprobar = lista
        .filter(c => c?.estado === 'pendiente_validacion')
        .sort((a, b) => String(a.creado_en ?? '').localeCompare(String(b.creado_en ?? '')));
    const rechazadas = lista
        .filter(c => c?.estado === 'rechazada' && String(c.viaje?.fecha ?? '') >= hoy);
    return { porPagar, porAprobar, rechazadas };
}

/**
 * Las cifras del panel, en orden (como «Hoy» del gerente). Un 0 se muestra.
 * href es relativa a pages/cliente/.
 */
export function cifrasCliente(compras, { hoy, hora, ahora = Date.now() }) {
    const { porPagar, porAprobar, rechazadas } = comprasDelPanel(compras, { hoy, ahora });
    const desde = `${hoy} ${hora ?? '00:00'}`;
    const proximos = (compras ?? [])
        .filter(c => c?.estado === 'aprobada' && claveViaje(c) >= desde).length;
    return [
        { id: 'proximos', etiqueta: 'Próximos viajes', valor: String(proximos), icono: 'ticket-perforated', href: '../compra/historial.html' },
        { id: 'por-pagar', etiqueta: 'Esperan tu comprobante', valor: String(porPagar.length), icono: 'hourglass-split', href: '#tituloPorPagar', alerta: porPagar.length > 0 },
        { id: 'por-aprobar', etiqueta: 'Pagos por aprobar', valor: String(porAprobar.length), icono: 'patch-check', href: '#tituloPorAprobar' },
        { id: 'rechazadas', etiqueta: 'Pagos rechazados', valor: String(rechazadas.length), icono: 'x-octagon', href: '#tituloRechazadas' }
    ];
}

/** Datos de una fila del panel (una línea): ruta, cuándo, asientos y total. */
export function filaCompra(compra, hoy) {
    const asientos = asientosDeCompra(compra);
    return {
        id: compra?.id ?? '',
        ruta: rutaDeCompra(compra),
        cuando: cuandoDeCompra(compra, hoy),
        detalle: [asientos ? `Asiento${asientos.includes(',') ? 's' : ''} ${asientos}` : '', dinero(compra?.total ?? 0)]
            .filter(Boolean).join(' · '),
        cooperativa: compra?.viaje?.bus?.cooperativa ?? null,
        motivo: String(compra?.motivo_rechazo ?? '').trim()
    };
}

/** Enlaces de cada compra (relativos a pages/cliente/). */
export function enlaceSubirComprobante(id) {
    return `../compra/pago.html?compra_id=${encodeURIComponent(id)}`;
}
export function enlaceBoleto(id) {
    return `../compra/boleto.html?compra_id=${encodeURIComponent(id)}`;
}
