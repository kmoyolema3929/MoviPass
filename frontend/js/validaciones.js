// frontend/js/validaciones.js
// Validaciones y utilidades compartidas por varias pantallas.

/* ---------- Campos de solo números (cambio 12) ----------
 * Las mismas reglas que la base:
 *   - celular personal: validar_perfil() (09 + 8 dígitos),
 *   - teléfono de contacto de la cooperativa: telefono_contacto_valido(),
 *   - RUC: ruc_ecuatoriano_valido().
 * La pantalla (formularios.js) y las reglas de cada formulario usan estas.
 */

/** Máximo de dígitos de cada campo (también su maxlength). */
export const MAXIMO_DIGITOS = { cedula: 10, celular: 10, telefonoContacto: 10, ruc: 13 };

/** Deja solo los dígitos y, si se indica, como máximo `maximo` («098 667-484» -> «098667484»). */
export function limpiarDigitos(texto, maximo = Infinity) {
    return String(texto ?? '').replace(/\D/g, '').slice(0, maximo);
}

/** Celular personal: 09 y 8 dígitos más (10 en total), como validar_perfil(). */
export function celularValido(texto) {
    return /^09\d{8}$/.test(String(texto ?? ''));
}

/**
 * Teléfono de contacto (cooperativa), como telefono_contacto_valido():
 * celular 09xxxxxxxx (10 dígitos) o fijo con código de provincia
 * 0[2-7]xxxxxxx (9 dígitos). Quita antes espacios, guiones, puntos y
 * paréntesis, igual que limpiar_telefono().
 */
export function telefonoContactoValido(texto) {
    return /^(09\d{8}|0[2-7]\d{7})$/.test(String(texto ?? '').replace(/[\s\-().]/g, ''));
}

/**
 * RUC ecuatoriano, como ruc_ecuatoriano_valido(): 13 dígitos; provincia
 * 01-24 o 30; tercer dígito 0-6 (persona natural o entidad pública) o 9
 * (sociedad); establecimiento (tres últimos dígitos) desde 001.
 * No se revisa el dígito verificador: el SRI emite RUC de sociedades que no
 * lo cumplen.
 */
export function rucValido(texto) {
    const ruc = String(texto ?? '');
    if (!/^\d{13}$/.test(ruc)) return false;

    const provincia = Number(ruc.slice(0, 2));
    if ((provincia < 1 || provincia > 24) && provincia !== 30) return false;

    const tercero = Number(ruc[2]);
    if (tercero > 6 && tercero !== 9) return false;

    return ruc.slice(10) !== '000';
}

/** Cédula ecuatoriana: 10 dígitos y dígito verificador (módulo 10). */
export function cedulaValida(cedula) {
    if (!/^\d{10}$/.test(cedula)) return false;

    const provincia = parseInt(cedula.slice(0, 2), 10);
    if (provincia < 1 || (provincia > 24 && provincia !== 30)) return false;

    if (parseInt(cedula[2], 10) > 5) return false;

    let suma = 0;
    for (let i = 0; i < 9; i++) {
        let n = parseInt(cedula[i], 10) * (i % 2 === 0 ? 2 : 1);
        if (n > 9) n -= 9;
        suma += n;
    }

    return (10 - (suma % 10)) % 10 === parseInt(cedula[9], 10);
}

/**
 * Placa ecuatoriana: 3 letras y 4 números, guardada como ABC-1234.
 * Quita espacios y guiones y pasa a mayúsculas, para que "abc1234",
 * "ABC 1234" y "ABC-1234" sean la misma placa.
 * Devuelve { placa, valida }; si no es válida, placa es el texto limpio.
 */
export function normalizarPlaca(texto) {
    const limpio = String(texto ?? '').replace(/[\s-]/g, '').toUpperCase();
    const valida = /^[A-Z]{3}[0-9]{4}$/.test(limpio);

    return {
        placa: valida ? `${limpio.slice(0, 3)}-${limpio.slice(3)}` : limpio,
        valida
    };
}

/**
 * Formato de la placa mientras se escribe: las 3 primeras posiciones solo
 * aceptan letras y las 4 siguientes solo números (lo demás se descarta), en
 * mayúsculas y con guion automático: máximo ABC-1234.
 * "abc1234" -> "ABC-1234"; "abcd" -> "ABC"; "ab1" -> "AB";
 * "abc-" -> "ABC-" (respeta el guion escrito a mano).
 */
export function formatearPlacaEscrita(texto) {
    const limpio = String(texto ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    let letras = '';
    let numeros = '';

    for (const caracter of limpio) {
        if (letras.length < 3) {
            if (/[A-Z]/.test(caracter)) letras += caracter;
        } else if (numeros.length < 4 && /[0-9]/.test(caracter)) {
            numeros += caracter;
        }
    }

    if (numeros) return `${letras}-${numeros}`;

    return letras.length === 3 && String(texto).endsWith('-') ? `${letras}-` : letras;
}

/** Placa pegada: se normaliza con normalizarPlaca() y se recorta a 8 caracteres. */
export function formatearPlacaPegada(texto) {
    const { placa, valida } = normalizarPlaca(texto);

    return valida ? placa : formatearPlacaEscrita(placa);
}

/** Aplica el formato de placa a un campo mientras se escribe o se pega. */
export function prepararCampoPlaca(campo) {
    campo.addEventListener('input', function () {
        const formateada = formatearPlacaEscrita(campo.value);
        if (formateada !== campo.value) campo.value = formateada;
    });

    campo.addEventListener('paste', function (evento) {
        const texto = evento.clipboardData?.getData('text') ?? '';

        // Varias filas o columnas (Excel en el lote): lo maneja buses-lote.js
        if (/[\t\n]/.test(texto.trim())) return;

        // Sin esto, el navegador recortaría el texto a 8 caracteres antes de limpiarlo
        evento.preventDefault();
        campo.value = formatearPlacaPegada(texto);
        campo.dispatchEvent(new Event('input', { bubbles: true }));
    });
}

/** Fecha local en formato YYYY-MM-DD (sin desfase por zona horaria). */
export function fechaLocalISO(fecha = new Date()) {
    const y = fecha.getFullYear();
    const m = String(fecha.getMonth() + 1).padStart(2, '0');
    const d = String(fecha.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

/** Suma días a una fecha YYYY-MM-DD y devuelve YYYY-MM-DD. */
export function sumarDias(fechaISO, dias) {
    const [y, m, d] = fechaISO.split('-').map(Number);
    return fechaLocalISO(new Date(y, m - 1, d + dias));
}

/** 2026-11-05 -> 05/11/2026 */
export function formatearFecha(fechaISO) {
    const [y, m, d] = String(fechaISO).slice(0, 10).split('-');
    return `${d}/${m}/${y}`;
}

/** 19:00:00 -> 19:00 */
export function formatearHora(hora) {
    return String(hora).slice(0, 5);
}

export function dinero(valor) {
    return '$' + Number(valor).toFixed(2);
}
