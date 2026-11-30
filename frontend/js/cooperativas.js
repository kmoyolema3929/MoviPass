// frontend/js/cooperativas.js
// Cooperativas del superadministrador (cambio 1, parte C).
//  - Nueva cooperativa: asistente de 3 pasos (cooperativa -> gerente con
//    contraseña temporal -> confirmar). Se crea la cooperativa y su gerente
//    en un solo paso. Si la cooperativa se crea pero el gerente no (por
//    ejemplo, correo repetido), se corrige y se vuelve a intentar solo el
//    gerente; también se puede asignar después en «Gerentes».
//  - Editar (solo el paso 1), suspender o activar y eliminar.
// Las reglas están en reglasCooperativa.js y personal.js; la base las repite.
// Cambio 1: ya no tiene su propio ingreso: la página usa la guarda y el marco
// del rol administrador.

import { supabase } from './supabaseClient.js';
import { exigirRoles } from './guardas.js';
import { mostrarAlerta } from './alertas.js';
import { cooperativaParaGuardar, revisarCooperativa } from './reglasCooperativa.js';
import { crearCuentaPersonal } from './cuentasPersonal.js';
import { mensajeErrorCuenta, revisarPersona } from './personal.js';
import { fechaMaximaNacimiento } from './reglasCuenta.js';
import { mensajeErrorBase } from './erroresBase.js';
import { limpiarAlEscribir, mostrarErrores as marcarErrores, soloDigitos } from './formularios.js';
import { prepararContrasenaTemporal } from './campoContrasenaTemporal.js';
import { filtrarCooperativas } from './panelAdmin.js';

const $ = id => document.getElementById(id);
const tabla = $('tablaCooperativas');
const formulario = $('formCooperativa');
const modal = bootstrap.Modal.getOrCreateInstance($('modalCooperativa'));
const btnGuardar = $('btnGuardar');
const btnAtras = $('btnAtras');
const btnNueva = $('btnNuevaCooperativa');
const errorFormulario = $('errorFormulario');

const campoCoop = { nombre: $('nombre'), ruc: $('ruc'), direccion: $('direccion'), telefono: $('telefono') };
const campoGerente = {
    cedula: $('gCedula'), nombres: $('gNombres'), apellidos: $('gApellidos'), fecha_nacimiento: $('gFecha'),
    telefono: $('gTelefono'), email: $('gCorreo'), password: $('gClave')
};

const columnas = 'id, nombre, ruc, direccion, telefono, estado';

let cooperativas = [];
let ocupado = false;
let modo = 'nueva';     // 'nueva' (3 pasos) o 'editar' (solo el paso 1)
let paso = 1;
let creadaId = null;    // cooperativa ya creada en este asistente (si falló el gerente)
const clave = prepararContrasenaTemporal(campoGerente.password);

/* ---------- Mensajes ---------- */

/** Mensaje claro para los errores de la base (sin textos técnicos). */
function textoErrorCooperativa(error) {
    if (error?.code === '23505') return 'Ya existe una cooperativa con ese RUC.';
    if (error?.code === '23503') return 'La cooperativa tiene registros relacionados (buses, frecuencias o personal) y no se puede eliminar. Suspéndela.';
    if (error?.code === 'PGRST116') return 'No se encontró el registro o no tienes permiso para modificarlo.';
    return mensajeErrorBase(error);
}

/** El disparador validar_cooperativa dice en su mensaje qué campo falló. */
function campoDelError(error) {
    const texto = mensajeErrorBase(error);
    const campo = /RUC/i.test(texto) ? 'ruc'
        : /dirección/i.test(texto) ? 'direccion'
            : /teléfono/i.test(texto) ? 'telefono'
                : 'nombre';
    return { [campo]: texto };
}

function mostrarErrorGeneral(texto) {
    errorFormulario.textContent = texto;
    errorFormulario.classList.toggle('d-none', !texto);
}

/* ---------- Tabla ---------- */

function el(etiqueta, clase = '', texto) {
    const e = document.createElement(etiqueta);
    if (clase) e.className = clase;
    if (texto !== undefined) e.textContent = texto;
    return e;
}

function celda(texto, etiqueta, clase = '') {
    const td = el('td', clase, texto);
    td.dataset.etiqueta = etiqueta;
    return td;
}

