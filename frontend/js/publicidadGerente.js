// frontend/js/publicidadGerente.js
// «Publicidad» del gerente (cambio 12): destacar sus frecuencias. Sus viajes
// salen con la etiqueta «⭐ Destacado» en la lista de la portada y del
// buscador (los primeros, en el bloque «Destacados»). No hay banners.
//  - Arriba, el estado del cupo (resumenCupoGerente).
//  - Vista previa: la MISMA tarjeta de una línea de la lista (tarjetaViaje.js)
//    con «⭐ Destacado», su logo y sus colores, como la ve el pasajero.
//  - Sus frecuencias ACTIVAS con la estrella ★ (estrellaDestacada.js, la misma
//    de «Frecuencias»). marcar_frecuencia_destacada() revisa en la base el
//    cupo, la vigencia y que la cooperativa esté activa.
//  - Aviso en cada destacada sin viaje a la venta en los próximos 14 días
//    (los que muestra «Viajes disponibles»; columna calculada a_la_venta).
// Solo el gerente entra (el oficinista no la tiene en su menú).

import { supabase } from './supabaseClient.js';
import { exigirRoles } from './guardas.js';
import { mostrarAlerta } from './alertas.js';
import { mensajeErrorBase } from './erroresBase.js';
import { obtenerMiCooperativa } from './cuentasPersonal.js';
import { DIAS_PROXIMOS, sumarDias } from './filtrosBusqueda.js';
import {
    AVISO_SIN_VIAJES, contarUsadas, destacadasSinViajes, fechaHoyEcuador, frecuenciasParaPublicidad, mensajeDestacada,
    resumenCupoGerente
} from './destacadas.js';
import { cambiarDestacada, crearEstrella, mensajeErrorDestacada } from './estrellaDestacada.js';
import { crearTarjeta } from './tarjetaViaje.js';

const $ = id => document.getElementById(id);
const tbody = $('tablaPublicidad');

let rol = null;
let cooperativa = null;   // { id, nombre, estado, cupo_destacadas, destacadas_hasta, logo_url, color_primario, color_secundario }
let frecuencias = [];     // todas las de su cooperativa (para contar las destacadas)
let sinViajes = new Set();
let ocupado = false;

const hora = valor => String(valor ?? '').slice(0, 5);
const ruta = f => `${f.origen} → ${f.destino}`;

function el(etiqueta, clase = '', texto) {
    const e = document.createElement(etiqueta);
    if (clase) e.className = clase;
    if (texto !== undefined) e.textContent = texto;
    return e;
}

function filaInformativa(texto, clase = 'text-muted') {
    const td = el('td', `text-center py-3 ${clase}`, texto);
    td.colSpan = 4;
    const tr = el('tr');
    tr.appendChild(td);
    tbody.replaceChildren(tr);
}

/* ---------- Datos ---------- */

async function cargarCooperativa(cooperativaId) {
    const [cupo, marca] = await Promise.all([
        supabase.from('cooperativas')
            .select('id, nombre, estado, cupo_destacadas, destacadas_hasta')
            .eq('id', cooperativaId)
            .maybeSingle(),
        supabase.rpc('mi_cooperativa_marca')
    ]);
    if (cupo.error) throw cupo.error;
    if (marca.error) throw marca.error;
    if (!cupo.data) return null;

    const { logo_url = null, color_primario = null, color_secundario = null } = marca.data?.[0] ?? {};
    return { ...cupo.data, logo_url, color_primario, color_secundario };
}

async function cargarFrecuencias() {
    const { data, error } = await supabase
        .from('frecuencias')
        .select('id, origen, destino, hora, precio_base, activa, destacada, cooperativa_id, grupos_bus ( nombre )')
        .eq('cooperativa_id', cooperativa.id);
    if (error) throw error;
    frecuencias = data ?? [];
    await revisarViajes();
}

/** Destacadas sin viaje a la venta en los próximos 14 días (no salen en la portada). */
async function revisarViajes() {
    const ids = frecuencias.filter(f => f.destacada).map(f => f.id);
    if (ids.length === 0) {
        sinViajes = new Set();
        return;
    }

    const hoy = fechaHoyEcuador();
    const { data, error } = await supabase
        .from('viajes')
        .select('frecuencia_id')
        .in('frecuencia_id', ids)
        .gte('fecha', hoy)
        .lte('fecha', sumarDias(hoy, DIAS_PROXIMOS))
        .eq('a_la_venta', true);

    if (error) {
        // Sin este dato la página sigue: solo no se muestra el aviso.
        console.warn('No se pudieron revisar los próximos viajes:', error);
        sinViajes = new Set();
        return;
    }
    sinViajes = destacadasSinViajes(frecuencias, (data ?? []).map(v => v.frecuencia_id));
}

/* ---------- Dibujo ---------- */

