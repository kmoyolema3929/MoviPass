// frontend/js/asistente.js
// Asistente de primera vez del gerente (cambio 1, parte D):
// grupos de bus -> plantillas -> buses -> frecuencias -> personal, con el
// saludo «Bienvenido a {cooperativa}». Se puede saltar y no vuelve a salir
// (cerrar_asistente). Sin DOM ni Supabase: tests/asistente.test.cjs.
// Los datos llegan de progreso_asistente().

export const PASOS_ASISTENTE = [
    {
        id: 'grupos', clave: 'grupos', titulo: 'Grupos de bus', icono: 'collection', ruta: 'bus/grupos.html',
        texto: 'Agrupa tus buses, por ejemplo «Cómodos (importados)» o «Provinciales». Cada bus pertenece a un grupo y cada grupo tiene su hoja de ruta.'
    },
    {
        id: 'plantillas', clave: 'plantillas', titulo: 'Plantillas', icono: 'grid-3x3-gap', ruta: 'cooperativa/plantilla-asientos.html',
        texto: 'Diseña la distribución de asientos una vez y úsala en todos los buses iguales.'
    },
    {
        id: 'buses', clave: 'buses', titulo: 'Buses', icono: 'bus-front', ruta: 'bus/buses.html',
        texto: 'Registra cada bus con su placa, su grupo de bus y su plantilla de asientos.'
    },
    {
        id: 'frecuencias', clave: 'frecuencias', titulo: 'Frecuencias', icono: 'signpost-split', ruta: 'frecuencias/gestor-frecuencias.html',
        texto: 'Registra las frecuencias aprobadas por la ANT con su hora, precio y grupo de bus. Con ellas se arma la hoja de ruta.'
    },
    {
        id: 'personal', clave: 'personal', titulo: 'Personal', icono: 'people', ruta: 'cooperativa/personal.html',
        texto: 'Crea las cuentas de tus oficinistas (venden y validan pagos) y de tus usuarios bus (chofer, controlador o dueño).'
    }
];

/** Saludo del asistente. */
export function saludoAsistente(progreso) {
    const nombre = String(progreso?.cooperativa ?? '').trim();
    return nombre ? `Bienvenido a ${nombre}` : 'Bienvenido a MoviPass';
}

/** Pasos con su estado: hecho si ya hay al menos uno. */
export function estadoAsistente(progreso) {
    return PASOS_ASISTENTE.map(paso => {
        const cantidad = Number(progreso?.[paso.clave] ?? 0);
        return { ...paso, cantidad, hecho: cantidad > 0 };
    });
}

/** Índice del primer paso pendiente (o el último si todo está hecho). */
export function pasoInicial(progreso) {
    const i = estadoAsistente(progreso).findIndex(p => !p.hecho);
    return i === -1 ? PASOS_ASISTENTE.length - 1 : i;
}

/** El asistente se muestra solo si el gerente no lo cerró ni lo saltó. */
export function debeMostrarAsistente(progreso) {
    return Boolean(progreso) && !progreso.cerrado;
}

/** Texto del avance: «2 de 5 pasos listos». */
export function textoAvance(progreso) {
    const hechos = estadoAsistente(progreso).filter(p => p.hecho).length;
    return `${hechos} de ${PASOS_ASISTENTE.length} pasos listos`;
}
