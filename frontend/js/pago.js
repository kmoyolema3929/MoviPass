// frontend/js/pago.js
// Pago de una compra con transferencia o depósito (cambio 12, revisión final,
// parte 2):
//  - Cuenta regresiva de las 3 horas para subir el comprobante; al llegar a 0
//    se vuelve a leer la compra (mis_compras() la pasa a «vencida»).
//  - 1. A dónde pagar: la cuenta de la cooperativa con datos_pago_de_compra()
//    (solo la compra propia que espera el comprobante). Si la cooperativa no
//    la registró: «Paga en su ventanilla».
//  - 2. Comprobante: «Tomar foto» (cámara del teléfono, capture) o «Elegir
//    archivo», vista previa, tipo y tamaño revisados junto al campo. Una foto
//    de más de 5 MB se reduce antes de rechazarla.
//  - Al enviar, se queda en la página con lo que sigue: «El oficinista
//    revisará tu pago».
// Solo el cliente compra (ROLES_COMPRADORES).

import { supabase } from './supabaseClient.js';
import { exigirRoles } from './guardas.js';
import { ROLES_COMPRADORES } from './menus.js';
import { mostrarAlerta } from './alertas.js';
import { dinero, formatearFecha, formatearHora } from './validaciones.js';
import { fechaHoraEcuador } from './reglasOperacion.js';
import {
    ACEPTA_COMPROBANTE, convieneReducir, medidasReducidas, revisarComprobante, textoTamano, tipoDeComprobante
} from './reglasCompra.js';
import { MENSAJE_SIN_CUENTA, esImagenComprobante, filasCuentaPago, textoParaCopiar } from './reglasCuentaPago.js';
import { cuentaRegresiva, textoCuentaRegresiva } from './panelCliente.js';
import { mensajeErrorBase } from './erroresBase.js';
import { mostrarMarcaViaje } from './marcaViaje.js';

const $ = (id) => document.getElementById(id);

let compra = null;
let compraId = null;
let archivoElegido = null;
let urlVista = '';
let reloj = null;

function el(etiqueta, clase, texto) {
    const e = document.createElement(etiqueta);
    if (clase) e.className = clase;
    if (texto !== undefined) e.textContent = texto;
    return e;
}

function icono(nombre) {
    const i = el('i', `bi bi-${nombre}`);
    i.setAttribute('aria-hidden', 'true');
    return i;
}

function nombreEstado(estado) {
    return {
        pendiente_comprobante: 'Esperando comprobante',
        pendiente_validacion: 'Comprobante en validación',
        aprobada: 'Pago aprobado',
        rechazada: 'Pago rechazado',
        vencida: 'Reserva vencida',
    }[estado] ?? estado;
}

function textoFechaHora(valor) {
    if (!valor) return '—';
    try {
        return fechaHoraEcuador(valor) || '—';
    } catch {
        return String(valor);
    }
}

function listaDatos(filas) {
    const dl = el('dl', 'row mb-0');
    filas.forEach(([etiqueta, valor]) => {
        dl.append(el('dt', 'col-5 col-sm-4', etiqueta), el('dd', 'col-7 col-sm-8 text-break', valor));
    });
    return dl;
}

/* ---------- Resumen ---------- */

function renderizarCompra() {
    const { viaje } = compra;
    const frecuencia = viaje?.frecuencia;
    const asientos = (compra.boletos ?? []).map(b => b.numero_asiento).sort((a, b) => Number(a) - Number(b)).join(', ');

    $('resumenCompra').replaceChildren(listaDatos([
        ['Ruta', frecuencia ? `${frecuencia.origen} → ${frecuencia.destino}` : '—'],
        ['Fecha', viaje ? formatearFecha(viaje.fecha) : '—'],
        ['Hora', frecuencia ? formatearHora(frecuencia.hora) : '—'],
        ['Cooperativa', viaje?.bus?.cooperativa?.nombre ?? '—'],
        ['Método de pago', compra.metodo_pago === 'deposito' ? 'Depósito' : 'Transferencia'],
        ['Asientos', asientos || '—'],
        ['Total', dinero(compra.total)],
        ['Estado', nombreEstado(compra.estado)],
    ]));
    $('totalPagar').textContent = dinero(compra.total);
}