function dibujarCupo() {
    const resumen = resumenCupoGerente(cooperativa, contarUsadas(frecuencias), fechaHoyEcuador());
    const clases = { success: 'alert-success', warning: 'alert-warning', danger: 'alert-danger', secondary: 'alert-secondary' };
    $('estadoCupo').className = `alert ${clases[resumen.tono]} mb-4`;
    $('tituloCupo').textContent = `★ ${resumen.titulo}`;
    $('detalleCupo').textContent = resumen.detalle;
    $('detalleCupo').hidden = !resumen.detalle;
}

function dibujarVista() {
    // Datos de ejemplo de una de sus frecuencias (la primera destacada o, si no hay, la primera activa).
    const activas = frecuenciasParaPublicidad(frecuencias);
    const f = activas.find(x => x.destacada) ?? activas[0] ?? null;
    const hoy = fechaHoyEcuador();
    // Los mismos campos que viajeDesdeFila(); enBloque: true pone «⭐ Destacado».
    const viaje = {
        id: 'ejemplo',
        fecha: hoy,
        hora: f?.hora ?? '08:30:00',
        origen: f?.origen ?? 'Ambato',
        destino: f?.destino ?? 'Quito',
        precio: Number(f?.precio_base ?? 8.5),
        cooperativaId: cooperativa.id,
        cooperativaNombre: cooperativa.nombre,
        logoUrl: cooperativa.logo_url ?? '',
        colorPrimario: cooperativa.color_primario ?? '',
        colorSecundario: cooperativa.color_secundario ?? '',
        grupoNombre: f?.grupos_bus?.nombre ?? '',
        asientosTotal: 40,
        asientosLibres: 23,
        destacada: true,
        enBloque: true
    };
    // Como en el bloque «Destacados»: con el día antes de la hora.
    $('vistaDestacada').replaceChildren(crearTarjeta(viaje, { conDia: true, hoy }));
}

function dibujarTabla() {
    const activas = frecuenciasParaPublicidad(frecuencias);
    if (activas.length === 0) {
        filaInformativa('No tienes frecuencias activas. Créalas o actívalas en «Frecuencias».');
        return;
    }

    const hoy = fechaHoyEcuador();
    const usadas = contarUsadas(frecuencias);

    tbody.replaceChildren(...activas.map(f => {
        const tr = el('tr');

        const tdRuta = el('td', 'text-break');
        tdRuta.appendChild(el('div', 'fw-semibold', ruta(f)));
        if (f.destacada && sinViajes.has(f.id)) {
            const aviso = el('div', 'small text-warning-emphasis mt-1');
            const icono = el('i', 'bi bi-exclamation-triangle me-1');
            icono.setAttribute('aria-hidden', 'true');
            aviso.append(icono, AVISO_SIN_VIAJES);
            tdRuta.appendChild(aviso);
        }

        const tdEstrella = el('td', 'text-center');
        tdEstrella.appendChild(crearEstrella({
            rol,
            frecuencia: f,
            cooperativa,
            usadas,
            hoy,
            descripcion: `${ruta(f)} ${hora(f.hora)}`,
            alPulsar: () => void alternar(f)
        }));

        tr.append(tdRuta, el('td', 'text-nowrap', hora(f.hora)), el('td', 'text-break', f.grupos_bus?.nombre ?? 'Sin grupo'), tdEstrella);
        return tr;
    }));
}

function dibujar() {
    dibujarCupo();
    dibujarVista();
    dibujarTabla();
}

/* ---------- Acciones ---------- */

async function alternar(f) {
    if (ocupado) return;
    ocupado = true;

    try {
        const resultado = await cambiarDestacada(f);
        if (resultado) cooperativa.cupo_destacadas = resultado.cupo;
        await cargarFrecuencias();
        dibujar();
        mostrarAlerta(mensajeDestacada(f.destacada, resultado), 'success');
    } catch (error) {
        console.error('No se pudo cambiar la frecuencia destacada:', error);
        mostrarAlerta(mensajeErrorDestacada(error), 'danger');
        // El cupo, la vigencia o el estado pudieron cambiar: se vuelven a leer.
        try {
            cooperativa = (await cargarCooperativa(cooperativa.id)) ?? cooperativa;
            await cargarFrecuencias();
            dibujar();
        } catch { /* ya se mostró el error */ }
    } finally {
        ocupado = false;
    }
}

/* ---------- Inicio ---------- */

rol = await exigirRoles(['cooperativa']);
if (rol) {
    try {
        const cooperativaId = await obtenerMiCooperativa();
        cooperativa = cooperativaId ? await cargarCooperativa(cooperativaId) : null;

        if (!cooperativa) {
            $('tituloCupo').textContent = 'Tu cuenta no está asignada a una cooperativa.';
            filaInformativa('Contacta al superadministrador de MoviPass.');
        } else {
            await cargarFrecuencias();
            dibujar();
        }
    } catch (error) {
        console.error('No se pudo cargar la publicidad:', error);
        $('tituloCupo').textContent = 'No se pudo cargar tu cupo.';
        filaInformativa(mensajeErrorBase(error, 'cargar tus frecuencias'), 'text-danger');
    }
}
