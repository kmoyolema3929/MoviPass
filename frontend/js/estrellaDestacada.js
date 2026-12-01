// frontend/js/estrellaDestacada.js
// La estrella ★ para destacar o quitar una frecuencia (cambio 5). Una sola
// lógica para «Frecuencias» y la página «Publicidad» del gerente (cambio 12):
// las reglas son puedeDestacar() (destacadas.js) y el cambio lo hace
// marcar_frecuencia_destacada(), que en la base vuelve a revisar el cupo, la
// vigencia y que la cooperativa esté activa.

import { supabase } from './supabaseClient.js';
import { puedeDestacar } from './destacadas.js';
import { mensajeErrorBase } from './erroresBase.js';

/**
 * Botón de estrella dentro de un contenedor que muestra el motivo cuando no
 * se puede usar (un botón deshabilitado no muestra su title).
 * @param {{rol: string, frecuencia: object, cooperativa: object, usadas: number, hoy: string,
 *          descripcion: string, alPulsar: () => void}} opciones
 */
export function crearEstrella({ rol, frecuencia, cooperativa, usadas, hoy, descripcion, alPulsar }) {
    const permiso = puedeDestacar({ rol, frecuencia, cooperativa, usadas, hoy });
    const etiqueta = `${frecuencia.destacada ? 'Quitar de destacadas' : 'Destacar'}: ${descripcion}`;

    const estrella = document.createElement('button');
    estrella.type = 'button';
    estrella.className = `btn btn-sm ${frecuencia.destacada ? 'btn-warning' : 'btn-outline-warning'}`;
    estrella.textContent = frecuencia.destacada ? '★' : '☆';
    estrella.setAttribute('aria-label', etiqueta);
    estrella.setAttribute('aria-pressed', String(Boolean(frecuencia.destacada)));
    estrella.disabled = !permiso.permitido;
    estrella.addEventListener('click', alPulsar);

    const contenedor = document.createElement('span');
    contenedor.className = 'd-inline-block';
    contenedor.tabIndex = permiso.permitido ? -1 : 0;
    contenedor.title = permiso.permitido ? etiqueta : permiso.motivo;
    if (!permiso.permitido) {
        contenedor.setAttribute('aria-label', `${frecuencia.destacada ? 'Destacada' : 'No destacada'}. ${permiso.motivo}`);
    }
    contenedor.appendChild(estrella);
    return contenedor;
}

/** Mensaje del error al marcar o desmarcar (los de la base ya están en español). */
export function mensajeErrorDestacada(error) {
    // 40001: la frecuencia o la cooperativa ya no existe («Recarga la página»).
    if (error?.code === '40001' && error.message) return error.message;
    return mensajeErrorBase(error, 'cambiar la frecuencia destacada');
}

/**
 * Marca o desmarca la frecuencia (lo contrario de como está).
 * @returns {Promise<{usadas: number, cupo: number}|null>} el contador que devuelve la base
 */
export async function cambiarDestacada(frecuencia) {
    const { data, error } = await supabase.rpc('marcar_frecuencia_destacada', {
        p_frecuencia_id: frecuencia.id,
        p_destacada: !frecuencia.destacada
    });
    if (error) throw error;
    return (Array.isArray(data) ? data[0] : data) ?? null;
}
