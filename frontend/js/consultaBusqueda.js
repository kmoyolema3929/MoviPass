// frontend/js/consultaBusqueda.js
// Consultas del buscador (cambio 1). Se usan las funciones de la base
// buscar_viajes() y detalle_viaje_publico(): funcionan sin sesión, solo
// devuelven viajes a la venta y solo campos seguros. Así el cliente y el
// visitante ven los viajes de cualquier cooperativa sin abrir la lectura de las tablas.

import { supabase } from './supabaseClient.js';
import { viajeDesdeFila } from './filtrosBusqueda.js';
import { mapaLlegadas } from './duracionViaje.js';

/**
 * Cambio 12: llegada aproximada de varios viajes (llegadas_de_viajes, sin
 * sesión). Si falla o la base aún no la tiene, los viajes siguen sin llegada.
 * @returns {Promise<Map<string, {hora: string, diaSiguiente: boolean}>>}
 */
export async function llegadasDeViajes(ids) {
    const unicos = [...new Set((ids ?? []).filter(Boolean).map(String))].slice(0, 200);
    if (unicos.length === 0) return new Map();
    const { data, error } = await supabase.rpc('llegadas_de_viajes', { p_viaje_ids: unicos });
    if (error) {
        console.warn('No se pudo leer la llegada aproximada de los viajes:', error);
        return new Map();
    }
    return mapaLlegadas(data);
}

/** Pone viaje.llegada ({hora, diaSiguiente} o null) a cada viaje. */
async function conLlegadas(viajes) {
    const llegadas = await llegadasDeViajes(viajes.map((v) => v.id));
    for (const v of viajes) v.llegada = llegadas.get(v.id) ?? null;
    return viajes;
}

/**
 * Cambio 12: cantones con viajes a la venta, para las listas de Origen y
 * Destino (ciudades_con_viajes(), sin sesión; solo ids de cantón).
 * Con 20261215100000_buscador_final.sql llegan los pares (origen, destino),
 * para que una lista dependa de la otra; con la versión anterior
 * (20261215090000), solo qué cantones son origen o destino (pares: null).
 * @returns {Promise<{origen: Set<string>, destino: Set<string>, pares: string[][]|null}|null>}
 *          null si falla o la base aún no la tiene: el buscador muestra todas las ciudades.
 */
export async function ciudadesConViajes() {
    const { data, error } = await supabase.rpc('ciudades_con_viajes');
    if (error) {
        console.warn('No se pudieron leer las ciudades con viajes; se muestran todas:', error);
        return null;
    }
    return lugaresConViajes(data);
}

/** Filas de ciudades_con_viajes() (pares o la versión anterior) → origen, destino y pares. */
export function lugaresConViajes(data) {
    const filas = Array.isArray(data) ? data : [];
    if (filas.some(f => f?.origen_canton_id !== undefined)) {
        const pares = filas.map(f => [String(f.origen_canton_id), String(f.destino_canton_id)]);
        return { origen: new Set(pares.map(p => p[0])), destino: new Set(pares.map(p => p[1])), pares };
    }
    return {
        origen: new Set(filas.filter(f => f.como_origen).map(f => String(f.canton_id))),
        destino: new Set(filas.filter(f => f.como_destino).map(f => String(f.canton_id))),
        pares: null
    };
}

/**
 * @param {{origenCantonId: number, destinoCantonId: number, fecha: string|null, asientos: number}} criterios
 *        fecha null (cambio 12): los próximos viajes de la ruta desde hoy, por fecha y hora.
 * @returns {Promise<object[]>} viajes para las tarjetas (ver viajeDesdeFila)
 */
export async function buscarViajes({ origenCantonId, destinoCantonId, fecha, asientos, horario = '' }) {
    const { data, error } = await supabase.rpc('buscar_viajes', {
        p_origen_canton_id: origenCantonId,
        p_destino_canton_id: destinoCantonId,
        p_fecha: fecha,
        p_asientos: asientos,
        // Cambio 12: «Horario de salida», solo si se eligió (20261215100000_buscador_final.sql).
        ...(horario ? { p_horario: horario } : {})
    });

    if (error) throw error;
    return conLlegadas((data ?? []).map(viajeDesdeFila));
}

/**
 * «Próximos viajes» de la portada (cambio 12): viajes a la venta desde ahora,
 * por páginas. La base recorta las fechas a hoy..hoy+14 y el límite a 50.
 * Cada fila trae total_viajes: el total con los mismos filtros, sin la página
 * (20261203100000_proximos_viajes_total.sql).
 * @param {{desde: string, hasta: string, cooperativaId?: string, tipo?: string, limite: number, desplazamiento: number}} pedido
 *        tipo (cambio 12): 'directo' o 'paradas'; vacío = todos.
 * @returns {Promise<{viajes: object[], total: number}>} viajes para las tarjetas (ver viajeDesdeFila) y el total
 */
export async function proximosViajes({ desde, hasta, cooperativaId = '', tipo = '', horario = '', limite, desplazamiento }) {
    const { data, error } = await supabase.rpc('proximos_viajes', {
        p_desde: desde,
        p_hasta: hasta,
        p_cooperativa_id: cooperativaId || null,
        p_limite: limite,
        p_desplazamiento: desplazamiento,
        // Solo con un tipo elegido: así sigue funcionando sin la migración 20261212100000.
        ...(tipo ? { p_tipo: tipo } : {}),
        // Cambio 12: «Horario de salida», solo si se eligió (20261215100000_buscador_final.sql).
        ...(horario ? { p_horario: horario } : {})
    });

    if (error) throw error;
    const filas = data ?? [];
    // Sin la migración aplicada no llega total_viajes: se toma lo recibido (una sola página).
    const total = filas.length ? Number(filas[0].total_viajes ?? filas.length) : 0;
    return { viajes: await conLlegadas(filas.map(viajeDesdeFila)), total };
}

/**
 * Detalle de un viaje a la venta: datos, cooperativa, bus (con foto), asientos,
 * distribución de la plantilla (baño, pasillo...) y asientos ocupados.
 * @returns {Promise<object|null>} null si ya no está a la venta.
 */
export async function detalleViaje(viajeId) {
    const { data, error } = await supabase.rpc('detalle_viaje_publico', { p_viaje_id: viajeId });
    if (error) throw error;
    return data ?? null;
}

/** URL pública de la foto del bus (bucket público fotos-buses). */
export function urlFotoBus(ruta) {
    return ruta ? supabase.storage.from('fotos-buses').getPublicUrl(ruta).data.publicUrl : '';
}
