// frontend/js/inicioGerente.js
// Panel del gerente (cambio 12, rediseño). Antes este código estaba dentro
// de pages/cooperativa/index.html. La lógica está en panelGerente.js.
//  1. Encabezado: «Hola, {gerente}», logo, nombre y colores de la
//     cooperativa (mi_cooperativa_marca) y la fecha de hoy.
//  2. «Configura tu cooperativa»: solo mientras falte algún paso.
//  3. Cifras de hoy y 4. viajes de hoy (despacho_del_dia), a todo el ancho.
// Cambio 12: los avisos están solo en la campana del marco (diseno.js) y ya
// no hay accesos rápidos. Las cifras y los 7 pasos llegan de
// resumen_panel_gerente() (una consulta); el asistente usa los mismos pasos.
// Mientras carga se ven esqueletos grises (movipass.css .mp-esqueleto).

import { supabase } from './supabaseClient.js';
import { exigirRoles } from './guardas.js';
import { obtenerPerfilPropio } from './auth.js';
import { mensajeErrorBase } from './erroresBase.js';
import { normalizarColor, tintaSobreBlanco, COLORES_MOVIPASS } from './marcaCooperativa.js';
import { datosFranja, pintarFranja } from './franjaPanel.js';
import { debeMostrarAsistente, estadoAsistente, pasoInicial, saludoAsistente, textoAvance, textoEstadoPaso } from './asistente.js';
import {
    avanceConfiguracion, cifrasDeHoy, estadoChip, fechaLarga, mostrarConfiguracion, pasoActual,
    pasosConfiguracion, viajesDeHoy
} from './panelGerente.js';

const $ = id => document.getElementById(id);

function el(etiqueta, clases, texto) {
    const nodo = document.createElement(etiqueta);
    if (clases) nodo.className = clases;
    if (texto !== undefined) nodo.textContent = texto;
    return nodo;
}

function icono(nombre, extra = '') {
    const i = el('i', `bi bi-${nombre}${extra ? ` ${extra}` : ''}`);
    i.setAttribute('aria-hidden', 'true');
    return i;
}

/** Fecha de hoy en Ecuador (AAAA-MM-DD), mientras llega la de la base. */
const hoyEcuador = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Guayaquil' });

/* ---------- 1. Encabezado ---------- */

function pintarCabecera(perfil, coop, fecha) {
    // Cambio 12: la cooperativa (tal como está registrada) y la fecha; a la
    // derecha su logo, el gerente y «Gerente» (franjaPanel.js).
    pintarFranja(datosFranja({ rol: 'cooperativa', perfil, cooperativa: coop }));
    $('fechaHoy').textContent = fechaLarga(fecha);

    // Acentos sobre blanco con buen contraste (el fondo del encabezado usa
    // --mp-marca y --mp-marca-texto, que ya pone diseno.js).
    const primario = normalizarColor(coop?.color_primario) || COLORES_MOVIPASS.primario;
    $('panelGerente').style.setProperty('--mp-marca-tinta', tintaSobreBlanco(primario));
}

/* ---------- 2. Configuración ---------- */

function pintarConfiguracion(pasos) {
    const seccion = $('configuracion');
    if (!mostrarConfiguracion(pasos)) {
        seccion.hidden = true;
        return;
    }

    const actual = pasoActual(pasos);
    const avance = avanceConfiguracion(pasos);
    $('avanceTexto').textContent = avance.texto;
    const barra = $('avanceBarra');
    barra.setAttribute('aria-valuenow', String(avance.hechos));
    barra.setAttribute('aria-valuemax', String(avance.total));
    barra.setAttribute('aria-valuetext', `${avance.texto} pasos listos`);
    barra.firstElementChild.style.width = `${avance.porcentaje}%`;

    const simbolo = { hecho: '✓', actual: '●', pendiente: '○' };
    const leido = { hecho: 'hecho', actual: 'paso actual', pendiente: 'pendiente' };
    $('chipsPasos').replaceChildren(...pasos.map(paso => {
        const estado = estadoChip(paso, actual);
        const li = el('li', `mp-chip-paso mp-chip-paso--${estado}${paso.bloqueado ? ' mp-chip-paso--bloqueado' : ''}`);
        if (estado === 'actual') li.setAttribute('aria-current', 'step');
        // Bloqueado: el motivo al pasar el mouse (y para el lector de pantalla).
        if (paso.bloqueado && paso.motivo) li.title = paso.motivo;
        const marca = el('span', 'mp-chip-paso__marca', simbolo[estado]);
        marca.setAttribute('aria-hidden', 'true');
        li.append(marca, icono(paso.icono), el('span', '', paso.titulo),
            el('span', 'visually-hidden', `: ${leido[estado]}${paso.bloqueado && paso.motivo ? `. ${paso.motivo}` : ''}`));
        return li;
    }));

    $('siguientePaso').replaceChildren(el('strong', '', 'Siguiente: '), document.createTextNode(actual.siguiente));
    const boton = $('btnSiguientePaso');
    boton.replaceChildren(icono(actual.icono, 'me-1'), document.createTextNode(actual.boton));
    boton.href = actual.href;
    seccion.hidden = false;
}

