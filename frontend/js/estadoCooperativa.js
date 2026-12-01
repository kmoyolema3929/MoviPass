// frontend/js/estadoCooperativa.js
// Suspender o activar una cooperativa (cambio 12). Una sola función para
// «Cooperativas» (cooperativas.js) y el panel del superadministrador
// (inicioAdmin.js): el mismo update a la tabla de siempre, ahora con el
// motivo (el disparador registrar_suspension_cooperativa lo exige y guarda
// quién y cuándo). Antes de suspender avisa cuántos viajes con boletos
// vendidos tiene desde hoy (viajes_con_boletos_desde_hoy).

import { supabase } from './supabaseClient.js';
import { abrirVentanaEstado } from './ventanaEstado.js';
import { accionEstadoCooperativa, avisoViajesVendidos } from './reglasSuspension.js';

export const COLUMNAS_SUSPENSION_COOPERATIVA = 'motivo_suspension, suspendida_en';

async function contarViajesVendidos(cooperativaId) {
    const { data, error } = await supabase.rpc('viajes_con_boletos_desde_hoy', { p_cooperativa_id: cooperativaId });
    if (error) {
        console.error('No se pudieron contar los viajes vendidos:', error);
        return 'No se pudo revisar si tiene viajes con boletos vendidos desde hoy.';
    }
    return avisoViajesVendidos(data);
}

/**
 * Pide confirmación (y el motivo al suspender) y guarda el cambio.
 * @param {{id: string, nombre: string, ruc?: string, estado: string}} cooperativa
 * @returns {Promise<object|null>} La cooperativa con su estado nuevo, o null si se canceló.
 */
export async function cambiarEstadoCooperativa(cooperativa) {
    const accion = accionEstadoCooperativa(cooperativa);
    const suspender = accion === 'suspender';
    const avisos = suspender
        ? ['Sus viajes dejarán de buscarse y venderse en la aplicación, en la oficina y en ruta.',
            await contarViajesVendidos(cooperativa.id)]
        : [];

    let actualizada = null;
    const hecho = await abrirVentanaEstado({
        accion,
        titulo: suspender ? 'Suspender cooperativa' : 'Activar cooperativa',
        datos: [['Cooperativa', cooperativa.nombre], ['RUC', cooperativa.ruc ?? '']],
        avisos,
        accionError: `${accion} la cooperativa`,
        alConfirmar: async motivo => {
            const cambios = suspender
                ? { estado: 'suspendida', motivo_suspension: motivo }
                : { estado: 'activa', motivo_suspension: null };
            const { data, error } = await supabase.from('cooperativas').update(cambios)
                .eq('id', cooperativa.id).select(`id, estado, ${COLUMNAS_SUSPENSION_COOPERATIVA}`).single();
            if (error) throw error;
            actualizada = { ...cooperativa, ...data };
        }
    });
    return hecho ? actualizada : null;
}