function boton(texto, clase, accion, etiquetaAccesible) {
    const b = el('button', `btn btn-sm ${clase}`, texto);
    b.type = 'button';
    b.disabled = ocupado;
    if (etiquetaAccesible) b.setAttribute('aria-label', etiquetaAccesible);
    b.addEventListener('click', accion);
    return b;
}

function filaInformativa(texto, clase = 'text-muted') {
    const td = el('td', `text-center py-4 ${clase}`, texto);
    td.colSpan = 5;
    const tr = el('tr');
    tr.appendChild(td);
    tabla.replaceChildren(tr);
}

function mostrarCooperativas() {
    const visibles = filtrarCooperativas(cooperativas, { texto: $('buscarCooperativa').value, estado: $('filtroEstado').value });

    if (cooperativas.length === 0) {
        filaInformativa('Todavía no hay cooperativas. Pulsa «Nueva cooperativa».');
        return;
    }
    if (visibles.length === 0) {
        filaInformativa('Ninguna cooperativa coincide con la búsqueda.');
        return;
    }

    tabla.replaceChildren(...visibles.map(c => {
        const tr = el('tr');
        if (c.estado !== 'activa') tr.className = 'table-secondary';

        const tdNombre = celda('', 'Cooperativa', 'fw-semibold text-break');
        tdNombre.textContent = c.nombre;
        tdNombre.appendChild(el('div', 'small text-muted fw-normal', c.direccion));

        const tdEstado = celda('', 'Estado');
        tdEstado.appendChild(el('span', `badge ${c.estado === 'activa' ? 'text-bg-success' : 'text-bg-secondary'}`,
            c.estado === 'activa' ? 'Activa' : 'Suspendida'));

        const tdAcciones = celda('', 'Acciones', 'text-end');
        const grupo = el('div', 'd-flex flex-wrap gap-1 justify-content-end');
        grupo.append(
            boton('Editar', 'btn-outline-primary', () => abrirEditar(c.id), `Editar ${c.nombre}`),
            boton(c.estado === 'activa' ? 'Suspender' : 'Activar', c.estado === 'activa' ? 'btn-outline-warning' : 'btn-outline-success',
                () => void cambiarEstadoCooperativa(c), `${c.estado === 'activa' ? 'Suspender' : 'Activar'} ${c.nombre}`),
            boton('Eliminar', 'btn-outline-danger', () => void eliminarCooperativa(c), `Eliminar ${c.nombre}`)
        );
        tdAcciones.appendChild(grupo);

        tr.append(tdNombre, celda(c.ruc, 'RUC', 'font-monospace'), celda(c.telefono, 'Contacto'), tdEstado, tdAcciones);
        return tr;
    }));
}

async function listarCooperativas() {
    const { data, error } = await supabase.from('cooperativas').select(columnas).order('nombre', { ascending: true });
    if (error) throw error;
    cooperativas = data ?? [];
    mostrarCooperativas();
}

function bloquear(valor) {
    ocupado = valor;
    btnGuardar.disabled = valor;
    btnNueva.disabled = valor;
    $('btnActualizar').disabled = valor;
    tabla.querySelectorAll('button').forEach(b => { b.disabled = valor; });
}

/* ---------- Asistente ---------- */

function irAlPaso(numero) {
    paso = numero;
    formulario.querySelectorAll('[data-paso-contenido]').forEach(zona => {
        zona.hidden = Number(zona.dataset.pasoContenido) !== numero;
    });
    formulario.querySelectorAll('#pasos li').forEach(li => {
        const n = Number(li.dataset.paso);
        li.classList.toggle('hecho', n < numero);
        if (n === numero) li.setAttribute('aria-current', 'step');
        else li.removeAttribute('aria-current');
    });

    $('pasos').hidden = modo === 'editar';
    btnAtras.hidden = modo === 'editar' || numero === 1 || (numero === 2 && creadaId);
    btnGuardar.textContent = modo === 'editar' ? 'Guardar cambios'
        : numero < 3 ? 'Siguiente' : creadaId ? 'Crear gerente' : 'Crear cooperativa y gerente';

    // Con la cooperativa ya creada, sus datos no se cambian aquí.
    Object.values(campoCoop).forEach(c => { c.readOnly = Boolean(creadaId); });

    const primero = formulario.querySelector(`[data-paso-contenido="${numero}"] input:not([readonly])`);
    primero?.focus();
}

