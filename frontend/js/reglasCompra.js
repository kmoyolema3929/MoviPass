// frontend/js/reglasCompra.js
// Reglas de la compra y la venta (cambio 3, parte 3.2): datos de cada
// pasajero, comprobante de pago y motivo de rechazo. Sin DOM ni Supabase
// (se prueban con node --test). La base repite las reglas
// (_preparar_pasajeros, bucket "comprobantes" y rechazar_pago).

import {
    LIMITES_CUENTA, limpiarTexto, pendientesDelPerfil, revisarCedula, revisarFechaNacimiento, revisarNombre
} from './reglasCuenta.js';
import { fechaHoyEcuador } from './combos.js';

export const LIMITES_COMPRA = {
    nombre: LIMITES_CUENTA.nombre,
    motivoMinimo: 3,
    motivoMaximo: 300,
    comprobanteBytes: 5 * 1024 * 1024 // 5 MB, igual que el bucket "comprobantes"
};

/** Tipos que acepta el bucket "comprobantes" (tipo MIME -> extensiones). */
export const TIPOS_COMPROBANTE = {
    'image/jpeg': ['jpg', 'jpeg'],
    'image/png': ['png'],
    'image/webp': ['webp'],
    'application/pdf': ['pdf']
};

/** Valor del atributo accept del campo de archivo. */
export const ACEPTA_COMPROBANTE = Object.keys(TIPOS_COMPROBANTE).join(',');

/**
 * Datos de un pasajero: cédula ecuatoriana válida, nombres y apellidos.
 * @returns {{cedula?: string, nombres?: string, apellidos?: string}} vacío si está bien.
 */
export function revisarPasajero({ cedula, nombres, apellidos } = {}) {
    const errores = {
        cedula: revisarCedula(cedula),
        nombres: revisarNombre(nombres, 'nombres'),
        apellidos: revisarNombre(apellidos, 'apellidos')
    };

    return Object.fromEntries(Object.entries(errores).filter(([, problema]) => problema));
}

/** Pasajero listo para enviar a la base (textos limpios). */
export function pasajeroParaEnviar(numeroAsiento, d) {
    return {
        numero_asiento: numeroAsiento,
        cedula: limpiarTexto(d.cedula),
        nombres: limpiarTexto(d.nombres),
        apellidos: limpiarTexto(d.apellidos),
        tipo: d.tipo
    };
}

/** "1,5 MB" */
export function textoTamano(bytes) {
    const mb = Number(bytes) / (1024 * 1024);
    return `${mb.toLocaleString('es-EC', { maximumFractionDigits: 1 })} MB`;
}

/**
 * Comprobante de pago: JPG, PNG, WebP o PDF y máximo 5 MB.
 * Algunos navegadores no dan el tipo del archivo: entonces se mira la extensión.
 * @param {{name: string, type: string, size: number}|null|undefined} archivo
 * @returns {string} problema ('' si está bien)
 */
export function revisarComprobante(archivo) {
    if (!archivo) return 'Selecciona el comprobante de pago.';

    const extension = String(archivo.name ?? '').split('.').pop().toLowerCase();
    const tipoValido = archivo.type
        ? Object.hasOwn(TIPOS_COMPROBANTE, archivo.type)
        : Object.values(TIPOS_COMPROBANTE).some(extensiones => extensiones.includes(extension));

    if (!tipoValido) {
        return 'El comprobante debe ser una imagen JPG, PNG o WebP, o un PDF.';
    }
    if (!archivo.size) return 'El archivo está vacío. Elige otro.';
    if (archivo.size > LIMITES_COMPRA.comprobanteBytes) {
        return `El archivo pesa ${textoTamano(archivo.size)}. El máximo es 5 MB.`;
    }

    return '';
}

/** Tipo MIME que se envía al subir (por la extensión si el navegador no lo dio). */
export function tipoDeComprobante(archivo) {
    if (archivo?.type) return archivo.type;

    const extension = String(archivo?.name ?? '').split('.').pop().toLowerCase();
    return Object.entries(TIPOS_COMPROBANTE).find(([, extensiones]) => extensiones.includes(extension))?.[0] ?? '';
}

/**
 * Cambio 12 (revisión final): una foto de la cámara del teléfono puede pasar
 * de 5 MB. Antes de rechazarla, la pantalla la reduce (JPEG) a este lado
 * máximo, sin deformarla. Devuelve las medidas nuevas (enteras).
 */
export const LADO_MAXIMO_FOTO = 2000;
export function medidasReducidas(ancho, alto, maximo = LADO_MAXIMO_FOTO) {
    const w = Math.max(1, Math.round(Number(ancho) || 0));
    const h = Math.max(1, Math.round(Number(alto) || 0));
    const escala = Math.min(1, maximo / Math.max(w, h));
    return { ancho: Math.max(1, Math.round(w * escala)), alto: Math.max(1, Math.round(h * escala)) };
}

/** ¿Vale la pena intentar reducir el archivo (imagen de más de 5 MB)? */
export function convieneReducir(archivo) {
    return ['image/jpeg', 'image/png', 'image/webp'].includes(archivo?.type)
        && Number(archivo?.size) > LIMITES_COMPRA.comprobanteBytes;
}