/* ---------- 3. Cifras de hoy ---------- */

function pintarCifras(hoy) {
    $('cifrasHoy').replaceChildren(...cifrasDeHoy(hoy).map(c => {
        const a = el('a', 'mp-cifra mp-gerente__cifra');
        a.href = c.href;
        a.setAttribute('aria-label', `${c.etiqueta}: ${c.valor}`);
        const cabeza = el('span', 'mp-gerente__cifra-icono');
        cabeza.appendChild(icono(c.icono));
        a.append(cabeza, el('span', 'mp-cifra__valor', c.valor), el('span', 'mp-cifra__etiqueta', c.etiqueta));
        return a;
    }));
}

function cifrasSinDatos(texto) {
    $('cifrasHoy').replaceChildren(el('p', 'text-muted small mb-0', texto));
}

/* ---------- 4. Viajes de hoy ---------- */

function pintarViajes(viajes) {
    const { filas, resto } = viajesDeHoy(viajes);
    const lista = $('listaViajesHoy');
    $('sinViajesHoy').hidden = filas.length > 0;
    lista.hidden = filas.length === 0;

    lista.replaceChildren(...filas.map(v => {
        const li = el('li', 'mp-gerente__viaje');
        li.append(
            el('span', 'mp-gerente__viaje-hora', v.hora),
            (() => {
                const info = el('span', 'mp-gerente__viaje-info');
                info.append(el('span', 'fw-semibold text-break', v.ruta),
                    el('span', `small ${v.sinUsuario ? 'text-danger' : 'text-muted'}`, `Bus ${v.bus} · ${v.usuario}`));
                return info;
            })(),
            el('span', `badge ${v.estado.clase}`, v.estado.texto)
        );
        return li;
    }));
    if (resto > 0) lista.appendChild(el('li', 'small text-muted pt-1', `Y ${resto} ${resto === 1 ? 'viaje más' : 'viajes más'}.`));
}

/* ---------- Asistente de primera vez (cambio 1; cambio 12: los mismos 7 pasos) ---------- */

let progreso = null;
let pasosResumen = {};
let pasoAsistente = 0;
const modalAsistente = bootstrap.Modal.getOrCreateInstance($('modalAsistente'));

function pintarAsistente() {
    const pasos = estadoAsistente(pasosResumen);
    const paso = pasos[pasoAsistente];

    $('tituloAsistente').textContent = saludoAsistente(progreso);
    $('avanceAsistente').textContent = textoAvance(pasosResumen);
    $('pasosAsistente').replaceChildren(...pasos.map((p, i) => {
        const li = el('li', p.hecho ? 'hecho' : '', p.titulo);
        if (i === pasoAsistente) li.setAttribute('aria-current', 'step');
        return li;
    }));

    $('iconoAsistente').replaceChildren(icono(paso.icono));
    $('pasoTitulo').textContent = `${pasoAsistente + 1}. ${paso.titulo}`;
    $('pasoTexto').textContent = paso.texto;
    $('pasoEstado').textContent = textoEstadoPaso(paso);
    $('pasoEstado').className = `small fw-semibold ${paso.hecho ? 'text-success' : 'text-muted'}`;
    $('pasoIr').href = paso.href;
    $('pasoIr').textContent = paso.hecho ? `Ver ${paso.titulo.toLowerCase()}` : paso.boton;
    // Bloqueado: el botón no lleva a ningún lado y el motivo se lee arriba.
    $('pasoIr').classList.toggle('disabled', Boolean(paso.bloqueado));
    $('pasoIr').setAttribute('aria-disabled', paso.bloqueado ? 'true' : 'false');

    $('btnAtrasAsistente').disabled = pasoAsistente === 0;
    $('btnSiguienteAsistente').textContent = pasoAsistente === pasos.length - 1 ? 'Terminar' : 'Siguiente';
}

