// frontend/js/inicioAdmin.js
// Panel del superadministrador (cambio 1, parte C): cifras, cooperativas con
// su personal y usuarios filtrables por rol, cooperativa, estado y texto.
// Los usuarios llegan de usuarios_para_admin() (solo el administrador).
// Cambio 12: «Suspender» o «Activar» cuentas (cambiar_estado_cuenta, con
// motivo) y cooperativas (estadoCooperativa.js).
// Cambio 12 (organización nueva): este panel es la única página de
// cooperativas del superadministrador. La pestaña «Cooperativas» crea la
// cooperativa con su usuario (gerente), la edita, suspende o activa, la
// elimina y, si no tiene gerente activo, le asigna un usuario. Todo con la
// misma ventana (asistenteCooperativa.js). «Inicio» abre la pestaña
// «Cooperativas» y el menú «Usuarios», #usuarios; los enlaces guardados a
// #cooperativas siguen funcionando y #nueva abre la ventana de una
// cooperativa nueva. Las dos tablas se paginan de 10 en 10 (paginacion.js).

import { supabase } from './supabaseClient.js';
import { exigirRoles } from './guardas.js';
import { obtenerPerfilPropio, obtenerSesion } from './auth.js';
import { datosFranja, pintarFranja } from './franjaPanel.js';
import { fechaLarga } from './panelGerente.js';
import { fechaHoyEcuador } from './combos.js';
import { mostrarAlerta } from './alertas.js';
import { mensajeErrorBase } from './erroresBase.js';
import {
    filtrarCooperativas, filtrarUsuarios, nombreRol, paginarLista, resumenCooperativas, resumenUsuarios, textoCooperativas,
    unirUsuarios
} from './panelAdmin.js';
import { irAlTitulo, pintarPaginacion } from './paginacion.js';
import {
    accionEstadoCuenta, accionEstadoCooperativa, cooperativasSinGerenteAlSuspender, mensajeSinGerente, textoMotivo
} from './reglasSuspension.js';
import { abrirVentanaEstado } from './ventanaEstado.js';
import { cambiarEstadoCooperativa } from './estadoCooperativa.js';
import { COLUMNAS_COOPERATIVA, prepararAsistenteCooperativa, textoErrorCooperativa } from './asistenteCooperativa.js';

const $ = id => document.getElementById(id);

let cooperativas = [];
let usuarios = [];
let yo = { id: null, rol: 'administrador' };
let ocupado = false;

// Cambio 12: paginación en la pantalla (10 filas). Buscar o filtrar vuelve a
// la página 1; suspender, activar, editar o asignar usuario la mantienen.
let paginaCooperativas = 1;
let paginaUsuarios = 1;

// La ventana de la cooperativa: al guardar se vuelve a cargar todo.
const asistente = prepararAsistenteCooperativa({ alCambiar: () => recargar() });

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

function filaVacia(tbody, columnas, texto, clase = 'text-muted') {
    const td = el('td', `text-center py-4 ${clase}`, texto);
    td.colSpan = columnas;
    const tr = el('tr');
    tr.appendChild(td);
    tbody.replaceChildren(tr);
}

function insignia(texto, clase) {
    return el('span', `badge ${clase}`, texto);
}

function boton(texto, clase, accion, etiqueta) {
    const b = el('button', `btn btn-sm ${clase}`, texto);
    b.type = 'button';
    if (etiqueta) b.setAttribute('aria-label', etiqueta);
    b.addEventListener('click', accion);
    return b;
}

/** Botón «Suspender» o «Activar». */
function botonEstado(accion, nombre, alPulsar) {
    const suspender = accion === 'suspender';
    return boton(suspender ? 'Suspender' : 'Activar', suspender ? 'btn-outline-warning' : 'btn-outline-success',
        () => void alPulsar(), `${suspender ? 'Suspender' : 'Activar'} ${nombre}`);
}

