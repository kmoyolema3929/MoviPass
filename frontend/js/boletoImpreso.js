// frontend/js/boletoImpreso.js
// Boleto con código QR (cambio 4), el mismo para la ventanilla, la bandeja
// de comprobantes y el cliente. El QR lleva el código único del boleto
// (boletos.codigo), que es lo que valida el usuario bus.
//
// datosBoleto() no usa el DOM (se prueba con node --test). Para dibujar el
// QR la página debe cargar qrcodejs:
//   <script src="https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js"></script>
// y la hoja de estilos css/boleto.css (también para imprimir).

import { dinero, formatearFecha, formatearHora } from './validaciones.js';
import { iniciales, marcaDeCooperativa } from './marcaCooperativa.js';
import { detalleTarifa } from './tarifaPasajero.js';
import { horaLlegadaBoleto } from './duracionViaje.js';

export const ORIGENES_VENTA = {
    APP: 'Compra en la aplicación',
    OFICINA: 'Venta en ventanilla',
    EN_RUTA: 'Venta en ruta'
};

/**
 * Textos del boleto.
 * @param {object} boleto  codigo, numero_asiento, pasajero (o pasajero_nombres y
 *                         pasajero_apellidos), cedula (o pasajero_cedula), tipo
 *                         (o tipo_pasajero), precio.
 * @param {object} viaje   origen, destino, fecha, hora, bus (número o placa), cooperativa
 *                         (nombre) y, opcional, marca: la cooperativa de mis_compras()
 *                         ({ logo_url, color_primario, color_secundario }) para el
 *                         logo y los colores (cambio 12). Sin marca, el boleto usa
 *                         los colores de la página.
 *                         precio (opcional, cambio 12): el precio del viaje (tarifa
 *                         normal); con él, si hubo descuento, el precio sale como
 *                         «$9.50 → $4.75 (50 %)» (tarifaPasajero.js).
 *                         llegada (opcional, cambio 12): {hora, diaSiguiente} de
 *                         llegadas_de_viajes(); sin ella no sale la fila.
 * @param {{tipos?: object[], origen?: string}} [opciones]
 */
export function datosBoleto(boleto = {}, viaje = {}, { tipos = [], origen = '' } = {}) {
    const tipo = boleto.tipo ?? boleto.tipo_pasajero ?? 'normal';
    const pasajero = boleto.pasajero
        ?? `${boleto.pasajero_nombres ?? ''} ${boleto.pasajero_apellidos ?? ''}`.trim();
    const conTarifa = viaje.precio !== undefined && viaje.precio !== null && viaje.precio !== '';
    const detalle = conTarifa ? detalleTarifa({ ...boleto, tipo_pasajero: tipo }, { tipos, precioNormal: viaje.precio }) : null;

    return {
        codigo: String(boleto.codigo ?? ''),
        ruta: viaje.origen && viaje.destino ? `${viaje.origen} → ${viaje.destino}` : '—',
        fecha: viaje.fecha ? formatearFecha(viaje.fecha) : '—',
        hora: viaje.hora ? formatearHora(viaje.hora) : '—',
        // Cambio 12: «16:00» o «05:00 del día siguiente»; '' si la frecuencia no tiene duración.
        llegada: horaLlegadaBoleto(viaje.llegada),
        bus: viaje.bus ? String(viaje.bus) : '—',
        cooperativa: viaje.cooperativa ?? '',
        asiento: String(boleto.numero_asiento ?? '—'),
        pasajero: pasajero || '—',
        cedula: boleto.cedula ?? boleto.pasajero_cedula ?? '—',
        tarifa: tipos.find((t) => t.codigo === tipo)?.nombre ?? NOMBRES_TARIFA[tipo] ?? tipo,
        precio: detalle?.tarifa ?? dinero(boleto.precio ?? 0),
        origen: ORIGENES_VENTA[origen] ?? '',
        ...(viaje.marca
            ? { marca: marcaDeCooperativa({ ...viaje.marca, nombre: viaje.cooperativa || viaje.marca.nombre }) }
            : {})
    };
}

/** Nombres de las tarifas si no se cargó tipos_pasajero. */
export const NOMBRES_TARIFA = { normal: 'Adulto', nino: 'Niño', tercera_edad: 'Tercera edad' };

function el(etiqueta, clase, texto) {
    const nodo = document.createElement(etiqueta);
    if (clase) nodo.className = clase;
    if (texto !== undefined) nodo.textContent = texto;
    return nodo;
}

