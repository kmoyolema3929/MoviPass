// frontend/js/filtrosBusqueda.js
// Buscador de viajes (cambio 1, parte B). Sin DOM ni Supabase: se prueba con
// node --test (tests/filtrosBusqueda.test.cjs). Lo usan busqueda.js (el
// formulario) y resultadosBusqueda.js (las tarjetas y los filtros), en la
// portada sin sesión y en el buscador del cliente y del personal.

/** Máximo de asientos por compra (igual que reglasCompra.MAX_ASIENTOS_COMPRA y la base). */
export const MAX_ASIENTOS_BUSQUEDA = 10;

/** "2026-11-17" -> "2026-11-18" (sin depender de la zona horaria del equipo). */
export function diaSiguiente(fechaISO) {
    const [anio, mes, dia] = String(fechaISO).split('-').map(Number);
    return new Date(Date.UTC(anio, mes - 1, dia + 1)).toISOString().slice(0, 10);
}

/** "2026-11-05" -> "05/11/2026" */
export function fechaCorta(fechaISO) {
    const [anio, mes, dia] = String(fechaISO).slice(0, 10).split('-');
    return `${dia}/${mes}/${anio}`;
}

/**
 * Errores del formulario de búsqueda, junto a cada campo ({} si está bien).
 * @param {{provinciaOrigen, origen, provinciaDestino, destino, fecha, asientos}} v
 * @param {string} hoy Fecha de hoy en Ecuador (AAAA-MM-DD).
 */
export function revisarBusqueda(v, hoy) {
    const errores = {};

    if (!v.origen) {
        errores.origen = v.provinciaOrigen ? 'Elige el cantón de origen.' : 'Elige la provincia y el cantón de origen.';
    }
    if (!v.destino) {
        errores.destino = v.provinciaDestino ? 'Elige el cantón de destino.' : 'Elige la provincia y el cantón de destino.';
    }
    if (v.origen && v.destino && String(v.origen) === String(v.destino)) {
        errores.destino = 'El origen y el destino deben ser diferentes.';
    }

    if (!v.fecha || !/^\d{4}-\d{2}-\d{2}$/.test(v.fecha)) errores.fecha = 'Elige la fecha de viaje.';
    else if (v.fecha < hoy) errores.fecha = 'La fecha de viaje no puede ser anterior a hoy.';

    const asientos = String(v.asientos ?? '').trim();
    if (!asientos) errores.asientos = 'Indica cuántos asientos necesitas.';
    else if (!/^\d+$/.test(asientos) || Number(asientos) < 1 || Number(asientos) > MAX_ASIENTOS_BUSQUEDA) {
        errores.asientos = `Elige de 1 a ${MAX_ASIENTOS_BUSQUEDA} asientos.`;
    }

    return errores;
}

/** Criterios para buscar_viajes() a partir de los valores del formulario ya revisados. */
export function criteriosBusqueda(v) {
    return {
        origenCantonId: Number(v.origen),
        destinoCantonId: Number(v.destino),
        fecha: v.fecha,
        asientos: Number(v.asientos)
    };
}

/** Viaje para las tarjetas a partir de una fila de buscar_viajes(). */
export function viajeDesdeFila(fila) {
    const precio = Number(fila?.precio);
    if (fila?.precio === null || fila?.precio === '' || !Number.isFinite(precio)) {
        throw new Error('El viaje tiene un precio inválido.');
    }

    return {
        id: String(fila.viaje_id),
        fecha: fila.fecha,
        hora: String(fila.hora ?? ''),
        salidaEn: `${fila.fecha}T${fila.hora}-05:00`,
        origen: fila.origen,
        destino: fila.destino,
        tipo: fila.tipo,
        precio,
        cooperativaId: String(fila.cooperativa_id),
        cooperativaNombre: fila.cooperativa,
        logoUrl: fila.logo_url ?? '',
        colorPrimario: fila.color_primario ?? '',
        colorSecundario: fila.color_secundario ?? '',
        grupoId: fila.grupo_id ? String(fila.grupo_id) : '',
        grupoNombre: fila.grupo ?? '',
        tipoBusNombre: fila.tipo_bus ?? '',
        asientosTotal: Number(fila.asientos_total ?? 0),
        asientosLibres: Number(fila.asientos_libres ?? 0),
        tieneFoto: Boolean(fila.tiene_foto)
    };
}

/**
 * Opciones únicas para un filtro, ordenadas por nombre: [[valor, nombre]].
 * El grupo de bus es de cada cooperativa: su nombre lleva la cooperativa.
 */
export function opcionesFiltro(viajes, tipo) {
    const mapa = new Map();
    for (const v of viajes ?? []) {
        if (tipo === 'cooperativa') mapa.set(v.cooperativaId, v.cooperativaNombre);
        else if (tipo === 'grupo' && v.grupoId) mapa.set(v.grupoId, `${v.grupoNombre} · ${v.cooperativaNombre}`);
    }
    return [...mapa].sort((a, b) => String(a[1]).localeCompare(String(b[1]), 'es'));
}

/** Viajes que cumplen los filtros (vacío = todos). No cambia la lista original. */
export function filtrarViajes(viajes, { cooperativa = '', grupo = '' } = {}) {
    return (viajes ?? []).filter(v =>
        (!cooperativa || v.cooperativaId === cooperativa) && (!grupo || v.grupoId === grupo));
}

/** Texto de los asientos libres de la tarjeta. */
export function textoAsientosLibres(libres) {
    const n = Number(libres) || 0;
    if (n === 0) return 'Sin asientos libres';
    if (n === 1) return '¡Último asiento libre!';
    if (n <= 5) return `¡Últimos ${n} asientos libres!`;
    return `${n} asientos libres`;
}

/** Texto del estado de los resultados. */
export function textoEstado(total, visibles) {
    if (total === 0) return 'No se encontraron viajes para el origen, destino, fecha y asientos elegidos.';
    if (visibles === 0) return 'No hay viajes que coincidan con los filtros seleccionados.';
    return `${visibles} ${visibles === 1 ? 'viaje encontrado' : 'viajes encontrados'}.`;
}

/** Dirección de la selección de asientos de un viaje (relativa a la página base dada). */
export function urlSeleccion(base, viajeId) {
    return `${base}?viaje_id=${encodeURIComponent(viajeId)}`;
}

/** Parámetros de la dirección para repetir una búsqueda (?origen=&destino=&fecha=&asientos=). */
export function busquedaDesdeUrl(search, hoy) {
    const p = new URLSearchParams(search ?? '');
    const entero = valor => (/^\d+$/.test(valor ?? '') ? valor : '');
    const fecha = p.get('fecha') ?? '';
    return {
        origen: entero(p.get('origen')),
        destino: entero(p.get('destino')),
        fecha: /^\d{4}-\d{2}-\d{2}$/.test(fecha) && fecha >= hoy ? fecha : hoy,
        asientos: entero(p.get('asientos')) || '1'
    };
}