/* ---------- Cooperativas ---------- */

function dibujarCooperativas() {
    const tbody = $('tablaCooperativasPanel');
    const lista = filtrarCooperativas(resumenCooperativas(cooperativas, usuarios), {
        texto: $('buscarCooperativa').value, estado: $('filtroEstadoCooperativa').value
    });

    const pagina = paginarLista(lista, paginaCooperativas);
    paginaCooperativas = pagina.pagina;
    pintarPaginacion($('paginacionCooperativas'), {
        pagina: pagina.pagina,
        total: pagina.total,
        unidades: ['cooperativa', 'cooperativas'],
        alCambiar: n => {
            paginaCooperativas = n;
            dibujarCooperativas();
            irAlTitulo($('tabCooperativas'));
        }
    });

    if (cooperativas.length === 0) return filaVacia(tbody, 6, 'Todavía no hay cooperativas.');
    if (lista.length === 0) return filaVacia(tbody, 6, 'Ninguna cooperativa coincide con la búsqueda.');

    tbody.replaceChildren(...pagina.filas.map(c => {
        const tr = el('tr');
        if (c.estado !== 'activa') tr.className = 'table-secondary';
        const nombre = celda(c.nombre, 'Cooperativa', 'fw-semibold text-break');
        nombre.appendChild(el('div', 'small text-muted fw-normal font-monospace', c.ruc));

        const estado = celda('', 'Estado');
        const etiqueta = insignia(c.estado === 'activa' ? 'Activa' : 'Suspendida',
            c.estado === 'activa' ? 'text-bg-success' : 'text-bg-secondary');
        if (c.estado !== 'activa') etiqueta.title = textoMotivo(c.motivo_suspension, c.suspendida_en);
        estado.appendChild(etiqueta);

        const gerentes = celda('', 'Gerentes');
        gerentes.appendChild(c.sinGerente ? insignia('Sin gerente', 'text-bg-warning')
            : c.sinGerenteActivo ? insignia('Sin gerente activo', 'text-bg-warning') : el('span', '', String(c.gerentes)));

        const acciones = celda('', 'Acciones', 'text-end');
        const grupo = el('div', 'd-flex flex-wrap gap-1 justify-content-end');
        grupo.append(
            boton('Ver usuarios', 'btn-outline-primary', () => {
                $('filtroCooperativa').value = c.id;
                paginaUsuarios = 1;
                dibujarUsuarios();
                bootstrap.Tab.getOrCreateInstance($('tabUsuarios')).show();
            }, `Ver los usuarios de ${c.nombre}`)
        );
        // Cambio 12: sin gerente activo, se le asigna un usuario (datos mínimos).
        if (c.sinGerenteActivo) {
            grupo.appendChild(boton('Asignar usuario', 'btn-primary',
                () => asistente.abrirAsignarUsuario(c), `Asignar usuario a ${c.nombre}`));
        }
        grupo.append(
            boton('Editar', 'btn-outline-primary', () => asistente.abrirEditar(c), `Editar ${c.nombre}`),
            botonEstado(accionEstadoCooperativa(c), c.nombre, () => estadoDeCooperativa(c)),
            boton('Eliminar', 'btn-outline-danger', () => void eliminarCooperativa(c), `Eliminar ${c.nombre}`)
        );
        acciones.appendChild(grupo);

        tr.append(nombre, estado, gerentes, celda(String(c.oficinistas), 'Oficinistas'),
            celda(String(c.usuariosBus), 'Usuarios bus'), acciones);
        return tr;
    }));
}

