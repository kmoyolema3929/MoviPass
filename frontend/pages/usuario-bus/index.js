// Panel del usuario bus (cambio 12, revisión final, parte 4), pensado para el
// teléfono. La lógica está en js/panelUsuarioBus.js. Cada función ve lo suyo:
//  - Chofer y controlador: su viaje (el que está en curso o el próximo) arriba,
//    con su estado y un botón grande (Iniciar viaje / Validar boletos /
//    Finalizar viaje); accesos grandes Validar QR, Vender en ruta, Reporte e
//    Historial, bloqueados con el motivo hasta iniciar.
//  - Dueño: sus buses y lo recaudado (hoy, 7 días o el mes); no vende.
// Cooperativa suspendida o sin viajes hoy: un mensaje claro, no un error.
import { supabase } from '../../js/supabaseClient.js';
import { exigirRoles } from '../../js/guardas.js';
import { obtenerPerfilPropio } from '../../js/auth.js';
import { mostrarAlerta } from '../../js/alertas.js';
import { conBotonOcupado } from '../../js/formularios.js';
import { mensajeErrorBase } from '../../js/erroresBase.js';
import { fechaHoyEcuador } from '../../js/combos.js';
import { datosFranja, pintarFranja } from '../../js/franjaPanel.js';
import { fechaLarga, nombreUsuarioBus } from '../../js/panelGerente.js';
import { dinero } from '../../js/reglasReporte.js';
import { accesosRapidosBus, estadoOperativo, horaReal, textoBus } from '../../js/reglasOperacion.js';
import {
    MENSAJES_BUS, accesosConMotivo, botonDelViaje, detalleCanales, modoPanelBus, rangoDueno,
    tituloViaje, totalesDueno, viajePrincipal
} from '../../js/panelUsuarioBus.js';

const $ = (id) => document.getElementById(id);

function el(etiqueta, clase, texto) {
    const nodo = document.createElement(etiqueta);
    if (clase) nodo.className = clase;
    if (texto !== undefined) nodo.textContent = texto;
    return nodo;
}

function icono(nombre) {
    const i = el('i', `bi bi-${nombre}`);
    i.setAttribute('aria-hidden', 'true');
    return i;
}

function cifra(valor, texto) {
    const caja = el('div');
    caja.append(el('strong', '', String(valor)), el('span', '', texto));
    return caja;
}

let panel = null;
let modo = { modo: 'operador', suspendida: false, aviso: '' };
let rango = 'hoy';

/* ---------- Encabezado ---------- */

function pintarCabecera(perfil) {
    // Cambio 12: la cooperativa y la fecha; a la derecha su logo, el usuario
    // y su función (Chofer, Controlador o Dueño) como rol (franjaPanel.js).
    pintarFranja(datosFranja({ rol: 'bus', perfil, cooperativa: panel?.cooperativa, funcionBus: panel?.funcion }));
    $('fechaHoy').textContent = fechaLarga(fechaHoyEcuador());
}

function pintarAviso(texto) {
    $('avisoPanel').hidden = !texto;
    $('textoAvisoPanel').textContent = texto ?? '';
}

/* ---------- Chofer y controlador ---------- */

function pintarAccesos(viajes) {
    const accesos = accesosConMotivo(accesosRapidosBus(viajes), { suspendida: modo.suspendida });
    // Cambio 12: bloqueado = gris, sin enlace y con su motivo escrito debajo.
    for (const [id, clave, motivoId] of [['accesoValidar', 'validar', 'motivoValidar'], ['accesoVender', 'vender', 'motivoVender'],
        ['accesoReporte', 'reporte', 'motivoReporte']]) {
        const a = $(id);
        const { href, motivo } = accesos[clave];
        a.classList.toggle('disabled', !href);
        if (href) {
            a.href = href;
            a.removeAttribute('aria-disabled');
            a.removeAttribute('role');
        } else {
            a.removeAttribute('href');
            a.setAttribute('role', 'link');
            a.setAttribute('aria-disabled', 'true');
        }
        $(motivoId).textContent = href ? '' : motivo;
    }
}

