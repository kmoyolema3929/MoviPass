// frontend/js/reglasSuspension.js
// Suspender y activar cuentas y cooperativas (cambio 12). Sin DOM ni
// Supabase: se prueba con node --test (tests/reglasSuspension.test.cjs).
// La base repite estas reglas en cambiar_estado_cuenta() y en el disparador
// registrar_suspension_cooperativa() (20261205090000_suspender_cuentas.sql).

export const MOTIVO_MIN = 5;
export const MOTIVO_MAX = 300;

/** Motivo sin espacios de más (igual que _limpiar_motivo en la base). */
export function limpiarMotivo(texto) {
    return String(texto ?? '').replace(/\s+/g, ' ').trim();
}

/** Mensaje de error del motivo, o null si es válido. */
export function errorMotivo(texto) {
    const motivo = limpiarMotivo(texto);
    if (!motivo) return 'Escribe el motivo de la suspensión.';
    if (motivo.length < MOTIVO_MIN || motivo.length > MOTIVO_MAX) {
        return `El motivo debe tener de ${MOTIVO_MIN} a ${MOTIVO_MAX} caracteres (tiene ${motivo.length}).`;
    }
    return null;
}

const ids = lista => new Set((lista ?? []).map(c => (typeof c === 'object' ? c?.id : c)).filter(Boolean));

/**
 * Qué botón ve quien mira para esta cuenta: 'suspender', 'activar' o null.
 *  - Superadministrador: cualquier cuenta menos la suya y la de otro superadministrador.
 *  - Gerente: oficinistas y usuarios bus que comparten alguna cooperativa con él.
 *  - Los demás roles: ninguno.
 * @param {{id: string, rol: string, cooperativas?: Array<string|{id: string}>}} quienMira
 * @param {{id: string, rol: string, estado: string, cooperativas?: Array<string|{id: string}>}} cuenta
 */
export function accionEstadoCuenta(quienMira, cuenta) {
    if (!quienMira?.id || !cuenta?.id) return null;
    if (cuenta.id === quienMira.id || cuenta.rol === 'administrador') return null;

    if (quienMira.rol === 'cooperativa') {
        if (!['oficinista', 'bus'].includes(cuenta.rol)) return null;
        const mias = ids(quienMira.cooperativas);
        if (![...ids(cuenta.cooperativas)].some(id => mias.has(id))) return null;
    } else if (quienMira.rol !== 'administrador') {
        return null;
    }

    return cuenta.estado === 'suspendido' ? 'activar' : 'suspender';
}

/** Botón de una cooperativa: 'suspender' o 'activar'. */
export function accionEstadoCooperativa(cooperativa) {
    return cooperativa?.estado === 'suspendida' ? 'activar' : 'suspender';
}

/**
 * Cooperativas (nombres) que quedarían sin gerente activo si se suspende
 * esta cuenta: la cuenta es un gerente activo y es el único activo en ellas.
 * @param {{id: string, rol: string, estado: string, cooperativas: Array<{id: string, nombre: string}>}} cuenta
 * @param {Array} usuarios Todos los usuarios (como los da unirUsuarios).
 */
export function cooperativasSinGerenteAlSuspender(cuenta, usuarios) {
    if (cuenta?.rol !== 'cooperativa' || cuenta.estado !== 'activo') return [];
    return (cuenta.cooperativas ?? [])
        .filter(c => !(usuarios ?? []).some(u =>
            u.id !== cuenta.id && u.rol === 'cooperativa' && u.estado === 'activo'
            && (u.cooperativas ?? []).some(x => x.id === c.id)))
        .map(c => c.nombre);
}

/**
 * Cambio 12: una cooperativa nunca queda sin gerente activo (la base lo
 * impide). Mensaje para no dejar suspender al único gerente activo, o null.
 */
export function mensajeSinGerente(nombres) {
    if (!nombres?.length) return null;
    return nombres.length === 1
        ? `No se puede suspender: la cooperativa ${nombres[0]} quedaría sin gerente activo. Primero crea o activa otro gerente.`
        : `No se puede suspender: las cooperativas ${nombres.join(', ')} quedarían sin gerente activo. Primero crea o activa otro gerente.`;
}

/** Aviso con los viajes que tienen boletos vendidos desde hoy. */
export function avisoViajesVendidos(cantidad) {
    const n = Number(cantidad) || 0;
    if (n <= 0) return 'No tiene viajes con boletos vendidos desde hoy.';
    return n === 1
        ? 'Tiene 1 viaje con boletos vendidos desde hoy. Esos pasajeros conservan su boleto, pero ya no se venderán más.'
        : `Tiene ${n} viajes con boletos vendidos desde hoy. Esos pasajeros conservan su boleto, pero ya no se venderán más.`;
}

/** Texto para el aviso al pasar el mouse sobre «Suspendido». */
export function textoMotivo(motivo, fecha) {
    const limpio = limpiarMotivo(motivo);
    const cuando = fecha ? new Date(fecha) : null;
    const dia = cuando && !Number.isNaN(cuando.getTime())
        ? cuando.toLocaleDateString('es-EC', { timeZone: 'America/Guayaquil', day: '2-digit', month: '2-digit', year: 'numeric' })
        : '';
    if (!limpio) return dia ? `Suspendido el ${dia} (sin motivo registrado).` : 'Sin motivo registrado.';
    return dia ? `Motivo: ${limpio} (desde el ${dia}).` : `Motivo: ${limpio}`;
}
