// frontend/js/reglasCooperativa.js
// Reglas del formulario de cooperativas (cambio 3, parte 3.2). Sin DOM ni
// Supabase (se prueban con node --test). La base repite las mismas reglas
// (disparador validar_cooperativa).

import { limpiarTexto } from './reglasCuenta.js';
import { rucValido, telefonoContactoValido } from './validaciones.js';

// Cambio 12: las reglas del RUC y del teléfono de contacto están en
// validaciones.js (las mismas de la base: ruc_ecuatoriano_valido y
// telefono_contacto_valido); aquí se usan y se vuelven a exportar para no
// romper a quien las importaba desde este archivo.
export { rucValido, telefonoContactoValido };

export const LIMITES_COOPERATIVA = {
    nombreMinimo: 3,
    nombre: 120,
    direccionMinima: 5,
    direccion: 200
};

/** Mensajes junto al campo (cambio 12). */
export const MENSAJE_TELEFONO_CONTACTO = 'Escribe un celular (09xxxxxxxx) o un fijo con código de provincia (02xxxxxxx)';
export const MENSAJE_RUC = 'El RUC debe tener 13 dígitos y terminar en 001 o más';

/** Teléfono sin espacios, guiones ni paréntesis (como limpiar_telefono() de la base). */
export const limpiarTelefono = texto => String(texto ?? '').replace(/[\s\-().]/g, '');

/**
 * @param {{nombre, ruc, direccion, telefono}} datos
 * @returns {Record<string, string>} { campo: problema } (vacío si está bien)
 */
export function revisarCooperativa(datos) {
    const nombre = limpiarTexto(datos.nombre);
    const direccion = limpiarTexto(datos.direccion);
    const ruc = limpiarTexto(datos.ruc);
    const telefono = limpiarTelefono(datos.telefono);
    const L = LIMITES_COOPERATIVA;
    const errores = {};

    // Los mismos límites que validar_cooperativa(): nombre de 3 a 120 y dirección de 5 a 200.
    if (nombre.length < L.nombreMinimo || nombre.length > L.nombre) {
        errores.nombre = `Escribe el nombre de la cooperativa (de ${L.nombreMinimo} a ${L.nombre} caracteres).`;
    }

    if (!ruc) errores.ruc = 'Escribe el RUC.';
    else if (!rucValido(ruc)) errores.ruc = MENSAJE_RUC;

    if (direccion.length < L.direccionMinima || direccion.length > L.direccion) {
        errores.direccion = `Escribe la dirección (de ${L.direccionMinima} a ${L.direccion} caracteres).`;
    }

    if (!telefono) errores.telefono = 'Escribe el teléfono.';
    else if (!telefonoContactoValido(telefono)) errores.telefono = MENSAJE_TELEFONO_CONTACTO;

    return errores;
}

/** Datos listos para guardar (textos limpios). */
export function cooperativaParaGuardar(datos) {
    return {
        nombre: limpiarTexto(datos.nombre),
        ruc: limpiarTexto(datos.ruc),
        direccion: limpiarTexto(datos.direccion),
        telefono: limpiarTelefono(datos.telefono)
    };
}