async function estadoDeCooperativa(c) {
    if (ocupado) return;
    ocupado = true;
    try {
        const actualizada = await cambiarEstadoCooperativa(cooperativas.find(x => x.id === c.id) ?? c);
        if (!actualizada) return;
        cooperativas = cooperativas.map(x => (x.id === c.id
            ? { ...x, estado: actualizada.estado, motivo_suspension: actualizada.motivo_suspension, suspendida_en: actualizada.suspendida_en }
            : x));
        pintarCifras();
        dibujarCooperativas();
        mostrarAlerta(`«${c.nombre}» ${actualizada.estado === 'activa' ? 'está activa otra vez' : 'quedó suspendida'}.`, 'success');
    } catch (error) {
        mostrarAlerta(mensajeErrorBase(error, 'cambiar el estado de la cooperativa'), 'danger');
    } finally {
        ocupado = false;
    }
}

async function eliminarCooperativa(c) {
    if (ocupado || asistente.ocupado()) return;
    if (!confirm(`¿Eliminar «${c.nombre}»? Esta acción no se puede deshacer.`)) return;

    ocupado = true;
    try {
        const { error } = await supabase.from('cooperativas').delete().eq('id', c.id).select('id').single();
        if (error) throw error;
        mostrarAlerta('Cooperativa eliminada.', 'success');
        await recargar();
    } catch (error) {
        mostrarAlerta(textoErrorCooperativa(error), 'danger');
    } finally {
        ocupado = false;
    }
}

/* ---------- Usuarios ---------- */

function dibujarUsuarios() {
    const tbody = $('tablaUsuarios');
    const lista = filtrarUsuarios(usuarios, {
        texto: $('buscarUsuario').value,
        rol: $('filtroRol').value,
        cooperativa: $('filtroCooperativa').value,
        estado: $('filtroEstadoUsuario').value
    });

    $('estadoUsuarios').textContent = `${lista.length} de ${usuarios.length} ${usuarios.length === 1 ? 'usuario' : 'usuarios'}.`;

    const pagina = paginarLista(lista, paginaUsuarios);
    paginaUsuarios = pagina.pagina;
    pintarPaginacion($('paginacionUsuarios'), {
        pagina: pagina.pagina,
        total: pagina.total,
        unidades: ['usuario', 'usuarios'],
        alCambiar: n => {
            paginaUsuarios = n;
            dibujarUsuarios();
            irAlTitulo($('tabUsuarios'));
        }
    });

    if (lista.length === 0) return filaVacia(tbody, 6, 'Ningún usuario coincide con los filtros.');

    tbody.replaceChildren(...pagina.filas.map(u => {
        const tr = el('tr');
        if (u.estado !== 'activo') tr.className = 'table-secondary';
        const nombreCompleto = `${u.apellidos} ${u.nombres}`.trim();
        const nombre = celda(nombreCompleto || '—', 'Nombre', 'fw-semibold text-break');
        nombre.appendChild(el('div', 'small text-muted fw-normal', u.cedula));

        const estado = celda('', 'Estado');
        const etiqueta = insignia(u.estado === 'activo' ? 'Activo' : 'Suspendido',
            u.estado === 'activo' ? 'text-bg-success' : 'text-bg-secondary');
        if (u.estado !== 'activo') etiqueta.title = textoMotivo(u.motivo_suspension, u.suspendido_en);
        estado.appendChild(etiqueta);
        if (!u.correo_confirmado) estado.appendChild(insignia('Sin activar', 'text-bg-warning ms-1'));

        const acciones = celda('', 'Acciones', 'text-end');
        const accion = accionEstadoCuenta(yo, u);
        if (accion) acciones.appendChild(botonEstado(accion, `a ${nombreCompleto || u.correo}`, () => estadoDeUsuario(u)));

        tr.append(nombre, celda(nombreRol(u.rol), 'Rol'), celda(textoCooperativas(u) || '—', 'Cooperativa', 'text-break'),
            celda(u.correo, 'Correo', 'text-break small'), estado, acciones);
        return tr;
    }));
}

