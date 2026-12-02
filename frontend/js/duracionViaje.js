// frontend/js/duracionViaje.js
// Duración de la frecuencia y llegada aproximada (cambio 12). Sin DOM ni
// Supabase: se prueba con node --test. La base guarda frecuencias.duracion_minutos
// (15 a 1440) y da la llegada con llegadas_de_viajes() y despacho_del_dia().

export const DURACION_MIN = 15;
export const DURACION_MAX = 1440;

const entero = (v) => (String(v ?? '').trim() === '' ? null : Number(v));

/**
 * Minutos a partir de horas y minutos del formulario. null si los dos están vacíos.
 * NaN si algo no es un número entero.
 */
export function minutosDeDuracion(horas, minutos) {
    const h = entero(horas);
    const m = entero(minutos);
    if (h === null && m === null) return null;
    const total = (h ?? 0) * 60 + (m ?? 0);
    return [h ?? 0, m ?? 0].every(Number.isInteger) && (m ?? 0) < 60 ? total : NaN;
}

/** Horas y minutos para llenar el formulario ({horas: '', minutos: ''} si no hay). */
export function partesDeDuracion(minutos) {
    const n = Number(minutos);
    if (!Number.isInteger(n) || n <= 0) return { horas: '', minutos: '' };
    return { horas: String(Math.floor(n / 60)), minutos: String(n % 60) };
}

/** «6 h», «6 h 30 min», «45 min»; '' si no hay. */
export function textoDuracion(minutos) {
    const n = Number(minutos);
    if (!Number.isInteger(n) || n <= 0) return '';
    const h = Math.floor(n / 60);
    const m = n % 60;
    return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
}

/** Problema de la duración (para el formulario) o ''. */
export function revisarDuracion(minutos, { obligatoria = true } = {}) {
    if (minutos === null) return obligatoria ? 'Escribe la duración del viaje (horas y minutos).' : '';
    if (Number.isNaN(minutos)) return 'Escribe la duración en horas y minutos (los minutos, de 0 a 59).';
    if (minutos < DURACION_MIN || minutos > DURACION_MAX) return 'La duración del viaje debe estar entre 15 minutos y 24 horas.';
    return '';
}

/** Minutos desde la salida hasta esa hora (pasando la medianoche si hace falta). */
export function minutosDesde(salida, hora) {
    const aMin = (t) => {
        const [h, m] = String(t ?? '').split(':').map(Number);
        return Number.isInteger(h) && Number.isInteger(m) ? h * 60 + m : null;
    };
    const a = aMin(salida);
    const b = aMin(hora);
    if (a === null || b === null) return null;
    return (b - a + 1440) % 1440;
}

/**
 * Llegada aproximada: salida + duración.
 * @returns {{hora: string, diaSiguiente: boolean}|null}
 */
export function llegadaAprox(salida, minutos) {
    const n = Number(minutos);
    const [h, m] = String(salida ?? '').split(':').map(Number);
    if (!Number.isInteger(n) || n <= 0 || !Number.isInteger(h) || !Number.isInteger(m)) return null;
    const total = h * 60 + m + n;
    const dos = (x) => String(x).padStart(2, '0');
    return { hora: `${dos(Math.floor(total / 60) % 24)}:${dos(total % 60)}`, diaSiguiente: total >= 1440 };
}

/** «Llegada aprox. 16:00» o «Llegada aprox. 05:00 (día siguiente)»; '' si no hay. */
export function textoLlegada(llegada) {
    if (!llegada?.hora) return '';
    return `Llegada aprox. ${llegada.hora}${llegada.diaSiguiente ? ' (día siguiente)' : ''}`;
}

/** En el boleto: «16:00» o «05:00 del día siguiente»; '' si no hay. */
export function horaLlegadaBoleto(llegada) {
    if (!llegada?.hora) return '';
    return `${llegada.hora}${llegada.diaSiguiente ? ' del día siguiente' : ''}`;
}

/** Filas de llegadas_de_viajes() → Map(viaje_id → {hora, diaSiguiente}). */
export function mapaLlegadas(filas) {
    return new Map((Array.isArray(filas) ? filas : [])
        .filter((f) => f?.viaje_id && f?.llegada)
        .map((f) => [f.viaje_id, { hora: String(f.llegada).slice(0, 5), diaSiguiente: Boolean(f.dia_siguiente) }]));
}