function limpiarFormulario() {
    formulario.reset();
    clave.reiniciar();
    $('cooperativaId').value = '';
    creadaId = null;
    marcarErrores(formulario, {});
    mostrarErrorGeneral('');
}

function abrirNueva() {
    if (ocupado) return;
    modo = 'nueva';
    limpiarFormulario();
    $('tituloModal').textContent = 'Nueva cooperativa';
    irAlPaso(1);
    modal.show();
}

function abrirEditar(id) {
    if (ocupado) return;
    const c = cooperativas.find(x => x.id === id);
    if (!c) return;

    modo = 'editar';
    limpiarFormulario();
    $('cooperativaId').value = c.id;
    campoCoop.nombre.value = c.nombre;
    campoCoop.ruc.value = c.ruc;
    campoCoop.direccion.value = c.direccion;
    campoCoop.telefono.value = c.telefono;
    $('tituloModal').textContent = `Editar ${c.nombre}`;
    irAlPaso(1);
    modal.show();
}

const valores = campos => Object.fromEntries(Object.entries(campos).map(([k, c]) => [k, c.value]));

/** Errores del gerente con la clave de cada campo en la página (el teléfono del gerente es otro). */
function erroresGerente() {
    const { telefono, ...resto } = revisarPersona(valores(campoGerente));
    return telefono ? { ...resto, telefono_gerente: telefono } : resto;
}

function pintarResumen() {
    const coop = cooperativaParaGuardar(valores(campoCoop));
    const g = valores(campoGerente);
    const datos = [
        ['Cooperativa', coop.nombre], ['RUC', coop.ruc], ['Dirección', coop.direccion], ['Teléfono', coop.telefono],
        ['Gerente', `${g.nombres.trim()} ${g.apellidos.trim()}`], ['Cédula', g.cedula], ['Correo', g.email.trim()],
        ['Contraseña', clave.generada() ? 'Temporal (generada)' : 'Temporal (escrita)']
    ];
    $('resumenNueva').replaceChildren(...datos.flatMap(([n, v]) => [el('dt', 'col-4', n), el('dd', 'col-8 text-break', v)]));
}

btnAtras.addEventListener('click', () => irAlPaso(Math.max(1, paso - 1)));

formulario.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    if (ocupado) return;
    mostrarErrorGeneral('');

    if (paso === 1) {
        if (!creadaId && !marcarErrores(formulario, revisarCooperativa(valores(campoCoop)))) return;
        if (modo === 'editar') {
            await guardarEdicion();
            return;
        }
        irAlPaso(2);
        return;
    }

    if (paso === 2) {
        if (!marcarErrores(formulario, erroresGerente())) return;
        pintarResumen();
        irAlPaso(3);
        return;
    }

    await crearCooperativaYGerente();
});

async function guardarEdicion() {
    const id = $('cooperativaId').value;
    bloquear(true);
    try {
        const { data, error } = await supabase.from('cooperativas')
            .update(cooperativaParaGuardar(valores(campoCoop))).eq('id', id).select(columnas).single();
        if (error) throw error;

        cooperativas = cooperativas.map(c => (c.id === id ? data : c)).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
        mostrarCooperativas();
        modal.hide();
        mostrarAlerta('Cooperativa actualizada.', 'success');
    } catch (error) {
        if (error?.code === '23505') marcarErrores(formulario, { ruc: textoErrorCooperativa(error) });
        else if (['23514', 'P0001'].includes(error?.code)) marcarErrores(formulario, campoDelError(error));
        else mostrarErrorGeneral(textoErrorCooperativa(error));
    } finally {
        bloquear(false);
        btnGuardar.textContent = 'Guardar cambios';
    }
}

