// frontend/js/destacadas.js
// Frecuencias destacadas: la publicidad de MoviPass (cambio 5). Sin DOM ni
// Supabase: se prueba con node --test (tests/destacadas.test.cjs).
// Las mismas reglas están en la base (trigger frecuencias_destacada,
// marcar_frecuencia_destacada y la columna «destacada» de proximos_viajes y
// buscar_viajes, 20261210090000); aquí solo sirven para
// avisar antes y deshabilitar la estrella.
// Cambio 12: no hay banners. La usan «Frecuencias», la página «Publicidad»
// del gerente y la del superadministrador.

/** Día 0 del orden rotativo (el mismo que usan proximos_viajes() y buscar_viajes()). */
export const DIA_BASE = '2026-01-01';

/** Fecha de hoy en Ecuador (America/Guayaquil) como "AAAA-MM-DD". */
export function fechaHoyEcuador(ahora = new Date()) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Guayaquil',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(ahora);
}

const esFecha = valor => /^\d{4}-\d{2}-\d{2}$/.test(String(valor ?? ''))
    && !Number.isNaN(Date.parse(`${valor}T00:00:00Z`));

/** "2026-11-05" -> "05/11/2026" */
export function fechaCorta(fechaISO) {
    const [y, m, d] = String(fechaISO).slice(0, 10).split('-');
    return `${d}/${m}/${y}`;
}

/** Días enteros desde DIA_BASE hasta fechaISO (negativo si es antes). */
export function diasDesdeBase(fechaISO) {
    return Math.round((Date.parse(`${fechaISO}T00:00:00Z`) - Date.parse(`${DIA_BASE}T00:00:00Z`)) / 86400000);
}

/* ---------- Cupo y vigencia ---------- */

/** Vigencia vencida: hay fecha de fin y ya pasó (el último día todavía vale). */
export function vigenciaVencida(hasta, hoy) {
    return Boolean(hasta) && String(hasta).slice(0, 10) < hoy;
}

/** Frecuencias destacadas (de una cooperativa, si se indica). */
export function contarUsadas(frecuencias, cooperativaId = null) {
    return (frecuencias ?? []).filter(f =>
        f.destacada && (cooperativaId === null || f.cooperativa_id === cooperativaId)).length;
}

/**
 * Resumen del cupo de una cooperativa para el contador y los avisos.
 * @param {{cupo_destacadas?: number, destacadas_hasta?: string|null, estado?: string}} cooperativa
 */
export function estadoCupo(cooperativa, usadas, hoy) {
    const cupo = Number(cooperativa?.cupo_destacadas ?? 0);
    const hasta = cooperativa?.destacadas_hasta ?? null;
    const vencida = vigenciaVencida(hasta, hoy);
    const suspendida = (cooperativa?.estado ?? 'activa') !== 'activa';

    let aviso = '';
    if (suspendida) aviso = 'La cooperativa está suspendida: no puede destacar frecuencias nuevas.';
    else if (cupo === 0) aviso = 'Tu cupo es 0: solicita frecuencias destacadas al superadministrador.';
    else if (vencida) aviso = `Tu periodo de frecuencias destacadas venció el ${fechaCorta(hasta)}: solicita la renovación al superadministrador. Tus destacadas no se muestran en la portada.`;
    else if (usadas > cupo) aviso = `Tienes ${usadas} destacadas y tu cupo es ${cupo}: desmarca ${usadas - cupo}.`;
    else if (usadas >= cupo) aviso = 'Tu cupo está lleno: desmarca una frecuencia o solicita más cupo al superadministrador.';

    return {
        cupo,
        usadas,
        libres: Math.max(0, cupo - usadas),
        lleno: usadas >= cupo,
        vencida,
        suspendida,
        texto: `Destacadas: ${usadas} de ${cupo}`,
        vigencia: hasta ? `${vencida ? 'Venció' : 'Vigente hasta'} el ${fechaCorta(hasta)}` : 'Sin fecha de fin',
        aviso
    };
}

/**
 * ¿Puede este rol marcar o desmarcar la frecuencia?
 * @returns {{permitido: boolean, accion: 'marcar'|'desmarcar', motivo: string}}
 */
export function puedeDestacar({ rol, frecuencia, cooperativa, usadas, hoy }) {
    const accion = frecuencia?.destacada ? 'desmarcar' : 'marcar';
    const no = motivo => ({ permitido: false, accion, motivo });

    if (accion === 'desmarcar') {
        if (rol === 'cooperativa' || rol === 'administrador') return { permitido: true, accion, motivo: '' };
        return no('Solo el gerente puede cambiar las frecuencias destacadas.');
    }

    if (rol === 'administrador') return no('El superadministrador solo puede quitar el destacado de una frecuencia.');
    if (rol !== 'cooperativa') return no('Solo el gerente puede cambiar las frecuencias destacadas.');
    if (!frecuencia?.activa) return no('Activa la frecuencia para poder destacarla.');

    const estado = estadoCupo(cooperativa, usadas, hoy);
    if (estado.suspendida) return no(estado.aviso);
    if (estado.cupo === 0) return no('Tu cupo es 0: solicita frecuencias destacadas al superadministrador.');
    if (estado.vencida) return no(`Tu periodo de frecuencias destacadas venció el ${fechaCorta(cooperativa.destacadas_hasta)}: solicita la renovación al superadministrador.`);
    if (estado.lleno) return no(`Ya usas tus ${estado.cupo} frecuencias destacadas: desmarca una o solicita más cupo al superadministrador.`);

    return { permitido: true, accion, motivo: '' };
}

