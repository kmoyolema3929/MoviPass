// frontend/js/inicioOficinista.js
// Panel del oficinista (cambio 12, revisión final, parte 3). Antes el código
// estaba dentro de pages/oficinista/index.html.
//  1. Franja: su cooperativa (logo, nombre y colores), la fecha, su nombre y rol
//     (mi_cooperativa_marca) y la fecha de hoy.
//  2. «Vender en ventanilla» (botón grande) y «Validar pagos» con cuántos esperan.
//  3. Cifras de hoy (resumen_panel_oficinista): ventas en ventanilla, ventas
//     en la aplicación (aprobadas hoy, cambio 12),
//     comprobantes por aprobar, viajes de hoy y recaudado en ruta.
//  4. Viajes de hoy (despacho_del_dia), como en el panel del gerente.
// Los comprobantes se actualizan solos (Realtime de compras de su
// cooperativa). Los avisos están solo en la campana del marco (diseno.js).

import { supabase } from './supabaseClient.js';
import { exigirRoles } from './guardas.js';
import { obtenerPerfilPropio } from './auth.js';
import { mensajeErrorBase } from './erroresBase.js';
import { normalizarColor, tintaSobreBlanco, COLORES_MOVIPASS } from './marcaCooperativa.js';
import { datosFranja, pintarFranja } from './franjaPanel.js';
import { fechaLarga, viajesDeHoy } from './panelGerente.js';
import { textoPendientes } from './reglasOperacion.js';
import { cifrasOficinista, textoInsigniaPendientes } from './panelOficinista.js';

const $ = id => document.getElementById(id);

function el(etiqueta, clases, texto) {
    const nodo = document.createElement(etiqueta);
    if (clases) nodo.className = clases;
    if (texto !== undefined) nodo.textContent = texto;
    return nodo;
}

const hoyEcuador = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Guayaquil' });

/* ---------- 1. Encabezado ---------- */

function pintarCabecera(perfil, coop) {
    // Cambio 12: la cooperativa y la fecha; a la derecha su logo, el
    // oficinista y «Oficinista» (franjaPanel.js).
    pintarFranja(datosFranja({ rol: 'oficinista', perfil, cooperativa: coop }));
    $('fechaHoy').textContent = fechaLarga(hoyEcuador());

    const primario = normalizarColor(coop?.color_primario) || COLORES_MOVIPASS.primario;
    $('panelOficinista').style.setProperty('--mp-marca-tinta', tintaSobreBlanco(primario));
}

/* ---------- 2 y 3. Cifras ---------- */

function ponerCifra(id, { valor, detalle, alerta = false }) {
    const a = $(`cifra${id}`);
    a.querySelector('[data-valor]').textContent = valor;
    a.querySelector('[data-detalle]').textContent = detalle ?? '';
    a.classList.toggle('mp-cliente__cifra--alerta', Boolean(alerta));
    const etiqueta = a.querySelector('.mp-cifra__etiqueta').textContent;
    a.setAttribute('aria-label', `${etiqueta}: ${valor}${detalle ? `. ${detalle}` : ''}`);
}

function pintarCifras(hoy) {
    const c = cifrasOficinista(hoy);
    ponerCifra('Ventanilla', c.ventanilla);
    ponerCifra('Aplicacion', c.aplicacion);
    ponerCifra('Comprobantes', c.comprobantes);
    ponerCifra('Viajes', c.viajes);
    ponerCifra('EnRuta', c.enRuta);

    const badge = $('badgePendientes');
    const texto = textoInsigniaPendientes(hoy?.comprobantes_por_aprobar);
    badge.textContent = texto;
    badge.title = textoPendientes(Number(hoy?.comprobantes_por_aprobar) || 0);
    badge.classList.toggle('d-none', !texto);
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
        const info = el('span', 'mp-gerente__viaje-info');
        info.append(el('span', 'fw-semibold text-break', v.ruta),
            el('span', `small ${v.sinUsuario ? 'text-danger' : 'text-muted'}`, `Bus ${v.bus} · ${v.usuario}`));
        li.append(el('span', 'mp-gerente__viaje-hora', v.hora), info, el('span', `badge ${v.estado.clase}`, v.estado.texto));
        return li;
    }));
    if (resto > 0) lista.appendChild(el('li', 'small text-muted pt-1', `Y ${resto} ${resto === 1 ? 'viaje más' : 'viajes más'}.`));
}

/* ---------- Carga ---------- */

let cooperativaId = null;

async function cargarCifras() {
    const { data, error } = await supabase.rpc('resumen_panel_oficinista', { p_cooperativa_id: cooperativaId });
    if (error) {
        console.error('No se pudo cargar el resumen:', error);
        cifrasSinDatos(mensajeErrorBase(error, 'cargar las cifras de hoy'));
        return;
    }
    if (data?.fecha) $('fechaHoy').textContent = fechaLarga(data.fecha);
    pintarCifras(data?.hoy);
}

async function cargarViajes() {
    const { data, error } = await supabase.rpc('despacho_del_dia', { p_cooperativa_id: cooperativaId });
    if (error) {
        console.error('No se pudieron cargar los viajes de hoy:', error);
        $('listaViajesHoy').replaceChildren(el('li', 'text-muted small', mensajeErrorBase(error, 'cargar los viajes de hoy')));
        return;
    }
    pintarViajes(data?.viajes ?? []);
}

let recargaPendiente = null;
function recargarCifras() {
    clearTimeout(recargaPendiente);
    recargaPendiente = setTimeout(() => void cargarCifras(), 400);
}

/** Un comprobante nuevo o una venta: las cifras se actualizan solas. */
function escucharCompras() {
    supabase
        .channel(`panel-oficinista-${cooperativaId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'compras', filter: `cooperativa_id=eq.${cooperativaId}` }, recargarCifras)
        .subscribe();
}

const rol = await exigirRoles(['oficinista']);
if (rol) {
    try {
        const [perfil, marca] = await Promise.all([obtenerPerfilPropio(), supabase.rpc('mi_cooperativa_marca')]);
        if (marca.error) throw marca.error;
        const coop = (marca.data ?? [])[0] ?? null;
        pintarCabecera(perfil, coop);

        if (!coop?.id) {
            cifrasSinDatos('Aún no tienes una cooperativa asignada. Contacta al gerente de tu cooperativa.');
            $('listaViajesHoy').replaceChildren();
        } else {
            cooperativaId = coop.id;
            await Promise.all([cargarCifras(), cargarViajes()]);
            escucharCompras();
            // Al volver a la pestaña, por si algo cambió mientras tanto.
            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'visible') { recargarCifras(); void cargarViajes(); }
            });
        }
    } catch (error) {
        console.error('No se pudo cargar el panel:', error);
        cifrasSinDatos(mensajeErrorBase(error, 'cargar el panel'));
    } finally {
        $('panelOficinista').setAttribute('aria-busy', 'false');
    }
}
