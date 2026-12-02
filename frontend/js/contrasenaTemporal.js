// frontend/js/contrasenaTemporal.js
// Contraseña temporal del personal (cambio 1, parte F). Sin DOM ni Supabase:
// se prueba con node --test (tests/contrasenaTemporal.test.cjs).
//
// 12 caracteres con al menos una mayúscula, una minúscula, un número y un
// símbolo, generados con crypto.getRandomValues (sin Math.random). Cumple la
// regla actual de Supabase (mínimo 6, sin requisitos) y cualquier requisito
// de caracteres si después se sube. Sin caracteres que se confunden al
// copiarlos a mano (0/O, 1/l/I) ni símbolos que algunos teclados o correos
// cambian (comillas, espacios, barra invertida).

export const LONGITUD_TEMPORAL = 12;

export const GRUPOS = {
    mayusculas: 'ABCDEFGHJKLMNPQRSTUVWXYZ',
    minusculas: 'abcdefghijkmnpqrstuvwxyz',
    numeros: '23456789',
    simbolos: '!#$%&*+-=?@_'
};

const TODOS = Object.values(GRUPOS).join('');

/** Fuente de azar del navegador o de Node (globalThis.crypto). */
function fuentePorDefecto(arreglo) {
    if (!globalThis.crypto?.getRandomValues) {
        throw new Error('Este navegador no permite generar contraseñas seguras. Actualízalo e inténtalo de nuevo.');
    }
    return globalThis.crypto.getRandomValues(arreglo);
}

/**
 * Entero uniforme en [0, max) sin sesgo de módulo (descarta los valores del
 * último tramo incompleto).
 */
export function enteroAleatorio(max, aleatorio = fuentePorDefecto) {
    if (!Number.isInteger(max) || max <= 0 || max > 2 ** 32) throw new RangeError('max no válido');
    const limite = Math.floor(2 ** 32 / max) * max;
    const caja = new Uint32Array(1);
    for (let intento = 0; intento < 1000; intento++) {
        aleatorio(caja);
        if (caja[0] < limite) return caja[0] % max;
    }
    throw new Error('No se pudo generar un número aleatorio.');
}

/**
 * Genera la contraseña temporal.
 * @param {(a: Uint32Array) => Uint32Array} [aleatorio] para las pruebas.
 */
export function generarContrasenaTemporal(aleatorio = fuentePorDefecto, longitud = LONGITUD_TEMPORAL) {
    if (longitud < 4) throw new RangeError('La contraseña temporal necesita al menos 4 caracteres.');

    const elegir = texto => texto[enteroAleatorio(texto.length, aleatorio)];

    // Uno de cada grupo y el resto de cualquiera.
    const caracteres = Object.values(GRUPOS).map(elegir);
    while (caracteres.length < longitud) caracteres.push(elegir(TODOS));

    // Mezcla Fisher–Yates para que los obligatorios no queden al inicio.
    for (let i = caracteres.length - 1; i > 0; i--) {
        const j = enteroAleatorio(i + 1, aleatorio);
        [caracteres[i], caracteres[j]] = [caracteres[j], caracteres[i]];
    }

    return caracteres.join('');
}

/** Revisa que una contraseña cumpla las reglas de la temporal (para las pruebas y la pantalla). */
export function esContrasenaTemporalValida(texto) {
    const valor = String(texto ?? '');
    return valor.length === LONGITUD_TEMPORAL
        && [...valor].every(c => TODOS.includes(c))
        && Object.values(GRUPOS).every(grupo => [...valor].some(c => grupo.includes(c)));
}