async function estadoDeUsuario(u) {
    if (ocupado) return;
    const accion = accionEstadoCuenta(yo, u);
    if (!accion) return;
    const suspender = accion === 'suspender';
    const nombre = `${u.nombres} ${u.apellidos}`.trim() || u.correo;

    // Cambio 12: no se deja suspender al único gerente activo (la base también lo impide).
    const bloqueo = suspender ? mensajeSinGerente(cooperativasSinGerenteAlSuspender(u, usuarios)) : null;
    if (bloqueo) {
        mostrarAlerta(bloqueo, 'warning');
        return;
    }

    ocupado = true;
    try {
        let resultado = null;
        const hecho = await abrirVentanaEstado({
            accion,
            titulo: suspender ? 'Suspender cuenta' : 'Activar cuenta',
            datos: [['Nombre', nombre], ['Rol', nombreRol(u.rol)], ['Cooperativa', textoCooperativas(u)], ['Correo', u.correo]],
            avisos: suspender
                ? ['No podrá entrar a MoviPass hasta que la actives. Si tiene la sesión abierta, se cerrará en su siguiente acción.']
                : [],
            accionError: `${accion} la cuenta`,
            alConfirmar: async motivo => {
                const { data, error } = await supabase.rpc('cambiar_estado_cuenta', {
                    p_usuario_id: u.id, p_estado: suspender ? 'suspendido' : 'activo', p_motivo: motivo
                });
                if (error) throw error;
                resultado = data;
            }
        });
        if (!hecho) return;

        usuarios = usuarios.map(x => (x.id === u.id
            ? {
                ...x,
                estado: resultado?.estado ?? (suspender ? 'suspendido' : 'activo'),
                motivo_suspension: resultado?.motivo_suspension ?? null,
                suspendido_en: resultado?.suspendido_en ?? null
            }
            : x));
        pintarCifras();
        dibujarCooperativas();
        dibujarUsuarios();
        mostrarAlerta(`La cuenta de ${nombre} ${suspender ? 'quedó suspendida' : 'está activa otra vez'}.`, 'success');
    } finally {
        ocupado = false;
    }
}

/* ---------- Cifras ---------- */

function pintarCifras() {
    const r = resumenUsuarios(usuarios);
    const resumen = resumenCooperativas(cooperativas, usuarios);
    $('cifraCooperativas').textContent = String(cooperativas.filter(c => c.estado === 'activa').length);
    $('cifraSinGerente').textContent = String(resumen.filter(c => c.sinGerente).length);
    $('cifraPersonal').textContent = String(r.porRol.cooperativa + r.porRol.oficinista + r.porRol.bus);
    $('cifraClientes').textContent = String(r.porRol.cliente);
}

function ponerFiltroCooperativas() {
    const select = $('filtroCooperativa');
    const opciones = [new Option('Todas', ''), new Option('Sin cooperativa', 'ninguna'),
        ...cooperativas.map(c => new Option(c.nombre, c.id))];
    select.replaceChildren(...opciones);
}

/* ---------- Inicio ---------- */

async function cargar() {
    const [coops, filas, sesion] = await Promise.all([
        supabase.from('cooperativas').select(COLUMNAS_COOPERATIVA).order('nombre'),
        supabase.rpc('usuarios_para_admin'),
        obtenerSesion()
    ]);
    if (coops.error) throw coops.error;
    if (filas.error) throw filas.error;

    yo = { id: sesion?.user?.id ?? null, rol: 'administrador' };
    cooperativas = coops.data ?? [];
    usuarios = unirUsuarios(filas.data ?? []);

    const elegida = $('filtroCooperativa').value;
    ponerFiltroCooperativas();
    if ([...$('filtroCooperativa').options].some(o => o.value === elegida)) $('filtroCooperativa').value = elegida;
    pintarCifras();
    dibujarCooperativas();
    dibujarUsuarios();
}

async function recargar() {
    try {
        await cargar();
    } catch (error) {
        console.error('No se pudo actualizar el panel:', error);
        mostrarAlerta(mensajeErrorBase(error, 'actualizar el panel'), 'danger');
    }
}

