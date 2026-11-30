// frontend/js/inicioAdmin.js
// Panel del superadministrador (cambio 1, parte C): cifras, cooperativas con
// su personal y usuarios filtrables por rol, cooperativa, estado y texto.
// Los usuarios llegan de usuarios_para_admin() (solo el administrador).

import { supabase } from './supabaseClient.js';
import { exigirRoles } from './guardas.js';
import { mostrarAlerta } from './alertas.js';
import { mensajeErrorBase } from './erroresBase.js';
import {
    filtrarCooperativas, filtrarUsuarios, nombreRol, resumenCooperativas, resumenUsuarios, textoCooperativas, unirUsuarios
} from './panelAdmin.js';

const $ = id => document.getElementById(id);

let cooperativas = [];
let usuarios = [];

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

/* ---------- Cooperativas ---------- */

function dibujarCooperativas() {
    const tbody = $('tablaCooperativasPanel');
    const lista = filtrarCooperativas(resumenCooperativas(cooperativas, usuarios), {
        texto: $('buscarCooperativa').value, estado: $('filtroEstadoCooperativa').value
    });

    if (cooperativas.length === 0) return filaVacia(tbody, 6, 'Todavía no hay cooperativas.');
    if (lista.length === 0) return filaVacia(tbody, 6, 'Ninguna cooperativa coincide con la búsqueda.');

    tbody.replaceChildren(...lista.map(c => {
        const tr = el('tr');
        const nombre = celda(c.nombre, 'Cooperativa', 'fw-semibold text-break');
        nombre.appendChild(el('div', 'small text-muted fw-normal font-monospace', c.ruc));

        const estado = celda('', 'Estado');
        estado.appendChild(insignia(c.estado === 'activa' ? 'Activa' : 'Suspendida',
            c.estado === 'activa' ? 'text-bg-success' : 'text-bg-secondary'));

        const gerentes = celda('', 'Gerentes');
        gerentes.appendChild(c.sinGerente ? insignia('Sin gerente', 'text-bg-warning') : el('span', '', String(c.gerentes)));

        const ver = celda('', 'Ver', 'text-end');
        const boton = el('button', 'btn btn-sm btn-outline-primary', 'Ver usuarios');
        boton.type = 'button';
        boton.setAttribute('aria-label', `Ver los usuarios de ${c.nombre}`);
        boton.addEventListener('click', () => {
            $('filtroCooperativa').value = c.id;
            dibujarUsuarios();
            bootstrap.Tab.getOrCreateInstance($('tabUsuarios')).show();
        });
        ver.appendChild(boton);

        tr.append(nombre, estado, gerentes, celda(String(c.oficinistas), 'Oficinistas'),
            celda(String(c.usuariosBus), 'Usuarios bus'), ver);
        return tr;
    }));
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
    if (lista.length === 0) return filaVacia(tbody, 5, 'Ningún usuario coincide con los filtros.');

    tbody.replaceChildren(...lista.map(u => {
        const tr = el('tr');
        const nombre = celda(`${u.apellidos} ${u.nombres}`.trim() || '—', 'Nombre', 'fw-semibold text-break');
        nombre.appendChild(el('div', 'small text-muted fw-normal', u.cedula));

        const estado = celda('', 'Estado');
        estado.appendChild(insignia(u.estado === 'activo' ? 'Activo' : 'Suspendido',
            u.estado === 'activo' ? 'text-bg-success' : 'text-bg-secondary'));
        if (!u.correo_confirmado) estado.appendChild(insignia('Sin activar', 'text-bg-warning ms-1'));

        tr.append(nombre, celda(nombreRol(u.rol), 'Rol'), celda(textoCooperativas(u) || '—', 'Cooperativa', 'text-break'),
            celda(u.correo, 'Correo', 'text-break small'), estado);
        return tr;
    }));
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
    const [coops, filas] = await Promise.all([
        supabase.from('cooperativas').select('id, nombre, ruc, estado').order('nombre'),
        supabase.rpc('usuarios_para_admin')
    ]);
    if (coops.error) throw coops.error;
    if (filas.error) throw filas.error;

    cooperativas = coops.data ?? [];
    usuarios = unirUsuarios(filas.data ?? []);

    ponerFiltroCooperativas();
    pintarCifras();
    dibujarCooperativas();
    dibujarUsuarios();
}

$('buscarCooperativa').addEventListener('input', dibujarCooperativas);
$('filtroEstadoCooperativa').addEventListener('change', dibujarCooperativas);
for (const id of ['buscarUsuario', 'filtroRol', 'filtroCooperativa', 'filtroEstadoUsuario']) {
    $(id).addEventListener(id === 'buscarUsuario' ? 'input' : 'change', dibujarUsuarios);
}

const rol = await exigirRoles(['administrador']);
if (rol) {
    try {
        await cargar();
    } catch (error) {
        console.error('No se pudo cargar el panel:', error);
        filaVacia($('tablaCooperativasPanel'), 6, 'No se pudo cargar.', 'text-danger');
        filaVacia($('tablaUsuarios'), 5, 'No se pudo cargar.', 'text-danger');
        mostrarAlerta(mensajeErrorBase(error, 'cargar el panel'), 'danger');
    }
}