async function cargarCompra() {
    const { data, error } = await supabase.rpc('mis_compras', { p_compra_id: compraId });
    if (error) throw error;
    const encontrada = Array.isArray(data) ? data[0] : null;
    if (!encontrada) throw new Error('No se encontró la compra.');
    compra = encontrada;
}

/* ---------- Cuenta regresiva ---------- */

function pintarReloj() {
    const caja = $('cuentaRegresiva');
    const cuenta = compra?.estado === 'pendiente_comprobante' ? cuentaRegresiva(compra.vence_en) : null;
    caja.hidden = !cuenta;
    if (!cuenta) return;

    $('textoCuentaRegresiva').textContent = textoCuentaRegresiva(cuenta);
    $('detalleCuentaRegresiva').textContent = cuenta.vencida
        ? ''
        : `Si no lo subes antes del ${textoFechaHora(compra.vence_en)}, la reserva vence y los asientos se liberan.`;
    caja.classList.toggle('mp-aviso--aviso', !cuenta.urgente && !cuenta.vencida);
    caja.classList.toggle('mp-aviso--peligro', cuenta.urgente || cuenta.vencida);

    if (cuenta.vencida) {
        clearInterval(reloj);
        reloj = null;
        // mis_compras() la pasa a «vencida»: se vuelve a dibujar con su estado.
        setTimeout(() => void recargarCompra(), 1500);
    }
}

function iniciarReloj() {
    clearInterval(reloj);
    reloj = null;
    pintarReloj();
    if (compra?.estado === 'pendiente_comprobante' && compra.vence_en) reloj = setInterval(pintarReloj, 1000);
}

async function recargarCompra() {
    try {
        await cargarCompra();
        renderizarCompra();
        ajustarFormulario();
        iniciarReloj();
    } catch (error) {
        console.error('No se pudo actualizar la compra:', error);
    }
}

/* ---------- 1. A dónde pagar ---------- */

async function cargarCuenta() {
    const caja = $('datosCuenta');
    const { data, error } = await supabase.rpc('datos_pago_de_compra', { p_compra_id: compra.id });

    if (error) {
        console.error('No se pudieron cargar los datos de la cuenta:', error);
        caja.replaceChildren(el('p', 'text-danger mb-0', mensajeErrorBase(error, 'cargar la cuenta de la cooperativa')));
        return;
    }

    if (!data?.registrada) {
        const aviso = el('div', 'mp-aviso mp-aviso--aviso');
        aviso.append(icono('shop'), el('span', '', MENSAJE_SIN_CUENTA));
        caja.replaceChildren(aviso);
        return;
    }

    const copiar = el('button', 'btn btn-outline-primary btn-sm mt-3');
    copiar.type = 'button';
    copiar.append(icono('clipboard me-1'), 'Copiar datos');
    copiar.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(`${textoParaCopiar(data)}\nValor: ${dinero(data.total)}`);
            copiar.replaceChildren(icono('clipboard-check me-1'), 'Copiado');
            setTimeout(() => copiar.replaceChildren(icono('clipboard me-1'), 'Copiar datos'), 2500);
        } catch {
            mostrarAlerta('No se pudo copiar. Escribe los datos a mano.', 'warning');
        }
    });

    const cuenta = el('div', 'mp-pago__cuenta');
    cuenta.append(listaDatos(filasCuentaPago(data)));
    caja.replaceChildren(cuenta, copiar);
}

/* ---------- Estado de la compra ---------- */

function ajustarFormulario() {
    const pendiente = compra.estado === 'pendiente_comprobante';
    const aviso = $('avisoEstado');
    $('pasosPago').hidden = !pendiente;

    if (pendiente) {
        aviso.classList.add('d-none');
        return;
    }

    aviso.classList.remove('d-none');
    aviso.replaceChildren(el('p', 'mb-2', `Esta compra está en estado: ${nombreEstado(compra.estado)}. Ya no admite un comprobante nuevo.`));

    if (compra.estado === 'rechazada' && compra.motivo_rechazo) {
        aviso.appendChild(el('p', 'alert alert-danger small', `Motivo del rechazo: ${compra.motivo_rechazo}`));
    }

    const enlace = el('a', 'btn btn-outline-primary btn-sm', 'Ver el detalle de mi compra');
    enlace.href = `boleto.html?compra_id=${encodeURIComponent(compra.id)}`;
    aviso.appendChild(enlace);
}

