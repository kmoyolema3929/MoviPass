// frontend/js/inicioCliente.js
// Panel del cliente (cambio 12, revisión final, parte 1). Dibuja lo que
// calcula panelCliente.js con los datos de mis_compras():
//  1. «Hola, {nombre}» y la fecha.
//  2. Tu próximo viaje (fecha, hora, ruta, asientos y «Ver boleto»), con el
//     logo y los colores de su cooperativa.
//  3. Cifras (como «Hoy» del gerente).
//  4. Compras que esperan comprobante (con la cuenta regresiva y «Subir
//     comprobante»), por aprobar y rechazadas (con el motivo).
// Se actualiza sola cuando un oficinista aprueba o rechaza un pago (Realtime
// de compras, solo las propias) y cuando una reserva llega a 0.
// Los avisos están solo en la campana del marco (diseno.js).

import { exigirRoles } from './guardas.js';
import { supabase } from './supabaseClient.js';
import { obtenerPerfilPropio } from './auth.js';
import { mensajeErrorBase } from './erroresBase.js';
import { fechaHoyEcuador } from './combos.js';
import { horaEcuador } from './reglasOperacion.js';
import { marcaDeCooperativa } from './marcaCooperativa.js';
import { crearLogoMarca, ponerVariablesMarca } from './marcaViaje.js';
import { fechaLarga } from './panelGerente.js';
import { RUTA_BUSCAR, primerNombre, rutaConFiltros } from './menus.js';
import {
    ESTADOS_COMPRA, MAX_POR_LISTA, asientosDeCompra, cifrasCliente, comprasDelPanel, cuandoDeCompra,
    cuentaRegresiva, enlaceBoleto, enlaceSubirComprobante, filaCompra, proximoViaje, rutaDeCompra,
    textoCuentaRegresiva
} from './panelCliente.js';

const $ = (id) => document.getElementById(id);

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

function enlaceBoton(texto, href, clase, nombreIcono) {
    const a = el('a', clase);
    a.href = href;
    if (nombreIcono) a.append(icono(`${nombreIcono} me-1`));
    a.append(texto);
    return a;
}

/**
 * «Buscar viajes» (encabezado y «No tienes viajes próximos»): la misma
 * búsqueda de la portada, con los filtros que vengan en la dirección.
 */
const enlaceBuscar = () => `../${rutaConFiltros(RUTA_BUSCAR, window.location.search)}`;

const ahoraEcuador = () => ({ hoy: fechaHoyEcuador(), hora: horaEcuador(), ahora: Date.now() });

/* ---------- 2. Tu próximo viaje ---------- */

function pintarProximo(compras, ahora) {
    const caja = $('proximoViaje');
    const compra = proximoViaje(compras, ahora);

    if (!compra) {
        const vacio = el('div', 'mp-tarjeta mp-vacio py-4');
        vacio.append(
            icono('calendar-x'),
            el('strong', '', 'No tienes viajes próximos'),
            el('p', 'small mb-0', 'Cuando un oficinista apruebe tu pago, tu viaje aparecerá aquí.'),
            enlaceBoton('Buscar viajes', enlaceBuscar(), 'btn btn-primary btn-sm mt-3 d-inline-block', 'search')
        );
        caja.replaceChildren(vacio);
        return;
    }

    const marca = marcaDeCooperativa(compra.viaje?.bus?.cooperativa);
    const tarjeta = el('article', 'mp-tarjeta mp-cliente__proximo');
    ponerVariablesMarca(tarjeta, marca);

    const coop = el('div', 'd-flex align-items-center gap-2 mb-2');
    coop.append(crearLogoMarca(marca, 'mp-logo--sm'), el('span', 'fw-semibold small text-break', marca.nombre));

    const asientos = asientosDeCompra(compra);
    const datos = el('div', 'mp-cliente__proximo-datos');
    datos.append(
        el('p', 'mp-cliente__proximo-cuando mb-1', cuandoDeCompra(compra, ahora.hoy)),
        el('h3', 'mp-cliente__proximo-ruta mb-1', rutaDeCompra(compra)),
        el('p', 'mb-0 text-muted', `${asientos.includes(',') ? 'Asientos' : 'Asiento'} ${asientos}`)
    );

    const cuerpo = el('div', 'mp-cliente__proximo-cuerpo');
    cuerpo.append(datos, enlaceBoton('Ver boleto', enlaceBoleto(compra.id), 'btn btn-primary btn-lg mp-cliente__boton-marca', 'qr-code'));

    tarjeta.append(coop, cuerpo);
    caja.replaceChildren(tarjeta);
}