/** Motivo del rechazo de un pago: de 3 a 300 caracteres. */
export function revisarMotivoRechazo(texto) {
    const motivo = limpiarTexto(texto);

    if (motivo.length < LIMITES_COMPRA.motivoMinimo) {
        return 'Escribe el motivo del rechazo (mínimo 3 caracteres).';
    }
    if (motivo.length > LIMITES_COMPRA.motivoMaximo) {
        return `Máximo ${LIMITES_COMPRA.motivoMaximo} caracteres.`;
    }

    return '';
}

/* ----------------------------------------------------------------------
   Cambio 4: precio por tarifa y resumen del cobro (igual que la base,
   _preparar_pasajeros: round(precio * (100 - descuento) / 100, 2)).
   ---------------------------------------------------------------------- */

/** Máximo de asientos por compra o venta (la base exige de 1 a 10). */
export const MAX_ASIENTOS_COMPRA = 10;

/**
 * Precio de un pasajero con el descuento de su tarifa, en dólares con 2 decimales.
 * Se calcula en centavos para no arrastrar errores de decimales.
 */
export function precioConDescuento(precio, descuento = 0) {
    const centavos = Math.round(Number(precio || 0) * 100);
    const porcentaje = Math.min(100, Math.max(0, Number(descuento || 0)));
    return Math.round(centavos * (100 - porcentaje) / 100) / 100;
}

/**
 * Resumen del cobro: una línea por pasajero, subtotal (tarifa normal),
 * descuento y total.
 * @param {number} precio Precio del viaje.
 * @param {{numero_asiento: number, tipo: string}[]} pasajeros
 * @param {{codigo: string, nombre: string, descuento: number}[]} tipos
 */
export function resumenCobro(precio, pasajeros = [], tipos = []) {
    const base = precioConDescuento(precio, 0);

    const lineas = pasajeros.map((p) => {
        const tipo = tipos.find((t) => t.codigo === p.tipo);
        const descuento = Number(tipo?.descuento ?? 0);
        return {
            numero_asiento: p.numero_asiento,
            tipo: p.tipo,
            tarifa: tipo?.nombre ?? p.tipo,
            descuento,
            precio: precioConDescuento(precio, descuento)
        };
    });

    const centavos = (valor) => Math.round(valor * 100);
    const subtotalC = centavos(base) * lineas.length;
    const totalC = lineas.reduce((suma, l) => suma + centavos(l.precio), 0);

    return {
        lineas,
        subtotal: subtotalC / 100,
        descuento: (subtotalC - totalC) / 100,
        total: totalC / 100
    };
}

/* ----------------------------------------------------------------------
   Cambio 4, parte 4.2: cantidad de asientos y acompañantes del cliente.
   ---------------------------------------------------------------------- */

/**
 * Cantidad de asientos que el cliente quiere comprar.
 * @param {string|number} valor Lo que escribió.
 * @param {number} [libres] Asientos libres del viaje (si se conocen).
 * @returns {string} problema ('' si está bien).
 */
export function revisarCantidadAsientos(valor, libres = MAX_ASIENTOS_COMPRA) {
    const texto = String(valor ?? '').trim();
    if (!texto) return 'Indica cuántos asientos necesitas.';

    const cantidad = Number(texto);
    if (!Number.isInteger(cantidad) || cantidad < 1) {
        return `Elige de 1 a ${MAX_ASIENTOS_COMPRA} asientos.`;
    }
    if (cantidad > MAX_ASIENTOS_COMPRA) return `Máximo ${MAX_ASIENTOS_COMPRA} asientos por compra.`;
    if (libres < 1) return 'Este viaje ya no tiene asientos libres.';
    if (cantidad > libres) return `Asientos libres en este viaje: ${libres}. Elige esa cantidad o menos.`;

    return '';
}

/** Mensaje bajo el mapa: cuántos asientos faltan por elegir. */
export function textoSeleccionAsientos(cantidad, elegidos) {
    const faltan = Number(cantidad) - Number(elegidos);
    if (!cantidad) return 'Primero indica cuántos asientos necesitas.';
    if (faltan > 0) return `Elige ${faltan} asiento${faltan === 1 ? '' : 's'} más en el mapa.`;
    if (faltan < 0) return `Elegiste más asientos de los que indicaste: quita ${-faltan}.`;
    return `Listo: elegiste ${cantidad === 1 ? 'el asiento' : `los ${cantidad} asientos`}.`;
}

/**
 * Si se baja la cantidad, se conservan los primeros asientos elegidos.
 * @returns {{seleccion: number[], quitados: number[]}}
 */
/**
 * Cantidad de pasajeros con la que abre la selección de asientos (cambio 12):
 * la del filtro del buscador (?asientos=), para solo elegir cuáles.
 *  - Sin valor: 1, sin aviso (como antes).
 *  - Si es inválida o mayor a lo posible: el máximo posible (los asientos
 *    libres, hasta MAX_ASIENTOS_COMPRA) y un aviso.
 *  - Sin asientos libres: 1 (la pantalla ya avisa que no hay asientos).
 * @param {string|null} valor lo que llegó en ?asientos=
 * @param {number} libres asientos libres del viaje
 * @returns {{cantidad: number, aviso: string}}
 */
