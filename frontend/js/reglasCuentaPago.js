// frontend/js/reglasCuentaPago.js
// Cuenta bancaria de la cooperativa (cambio 12, revisión final, parte 2).
// Sin DOM ni Supabase: se prueba con node --test (tests/cuentaPago.test.cjs).
// La base repite las reglas en actualizar_cuenta_pago() (migración
// 20261211090000_cuenta_pago_cooperativa.sql).

import { cedulaValida, rucValido } from './validaciones.js';

export const TIPOS_CUENTA = { ahorros: 'Ahorros', corriente: 'Corriente' };

export const LIMITES_CUENTA_PAGO = {
    bancoMin: 2, bancoMax: 60,
    numeroMin: 6, numeroMax: 20,
    titularMin: 3, titularMax: 100
};

/** Bancos frecuentes en Ecuador (sugerencias del campo; se puede escribir otro). */
export const BANCOS_SUGERIDOS = [
    'Banco Pichincha', 'Banco Guayaquil', 'Banco del Pacífico', 'Produbanco', 'Banco Bolivariano',
    'Banco Internacional', 'Banco del Austro', 'Banco de Machala', 'Banco de Loja', 'BanEcuador',
    'Cooperativa JEP', 'Cooperativa Jardín Azuayo', 'Cooperativa Policía Nacional'
];

/** Mensaje del pago cuando la cooperativa no registró su cuenta. */
export const MENSAJE_SIN_CUENTA = 'La cooperativa todavía no registró su cuenta para transferencias. Paga en su ventanilla.';

const espacios = texto => String(texto ?? '').trim().replace(/\s+/g, ' ');

/** Valores limpios, como los guarda la base. */
export function normalizarCuentaPago(valores = {}) {
    return {
        banco: espacios(valores.banco),
        tipo_cuenta: String(valores.tipo_cuenta ?? '').trim().toLowerCase(),
        numero_cuenta: String(valores.numero_cuenta ?? '').replace(/[\s-]/g, ''),
        titular: espacios(valores.titular),
        identificacion_titular: String(valores.identificacion_titular ?? '').replace(/\s/g, '')
    };
}

/**
 * Errores junto a cada campo ({} si está bien). Todos son obligatorios.
 * @returns {{banco?: string, tipo_cuenta?: string, numero_cuenta?: string, titular?: string, identificacion_titular?: string}}
 */
export function revisarCuentaPago(valores = {}) {
    const v = normalizarCuentaPago(valores);
    const L = LIMITES_CUENTA_PAGO;
    const errores = {};

    if (v.banco.length < L.bancoMin || v.banco.length > L.bancoMax) {
        errores.banco = `Escribe el nombre del banco (de ${L.bancoMin} a ${L.bancoMax} caracteres).`;
    }
    if (!Object.hasOwn(TIPOS_CUENTA, v.tipo_cuenta)) {
        errores.tipo_cuenta = 'Elige el tipo de cuenta: ahorros o corriente.';
    }
    if (!new RegExp(`^\\d{${L.numeroMin},${L.numeroMax}}$`).test(v.numero_cuenta)) {
        errores.numero_cuenta = `El número de cuenta debe tener solo dígitos, de ${L.numeroMin} a ${L.numeroMax}.`;
    }
    if (v.titular.length < L.titularMin || v.titular.length > L.titularMax || !/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(v.titular)) {
        errores.titular = `Escribe el nombre del titular de la cuenta (de ${L.titularMin} a ${L.titularMax} caracteres).`;
    }
    if (!cedulaValida(v.identificacion_titular) && !rucValido(v.identificacion_titular)) {
        errores.identificacion_titular = v.identificacion_titular
            ? 'La cédula o el RUC del titular no es válido.'
            : 'Escribe la cédula o el RUC del titular.';
    }
    return errores;
}

/** «Cédula» o «RUC» según la cantidad de dígitos. */
export function nombreIdentificacion(identificacion) {
    return String(identificacion ?? '').length === 13 ? 'RUC' : 'Cédula';
}

/**
 * Filas para mostrar la cuenta al cliente (datos_pago_de_compra()).
 * @returns {[string, string][]}
 */
export function filasCuentaPago(datos) {
    if (!datos?.registrada) return [];
    return [
        ['Banco', datos.banco],
        ['Tipo de cuenta', TIPOS_CUENTA[datos.tipo_cuenta] ?? datos.tipo_cuenta],
        ['Número de cuenta', datos.numero_cuenta],
        ['Titular', datos.titular],
        [nombreIdentificacion(datos.identificacion_titular), datos.identificacion_titular]
    ];
}

/** Texto para copiar todo de una vez (se pega en la app del banco o en un mensaje). */
export function textoParaCopiar(datos) {
    return filasCuentaPago(datos).map(([etiqueta, valor]) => `${etiqueta}: ${valor}`).join('\n');
}

/* ---------- Formas de pago al comprar (cambio 12) ---------- */

/** Formas de pago de la aplicación: las dos van a la cuenta de la cooperativa. */
export const METODOS_PAGO = { transferencia: 'Transferencia bancaria', deposito: 'Depósito bancario' };

/** Mensaje al comprar cuando la cooperativa no tiene cuenta (no hay forma de pago en la aplicación). */
export const MENSAJE_SIN_METODOS = 'Esta cooperativa todavía no recibe transferencias ni depósitos en MoviPass, '
    + 'así que este viaje no se puede pagar en la aplicación. Puedes comprar tu boleto en su ventanilla.';

/**
 * Formas de pago que el cliente puede usar en un viaje, a partir de
 * metodos_pago_de_viaje(). Sin respuesta (la migración 20261212090000 sin
 * aplicar o un error al leerla) se ofrecen las dos, como antes: la base
 * revisa de todos modos en crear_compra_cliente().
 * @param {{cuenta_registrada?: boolean, metodos?: string[]}|null} respuesta
 * @returns {{metodos: string[], sinCuenta: boolean}}
 */
export function metodosDisponibles(respuesta) {
    const todos = Object.keys(METODOS_PAGO);
    if (!respuesta || typeof respuesta !== 'object') return { metodos: todos, sinCuenta: false };
    if (respuesta.cuenta_registrada === false) return { metodos: [], sinCuenta: true };
    const recibidos = Array.isArray(respuesta.metodos) ? respuesta.metodos : todos;
    const metodos = todos.filter(m => recibidos.includes(m));
    return { metodos, sinCuenta: metodos.length === 0 };
}

/** ¿El comprobante elegido es una imagen (para la vista previa)? */
export function esImagenComprobante(tipo) {
    return ['image/jpeg', 'image/png', 'image/webp'].includes(String(tipo ?? ''));
}