/* ---------- 3. Cifras ---------- */

function pintarCifras(compras, ahora) {
    $('cifrasCliente').replaceChildren(...cifrasCliente(compras, ahora).map(c => {
        const a = el('a', `mp-cifra mp-gerente__cifra${c.alerta ? ' mp-cliente__cifra--alerta' : ''}`);
        a.href = c.href;
        a.dataset.cifra = c.id;
        const cabeza = el('span', 'mp-gerente__cifra-icono');
        cabeza.append(icono(c.icono));
        a.append(cabeza, el('span', 'mp-cifra__valor', c.valor), el('span', 'mp-cifra__etiqueta', c.etiqueta));
        return a;
    }));
}

/* ---------- 4. Listas ---------- */

/** Una fila de una línea: logo, ruta y datos, y su botón a la derecha. */
function crearFila(compra, hoy, { extra, boton }) {
    const f = filaCompra(compra, hoy);
    const marca = marcaDeCooperativa(f.cooperativa);

    const li = el('li', 'mp-cliente__fila');
    const logo = crearLogoMarca(marca, 'mp-logo--sm');
    ponerVariablesMarca(logo, marca);

    const info = el('div', 'mp-cliente__fila-info');
    info.append(
        el('span', 'fw-semibold text-break', f.ruta),
        el('span', 'mp-cliente__fila-cuando small text-muted', [f.cuando, f.detalle].filter(Boolean).join(' · '))
    );
    if (extra) info.append(extra);

    li.append(logo, info);
    if (boton) li.append(boton);
    return li;
}

/** Lista con máximo MAX_POR_LISTA filas y «y N más en Mis compras». */
function pintarLista(idSeccion, idLista, compras, armar) {
    $(idSeccion).hidden = compras.length === 0;
    const filas = compras.slice(0, MAX_POR_LISTA).map(armar);
    const resto = compras.length - MAX_POR_LISTA;
    if (resto > 0) {
        const li = el('li', 'pt-2 small');
        li.append(enlaceBoton(`y ${resto} más en Mis compras`, '../compra/historial.html', ''));
        filas.push(li);
    }
    $(idLista).replaceChildren(...filas);
}

function pintarListas(compras, ahora) {
    const { porPagar, porAprobar, rechazadas } = comprasDelPanel(compras, ahora);

    pintarLista('seccionPorPagar', 'listaPorPagar', porPagar, compra => {
        const cuenta = el('span', 'mp-cliente__cuenta small fw-semibold');
        cuenta.dataset.vence = compra.vence_en ?? '';
        cuenta.setAttribute('role', 'timer');
        pintarCuenta(cuenta);
        return crearFila(compra, ahora.hoy, {
            extra: cuenta,
            boton: enlaceBoton('Subir comprobante', enlaceSubirComprobante(compra.id), 'btn btn-warning btn-sm fw-semibold', 'upload')
        });
    });

    pintarLista('seccionPorAprobar', 'listaPorAprobar', porAprobar, compra => {
        const estado = el('span', `badge ${ESTADOS_COMPRA.pendiente_validacion.clase} align-self-start`, 'Un oficinista revisa tu pago');
        return crearFila(compra, ahora.hoy, {
            extra: estado,
            boton: enlaceBoton('Ver detalle', enlaceBoleto(compra.id), 'btn btn-outline-primary btn-sm')
        });
    });

    pintarLista('seccionRechazadas', 'listaRechazadas', rechazadas, compra => {
        const motivo = filaCompra(compra, ahora.hoy).motivo;
        const texto = el('span', 'small text-danger', motivo ? `Motivo: ${motivo}` : 'Rechazado sin motivo registrado.');
        return crearFila(compra, ahora.hoy, {
            extra: texto,
            boton: enlaceBoton('Ver detalle', enlaceBoleto(compra.id), 'btn btn-outline-danger btn-sm')
        });
    });
}

