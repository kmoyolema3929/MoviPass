// frontend/js/publicidad.js
// Página "Publicidad" del superadministrador (cambio 5): cupo y vigencia de
// las frecuencias destacadas de cada cooperativa, con las usadas y el estado.
// Cambio 12: no hay banners; la publicidad son solo las frecuencias destacadas.
// Las reglas también están en la base: aquí solo se avisa antes.

import { supabase } from './supabaseClient.js';
import { exigirRoles } from './guardas.js';
import { mostrarAlerta } from './alertas.js';
import { mensajeErrorBase } from './erroresBase.js';
import { estadoCupo, fechaHoyEcuador, revisarCupo } from './destacadas.js';

const $ = id => document.getElementById(id);

const tablaCupos = $('tablaCupos');

let cooperativas = [];
let ocupado = false;

/* ---------- Utilidades ---------- */

function el(etiqueta, clase = '', texto) {
    const e = document.createElement(etiqueta);
    if (clase) e.className = clase;
    if (texto !== undefined) e.textContent = texto;
    return e;
}

function boton(texto, clase, accion, etiqueta) {
    const b = el('button', `btn btn-sm ${clase}`, texto);
    b.type = 'button';
    if (etiqueta) b.setAttribute('aria-label', etiqueta);
    b.addEventListener('click', accion);
    return b;
}

function filaInformativa(tbody, texto, clase = 'text-muted') {
    const td = el('td', `text-center py-3 ${clase}`, texto);
    td.colSpan = 7;
    const tr = el('tr');
    tr.appendChild(td);
    tbody.replaceChildren(tr);
}

const error = (e, accion) => mensajeErrorBase(e, accion);

/* ---------- Frecuencias destacadas ---------- */

async function cargarCupos() {
    const [coops, destacadas] = await Promise.all([
        supabase.from('cooperativas')
            .select('id, nombre, estado, cupo_destacadas, destacadas_hasta')
            .order('nombre', { ascending: true }),
        supabase.from('frecuencias').select('cooperativa_id').eq('destacada', true)
    ]);
    if (coops.error) throw coops.error;
    if (destacadas.error) throw destacadas.error;

    const usadas = new Map();
    (destacadas.data ?? []).forEach(f => usadas.set(f.cooperativa_id, (usadas.get(f.cooperativa_id) ?? 0) + 1));

    cooperativas = (coops.data ?? []).map(c => ({ ...c, usadas: usadas.get(c.id) ?? 0 }));
    dibujarCupos();
}

function dibujarCupos() {
    if (cooperativas.length === 0) {
        filaInformativa(tablaCupos, 'No hay cooperativas registradas.');
        return;
    }

    const hoy = fechaHoyEcuador();
    tablaCupos.replaceChildren(...cooperativas.map(c => {
        const tr = el('tr');
        const estado = estadoCupo(c, c.usadas, hoy);

        const tdEstado = el('td');
        tdEstado.appendChild(el('span', `badge ${c.estado === 'activa' ? 'bg-success' : 'bg-danger'}`,
            c.estado === 'activa' ? 'Activa' : 'Suspendida'));

        const cupo = el('input', 'form-control form-control-sm campo-cupo');
        Object.assign(cupo, { type: 'number', min: 0, max: 999, step: 1, value: c.cupo_destacadas, required: true });
        cupo.setAttribute('aria-label', `Cupo de destacadas de ${c.nombre} *`);
        const errorCupo = el('div', 'invalid-feedback');
        const tdCupo = el('td');
        tdCupo.append(cupo, errorCupo);

        const hasta = el('input', 'form-control form-control-sm campo-vigencia');
        Object.assign(hasta, { type: 'date', value: c.destacadas_hasta ?? '' });
        hasta.setAttribute('aria-label', `Vigente hasta (opcional) de ${c.nombre}`);
        const errorHasta = el('div', 'invalid-feedback');
        const tdHasta = el('td');
        tdHasta.append(hasta, errorHasta);

        let situacion = 'Vigente';
        let claseSituacion = 'bg-success';
        if (c.estado !== 'activa') { situacion = 'Suspendida: no sale en la portada'; claseSituacion = 'bg-danger'; }
        else if (estado.cupo === 0) { situacion = 'Sin cupo'; claseSituacion = 'bg-secondary'; }
        else if (estado.vencida) { situacion = 'Vencida'; claseSituacion = 'bg-warning text-dark'; }
        else if (estado.lleno) { situacion = 'Cupo lleno'; claseSituacion = 'bg-info text-dark'; }
        const tdSituacion = el('td');
        tdSituacion.appendChild(el('span', `badge ${claseSituacion}`, situacion));

        const limpiar = () => [cupo, hasta].forEach(x => x.classList.remove('is-invalid'));
        [cupo, hasta].forEach(x => x.addEventListener('input', limpiar));

        const guardar = boton('Guardar', 'btn-outline-primary', () => void guardarCupo(c, { cupo, hasta, errorCupo, errorHasta, guardar }),
            `Guardar cupo y vigencia de ${c.nombre}`);
        const tdAcciones = el('td', 'text-center');
        tdAcciones.appendChild(guardar);

        tr.append(el('td', 'text-break', c.nombre), tdEstado, tdCupo, el('td', '', String(c.usadas)), tdHasta, tdSituacion, tdAcciones);
        return tr;
    }));
}

async function guardarCupo(c, ui) {
    if (ocupado) return;

    const errores = revisarCupo({ cupo: ui.cupo.value, hasta: ui.hasta.value }, c.usadas);
    ui.cupo.classList.toggle('is-invalid', Boolean(errores.cupo));
    ui.errorCupo.textContent = errores.cupo ?? '';
    ui.hasta.classList.toggle('is-invalid', Boolean(errores.hasta));
    ui.errorHasta.textContent = errores.hasta ?? '';
    if (errores.cupo || errores.hasta) {
        (errores.cupo ? ui.cupo : ui.hasta).focus();
        return;
    }

    ocupado = true;
    ui.guardar.disabled = true;

    try {
        const { error: e } = await supabase
            .from('cooperativas')
            .update({ cupo_destacadas: Number(ui.cupo.value), destacadas_hasta: ui.hasta.value || null })
            .eq('id', c.id);
        if (e) throw e;

        await cargarCupos();
        mostrarAlerta(`Cupo de ${c.nombre} guardado.`, 'success');
    } catch (e) {
        console.error('No se pudo guardar el cupo:', e);
        // El mensaje de la base (cuántas debe desmarcar el gerente) va junto al campo.
        ui.cupo.classList.add('is-invalid');
        ui.errorCupo.textContent = error(e, 'guardar el cupo');
        ui.cupo.focus();
    } finally {
        ocupado = false;
        ui.guardar.disabled = false;
    }
}

/* ---------- Inicio ---------- */

async function iniciar() {
    const rol = await exigirRoles(['administrador']);
    if (!rol) return;

    try {
        await cargarCupos();
    } catch (e) {
        console.error('Error al cargar los cupos:', e);
        filaInformativa(tablaCupos, error(e, 'cargar las cooperativas'), 'text-danger');
    }
}

iniciar();