export function cantidadInicial(valor, libres = MAX_ASIENTOS_COMPRA) {
    const texto = String(valor ?? '').trim();
    const maximo = Math.min(MAX_ASIENTOS_COMPRA, Math.max(0, Math.trunc(Number(libres) || 0)));
    if (!texto || maximo < 1) return { cantidad: 1, aviso: '' };

    const plural = n => `${n} ${n === 1 ? 'asiento' : 'asientos'}`;
    if (!/^\d+$/.test(texto) || Number(texto) < 1) {
        return {
            cantidad: maximo,
            aviso: `La cantidad de asientos indicada no es válida. Te dejamos ${plural(maximo)}, el máximo posible en este viaje; puedes cambiarla.`
        };
    }

    const pedidos = Number(texto);
    if (pedidos <= maximo) return { cantidad: pedidos, aviso: '' };
    const motivo = maximo < MAX_ASIENTOS_COMPRA || pedidos <= MAX_ASIENTOS_COMPRA
        ? `este viaje tiene ${maximo === 1 ? '1 asiento libre' : `${maximo} asientos libres`}`
        : `el máximo por compra es ${MAX_ASIENTOS_COMPRA}`;
    return {
        cantidad: maximo,
        aviso: `Pediste ${plural(pedidos)}, pero ${motivo}. Te dejamos ${plural(maximo)}; puedes cambiarlo.`
    };
}

export function ajustarSeleccion(seleccion = [], cantidad = 0) {
    return { seleccion: seleccion.slice(0, cantidad), quitados: seleccion.slice(cantidad) };
}

/**
 * Se autocompletan nombres y apellidos solo si están vacíos o si los puso
 * el autocompletado anterior (no se pisa lo que escribió el cliente).
 */
export function puedeAutocompletar(pasajero = {}) {
    const vacio = (texto) => !String(texto ?? '').trim();
    return Boolean(pasajero.autocompletado) || (vacio(pasajero.nombres) && vacio(pasajero.apellidos));
}

/* ----------------------------------------------------------------------
   Cambio 12: el registro no pide cédula ni fecha de nacimiento. La primera
   vez que compra, el comprador las completa en «Datos de los pasajeros»
   (sección «Completa tus datos para tu boleto»); se guardan en su perfil
   con completar_mis_datos() y las siguientes compras ya no las piden.
   ---------------------------------------------------------------------- */

/** Datos del comprador que se completan en la compra. */
export const DATOS_DEL_COMPRADOR = ['cedula', 'fecha_nacimiento'];

/**
 * Qué hacer con el perfil del comprador antes de comprar.
 *  - completarAqui: cédula y/o fecha que faltan (vacías): se piden en la compra.
 *  - irAlPerfil: true si falta otra cosa que no se arregla aquí (una cédula
 *    guardada que no es válida, nombres de una sola letra...): «Mi perfil».
 * @returns {{completarAqui: string[], irAlPerfil: boolean}}
 */
export function planDatosComprador(perfil) {
    if (!perfil) return { completarAqui: [], irAlPerfil: false };
    const vacio = valor => !String(valor ?? '').trim();
    const completarAqui = [];
    if (vacio(perfil.cedula)) completarAqui.push('cedula');
    if ('fecha_nacimiento' in perfil && !perfil.fecha_nacimiento) completarAqui.push('fecha_nacimiento');
    const irAlPerfil = pendientesDelPerfil(perfil).some(campo => !completarAqui.includes(campo));
    return { completarAqui, irAlPerfil };
}

/**
 * Revisa la cédula y la fecha que completa el comprador (solo las que faltan),
 * con las mismas reglas del perfil: cédula ecuatoriana válida y mayor de 18 años.
 * @returns {{cedula?: string, fecha_nacimiento?: string}} vacío si está bien.
 */
export function revisarDatosComprador(valores = {}, faltan = DATOS_DEL_COMPRADOR, hoy = fechaHoyEcuador()) {
    const errores = {};
    if (faltan.includes('cedula')) errores.cedula = revisarCedula(valores.cedula);
    if (faltan.includes('fecha_nacimiento')) errores.fecha_nacimiento = revisarFechaNacimiento(valores.fecha_nacimiento, hoy);
    return Object.fromEntries(Object.entries(errores).filter(([, problema]) => problema));
}

/**
 * El primer pasajero cuando viaja el comprador: su cédula (la del perfil o la
 * que acaba de escribir) y su nombre y apellido.
 */
export function pasajeroDelComprador(perfil, cedulaEscrita = '') {
    return {
        cedula: limpiarTexto(perfil?.cedula) || limpiarTexto(cedulaEscrita),
        nombres: limpiarTexto(perfil?.nombres),
        apellidos: limpiarTexto(perfil?.apellidos)
    };
}