/* ---------- 2. Comprobante ---------- */

function ponerError(problema) {
    $('errorComprobante').textContent = problema;
    $('btnTomarFoto').classList.toggle('is-invalid', Boolean(problema));
    $('btnElegirArchivo').classList.toggle('is-invalid', Boolean(problema));
    $('comprobante').setAttribute('aria-invalid', problema ? 'true' : 'false');
}

/** Reduce una foto grande a JPEG (lado máximo 2000 px). Si no se puede, devuelve la original. */
async function reducirFoto(archivo) {
    try {
        const imagen = await createImageBitmap(archivo);
        const { ancho, alto } = medidasReducidas(imagen.width, imagen.height);
        const lienzo = document.createElement('canvas');
        lienzo.width = ancho;
        lienzo.height = alto;
        lienzo.getContext('2d').drawImage(imagen, 0, 0, ancho, alto);
        imagen.close?.();
        const blob = await new Promise(resolver => lienzo.toBlob(resolver, 'image/jpeg', 0.85));
        if (!blob) return archivo;
        const nombre = String(archivo.name || 'comprobante').replace(/\.[^.]+$/, '') + '.jpg';
        return new File([blob], nombre, { type: 'image/jpeg' });
    } catch (error) {
        console.warn('No se pudo reducir la foto:', error);
        return archivo;
    }
}

function pintarVistaPrevia() {
    const caja = $('vistaPrevia');
    if (urlVista) URL.revokeObjectURL(urlVista);
    urlVista = '';

    if (!archivoElegido) {
        caja.hidden = true;
        caja.replaceChildren();
        return;
    }

    const datos = el('div', 'mp-pago__vista-datos');
    datos.append(
        el('span', 'fw-semibold text-break', archivoElegido.name || 'Comprobante'),
        el('span', 'small text-muted', textoTamano(archivoElegido.size))
    );

    const quitar = el('button', 'btn btn-link btn-sm text-danger px-0', 'Quitar');
    quitar.type = 'button';
    quitar.addEventListener('click', () => {
        archivoElegido = null;
        $('comprobante').value = '';
        $('comprobanteCamara').value = '';
        ponerError('');
        pintarVistaPrevia();
        $('btnTomarFoto').focus();
    });
    datos.append(quitar);

    let muestra;
    if (esImagenComprobante(archivoElegido.type)) {
        urlVista = URL.createObjectURL(archivoElegido);
        muestra = el('img', 'mp-pago__miniatura');
        muestra.src = urlVista;
        muestra.alt = 'Vista previa del comprobante';
    } else {
        muestra = el('span', 'mp-pago__miniatura mp-pago__miniatura--pdf');
        muestra.append(icono('file-earmark-pdf'));
    }

    caja.replaceChildren(muestra, datos);
    caja.hidden = false;
}

async function elegirArchivo(input) {
    let archivo = input.files?.[0] ?? null;
    if (!archivo) return;

    if (convieneReducir(archivo)) {
        $('ayudaComprobante').textContent = 'Reduciendo la foto…';
        archivo = await reducirFoto(archivo);
        $('ayudaComprobante').textContent = 'JPG, PNG, WebP o PDF. Máximo 5 MB.';
    }

    const problema = revisarComprobante(archivo);
    ponerError(problema);
    archivoElegido = problema ? null : archivo;
    if (problema) input.value = '';
    pintarVistaPrevia();
}

let subiendo = false;