/** Tamaño del QR: el normal y el grande del boleto del cliente (cambio 12). */
export const TAMANO_QR = 160;
export const TAMANO_QR_GRANDE = 240;

/** Dibuja el QR del código dentro del contenedor (o el código en texto si falta la librería). */
export function dibujarQR(contenedor, codigo, tamano = TAMANO_QR) {
    contenedor.replaceChildren();

    if (typeof globalThis.QRCode !== 'function') {
        contenedor.appendChild(el('div', 'small text-muted', 'No se pudo cargar el generador de QR. Usa el código.'));
        return;
    }

    new globalThis.QRCode(contenedor, {
        text: codigo,
        width: tamano,
        height: tamano,
        colorDark: '#000000',
        colorLight: '#ffffff',
        correctLevel: globalThis.QRCode.CorrectLevel.H
    });
}

/** Descarga el QR dibujado como imagen PNG. */
export function descargarQR(contenedor, codigo) {
    const canvas = contenedor.querySelector('canvas');
    const imagen = contenedor.querySelector('img');
    const url = canvas ? canvas.toDataURL('image/png') : imagen?.src;
    if (!url) return;

    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = `boleto_${codigo}.png`;
    enlace.click();
}

/**
 * Tarjeta del boleto lista para imprimir (una por hoja al imprimir).
 * @param {ReturnType<typeof datosBoleto>} d
 * @param {{descargar?: boolean, grande?: boolean}} [opciones]
 *   grande (cambio 12, revisión final): QR de 240 px para el boleto del cliente.
 */
export function crearBoletoImpreso(d, { descargar = false, grande = false } = {}) {
    const caja = el('article', grande ? 'boleto-qr boleto-qr--grande' : 'boleto-qr');
    caja.setAttribute('aria-label', `Boleto ${d.codigo}`);

    // Cambio 12: logo, nombre y colores de la cooperativa del viaje.
    if (d.marca) {
        for (const [nombre, valor] of Object.entries(d.marca.variables)) caja.style.setProperty(nombre, valor);
    }
    const textoIniciales = d.marca?.iniciales ?? iniciales(d.cooperativa);
    const logo = el('span', 'mp-logo');
    logo.setAttribute('aria-hidden', 'true');
    if (d.marca?.logoUrl) {
        const img = el('img');
        img.src = d.marca.logoUrl;
        img.alt = '';
        img.addEventListener('error', () => { logo.textContent = textoIniciales; });
        logo.appendChild(img);
    } else {
        logo.textContent = textoIniciales;
    }
    const coop = el('div', 'boleto-qr__coop');
    coop.append(logo, el('div', 'boleto-qr__cooperativa', d.cooperativa || 'MoviPass'));

    const cabecera = el('div', 'boleto-qr__cabecera');
    cabecera.append(coop, el('div', 'boleto-qr__marca', 'MoviPass'));

    const cuerpo = el('div', 'boleto-qr__cuerpo');

    const datos = el('dl', 'boleto-qr__datos');
    [
        ['Ruta', d.ruta],
        ['Fecha', d.fecha],
        ['Hora de salida', d.hora],
        ...(d.llegada ? [['Llegada aprox.', d.llegada]] : []),
        ['Bus', d.bus],
        ['Pasajero', d.pasajero],
        ['Cédula', d.cedula],
        ['Tarifa', d.tarifa],
        ['Precio', d.precio]
    ].forEach(([etiqueta, valor]) => datos.append(el('dt', '', etiqueta), el('dd', '', valor)));

    const lado = el('div', 'boleto-qr__lado');
    const asiento = el('div', 'boleto-qr__asiento');
    asiento.append(el('span', 'boleto-qr__etiqueta', 'Asiento'), el('strong', '', d.asiento));
    const qr = el('div', 'boleto-qr__qr');
    lado.append(asiento, qr, el('div', 'boleto-qr__codigo', d.codigo));

    cuerpo.append(datos, lado);
    caja.append(cabecera, cuerpo);

    if (d.origen) caja.appendChild(el('div', 'boleto-qr__pie', `${d.origen} · Presenta este código al abordar.`));

    if (descargar) {
        const boton = el('button', 'btn btn-outline-primary btn-sm mt-2 no-imprimir', 'Descargar QR');
        boton.type = 'button';
        boton.addEventListener('click', () => descargarQR(qr, d.codigo));
        caja.appendChild(boton);
    }

    // El QR se dibuja cuando la tarjeta ya está en la página.
    queueMicrotask(() => dibujarQR(qr, d.codigo, grande ? TAMANO_QR_GRANDE : TAMANO_QR));
    return caja;
}
