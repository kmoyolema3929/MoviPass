// frontend/js/consultaBusqueda.js
// Consultas del buscador (cambio 1). Se usan las funciones de la base
// buscar_viajes() y detalle_viaje_publico(): funcionan sin sesión, solo
// devuelven viajes a la venta y solo campos seguros. Así el cliente, el
// visitante y el personal que compra para sí mismo ven los viajes de
// cualquier cooperativa sin abrir la lectura de las tablas.

import { supabase } from './supabaseClient.js';
import { viajeDesdeFila } from './filtrosBusqueda.js';

/**
 * @param {{origenCantonId: number, destinoCantonId: number, fecha: string, asientos: number}} criterios
 * @returns {Promise<object[]>} viajes para las tarjetas (ver viajeDesdeFila)
 */
export async function buscarViajes({ origenCantonId, destinoCantonId, fecha, asientos }) {
    const { data, error } = await supabase.rpc('buscar_viajes', {
        p_origen_canton_id: origenCantonId,
        p_destino_canton_id: destinoCantonId,
        p_fecha: fecha,
        p_asientos: asientos
    });

    if (error) throw error;
    return (data ?? []).map(viajeDesdeFila);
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