async function subirComprobante(evento) {
    evento.preventDefault();
    if (subiendo) return;

    const problema = revisarComprobante(archivoElegido);
    ponerError(problema);
    if (problema) {
        $('btnTomarFoto').focus();
        return;
    }

    const boton = $('btnSubirPago');
    const textoOriginal = boton.textContent;
    subiendo = true;
    boton.disabled = true;
    boton.textContent = 'Enviando comprobante...';

    try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) throw new Error('Debes iniciar sesión.');

        const nombreSeguro = String(archivoElegido.name || 'comprobante').replace(/[^\w.\-]+/g, '_');
        const ruta = `${user.id}/${compra.id}/${Date.now()}_${nombreSeguro}`;

        const { error: errorSubida } = await supabase.storage
            .from('comprobantes')
            .upload(ruta, archivoElegido, { contentType: tipoDeComprobante(archivoElegido), upsert: false });
        if (errorSubida) throw Object.assign(errorSubida, { deStorage: true });

        const { error: errorRegistro } = await supabase.rpc('registrar_comprobante', {
            p_compra_id: compra.id,
            p_ruta: ruta,
        });
        if (errorRegistro) throw errorRegistro;

        sessionStorage.setItem('compraActual', JSON.stringify({ id: compra.id, total: Number(compra.total), vence_en: null }));
        mostrarEnviado();
    } catch (error) {
        console.error('No se pudo subir el comprobante:', error);
        mostrarAlerta(mensajeErrorComprobante(error), 'danger');
        boton.disabled = false;
        boton.textContent = textoOriginal;
        subiendo = false;
    }
}

/** Lo que sigue, en la misma página (sin redirigir sola). */
function mostrarEnviado() {
    clearInterval(reloj);
    $('cuentaRegresiva').hidden = true;
    $('pasosPago').hidden = true;
    $('enlaceVerCompra').href = `boleto.html?compra_id=${encodeURIComponent(compra.id)}`;
    const listo = $('pagoEnviado');
    listo.hidden = false;
    listo.focus();
}

/** Mensaje claro para los errores del almacenamiento y de registrar_comprobante. */
function mensajeErrorComprobante(error) {
    const estado = Number(error?.statusCode ?? error?.status ?? 0);
    const texto = String(error?.message ?? '');

    if (error?.deStorage) {
        if (estado === 413 || /maximum allowed size|too large/i.test(texto)) return 'El archivo supera el máximo de 5 MB.';
        if (estado === 415 || /mime type|not supported/i.test(texto)) {
            return 'El comprobante debe ser una imagen JPG, PNG o WebP, o un PDF.';
        }
        if (estado === 403 || /row-level security|unauthorized/i.test(texto)) {
            return 'No tienes permiso para subir este comprobante. Vuelve a iniciar sesión.';
        }
    }

    return mensajeErrorBase(error, 'subir el comprobante');
}

/* ---------- Inicio ---------- */

async function iniciar() {
    // Cambio 12: solo el cliente compra.
    const rol = await exigirRoles(ROLES_COMPRADORES);
    if (!rol) return;

    const params = new URLSearchParams(window.location.search);
    compraId = params.get('compra_id');

    if (!compraId) {
        try {
            compraId = JSON.parse(sessionStorage.getItem('compraActual') || 'null')?.id ?? null;
        } catch {
            compraId = null;
        }
    }

    if (!compraId) {
        mostrarAlerta('No se indicó la compra. Revisa tu historial de compras.', 'danger');
        $('pasosPago').hidden = true;
        $('resumenCompra').replaceChildren(
            Object.assign(el('a', 'btn btn-primary btn-sm', 'Ir a mis compras'), { href: 'historial.html' })
        );
        return;
    }

    $('comprobante').accept = ACEPTA_COMPROBANTE;
    $('btnTomarFoto').addEventListener('click', () => $('comprobanteCamara').click());
    $('btnElegirArchivo').addEventListener('click', () => $('comprobante').click());
    $('comprobanteCamara').addEventListener('change', () => void elegirArchivo($('comprobanteCamara')));
    $('comprobante').addEventListener('change', () => void elegirArchivo($('comprobante')));
    $('formPago').addEventListener('submit', subirComprobante);

    try {
        await cargarCompra();
        // Cambio 12: la marca de la cooperativa del viaje (de mis_compras()).
        if (compra.viaje?.bus?.cooperativa) mostrarMarcaViaje($('marcaViaje'), compra.viaje.bus.cooperativa);
        renderizarCompra();
        ajustarFormulario();
        iniciarReloj();
        if (compra.estado === 'pendiente_comprobante') await cargarCuenta();
    } catch (error) {
        console.error('No se pudo cargar la compra:', error);
        mostrarAlerta(mensajeErrorBase(error, 'cargar la compra'), 'danger');
        $('pasosPago').hidden = true;
        $('resumenCompra').replaceChildren();
    }
}

iniciar();