/** Estado vacío como en los demás paneles (tarjeta con icono, título y texto). */
function estadoVacio(nombreIcono, titulo, texto) {
    const tarjeta = el('div', 'mp-tarjeta');
    const vacio = el('div', 'mp-vacio py-3');
    vacio.append(icono(nombreIcono));
    if (titulo) vacio.append(el('strong', '', titulo));
    vacio.append(el('span', '', texto));
    tarjeta.append(vacio);
    return tarjeta;
}

function tarjetaViaje(viaje) {
    const estado = estadoOperativo(viaje.estado_operativo);
    const { principal, finalizar } = botonDelViaje(viaje);

    const tarjeta = el('article', 'card mp-bus__viaje');
    const cuerpo = el('div', 'card-body');

    const cabecera = el('div', 'd-flex justify-content-between align-items-start gap-2 mb-2');
    const titulo = el('div', 'min-w-0');
    titulo.append(el('div', 'viaje-hora', String(viaje.hora ?? '').slice(0, 5)),
        el('div', 'viaje-ruta text-break', `${viaje.origen} → ${viaje.destino}`));
    cabecera.append(titulo, el('span', `badge fs-6 ${estado.clase}`, estado.texto));

    const datos = [
        `Bus ${textoBus(viaje.bus)}`,
        viaje.salida_real ? `Salió ${horaReal(viaje.salida_real)}` : '',
        Number(viaje.en_ruta?.pasajeros) > 0 ? `Vendido en ruta ${dinero(viaje.en_ruta.total)}` : ''
    ].filter(Boolean).join(' · ');

    cuerpo.append(cabecera, el('p', 'mb-2', datos));

    if (viaje.estado_operativo !== 'pendiente_inicio') {
        const cifras = el('div', 'cifras mb-3');
        cifras.append(
            cifra(viaje.abordados ?? 0, 'abordaron'),
            cifra(viaje.por_abordar ?? 0, 'por abordar'),
            cifra(viaje.sin_pagar ?? 0, 'sin pagar'),
            cifra(Math.max(0, Number(viaje.asientos ?? 0) - Number(viaje.ocupados ?? 0)), 'libres')
        );
        cuerpo.append(cifras);
    }

    const botones = el('div', 'd-grid gap-2');
    if (principal?.tipo === 'iniciar') {
        const b = el('button', 'btn btn-success btn-lg');
        b.type = 'button';
        b.append(icono(`${principal.icono} me-2`), principal.texto);
        b.addEventListener('click', () => iniciarViaje(viaje, b));
        botones.append(b);
    } else if (principal?.tipo === 'enlace') {
        const a = el('a', `btn ${viaje.estado_operativo === 'en_curso' ? 'btn-primary' : 'btn-outline-primary'} btn-lg`);
        a.href = principal.href;
        a.append(icono(`${principal.icono} me-2`), principal.texto);
        botones.append(a);
    }
    if (viaje.estado_hoja === 'Cancelado' && viaje.estado_operativo === 'pendiente_inicio') {
        botones.append(el('p', 'fw-bold mb-0 text-center', 'El viaje está cancelado en la hoja de ruta. Consulta con la oficina.'));
    }
    if (finalizar) {
        const f = el('button', 'btn btn-outline-danger btn-lg');
        f.type = 'button';
        f.append(icono('flag me-2'), 'Finalizar viaje');
        f.addEventListener('click', () => finalizarViaje(viaje, f));
        botones.append(f);
    }
    if (viaje.estado_operativo !== 'finalizado') {
        const manifiesto = el('a', 'btn btn-link fw-semibold', 'Ver manifiesto');
        manifiesto.href = `viaje.html?viaje=${encodeURIComponent(viaje.id)}#manifiesto`;
        botones.append(manifiesto);
    }

    cuerpo.append(botones);
    tarjeta.append(cuerpo);
    return tarjeta;
}