/** Saltar o terminar: no vuelve a salir solo (se puede abrir con «Ver el asistente»). */
async function cerrarAsistente() {
    modalAsistente.hide();
    if (progreso?.cerrado) return;
    const { error } = await supabase.rpc('cerrar_asistente');
    if (error) console.error('No se pudo guardar que cerraste el asistente:', error);
    else progreso = { ...progreso, cerrado: true };
}

/** progreso_asistente() da el saludo y si lo cerró; los pasos, resumen_panel_gerente(). */
async function iniciarAsistente(cooperativaId, pasos) {
    try {
        const { data, error } = await supabase.rpc('progreso_asistente', { p_cooperativa_id: cooperativaId });
        if (error) throw error;
        progreso = data;
        pasosResumen = pasos ?? {};
        pasoAsistente = pasoInicial(pasosResumen);
        $('btnVerAsistente').hidden = false;
        if (debeMostrarAsistente(progreso)) {
            pintarAsistente();
            modalAsistente.show();
        }
    } catch (error) {
        console.error('No se pudo cargar el asistente:', error);
    }
}

$('btnAtrasAsistente').addEventListener('click', () => { pasoAsistente = Math.max(0, pasoAsistente - 1); pintarAsistente(); });
$('btnSiguienteAsistente').addEventListener('click', () => {
    if (pasoAsistente === estadoAsistente(pasosResumen).length - 1) { void cerrarAsistente(); return; }
    pasoAsistente += 1;
    pintarAsistente();
});
$('btnSaltarAsistente').addEventListener('click', () => void cerrarAsistente());
$('btnVerAsistente').addEventListener('click', () => { pintarAsistente(); modalAsistente.show(); });

/* ---------- Inicio ---------- */

async function cargarMarca() {
    const { data, error } = await supabase.rpc('mi_cooperativa_marca');
    if (error) throw error;
    return (data ?? [])[0] ?? null;
}

async function cargarPanel(coop) {
    // Todo a la vez; cada parte se dibuja cuando llega (y si falla, solo esa parte).
    const resumen = supabase.rpc('resumen_panel_gerente', { p_cooperativa_id: coop.id });
    const despacho = supabase.rpc('despacho_del_dia', { p_cooperativa_id: coop.id });

    const { data: datosResumen, error: errorResumen } = await resumen;
    if (errorResumen) {
        console.error('No se pudo cargar el resumen:', errorResumen);
        cifrasSinDatos(mensajeErrorBase(errorResumen, 'cargar las cifras de hoy'));
    } else {
        if (datosResumen?.fecha) $('fechaHoy').textContent = fechaLarga(datosResumen.fecha);
        pintarConfiguracion(pasosConfiguracion(datosResumen?.pasos));
        pintarCifras(datosResumen?.hoy);
        // El asistente, con los mismos pasos que «Configura tu cooperativa».
        void iniciarAsistente(coop.id, datosResumen?.pasos);
    }

    const { data: datosDespacho, error: errorDespacho } = await despacho;
    if (errorDespacho) {
        console.error('No se pudieron cargar los viajes de hoy:', errorDespacho);
        $('listaViajesHoy').replaceChildren(el('li', 'text-muted small', mensajeErrorBase(errorDespacho, 'cargar los viajes de hoy')));
    } else {
        pintarViajes(datosDespacho?.viajes ?? []);
    }
}

const rol = await exigirRoles(['cooperativa']);
if (rol) {
    try {
        const [perfil, coop] = await Promise.all([obtenerPerfilPropio(), cargarMarca()]);
        pintarCabecera(perfil, coop, hoyEcuador());

        if (!coop?.id) {
            cifrasSinDatos('Aún no tienes una cooperativa asignada. Contacta al superadministrador de MoviPass.');
            $('listaViajesHoy').replaceChildren();
        } else {
            await cargarPanel(coop);
        }
    } catch (error) {
        console.error('No se pudo cargar el panel:', error);
        cifrasSinDatos(mensajeErrorBase(error, 'cargar el panel'));
    } finally {
        $('panelGerente').setAttribute('aria-busy', 'false');
    }
}
