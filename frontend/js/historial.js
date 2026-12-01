// frontend/js/historial.js
// «Mis compras» del cliente (cambio 12, revisión final, parte 2): una tarjeta
// de una línea por compra (logo de la cooperativa, ruta, fecha y hora,
// asientos, total, estado) con su botón: «Subir comprobante» (y la cuenta
// regresiva de las 3 horas), «Ver boleto» o «Ver detalle». Los rechazos
// muestran el motivo. Se actualiza sola cuando el oficinista aprueba o
// rechaza un pago y cuando una reserva llega a 0.
// Solo el cliente compra (ROLES_COMPRADORES).

import { supabase } from './supabaseClient.js';
import { exigirRoles } from './guardas.js';
import { ROLES_COMPRADORES, RUTA_BUSCAR, rutaConFiltros } from './menus.js';
import { mostrarAlerta } from './alertas.js';
import { mensajeErrorBase } from './erroresBase.js';
import { fechaHoyEcuador } from './combos.js';
import { marcaDeCooperativa } from './marcaCooperativa.js';
import { crearLogoMarca, ponerVariablesMarca } from './marcaViaje.js';
import { ESTADOS_COMPRA, cuentaRegresiva, filaCompra, textoCuentaRegresiva } from './panelCliente.js';

const $ = (id) => document.getElementById(id);

function el(etiqueta, clase, texto) {
    const e = document.createElement(etiqueta);
    if (clase) e.className = clase;
    if (texto !== undefined) e.textContent = texto;
    return e;
}

function enlace(texto, href, clase, icono) {
    const a = el('a', clase);
    a.href = href;
    if (icono) {
        const i = el('i', `bi bi-${icono} me-1`);
        i.setAttribute('aria-hidden', 'true');
        a.append(i);
    }
    a.append(texto);
    return a;
}

function crearFila(compra, hoy) {
    const f = filaCompra(compra, hoy);
    const estado = ESTADOS_COMPRA[compra.estado] ?? { texto: compra.estado, clase: 'text-bg-secondary' };

    // Cambio 12: logo, nombre y colores de la cooperativa de cada compra.
    const marca = marcaDeCooperativa(compra.viaje?.bus?.cooperativa);
    const logo = crearLogoMarca(marca, 'mp-logo--sm');
    ponerVariablesMarca(logo, marca);

    const info = el('div', 'mp-cliente__fila-info');
    info.append(
        el('span', 'fw-semibold text-break', f.ruta),
        el('span', 'mp-cliente__fila-cuando small text-muted', [f.cuando, f.detalle].filter(Boolean).join(' · '))
    );

    const linea = el('span', 'd-flex flex-wrap align-items-center gap-2 small');
    linea.append(
        el('span', `badge ${estado.clase}`, estado.texto),
        el('span', 'text-muted text-break', `${marca.nombre} · ${compra.metodo_pago === 'deposito' ? 'Depósito' : 'Transferencia'}`)
    );
    info.append(linea);

    let boton;
    if (compra.estado === 'pendiente_comprobante') {
        const cuenta = el('span', 'mp-cliente__cuenta small fw-semibold');
        cuenta.dataset.vence = compra.vence_en ?? '';
        cuenta.setAttribute('role', 'timer');
        pintarCuenta(cuenta);
        info.append(cuenta);
        boton = enlace('Subir comprobante', `pago.html?compra_id=${encodeURIComponent(compra.id)}`, 'btn btn-warning btn-sm fw-semibold', 'upload');
    } else if (compra.estado === 'aprobada') {
        boton = enlace('Ver boleto', `boleto.html?compra_id=${encodeURIComponent(compra.id)}`, 'btn btn-success btn-sm', 'qr-code');
    } else {
        boton = enlace('Ver detalle', `boleto.html?compra_id=${encodeURIComponent(compra.id)}`, 'btn btn-outline-primary btn-sm');
    }

    if (compra.estado === 'rechazada') {
        info.append(el('span', 'small text-danger', f.motivo ? `Motivo: ${f.motivo}` : 'Rechazado sin motivo registrado.'));
    }

    const li = el('li', 'mp-cliente__fila');
    li.dataset.estado = compra.estado;
    li.append(logo, info, boton);
    return li;
}

/* ---------- Cuenta regresiva ---------- */

let recargandoPorVencer = false;

function pintarCuenta(nodo, ahora = Date.now()) {
    const cuenta = cuentaRegresiva(nodo.dataset.vence, ahora);
    nodo.textContent = textoCuentaRegresiva(cuenta) || 'Sube tu comprobante cuanto antes';
    nodo.classList.toggle('text-danger', Boolean(cuenta?.urgente || cuenta?.vencida));
    // Al llegar a 0 se vuelve a leer: mis_compras() la pasa a «vencida».
    if (cuenta?.vencida && !recargandoPorVencer) {
        recargandoPorVencer = true;
        setTimeout(() => { void cargarHistorial().finally(() => { recargandoPorVencer = false; }); }, 1500);
    }
}

function tic() {
    const ahora = Date.now();
    document.querySelectorAll('.mp-cliente__cuenta[data-vence]').forEach(n => pintarCuenta(n, ahora));
}

/* ---------- Carga ---------- */

async function cargarHistorial() {
    const lista = $('listaCompras');
    lista.setAttribute('aria-busy', 'true');

    try {
        // Solo las compras propias, de la más reciente a la más antigua.
        const { data, error } = await supabase.rpc('mis_compras');
        if (error) throw error;

        const compras = data ?? [];
        $('resumenCompras').textContent = `${compras.length} ${compras.length === 1 ? 'compra' : 'compras'}`;

        if (compras.length === 0) {
            const vacio = el('li', 'mp-vacio py-4');
            const i = el('i', 'bi bi-ticket-perforated');
            i.setAttribute('aria-hidden', 'true');
            vacio.append(i, el('strong', '', 'Aún no tienes compras'),
                enlace('Buscar viajes', `../${rutaConFiltros(RUTA_BUSCAR, window.location.search)}`, 'btn btn-primary btn-sm mt-2', 'search'));
            lista.replaceChildren(vacio);
            return;
        }

        const hoy = fechaHoyEcuador();
        lista.replaceChildren(...compras.map(compra => crearFila(compra, hoy)));
    } catch (error) {
        console.error('No se pudo cargar el historial:', error);
        lista.replaceChildren(el('li', 'text-danger py-3 text-center', 'No se pudo cargar tu historial. Inténtalo de nuevo más tarde.'));
        mostrarAlerta(mensajeErrorBase(error, 'cargar el historial'), 'danger');
    } finally {
        lista.setAttribute('aria-busy', 'false');
    }
}

let recargaPendiente = null;
function recargarEnUnMomento() {
    clearTimeout(recargaPendiente);
    recargaPendiente = setTimeout(cargarHistorial, 400);
}

/** Cuando el oficinista aprueba o rechaza un pago, la lista se actualiza sola. */
async function escucharMisCompras() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    supabase
        .channel(`mis-compras-historial-${user.id}`)
        .on('postgres_changes',
            { event: 'UPDATE', schema: 'public', table: 'compras', filter: `comprador_id=eq.${user.id}` },
            recargarEnUnMomento)
        .subscribe();
}

async function iniciar() {
    // Cambio 12: solo el cliente compra.
    const rol = await exigirRoles(ROLES_COMPRADORES);
    if (!rol) return;

    $('btnActualizar').addEventListener('click', cargarHistorial);
    await cargarHistorial();
    setInterval(tic, 1000);
    escucharMisCompras().catch(error => console.warn('Sin aviso en vivo de tus compras:', error));
}

iniciar();