function pintarOperador(viajes) {
    pintarAccesos(viajes);
    const principal = viajePrincipal(viajes);

    if (!principal) {
        $('viajeActual').replaceChildren(estadoVacio('calendar-x', 'Hoy no tienes viajes', MENSAJES_BUS.sinViajes));
    } else {
        $('viajeActual').replaceChildren(tarjetaViaje(principal));
    }

    const otros = (viajes ?? []).filter((v) => v !== principal);
    $('seccionOtros').hidden = otros.length === 0;
    $('listaOtros').replaceChildren(...otros.map((v) => {
        const estado = estadoOperativo(v.estado_operativo);
        const li = el('li');
        const a = el('a', 'card text-reset text-decoration-none');
        a.href = `viaje.html?viaje=${encodeURIComponent(v.id)}`;
        const cuerpo = el('div', 'card-body py-2 d-flex justify-content-between align-items-center gap-2');
        cuerpo.append(el('span', 'fw-bold text-break', tituloViaje(v)), el('span', `badge ${estado.clase}`, estado.texto));
        a.append(cuerpo);
        li.append(a);
        return li;
    }));
}

async function cargarOperador() {
    const { data, error } = await supabase.rpc('mis_viajes_de_hoy');
    if (error) throw error;
    if (data?.fecha) $('fechaHoy').textContent = fechaLarga(data.fecha);
    pintarOperador(data?.viajes ?? []);
}

async function iniciarViaje(viaje, boton) {
    if (!confirm(`¿Iniciar el viaje de las ${String(viaje.hora).slice(0, 5)} (${viaje.origen} → ${viaje.destino})?\n` +
        'Se guardará la hora real de salida y ya no se venderá en la oficina ni en la aplicación.')) return;

    await conBotonOcupado(boton, 'Iniciando...', async () => {
        const { error } = await supabase.rpc('iniciar_viaje', { p_viaje_id: viaje.id });
        if (error) {
            console.error('No se pudo iniciar el viaje:', error);
            mostrarAlerta(mensajeErrorBase(error, 'iniciar el viaje'), 'danger');
            await recargar();
            return false;
        }
        window.location.href = `viaje.html?viaje=${encodeURIComponent(viaje.id)}#validar`;
        return true;
    });
}

async function finalizarViaje(viaje, boton) {
    const mensaje = `¿Finalizar el viaje ${viaje.origen} → ${viaje.destino}?\n` +
        `Pasajeros que abordaron: ${viaje.abordados ?? 0}. No se presentaron: ${viaje.por_abordar ?? 0}.\n` +
        `Venta en ruta: ${dinero(viaje.en_ruta?.total ?? 0)} en efectivo.\n` +
        'Se guardará la hora real de llegada y se cerrarán las ventas y validaciones.';
    if (!confirm(mensaje)) return;

    await conBotonOcupado(boton, 'Finalizando...', async () => {
        const { error } = await supabase.rpc('finalizar_viaje', { p_viaje_id: viaje.id });
        if (error) {
            console.error('No se pudo finalizar el viaje:', error);
            mostrarAlerta(mensajeErrorBase(error, 'finalizar el viaje'), 'danger');
            return false;
        }
        window.location.href = `recaudacion.html?viaje=${encodeURIComponent(viaje.id)}`;
        return true;
    });
}

/* ---------- Dueño ---------- */

function tarjetaBusDueno(bus) {
    const tarjeta = el('article', 'card');
    const cuerpo = el('div', 'card-body');

    const cabecera = el('div', 'd-flex justify-content-between align-items-start gap-2 mb-1');
    cabecera.append(el('div', 'viaje-ruta', `Bus ${textoBus(bus)}`), el('strong', 'fs-5 text-nowrap', dinero(bus.total ?? 0)));
    cuerpo.append(cabecera,
        el('p', 'small mb-2', `${bus.boletos ?? 0} boletos · ${bus.viajes ?? 0} viajes hechos`),
        el('p', 'small text-muted mb-2', detalleCanales(bus)));

    const hoy = bus.viajes_hoy ?? [];
    if (hoy.length) {
        const lista = el('ul', 'list-unstyled mb-0 small mp-bus__hoy');
        hoy.forEach((v) => {
            const estado = estadoOperativo(v.estado_operativo);
            const li = el('li', 'd-flex justify-content-between align-items-center gap-2 py-1');
            const texto = el('span', 'text-break');
            texto.append(el('strong', '', tituloViaje(v)), document.createTextNode(` · ${nombreUsuarioBus(v.usuario_bus)}`));
            li.append(texto, el('span', `badge ${estado.clase}`, estado.texto));
            lista.append(li);
        });
        cuerpo.append(el('p', 'fw-semibold small mb-1', 'Viajes de hoy'), lista);
    } else {
        cuerpo.append(el('p', 'small mb-0', 'Hoy no tiene viajes.'));
    }

    tarjeta.append(cuerpo);
    return tarjeta;
}

