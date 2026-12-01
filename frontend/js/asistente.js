// frontend/js/asistente.js
// Asistente de primera vez del gerente (cambio 1, parte D), con el saludo
// «Bienvenido a {cooperativa}». Se puede saltar y no vuelve a salir
// (cerrar_asistente). Sin DOM ni Supabase: tests/gerente.test.cjs.
//
// Cambio 12: usa los MISMOS 7 pasos y el mismo orden que «Configura tu
// cooperativa» del panel y el aviso «¡Listo! Siguiente…» (panelGerente.js):
// grupos de bus → plantillas → personal → buses → frecuencias → cuenta para
// transferencias → hoja de ruta.
// Los pasos llegan de resumen_panel_gerente().pasos; el saludo y si el
// gerente lo cerró, de progreso_asistente().

import { avanceConfiguracion, pasoActual, pasosConfiguracion } from './panelGerente.js';

/** Los pasos del asistente (id, título, icono, a dónde ir y la frase que los explica). */
export const PASOS_ASISTENTE = pasosConfiguracion({}).map(({ id, titulo, icono, href, texto }) => ({ id, titulo, icono, href, texto }));

/** Saludo del asistente. */
export function saludoAsistente(progreso) {
    const nombre = String(progreso?.cooperativa ?? '').trim();
    return nombre ? `Bienvenido a ${nombre}` : 'Bienvenido a MoviPass';
}

/** Pasos con su estado (hecho, bloqueado y motivo) a partir de resumen_panel_gerente().pasos. */
export function estadoAsistente(pasosResumen) {
    return pasosConfiguracion(pasosResumen ?? {});
}

/** Índice del paso actual (el primero sin hacer) o el último si todo está hecho. */
export function pasoInicial(pasosResumen) {
    const pasos = estadoAsistente(pasosResumen);
    const actual = pasoActual(pasos);
    return actual ? pasos.indexOf(actual) : pasos.length - 1;
}

/** El asistente se muestra solo si el gerente no lo cerró ni lo saltó. */
export function debeMostrarAsistente(progreso) {
    return Boolean(progreso) && !progreso.cerrado;
}

/** Texto del avance: «2 de 7 pasos listos». */
export function textoAvance(pasosResumen) {
    const { hechos, total } = avanceConfiguracion(estadoAsistente(pasosResumen));
    return `${hechos} de ${total} pasos listos`;
}

/** Lo que dice el asistente del estado de un paso. */
export function textoEstadoPaso(paso) {
    if (paso?.hecho) return 'Listo.';
    if (paso?.bloqueado && paso.motivo) return paso.motivo;
    return paso?.siguiente ?? '';
}
