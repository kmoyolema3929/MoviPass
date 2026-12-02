// frontend/js/panelAdmin.js
// Panel del superadministrador (cambio 1, parte C): cooperativas y usuarios
// filtrables por rol y por cooperativa. Sin DOM ni Supabase: se prueba con
// node --test (tests/panelAdmin.test.cjs). Los datos llegan de la tabla
// cooperativas y de usuarios_para_admin() (una fila por cooperativa asignada).

import { NOMBRE_ROL } from './menus.js';
import { FILAS_POR_PAGINA, elementosPagina, paginaValida, totalPaginas } from './paginacion.js';

export const ORDEN_ROLES = ['administrador', 'cooperativa', 'oficinista', 'bus', 'cliente'];

export const NOMBRE_FUNCION = { chofer: 'Chofer', controlador: 'Controlador', dueno: 'Dueño' };

/** Texto sin tildes y en minúsculas para buscar. */
export function textoBuscable(texto) {
    return String(texto ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/** Une las filas de usuarios_para_admin() en un usuario con la lista de sus cooperativas. */
export function unirUsuarios(filas) {
    const porId = new Map();
    for (const fila of filas ?? []) {
        let usuario = porId.get(fila.id);
        if (!usuario) {
            usuario = {
                id: fila.id,
                cedula: fila.cedula ?? '',
                nombres: fila.nombres ?? '',
                apellidos: fila.apellidos ?? '',
                correo: fila.correo ?? '',
                telefono: fila.telefono ?? '',
                rol: fila.rol,
                estado: fila.estado,
                motivo_suspension: fila.motivo_suspension ?? null,
                suspendido_en: fila.suspendido_en ?? null,
                creado_en: fila.creado_en,
                ultimo_ingreso: fila.ultimo_ingreso ?? null,
                correo_confirmado: Boolean(fila.correo_confirmado),
                cooperativas: []
            };
            porId.set(fila.id, usuario);
        }
        if (fila.cooperativa_id) {
            usuario.cooperativas.push({
                id: fila.cooperativa_id,
                nombre: fila.cooperativa ?? '',
                funcion_bus: fila.funcion_bus ?? null,
                ubicacion_oficina: fila.ubicacion_oficina ?? null
            });
        }
    }
    return [...porId.values()].sort((a, b) =>
        `${a.apellidos} ${a.nombres}`.localeCompare(`${b.apellidos} ${b.nombres}`, 'es'));
}

/** Cifras de usuarios: total, por rol, suspendidos y sin correo confirmado. */
export function resumenUsuarios(usuarios) {
    const porRol = Object.fromEntries(ORDEN_ROLES.map(r => [r, 0]));
    let suspendidos = 0;
    let sinConfirmar = 0;
    for (const u of usuarios ?? []) {
        porRol[u.rol] = (porRol[u.rol] ?? 0) + 1;
        if (u.estado === 'suspendido') suspendidos++;
        if (!u.correo_confirmado) sinConfirmar++;
    }
    return { total: (usuarios ?? []).length, porRol, suspendidos, sinConfirmar };
}

/**
 * Usuarios que cumplen los filtros (vacío = todos).
 * @param {{rol?: string, cooperativa?: string, estado?: string, texto?: string}} filtros
 */
export function filtrarUsuarios(usuarios, { rol = '', cooperativa = '', estado = '', texto = '' } = {}) {
    const buscado = textoBuscable(texto);
    return (usuarios ?? []).filter(u =>
        (!rol || u.rol === rol)
        && (!estado || u.estado === estado)
        && (!cooperativa || (cooperativa === 'ninguna'
            ? u.cooperativas.length === 0
            : u.cooperativas.some(c => c.id === cooperativa)))
        && (!buscado || textoBuscable(`${u.nombres} ${u.apellidos} ${u.cedula} ${u.correo}`).includes(buscado)));
}

/** Detalle del usuario en su cooperativa: «Chofer · Flota X» u «Oficina Quito · Flota X». */
export function textoCooperativas(usuario) {
    return usuario.cooperativas.map(c => {
        const detalle = c.funcion_bus ? NOMBRE_FUNCION[c.funcion_bus] ?? c.funcion_bus : c.ubicacion_oficina;
        return detalle ? `${detalle} · ${c.nombre}` : c.nombre;
    }).join(', ');
}

/** Cooperativas con cuántos gerentes, oficinistas y usuarios bus tiene cada una. */
export function resumenCooperativas(cooperativas, usuarios) {
    return (cooperativas ?? []).map(c => {
        const delPersonal = (usuarios ?? []).filter(u => u.cooperativas.some(x => x.id === c.id));
        const contar = rol => delPersonal.filter(u => u.rol === rol).length;
        // Cambio 12: «Asignar usuario» aparece si no tiene un gerente ACTIVO.
        const gerentesActivos = delPersonal.filter(u => u.rol === 'cooperativa' && u.estado === 'activo').length;
        return {
            ...c,
            gerentes: contar('cooperativa'),
            gerentesActivos,
            oficinistas: contar('oficinista'),
            usuariosBus: contar('bus'),
            sinGerente: contar('cooperativa') === 0,
            sinGerenteActivo: gerentesActivos === 0
        };
    });
}

/** Cooperativas por nombre o RUC y por estado. */
export function filtrarCooperativas(cooperativas, { texto = '', estado = '' } = {}) {
    const buscado = textoBuscable(texto);
    return (cooperativas ?? []).filter(c =>
        (!estado || c.estado === estado)
        && (!buscado || textoBuscable(`${c.nombre} ${c.ruc}`).includes(buscado)));
}

/** Nombre del rol para mostrar. */
export function nombreRol(rol) {
    return NOMBRE_ROL[rol] ?? rol;
}

/**
 * Cambio 12: una página de una tabla ya cargada (10 filas). Si la lista se
 * achica (por ejemplo, al suspender con el filtro «Activos»), la página se
 * ajusta a la última que exista.
 * @returns {{filas: Array, pagina: number, paginas: number, total: number}}
 */
export function paginarLista(lista, pagina, porPagina = FILAS_POR_PAGINA) {
    const total = (lista ?? []).length;
    const paginas = totalPaginas(total, porPagina);
    const actual = paginaValida(pagina, paginas);
    return { filas: elementosPagina(lista, actual, porPagina), pagina: actual, paginas, total };
}