/** Errores del formulario de cupo del administrador ({} si está bien). */
export function revisarCupo({ cupo, hasta }, usadas = 0) {
    const errores = {};
    const texto = String(cupo ?? '').trim();

    if (texto === '') errores.cupo = 'Escribe el cupo (0 o más).';
    else if (!/^\d+$/.test(texto) || Number(texto) > 999) errores.cupo = 'El cupo debe ser un número entero entre 0 y 999.';
    else if (Number(texto) < usadas) {
        errores.cupo = `La cooperativa tiene ${usadas} frecuencias destacadas: el gerente debe desmarcar ${usadas - Number(texto)} antes de bajar el cupo a ${Number(texto)}.`;
    }

    if (hasta && !esFecha(hasta)) errores.hasta = 'Escribe una fecha válida o déjala vacía.';

    return errores;
}

/* ---------- Página «Publicidad» del gerente (cambio 12) ---------- */

/** Aviso de una destacada que no sale en la portada (sin viaje a la venta en los próximos 14 días). */
export const AVISO_SIN_VIAJES = 'No sale en la portada porque no tiene viajes a la venta en los próximos 14 días';

/**
 * Estado del cupo arriba de la página «Publicidad» del gerente.
 * @returns {{titulo: string, detalle: string, tono: 'success'|'warning'|'danger'|'secondary'}}
 */
export function resumenCupoGerente(cooperativa, usadas, hoy) {
    const estado = estadoCupo(cooperativa, usadas, hoy);
    const contador = `Frecuencias destacadas: ${estado.usadas} de ${estado.cupo}`;
    const hasta = cooperativa?.destacadas_hasta ?? null;

    if (estado.suspendida) return { titulo: contador, detalle: estado.aviso, tono: 'danger' };
    if (estado.cupo === 0) return { titulo: 'Sin cupo: solicítalo al superadministrador', detalle: '', tono: 'secondary' };
    if (estado.vencida) {
        return {
            titulo: contador,
            detalle: `Vencido el ${fechaCorta(hasta)}: solicita la renovación al superadministrador. Tus destacadas no salen en la portada.`,
            tono: 'warning'
        };
    }

    const vigencia = hasta ? `Vigentes hasta ${fechaCorta(hasta)}` : 'Sin fecha de fin';
    // Cupo lleno o pasado (si el superadministrador lo bajó): el aviso de siempre.
    return {
        titulo: contador,
        detalle: estado.aviso ? `${vigencia}. ${estado.aviso}` : vigencia,
        tono: estado.usadas > estado.cupo ? 'warning' : 'success'
    };
}

/** Frecuencias que se pueden destacar: solo las ACTIVAS, por origen, destino y hora. */
export function frecuenciasParaPublicidad(frecuencias) {
    return (frecuencias ?? [])
        .filter(f => f.activa)
        .sort((a, b) => String(a.origen).localeCompare(String(b.origen), 'es')
            || String(a.destino).localeCompare(String(b.destino), 'es')
            || String(a.hora).localeCompare(String(b.hora)));
}

/**
 * Ids de las destacadas que no salen en la portada por no tener un viaje a la
 * venta en los próximos 14 días (los que muestra «Viajes disponibles»).
 * @param {object[]} frecuencias
 * @param {Iterable<number|string>} conViaje ids de frecuencia con un viaje a la venta en los próximos 14 días
 */
export function destacadasSinViajes(frecuencias, conViaje) {
    const con = new Set([...(conViaje ?? [])].map(String));
    return new Set((frecuencias ?? []).filter(f => f.destacada && !con.has(String(f.id))).map(f => f.id));
}

/** Texto del aviso al marcar o desmarcar (con el contador que devuelve marcar_frecuencia_destacada()). */
export function mensajeDestacada(eraDestacada, resultado) {
    const contador = resultado ? ` (Destacadas: ${resultado.usadas} de ${resultado.cupo})` : '';
    return `${eraDestacada ? 'La frecuencia ya no está destacada' : 'Frecuencia destacada'}${contador}.`;
}

/* ---------- Orden rotativo diario ---------- */

const compararIds = (a, b) => (typeof a === 'number' && typeof b === 'number')
    ? a - b
    : String(a).localeCompare(String(b), 'en', { numeric: true });

/**
 * Orden rotativo: por id y desplazado un puesto por día. El día d (días
 * desde DIA_BASE, fecha de Ecuador) sale primera la de posición d mod n, así
 * cada una sale primera un día de cada n. La lista de viajes usa la misma
 * rotación por cooperativa y dentro de cada cooperativa
 * (filtrosBusqueda.ordenDestacados y proximos_viajes(), 20261210090000).
 */
export function ordenRotativo(elementos, hoy, id = e => e.id) {
    const lista = [...(elementos ?? [])].sort((a, b) => compararIds(id(a), id(b)));
    const n = lista.length;
    if (n === 0) return [];

    const k = ((diasDesdeBase(hoy) % n) + n) % n;
    return [...lista.slice(k), ...lista.slice(0, k)];
}
