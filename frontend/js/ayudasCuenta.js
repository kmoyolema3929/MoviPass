// frontend/js/ayudasCuenta.js
// Lógica pura de la creación de cuenta (cambio 12): fuerza y requisitos de la
// contraseña y el código de verificación por casillas.
// Sin DOM ni Supabase: se prueba con node --test (tests/ayudasCuenta.test.cjs).
// Las reglas son las de reglasCuenta.js (la base y Supabase Auth las repiten):
// aquí solo se calculan para mostrarlas mientras se escribe.

import { LIMITES_CUENTA, SIMBOLOS_PASSWORD } from './reglasCuenta.js';

/* ---------- Contraseña ---------- */

/** Requisitos de la contraseña, en el orden en que se muestran. */
export const REQUISITOS_PASSWORD = [
    { clave: 'largo', texto: `Al menos ${LIMITES_CUENTA.passwordMinimo} caracteres`, cumple: v => v.length >= LIMITES_CUENTA.passwordMinimo },
    { clave: 'mayuscula', texto: 'Una mayúscula', cumple: v => /[A-Z]/.test(v) },
    { clave: 'minuscula', texto: 'Una minúscula', cumple: v => /[a-z]/.test(v) },
    { clave: 'numero', texto: 'Un número', cumple: v => /[0-9]/.test(v) },
    { clave: 'simbolo', texto: 'Un símbolo (por ejemplo ! @ # $)', cumple: v => [...v].some(c => SIMBOLOS_PASSWORD.includes(c)) }
];

/**
 * Cada requisito con si ya se cumple (las letras se cuentan como Supabase:
 * solo a-z y A-Z, igual que faltantesPassword()).
 * @returns {{clave: string, texto: string, cumple: boolean}[]}
 */
export function requisitosPassword(password) {
    const valor = String(password ?? '');
    return REQUISITOS_PASSWORD.map(({ clave, texto, cumple }) => ({ clave, texto, cumple: cumple(valor) }));
}

/** Niveles de la barra de fuerza (0 a 4). */
export const NIVELES_FUERZA = ['Muy débil', 'Débil', 'Aceptable', 'Fuerte', 'Muy fuerte'];

/**
 * Fuerza de la contraseña para la barra: según los requisitos cumplidos y,
 * con todos cumplidos, el largo (12 o más = «Muy fuerte»).
 * @returns {{nivel: number, texto: string}} nivel -1 y texto '' si está vacía.
 */
export function fuerzaPassword(password) {
    const valor = String(password ?? '');
    if (!valor) return { nivel: -1, texto: '' };
    const cumplidos = requisitosPassword(valor).filter(r => r.cumple).length;
    let nivel;
    if (cumplidos <= 2) nivel = 0;
    else if (cumplidos === 3) nivel = 1;
    else if (cumplidos === 4) nivel = 2;
    else nivel = valor.length >= 12 ? 4 : 3;
    return { nivel, texto: NIVELES_FUERZA[nivel] };
}

/* ---------- Código de verificación ---------- */

/** Dígitos del código que envía Supabase (supabase/config.toml: otp_length = 6). */
export const LARGO_CODIGO = LIMITES_CUENTA.codigo;

/** Vigencia del código en segundos (supabase/config.toml: otp_expiry = 3600). */
export const VIGENCIA_CODIGO_SEGUNDOS = 3600;

/** Código armado con lo que hay en las casillas (solo dígitos, en orden). */
export function codigoDesdeCasillas(valores) {
    return (valores ?? []).map(v => String(v ?? '').replace(/\D/g, '').slice(0, 1)).join('');
}

/** true si el código tiene todos los dígitos. */
export function codigoCompleto(codigo, largo = LARGO_CODIGO) {
    return new RegExp(`^\\d{${largo}}$`).test(String(codigo ?? ''));
}

/**
 * Reparte en las casillas lo que se escribió o pegó.
 *  - Solo cuentan los dígitos.
 *  - Si llega el código completo (o más), se llena desde la primera casilla.
 *  - Si no, desde la casilla donde se escribió.
 * @param {string[]} actuales valores de las casillas
 * @param {string} texto lo escrito o pegado
 * @param {number} desde casilla donde se escribió (0, 1, 2...)
 * @returns {{valores: string[], siguiente: number}} siguiente = casilla a enfocar
 */
export function repartirCodigo(actuales, texto, desde = 0, largo = LARGO_CODIGO) {
    const valores = Array.from({ length: largo }, (_, i) => String(actuales?.[i] ?? ''));
    const digitos = String(texto ?? '').replace(/\D/g, '');
    if (!digitos) return { valores, siguiente: Math.min(Math.max(desde, 0), largo - 1) };

    const inicio = digitos.length >= largo ? 0 : Math.min(Math.max(desde, 0), largo - 1);
    const usados = digitos.slice(0, largo - inicio);
    [...usados].forEach((d, i) => { valores[inicio + i] = d; });
    return { valores, siguiente: Math.min(inicio + usados.length, largo - 1) };
}

/**
 * Qué decir si Supabase rechaza el código. Supabase responde lo mismo
 * («otp_expired: Token has expired or is invalid») si el código está mal o
 * si venció; se distingue por el tiempo desde el último envío:
 *  - 'vencido'    si pasó la vigencia desde que se envió;
 *  - 'incorrecto' si el código se rechazó dentro de la vigencia;
 *  - 'dudoso'     si no se sabe cuándo se envió (llegó desde otra pantalla);
 *  - 'otro'       si es otro error (conexión, demasiados intentos...).
 * @param {object} error de supabase.auth.verifyOtp()
 * @param {{enviadoEn?: number|null, ahora?: number, vigencia?: number}} [tiempo] en milisegundos / segundos
 */
export function tipoErrorCodigo(error, { enviadoEn = null, ahora = Date.now(), vigencia = VIGENCIA_CODIGO_SEGUNDOS } = {}) {
    const codigo = String(error?.code ?? '');
    const texto = String(error?.message ?? '');
    const rechazado = codigo === 'otp_expired' || /token has expired|expired or is invalid|otp.*(expired|invalid)/i.test(texto);
    if (!rechazado) return 'otro';
    if (!Number.isFinite(enviadoEn)) return 'dudoso';
    return (ahora - enviadoEn) / 1000 > vigencia ? 'vencido' : 'incorrecto';
}

/** Mensajes del código rechazado. */
export const MENSAJES_CODIGO = {
    incorrecto: 'El código no es correcto. Revisa el último correo que te enviamos.',
    vencido: 'El código venció. Pide uno nuevo.',
    dudoso: 'El código no es correcto o ya venció. Revisa el último correo o pide uno nuevo.'
};

/** Clave de sessionStorage con la hora del último envío del código (registro y «Reenviar»). */
export const CLAVE_CODIGO_ENVIADO = 'movipass-codigo-enviado';
