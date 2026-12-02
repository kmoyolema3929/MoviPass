// frontend/js/boletoPdf.js
// «Descargar PDF» del boleto del cliente (cambio 12, revisión final, parte 2).
// Un boleto por hoja (A5 vertical): cabecera con el color, el logo y el
// nombre de la cooperativa y «MoviPass»; ruta, fecha, hora, bus, pasajero,
// cédula, tarifa y precio; asiento grande; el QR y su código en texto.
// Usa jsPDF (la página carga jspdf.umd.min.js, como el reporte del usuario bus).
// Las funciones de arriba no usan el DOM (tests/boletoPdf.test.cjs).

/** Los tipos de letra de jsPDF no tienen «→»: se cambia por «–». */
export function textoPdf(texto) {
    return String(texto ?? '').replace(/\s*→\s*/g, ' – ').replace(/[^\S\n]+/g, ' ').trim();
}

/** #rrggbb -> [r, g, b] (o el color de respaldo si no es válido). */
export function colorRgb(hex, respaldo = [13, 110, 253]) {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex ?? '').trim());
    return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : respaldo;
}

/** Filas de datos del boleto (las mismas del boleto en pantalla). */
export function filasPdf(d) {
    return [
        ['Fecha', d.fecha],
        ['Hora de salida', d.hora],
        ...(d.llegada ? [['Llegada aprox.', d.llegada]] : []),
        ['Bus', d.bus],
        ['Pasajero', d.pasajero],
        ['Cédula', d.cedula],
        ['Tarifa', d.tarifa],
        ['Precio', d.precio]
    ].map(([etiqueta, valor]) => [etiqueta, textoPdf(valor || '—')]);
}

/** Nombre del archivo: boleto_<código>.pdf o boletos_<código del primero>.pdf. */
export function nombreArchivoPdf(boletos) {
    const codigo = String(boletos?.[0]?.codigo ?? 'movipass').replace(/[^\w-]+/g, '');
    return `${boletos?.length > 1 ? 'boletos' : 'boleto'}_${codigo || 'movipass'}.pdf`;
}

/* ---------- Con DOM ---------- */

/** Imagen (logo) como data URL PNG, o '' si no se puede cargar (CORS, red...). */
async function imagenComoDataUrl(url, espera = 4000) {
    if (!url) return '';
    try {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        const cargada = new Promise((resolver, rechazar) => {
            img.onload = resolver;
            img.onerror = rechazar;
            setTimeout(rechazar, espera);
        });
        img.src = url;
        await cargada;
        const lienzo = document.createElement('canvas');
        lienzo.width = img.naturalWidth || 128;
        lienzo.height = img.naturalHeight || 128;
        const ctx = lienzo.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, lienzo.width, lienzo.height);
        ctx.drawImage(img, 0, 0);
        return lienzo.toDataURL('image/png');
    } catch {
        return '';
    }
}

/** QR ya dibujado en la tarjeta del boleto (canvas o img de qrcodejs). */
function qrComoDataUrl(tarjeta) {
    const canvas = tarjeta?.querySelector('.boleto-qr__qr canvas');
    if (canvas) return canvas.toDataURL('image/png');
    const img = tarjeta?.querySelector('.boleto-qr__qr img');
    return img?.src?.startsWith('data:image') ? img.src : '';
}

/**
 * Descarga los boletos en un PDF.
 * @param {{datos: object, tarjeta: HTMLElement}[]} boletos  datosBoleto() y su tarjeta en pantalla (para el QR)
 * @returns {Promise<boolean>} false si falta jsPDF.
 */
export async function descargarBoletosPdf(boletos) {
    const JsPDF = globalThis.jspdf?.jsPDF;
    if (typeof JsPDF !== 'function' || !boletos?.length) return false;

    const doc = new JsPDF({ unit: 'mm', format: 'a5', orientation: 'portrait' });
    const ancho = doc.internal.pageSize.getWidth();
    const margen = 10;
    const logos = new Map();

    for (const [indice, { datos: d, tarjeta }] of boletos.entries()) {
        if (indice > 0) doc.addPage();

        // Cabecera con el color de la cooperativa.
        const fondo = colorRgb(d.marca?.variables?.['--mp-marca']);
        const texto = colorRgb(d.marca?.variables?.['--mp-marca-texto'], [255, 255, 255]);
        doc.setFillColor(...fondo);
        doc.rect(0, 0, ancho, 24, 'F');

        let x = margen;
        const urlLogo = d.marca?.logoUrl ?? '';
        if (!logos.has(urlLogo)) logos.set(urlLogo, await imagenComoDataUrl(urlLogo));
        const logo = logos.get(urlLogo);
        doc.setFillColor(255, 255, 255);
        doc.roundedRect(x, 5, 14, 14, 2, 2, 'F');
        if (logo) {
            doc.addImage(logo, 'PNG', x + 1, 6, 12, 12);
        } else {
            doc.setTextColor(33, 37, 41);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(10);
            doc.text(textoPdf(d.marca?.iniciales ?? 'MP'), x + 7, 13.5, { align: 'center' });
        }
        x += 18;

        doc.setTextColor(...texto);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.text(doc.splitTextToSize(textoPdf(d.cooperativa || 'MoviPass'), ancho - x - 30)[0], x, 13.5);
        doc.setFontSize(10);
        doc.text('MoviPass', ancho - margen, 13.5, { align: 'right' });

        // Ruta.
        doc.setTextColor(33, 37, 41);
        doc.setFontSize(16);
        doc.text(doc.splitTextToSize(textoPdf(d.ruta), ancho - 2 * margen), margen, 36);

        // Datos a la izquierda; asiento a la derecha.
        let y = 48;
        for (const [etiqueta, valor] of filasPdf(d)) {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8);
            doc.setTextColor(108, 117, 125);
            doc.text(etiqueta, margen, y);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(10.5);
            doc.setTextColor(33, 37, 41);
            doc.text(doc.splitTextToSize(valor, 80)[0], margen, y + 4.5);
            y += 10.5;
        }

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(108, 117, 125);
        doc.text('Asiento', ancho - margen - 15, 48, { align: 'center' });
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(28);
        doc.setTextColor(33, 37, 41);
        doc.text(textoPdf(d.asiento), ancho - margen - 15, 60, { align: 'center' });

        // QR grande y su código.
        const qr = qrComoDataUrl(tarjeta);
        const lado = 62;
        const qrY = 126;
        if (qr) {
            doc.addImage(qr, 'PNG', (ancho - lado) / 2, qrY, lado, lado);
        } else {
            doc.setFontSize(9);
            doc.text('Presenta el código al abordar.', ancho / 2, qrY + lado / 2, { align: 'center' });
        }
        doc.setFont('courier', 'bold');
        doc.setFontSize(14);
        doc.text(textoPdf(d.codigo), ancho / 2, qrY + lado + 7, { align: 'center', charSpace: 0.6 });

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(108, 117, 125);
        doc.text(textoPdf(`${d.origen ? `${d.origen} · ` : ''}Presenta este código QR al abordar el bus.`), ancho / 2, 204, { align: 'center' });
    }

    doc.save(nombreArchivoPdf(boletos.map(b => b.datos)));
    return true;
}
