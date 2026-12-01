// frontend/js/tarifaPasajero.js
// Tipo de pasajero y tarifa de un boleto (cambio 12, corrección 2), igual en
// «Validar pagos», la ventana del comprobante, el «Historial de ventas» y
// el boleto impreso:
//   «Tercera edad · $9.50 → $4.75 (50 %)»  (con descuento: la normal tachada)
//   «Adulto · $9.50»                        (sin descuento)
//
// La tarifa normal es el precio del viaje (viajes.precio): la base cobra
// round(precio * (100 - descuento) / 100, 2) por pasajero
// (_preparar_pasajeros), también en ventanilla y en ruta.
// detalleTarifa() no usa el DOM (se prueba con node --test).

import { dinero } from './validaciones.js';

/** Nombres de los tipos si no se cargó tipos_pasajero. */
export const NOMBRES_TIPO = { normal: 'Adulto', nino: 'Niño', tercera_edad: 'Tercera edad', discapacidad: 'Persona con discapacidad' };

const redondear = (n) => Math.round(Number(n) * 100) / 100;
const numero = (n) => (n === null || n === undefined || n === '' || !Number.isFinite(Number(n)) ? null : Number(n));

/**
 * @param {object} boleto  tipo_pasajero (o tipo), precio y, si los trae la
 *                         consulta, tipo_nombre, descuento y precio_normal.
 * @param {{tipos?: object[], precioNormal?: number}} [opciones]
 *        tipos: filas de tipos_pasajero (codigo, nombre, descuento);
 *        precioNormal: el precio del viaje.
 * @returns {{tipo: string, precio: string, normal: string|null, porcentaje: number|null,
 *            conDescuento: boolean, tarifa: string, texto: string}}
 *   tarifa: solo los precios («$9.50 → $4.75 (50 %)» o «$9.50»);
 *   texto: el tipo y la tarifa.
 */
export function detalleTarifa(boleto = {}, { tipos = [], precioNormal } = {}) {
    const codigo = boleto?.tipo_pasajero ?? boleto?.tipo ?? 'normal';
    const fila = (Array.isArray(tipos) ? tipos : []).find((t) => t.codigo === codigo);
    const tipo = boleto?.tipo_nombre ?? fila?.nombre ?? NOMBRES_TIPO[codigo] ?? String(codigo);
    const descuento = numero(boleto?.descuento ?? fila?.descuento) ?? 0;
    const precio = numero(boleto?.precio) ?? 0;
    let normal = numero(boleto?.precio_normal ?? precioNormal);

    // Sin el precio del viaje, se deduce del descuento (si lo hay y no es 100 %).
    if (normal === null && descuento > 0 && descuento < 100) normal = redondear(precio * 100 / (100 - descuento));

    const conDescuento = normal !== null && normal > 0 && normal - precio >= 0.005;
    let porcentaje = null;
    if (conDescuento) {
        // El del tipo si cuadra con lo cobrado; si no (cambió el precio o el
        // descuento después), el que de verdad se aplicó.
        porcentaje = descuento > 0 && Math.abs(redondear(normal * (100 - descuento) / 100) - precio) < 0.005
            ? descuento
            : Math.round((1 - precio / normal) * 100);
    }

    const tarifa = conDescuento
        ? `${dinero(normal)} → ${dinero(precio)} (${porcentaje} %)`
        : dinero(precio);

    return {
        tipo,
        precio: dinero(precio),
        normal: conDescuento ? dinero(normal) : null,
        porcentaje,
        conDescuento,
        tarifa,
        texto: `${tipo} · ${tarifa}`
    };
}

/**
 * «Tercera edad · <s>$9.50</s> → <strong>$4.75</strong> (50 %)» para las tablas.
 * El lector de pantalla oye «tarifa normal» y «cobrado» (texto oculto).
 * @param {ReturnType<typeof detalleTarifa>} d
 */
export function nodoTarifa(d, clase = 'mp-tarifa') {
    const oculto = (texto) => {
        const s = document.createElement('span');
        s.className = 'visually-hidden';
        s.textContent = texto;
        return s;
    };
    const caja = document.createElement('span');
    caja.className = clase;
    caja.append(`${d.tipo} · `);
    if (d.conDescuento) {
        const normal = document.createElement('s');
        normal.className = 'text-muted';
        normal.textContent = d.normal;
        const cobrado = document.createElement('strong');
        cobrado.textContent = d.precio;
        caja.append(oculto('tarifa normal '), normal, ' → ', oculto('cobrado '), cobrado, ` (${d.porcentaje} %)`);
    } else {
        const cobrado = document.createElement('strong');
        cobrado.textContent = d.precio;
        caja.append(cobrado);
    }
    return caja;
}
