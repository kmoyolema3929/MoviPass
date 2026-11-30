// frontend/js/reglasPersonal.js
// «Mi personal» del gerente (cambio 1, parte E): una sola lista con los
// oficinistas y los usuarios bus, su resumen y sus filtros. Sin DOM ni
// Supabase: se prueba con node --test (tests/reglasPersonal.test.cjs). Los
// datos llegan de obtener_oficinistas_de_cooperativa() y
// obtener_usuarios_bus_de_cooperativa().

export const TIPOS_PERSONAL = { oficinista: 'Oficinista', bus: 'Usuario bus' };
export const FUNCIONES = { chofer: 'Chofer', controlador: 'Controlador', dueno: 'Dueño' };

const buscable = texto => String(texto ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Une las dos listas en una sola, ordenada por apellidos. */
export function unirPersonal(oficinistas, usuariosBus) {
    const comun = p => ({
        id: p.id,
        nombres: p.nombres ?? '',
        apellidos: p.apellidos ?? '',
        cedula: p.cedula ?? '',
        telefono: p.telefono ?? '',
        estado: p.estado ?? 'activo'
    });
    return [
        ...(oficinistas ?? []).map(p => ({ ...comun(p), tipo: 'oficinista', ubicacion: p.ubicacion_oficina ?? '', funcion: '', buses: '' })),
        ...(usuariosBus ?? []).map(p => ({ ...comun(p), tipo: 'bus', ubicacion: '', funcion: p.funcion_bus ?? '', buses: p.buses_asignados ?? '' }))
    ].sort((a, b) => `${a.apellidos} ${a.nombres}`.localeCompare(`${b.apellidos} ${b.nombres}`, 'es'));
}

/** Resumen: total, oficinistas, choferes, controladores, dueños y suspendidos. */
export function resumenPersonal(lista) {
    const r = { total: 0, oficinistas: 0, choferes: 0, controladores: 0, duenos: 0, suspendidos: 0 };
    for (const p of lista ?? []) {
        r.total++;
        if (p.tipo === 'oficinista') r.oficinistas++;
        if (p.funcion === 'chofer') r.choferes++;
        if (p.funcion === 'controlador') r.controladores++;
        if (p.funcion === 'dueno') r.duenos++;
        if (p.estado === 'suspendido') r.suspendidos++;
    }
    return r;
}

/**
 * Filtra por nombre o cédula, tipo, función y estado (vacío = todos).
 * Elegir una función deja solo usuarios bus con esa función.
 */
export function filtrarPersonal(lista, { texto = '', tipo = '', funcion = '', estado = '' } = {}) {
    const buscado = buscable(texto);
    return (lista ?? []).filter(p =>
        (!tipo || p.tipo === tipo)
        && (!funcion || p.funcion === funcion)
        && (!estado || p.estado === estado)
        && (!buscado || buscable(`${p.nombres} ${p.apellidos} ${p.cedula}`).includes(buscado)));
}

/** «Ubicación o función» de la lista. */
export function detallePersonal(p) {
    if (p.tipo === 'oficinista') return p.ubicacion || 'Sin ubicación';
    return FUNCIONES[p.funcion] ?? 'Sin función';
}

/** Lo que falta completar (para un aviso en la fila). */
export function pendientePersonal(p) {
    if (p.tipo === 'oficinista' && !p.ubicacion) return 'Falta la ubicación de la oficina.';
    if (p.tipo === 'bus' && !p.funcion) return 'Falta la función (chofer, controlador o dueño).';
    return '';
}

/**
 * Campos que se ven en el formulario según lo que se hace:
 *  nuevo-oficinista, nuevo-bus, existente (con el tipo elegido), editar-oficinista, editar-bus.
 */
export function camposDelFormulario(modo, tipoExistente = 'oficinista') {
    const persona = ['cedula', 'nombres', 'apellidos', 'fecha_nacimiento'];
    const cuenta = ['email', 'password'];
    switch (modo) {
        case 'nuevo-oficinista': return [...persona, 'ubicacion', ...cuenta];
        case 'nuevo-bus': return [...persona, 'funcion', 'telefono', ...cuenta];
        case 'existente': return ['tipo', 'cedula', 'email', tipoExistente === 'bus' ? 'funcion' : 'ubicacion'];
        case 'editar-oficinista': return ['ubicacion'];
        case 'editar-bus': return ['cedula', 'nombres', 'apellidos', 'funcion', 'telefono'];
        default: return [];
    }
}

/** Título del formulario. */
export function tituloFormulario(modo, persona = null) {
    const nombre = persona ? `${persona.nombres} ${persona.apellidos}`.trim() : '';
    return {
        'nuevo-oficinista': 'Nuevo oficinista',
        'nuevo-bus': 'Nuevo usuario bus',
        existente: 'Asignar cuenta existente',
        'editar-oficinista': `Editar a ${nombre}`,
        'editar-bus': `Editar a ${nombre}`
    }[modo] ?? '';
}

/** Tipo pedido en la dirección (?tipo=oficinista|bus), para las direcciones antiguas. */
export function tipoDesdeUrl(search) {
    const tipo = new URLSearchParams(search ?? '').get('tipo');
    return tipo === 'oficinista' || tipo === 'bus' ? tipo : '';
}