async function crearCooperativaYGerente() {
    bloquear(true);
    btnGuardar.textContent = 'Creando...';

    try {
        // 1. La cooperativa (si no se creó en un intento anterior).
        if (!creadaId) {
            const { data, error } = await supabase.from('cooperativas')
                .insert(cooperativaParaGuardar(valores(campoCoop))).select(columnas).single();
            if (error) {
                irAlPaso(1);
                if (error.code === '23505') marcarErrores(formulario, { ruc: textoErrorCooperativa(error) });
                else if (['23514', 'P0001'].includes(error.code)) marcarErrores(formulario, campoDelError(error));
                else mostrarErrorGeneral(textoErrorCooperativa(error));
                return;
            }
            creadaId = data.id;
            cooperativas = [...cooperativas, data].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
            mostrarCooperativas();
        }

        // 2. El gerente, con contraseña temporal.
        try {
            const { avisoTemporal } = await crearCuentaPersonal({
                datos: valores(campoGerente),
                cooperativaId: creadaId,
                rol: 'cooperativa',
                temporal: true
            });
            modal.hide();
            mostrarAlerta(avisoTemporal ||
                '¡Cooperativa y gerente creados! Le llegará un código a su correo: entra con ese código y la contraseña temporal.',
                avisoTemporal ? 'warning' : 'success');
            creadaId = null;
        } catch (error) {
            console.error('No se pudo crear el gerente:', error);
            irAlPaso(2);
            mostrarErrorGeneral(`La cooperativa se creó, pero el gerente no: ${mensajeErrorCuenta(error)} ` +
                'Corrige los datos y vuelve a intentar, o asígnalo después en «Gerentes».');
        }
    } finally {
        bloquear(false);
        irAlPaso(paso);
    }
}

/* ---------- Suspender y eliminar ---------- */

async function cambiarEstadoCooperativa(c) {
    if (ocupado) return;
    const nuevo = c.estado === 'activa' ? 'suspendida' : 'activa';
    const accion = nuevo === 'activa' ? 'activar' : 'suspender';
    if (!confirm(`¿Seguro que quieres ${accion} «${c.nombre}»?${nuevo === 'suspendida' ? ' Sus viajes dejarán de salir en la portada destacada.' : ''}`)) return;

    bloquear(true);
    try {
        const { error } = await supabase.from('cooperativas').update({ estado: nuevo }).eq('id', c.id);
        if (error) throw error;
        cooperativas = cooperativas.map(x => (x.id === c.id ? { ...x, estado: nuevo } : x));
        mostrarCooperativas();
        mostrarAlerta(`Cooperativa ${nuevo === 'activa' ? 'activada' : 'suspendida'}.`, 'success');
    } catch (error) {
        mostrarAlerta(textoErrorCooperativa(error), 'danger');
    } finally {
        bloquear(false);
    }
}

async function eliminarCooperativa(c) {
    if (ocupado) return;
    if (!confirm(`¿Eliminar «${c.nombre}»? Esta acción no se puede deshacer.`)) return;

    bloquear(true);
    try {
        const { error } = await supabase.from('cooperativas').delete().eq('id', c.id).select('id').single();
        if (error) throw error;
        cooperativas = cooperativas.filter(x => x.id !== c.id);
        mostrarCooperativas();
        mostrarAlerta('Cooperativa eliminada.', 'success');
    } catch (error) {
        mostrarAlerta(textoErrorCooperativa(error), 'danger');
    } finally {
        bloquear(false);
    }
}

/* ---------- Inicio ---------- */

limpiarAlEscribir(formulario);
campoGerente.fecha_nacimiento.max = fechaMaximaNacimiento();
soloDigitos(campoGerente.cedula);
soloDigitos(campoGerente.telefono);
campoCoop.ruc.addEventListener('input', () => {
    const limpio = campoCoop.ruc.value.replace(/\D/g, '');
    if (limpio !== campoCoop.ruc.value) campoCoop.ruc.value = limpio;
});

btnNueva.addEventListener('click', abrirNueva);
$('buscarCooperativa').addEventListener('input', mostrarCooperativas);
$('filtroEstado').addEventListener('change', mostrarCooperativas);
$('btnActualizar').addEventListener('click', async () => {
    if (ocupado) return;
    bloquear(true);
    try {
        await listarCooperativas();
    } catch (error) {
        mostrarAlerta(textoErrorCooperativa(error), 'danger');
    } finally {
        bloquear(false);
    }
});

const rol = await exigirRoles(['administrador']);
if (rol) {
    try {
        await listarCooperativas();
        btnNueva.disabled = false;
        // Desde el panel: cooperativas.html#nueva abre el asistente.
        if (window.location.hash === '#nueva') abrirNueva();
    } catch (error) {
        console.error('No se pudieron cargar las cooperativas:', error);
        filaInformativa('No se pudieron cargar las cooperativas.', 'text-danger');
        mostrarAlerta(textoErrorCooperativa(error), 'danger');
    }
}