/* ---------- Pestañas desde el menú (#usuarios) y enlaces guardados (#cooperativas, #nueva) ---------- */

const PESTANAS = { cooperativas: 'tabCooperativas', usuarios: 'tabUsuarios' };

/**
 * Marca en el menú lateral el enlace de la pestaña que se ve. Cambio 12: el
 * menú ya no tiene «Cooperativas» (es la pestaña de «Inicio»), así que con
 * esa pestaña (o sin ninguna) se marca «Inicio».
 */
function marcarMenu(pestana) {
    document.querySelectorAll('.mp-menu__enlace, .mp-inferior a').forEach(a => {
        const url = new URL(a.href, window.location.href);
        if (url.pathname !== window.location.pathname) return;
        const suya = url.hash ? url.hash === `#${pestana}` : false;
        const inicio = !url.hash && (!pestana || pestana === 'cooperativas');
        if (suya || inicio) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
    });
}

function aplicarHash() {
    const hash = window.location.hash.slice(1);
    const pestana = hash === 'nueva' ? 'cooperativas' : hash;
    if (PESTANAS[pestana]) {
        bootstrap.Tab.getOrCreateInstance($(PESTANAS[pestana])).show();
        $('panelCooperativas').closest('.tab-content')?.previousElementSibling?.scrollIntoView({ block: 'start' });
    }
    marcarMenu(PESTANAS[pestana] ? pestana : '');
    if (hash === 'nueva') {
        asistente.abrirNueva();
        history.replaceState(null, '', '#cooperativas');
    }
}

for (const [pestana, id] of Object.entries(PESTANAS)) {
    $(id).addEventListener('shown.bs.tab', () => {
        if (window.location.hash !== `#${pestana}`) history.replaceState(null, '', `#${pestana}`);
        marcarMenu(pestana);
    });
}
window.addEventListener('hashchange', aplicarHash);
$('btnNuevaCooperativa').addEventListener('click', () => asistente.abrirNueva());

// Buscar o cambiar un filtro vuelve a la página 1.
const filtrarCooperativasDesdeInicio = () => {
    paginaCooperativas = 1;
    dibujarCooperativas();
};
const filtrarUsuariosDesdeInicio = () => {
    paginaUsuarios = 1;
    dibujarUsuarios();
};
$('buscarCooperativa').addEventListener('input', filtrarCooperativasDesdeInicio);
$('filtroEstadoCooperativa').addEventListener('change', filtrarCooperativasDesdeInicio);
for (const id of ['buscarUsuario', 'filtroRol', 'filtroCooperativa', 'filtroEstadoUsuario']) {
    $(id).addEventListener(id === 'buscarUsuario' ? 'input' : 'change', filtrarUsuariosDesdeInicio);
}

/** Cambio 12: «MoviPass» y la fecha; a la derecha el logo de MoviPass, el superadministrador y su rol. */
async function pintarCabecera() {
    $('fechaHoy').textContent = fechaLarga(fechaHoyEcuador());
    let perfil = null;
    try {
        perfil = await obtenerPerfilPropio();
    } catch (error) {
        console.warn('No se pudo leer el perfil:', error);
    }
    pintarFranja(datosFranja({ rol: 'administrador', perfil }));
}

const rol = await exigirRoles(['administrador']);
if (rol) {
    void pintarCabecera();
    try {
        await cargar();
        $('btnNuevaCooperativa').disabled = false;
        aplicarHash();
    } catch (error) {
        console.error('No se pudo cargar el panel:', error);
        filaVacia($('tablaCooperativasPanel'), 6, 'No se pudo cargar.', 'text-danger');
        filaVacia($('tablaUsuarios'), 6, 'No se pudo cargar.', 'text-danger');
        mostrarAlerta(mensajeErrorBase(error, 'cargar el panel'), 'danger');
    }
}