async function cargarDueno() {
    const r = rangoDueno(rango, fechaHoyEcuador());
    document.querySelectorAll('[data-rango]').forEach((b) => {
        const activo = b.dataset.rango === rango;
        b.setAttribute('aria-pressed', String(activo));
        b.classList.toggle('active', activo);
    });

    const { data, error } = await supabase.rpc('recaudacion_dueno', { p_desde: r.desde, p_hasta: r.hasta });
    if (error) throw error;

    const buses = data?.buses ?? [];
    const t = totalesDueno(buses);
    $('cifrasDueno').replaceChildren(cifra(dinero(t.total), 'recaudado'), cifra(t.boletos, 'boletos'), cifra(t.viajes, 'viajes'));
    $('periodoDueno').textContent = `${r.texto}, por fecha de viaje. Boletos pagados (aplicación, ventanilla y en ruta).`;

    if (!buses.length) {
        $('listaBusesDueno').replaceChildren(estadoVacio('bus-front', 'Aún no tienes buses', MENSAJES_BUS.sinBuses));
        return;
    }
    $('listaBusesDueno').replaceChildren(...buses.map(tarjetaBusDueno));
}

document.querySelectorAll('[data-rango]').forEach((boton) => {
    boton.addEventListener('click', () => {
        rango = boton.dataset.rango;
        void recargar();
    });
});

/* ---------- Carga ---------- */

async function recargar() {
    try {
        if (modo.modo === 'dueno') await cargarDueno();
        else if (modo.modo === 'operador') await cargarOperador();
    } catch (error) {
        console.error('Error al cargar el panel:', error);
        mostrarAlerta(mensajeErrorBase(error, 'cargar tu panel'), 'danger');
        if (modo.modo === 'operador') $('viajeActual').replaceChildren(el('p', 'text-danger fw-bold', 'No se pudieron cargar tus viajes.'));
    } finally {
        $('panelBus').setAttribute('aria-busy', 'false');
    }
}

$('btnActualizar').addEventListener('click', recargar);

async function iniciarPagina() {
    const rol = await exigirRoles(['bus']);
    if (!rol) return;

    const [perfil, resultado] = await Promise.all([
        obtenerPerfilPropio().catch(() => null),
        supabase.rpc('mi_panel_bus')
    ]);
    if (resultado.error) {
        // Sin la migración 20261211110000 todavía: se trata como chofer o controlador.
        console.warn('No se pudo leer la función del usuario bus:', resultado.error);
    }
    panel = resultado.data ?? null;
    modo = resultado.error ? { modo: 'operador', suspendida: false, aviso: '' } : modoPanelBus(panel);

    pintarCabecera(perfil);
    pintarAviso(modo.aviso);
    $('vistaOperador').hidden = modo.modo !== 'operador';
    $('vistaDueno').hidden = modo.modo !== 'dueno';
    if (modo.modo === 'sin_cooperativa') {
        $('btnActualizar').hidden = true;
        $('panelBus').setAttribute('aria-busy', 'false');
        return;
    }

    await recargar();
    // La oficina puede habilitar un viaje en cualquier momento.
    setInterval(() => {
        if (document.visibilityState === 'visible') recargar();
    }, 60000);
}

iniciarPagina();