/* ---------- Cuenta regresiva ---------- */

let recargandoPorVencer = false;

function pintarCuenta(nodo, ahora = Date.now()) {
    const cuenta = cuentaRegresiva(nodo.dataset.vence, ahora);
    nodo.textContent = textoCuentaRegresiva(cuenta) || 'Sube tu comprobante cuanto antes';
    nodo.classList.toggle('text-danger', Boolean(cuenta?.urgente || cuenta?.vencida));
    // Al llegar a 0, se vuelve a leer: mis_compras() la pasa a «vencida».
    if (cuenta?.vencida && !recargandoPorVencer) {
        recargandoPorVencer = true;
        setTimeout(() => { void recargar().finally(() => { recargandoPorVencer = false; }); }, 1500);
    }
}

function tic() {
    const ahora = Date.now();
    document.querySelectorAll('.mp-cliente__cuenta[data-vence]').forEach(n => pintarCuenta(n, ahora));
}

/* ---------- Carga ---------- */

async function cargar() {
    const { data, error } = await supabase.rpc('mis_compras');
    if (error) throw error;
    const compras = data ?? [];
    const ahora = ahoraEcuador();
    $('fechaHoy').textContent = fechaLarga(ahora.hoy);
    pintarProximo(compras, ahora);
    pintarCifras(compras, ahora);
    pintarListas(compras, ahora);
}

async function recargar() {
    try {
        await cargar();
    } catch (error) {
        console.error('No se pudo cargar tu panel:', error);
        const texto = mensajeErrorBase(error, 'cargar tus compras');
        $('proximoViaje').replaceChildren(el('p', 'text-danger mb-0', texto));
        $('cifrasCliente').replaceChildren(el('p', 'text-muted small mb-0', 'No se pudieron cargar tus compras.'));
    } finally {
        $('panelCliente').setAttribute('aria-busy', 'false');
    }
}

let recargaPendiente = null;
function recargarEnUnMomento() {
    clearTimeout(recargaPendiente);
    recargaPendiente = setTimeout(recargar, 400);
}

/** Cuando el oficinista aprueba o rechaza un pago, el panel se actualiza solo. */
function escucharMisCompras(usuarioId) {
    if (!usuarioId) return;
    supabase
        .channel(`mis-compras-${usuarioId}`)
        .on('postgres_changes',
            { event: 'UPDATE', schema: 'public', table: 'compras', filter: `comprador_id=eq.${usuarioId}` },
            recargarEnUnMomento)
        .subscribe();
}

async function iniciar() {
    const rol = await exigirRoles(['cliente']);
    if (!rol) return;

    let perfil = null;
    try {
        perfil = await obtenerPerfilPropio();
    } catch (error) {
        console.warn('No se pudo leer el perfil:', error);
    }
    // Cambio 12: la franja del cliente dice «Hola, {primer nombre}» (sin el bloque de la derecha).
    $('saludoCliente').textContent = `Hola, ${primerNombre(perfil, perfil?.correo)}`;
    const botonBuscar = $('btnBuscarViajes');
    if (botonBuscar) botonBuscar.href = enlaceBuscar();

    await recargar();
    escucharMisCompras(perfil?.id);
    setInterval(tic, 1000);
    // Al volver a la pestaña, por si algo cambió mientras tanto.
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') recargarEnUnMomento();
    });
}

iniciar();
