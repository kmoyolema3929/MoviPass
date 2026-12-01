// frontend/js/panelGerente.js
// Panel del gerente (cambio 12): lógica sin DOM ni Supabase, se prueba con
// node --test (tests/panelGerente.test.cjs). Los datos llegan de
// resumen_panel_gerente(), despacho_del_dia() y mis_avisos(); la página es
// inicioGerente.js.
//  - Configuración: 7 pasos (grupos, plantillas, personal, buses con
//    plantilla, frecuencias, cuenta para transferencias y hoja de ruta), cuál
//    es el actual y cuándo se oculta. El asistente (asistente.js) y el aviso
//    «¡Listo! Siguiente…» (siguientePaso.js) usan los mismos pasos.
//  - Cifras de hoy, viajes de hoy (máximo 6) y avisos en una sola lista (los
//    muestra la campana del marco, diseno.js).

import { dinero } from './reglasReporte.js';
import { avisoHojaRuta, estadoOperativo, textoBus } from './reglasOperacion.js';
import { enlaceAviso, primerNombre } from './menus.js';

/* ---------- Encabezado ---------- */

/** «Hola, María» (el nombre del gerente, no el de la cooperativa). */
export function saludoGerente(perfil, correo = '') {
    return `Hola, ${primerNombre(perfil, correo)}`;
}

/** «sábado, 29 de noviembre» (fecha AAAA-MM-DD, sin cambiar de día por la zona horaria). */
export function fechaLarga(fecha) {
    const [a, m, d] = String(fecha ?? '').split('-').map(Number);
    if (!a || !m || !d) return '';
    return new Intl.DateTimeFormat('es-EC', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
        .format(new Date(Date.UTC(a, m - 1, d)));
}

/* ---------- Configuración ---------- */

/** Orden de los pasos (cambio 12): el panel, el asistente y el aviso «¡Listo! Siguiente…» lo usan. */
export const ORDEN_PASOS = ['grupos', 'plantillas', 'personal', 'buses', 'frecuencias', 'cuenta', 'hoja'];

/** «Personal»: qué falta (o null si ya hay 1 oficinista activo y 1 usuario bus activo). */
export function faltaPersonal(p = {}) {
    // Sin estos datos (migración 20261208110000 sin aplicar) no se puede saber: no se exige.
    if (!('oficinistas_activos' in (p ?? {})) && !('usuarios_bus_activos' in (p ?? {}))) return null;
    if (!(Number(p.oficinistas_activos) > 0)) return 'oficinista';
    if (!(Number(p.usuarios_bus_activos) > 0)) return 'bus';
    return null;
}

/**
 * «Cuenta para transferencias»: ¿la registró? Sin el dato (migración
 * 20261212090000 sin aplicar) no se puede saber: no se exige.
 */
export function tieneCuentaPago(p = {}) {
    if (!('cuenta_pago' in (p ?? {}))) return true;
    return p.cuenta_pago === true;
}

/**
 * Los 7 pasos para empezar a vender, en orden: grupos de bus → plantillas →
 * personal → buses → frecuencias → cuenta para transferencias → hoja de ruta.
 * La cuenta va antes de la hoja de ruta: con la hoja de ruta se empieza a
 * vender y los clientes pagan por transferencia o depósito a esa cuenta.
 * Cada uno: hecho, bloqueado (y su motivo, para el aviso al pasar el mouse),
 * a dónde ir (relativo a pages/cooperativa/), el botón y una frase para el asistente.
 * @param {{grupos?: number, plantillas?: number, oficinistas_activos?: number, usuarios_bus_activos?: number,
 *          buses?: number, buses_sin_plantilla?: string[], frecuencias?: number, cuenta_pago?: boolean,
 *          hojas_desde_hoy?: number}} p
 *        resumen_panel_gerente().pasos
 */
export function pasosConfiguracion(p = {}) {
    const n = clave => Math.max(0, Number(p?.[clave]) || 0);
    const sinPlantilla = Array.isArray(p?.buses_sin_plantilla) ? p.buses_sin_plantilla : [];
    const grupos = n('grupos');
    const plantillas = n('plantillas');
    const buses = n('buses');
    const frecuencias = n('frecuencias');
    // «Buses»: al menos un bus con plantilla de asientos.
    const busesListos = buses - sinPlantilla.length > 0;
    const personal = faltaPersonal(p);
    const cuentaLista = tieneCuentaPago(p);
    const motivoBuses = grupos === 0 && plantillas === 0 ? 'Primero crea un grupo y una plantilla.'
        : grupos === 0 ? 'Primero crea un grupo de bus.'
            : plantillas === 0 ? 'Primero crea una plantilla de asientos.' : '';

    return [
        {
            id: 'grupos', titulo: 'Grupos de bus', icono: 'collection', href: '../bus/grupos.html',
            hecho: grupos > 0, boton: 'Crear grupos', siguiente: 'Crea tu primer grupo de bus.',
            texto: 'Agrupa tus buses, por ejemplo «Cómodos (importados)» o «Provinciales». Cada grupo tiene su hoja de ruta.'
        },
        {
            id: 'plantillas', titulo: 'Plantillas', icono: 'grid-3x3-gap', href: 'plantilla-asientos.html',
            hecho: plantillas > 0, boton: 'Crear plantillas', siguiente: 'Diseña la plantilla de asientos de tus buses.',
            texto: 'Diseña la distribución de asientos una vez y úsala en todos los buses iguales.'
        },
        {
            id: 'personal', titulo: 'Personal', icono: 'people',
            href: personal === 'bus' ? 'personal.html#nuevo-bus' : 'personal.html#nuevo-oficinista',
            hecho: personal === null,
            boton: personal === 'bus' ? 'Crear usuario bus' : 'Crear oficinista',
            siguiente: personal === 'bus' ? 'Crea tu primer usuario bus.' : 'Crea tu primer oficinista.',
            texto: 'Necesitas al menos un oficinista (vende y valida pagos) y un usuario bus (chofer, controlador o dueño) activos.'
        },
        {
            id: 'buses', titulo: 'Buses', icono: 'bus-front', href: '../bus/buses.html',
            hecho: busesListos,
            bloqueado: Boolean(motivoBuses), motivo: motivoBuses,
            boton: buses > 0 ? 'Revisar buses' : 'Registrar buses',
            siguiente: buses > 0
                ? `Pon la plantilla de asientos a: ${sinPlantilla.join(', ')}.`
                : 'Registra tus buses con su grupo, su plantilla y su usuario bus.',
            texto: 'Registra cada bus con su placa, su grupo, su plantilla de asientos y su usuario bus habitual.'
        },
        {
            id: 'frecuencias', titulo: 'Frecuencias', icono: 'signpost-split', href: '../frecuencias/gestor-frecuencias.html',
            hecho: frecuencias > 0, boton: 'Registrar frecuencias', siguiente: 'Registra las frecuencias aprobadas de tu cooperativa.',
            texto: 'Registra las frecuencias aprobadas por la ANT con su hora, precio y grupo de bus.'
        },
        {
            // Cambio 12: obligatoria. Sin ella el cliente no puede pagar en la
            // aplicación (no ve «Transferencia» ni «Depósito» y la base rechaza la compra).
            id: 'cuenta', titulo: 'Cuenta para transferencias', icono: 'bank', href: 'mi-cooperativa.html#formCuenta',
            hecho: cuentaLista, boton: 'Registrar cuenta',
            siguiente: 'Registra la cuenta bancaria donde tus clientes transfieren o depositan.',
            texto: 'Tus clientes pagan por transferencia o depósito a esta cuenta. Sin ella no pueden comprar en la aplicación.'
        },
        {
            id: 'hoja', titulo: 'Hoja de ruta', icono: 'calendar3', href: '../frecuencias/hoja-ruta.html',
            hecho: n('hojas_desde_hoy') > 0,
            bloqueado: !busesListos || frecuencias === 0,
            motivo: !busesListos || frecuencias === 0 ? 'Antes necesitas buses con plantilla y al menos una frecuencia.' : '',
            boton: 'Generar hoja de ruta', siguiente: 'Genera la hoja de ruta para empezar a vender.',
            texto: 'MoviPass reparte tus buses entre las frecuencias de cada grupo. Con ella empiezas a vender.'
        }
    ].map(paso => ({ ...paso, bloqueado: Boolean(paso.bloqueado) && !paso.hecho, motivo: paso.hecho ? '' : (paso.motivo ?? '') }));
}

/** El paso actual: el primero sin hacer (null si están todos). */
export function pasoActual(pasos) {
    return (pasos ?? []).find(p => !p.hecho) ?? null;
}

/** La tarjeta «Configura tu cooperativa» se ve solo mientras falte algún paso. */
export function mostrarConfiguracion(pasos) {
    return pasoActual(pasos) !== null;
}

/** Avance: { hechos: 2, total: 5, texto: '2 de 5', porcentaje: 40 }. */
export function avanceConfiguracion(pasos) {
    const total = (pasos ?? []).length;
    const hechos = (pasos ?? []).filter(p => p.hecho).length;
    return { hechos, total, texto: `${hechos} de ${total}`, porcentaje: total ? Math.round((hechos / total) * 100) : 0 };
}

/** Estado del chip de cada paso: 'hecho' (✓), 'actual' (●) o 'pendiente' (○). */
export function estadoChip(paso, actual) {
    if (paso.hecho) return 'hecho';
    return actual && paso.id === actual.id ? 'actual' : 'pendiente';
}

/* ---------- Cifras de hoy ---------- */

/** Número entero con separador de miles (0 se muestra como 0). */
export function formatoEntero(valor) {
    return Math.max(0, Math.trunc(Number(valor) || 0)).toLocaleString('en-US');
}

/** «DD/MM» de una fecha AAAA-MM-DD, o '' si no hay. */
export function fechaCorta(fecha) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(fecha ?? ''));
    return m ? `${m[3]}/${m[2]}` : '';
}

/**
 * Las tarjetas de «Hoy», en orden. Un 0 se muestra como 0 (no se oculta).
 * @param {{viajes?: number, boletos_vendidos?: number, ingresos?: number,
 *          comprobantes_por_aprobar?: number, hoja_ruta_hasta?: string|null}} hoy
 */
export function cifrasDeHoy(hoy = {}) {
    const hasta = fechaCorta(hoy?.hoja_ruta_hasta);
    return [
        { id: 'viajes', etiqueta: 'Viajes de hoy', valor: formatoEntero(hoy?.viajes), icono: 'bus-front', href: '../oficinista/despacho.html' },
        { id: 'boletos', etiqueta: 'Boletos vendidos hoy', valor: formatoEntero(hoy?.boletos_vendidos), icono: 'ticket-perforated', href: 'reportes.html' },
        { id: 'ingresos', etiqueta: 'Ingresos de hoy', valor: dinero(hoy?.ingresos), icono: 'cash-coin', href: 'reportes.html' },
        { id: 'comprobantes', etiqueta: 'Comprobantes por aprobar', valor: formatoEntero(hoy?.comprobantes_por_aprobar), icono: 'patch-check', href: 'reportes.html' },
        {
            id: 'hoja',
            etiqueta: hasta ? 'Hoja de ruta hasta' : 'Hoja de ruta',
            valor: hasta || 'Sin días',
            icono: 'calendar3',
            href: '../frecuencias/hoja-ruta.html'
        }
    ];
}

/* ---------- Viajes de hoy ---------- */

export const MAX_VIAJES_PANEL = 6;

/** Nombre corto del usuario bus: «Ana Pérez» o «Sin asignar». */
export function nombreUsuarioBus(usuario) {
    const nombre = `${String(usuario?.nombres ?? '').trim().split(/\s+/)[0] ?? ''} ${String(usuario?.apellidos ?? '').trim().split(/\s+/)[0] ?? ''}`.trim();
    return nombre || 'Sin asignar';
}

/**
 * Viajes de hoy para la lista compacta (despacho_del_dia().viajes), ya en
 * orden de hora. Máximo 6; «resto» dice cuántos más hay.
 */
export function viajesDeHoy(viajes, maximo = MAX_VIAJES_PANEL) {
    const lista = Array.isArray(viajes) ? viajes : [];
    return {
        filas: lista.slice(0, maximo).map(v => ({
            id: v.id,
            hora: String(v.hora ?? '').slice(0, 5),
            ruta: `${v.origen ?? ''} → ${v.destino ?? ''}`,
            bus: textoBus(v.bus),
            usuario: nombreUsuarioBus(v.usuario_bus),
            sinUsuario: !v.usuario_bus,
            estado: estadoOperativo(v.estado_operativo)
        })),
        total: lista.length,
        resto: Math.max(0, lista.length - maximo)
    };
}

/* ---------- Avisos ---------- */

const ORDEN_NIVEL = { danger: 0, warning: 1, info: 2 };
const ICONO_NIVEL = { danger: 'exclamation-octagon', warning: 'exclamation-triangle', info: 'info-circle' };
const CLASE_NIVEL = { danger: 'mp-aviso--peligro', warning: 'mp-aviso--aviso', info: 'mp-aviso--info' };
const COLOR_NIVEL = { danger: 'text-danger', warning: 'text-warning', info: 'text-info' };
// Cambio 12: título corto de cada aviso en la campana (el detalle lo da mis_avisos()).
const TITULO_AVISO = {
    perfil_incompleto: 'Perfil incompleto',
    contrasena_temporal: 'Contraseña temporal',
    compra_sin_comprobante: 'Falta tu comprobante',
    comprobantes_por_aprobar: 'Comprobante por aprobar',
    cuenta_pago_faltante: 'Falta la cuenta bancaria',
    frecuencias_sin_duracion: 'Faltan duraciones',
    destacadas_por_vencer: 'Destacadas por vencer',
    destacadas_vencidas: 'Destacadas vencidas'
};
const TITULO_HOJA_RUTA = 'Hoja de ruta sin generar';
const FRASE_HOJA_RUTA = /^la hoja de ruta automática no se pudo generar\s*/i;

/**
 * Detalle del aviso de la hoja de ruta sin repetir el título: la base guarda
 * «La hoja de ruta automática no se pudo generar del 01/12/2026 al
 * 15/12/2026: motivo». Queda «Grupo Cómodos, del 01/12/2026 al 15/12/2026:
 * motivo».
 */
export function detalleHojaRuta(grupo) {
    const texto = String(grupo?.aviso_hoja_ruta ?? '').trim().replace(FRASE_HOJA_RUTA, '').replace(/^[:.]\s*/, '');
    const nombre = String(grupo?.nombre ?? '').trim();
    if (!nombre) return texto ? texto.charAt(0).toUpperCase() + texto.slice(1) : '';
    return texto ? `Grupo ${nombre}${/^del /.test(texto) ? ', ' : ': '}${texto}` : `Grupo ${nombre}.`;
}

/**
 * Hora relativa del aviso: «hace un momento», «hace 5 min», «hace 3 h»,
 * «ayer» o la fecha (día/mes). '' si no tiene hora. Días de Ecuador.
 */
export function horaRelativa(momento, ahora = new Date()) {
    const t = Date.parse(momento ?? '');
    if (!Number.isFinite(t)) return '';
    const minutos = Math.floor((ahora.getTime() - t) / 60000);
    if (minutos < 1) return 'hace un momento';
    if (minutos < 60) return `hace ${minutos} min`;
    const dia = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(d);
    const hoy = dia(ahora);
    const ayer = dia(new Date(Date.parse(`${hoy}T12:00:00-05:00`) - 86400000));
    const suyo = dia(new Date(t));
    if (suyo === hoy) return `hace ${Math.floor(minutos / 60)} h`;
    if (suyo === ayer) return 'ayer';
    return new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', day: '2-digit', month: '2-digit' }).format(new Date(t));
}

const TEXTO_ENLACE = {
    perfil_incompleto: 'Completar perfil',
    contrasena_temporal: 'Cambiar contraseña',
    compra_sin_comprobante: 'Subir comprobante',
    comprobantes_por_aprobar: 'Ver pagos',
    cuenta_pago_faltante: 'Registrar cuenta',
    frecuencias_sin_duracion: 'Ir a Frecuencias',
    destacadas_por_vencer: 'Ver publicidad',
    destacadas_vencidas: 'Ver publicidad'
};

/**
 * Une los avisos de mis_avisos() y los de la hoja de ruta de cada grupo en
 * una sola lista, del más grave al más leve, con su icono, color y enlace.
 * La muestra la campana del marco (diseno.js) en todas las páginas; vacía =
 * «No tienes avisos».
 *  - ruta: relativa a pages/ (para diseno.js); href: relativa a pages/cooperativa/.
 * @param {string} [rol] para el enlace de cada aviso (enlaceAviso de menus.js).
 */
export function armarAvisos(misAvisos = [], gruposConAviso = [], rol = 'cooperativa') {
    const generales = (Array.isArray(misAvisos) ? misAvisos : []).map(a => {
        const nivel = ORDEN_NIVEL[a.nivel] === undefined ? 'info' : a.nivel;
        const ruta = enlaceAviso(a.codigo, rol, a.ref_id ?? null);
        const titulo = TITULO_AVISO[a.codigo] ?? 'Aviso';
        const detalle = String(a.mensaje ?? '').trim();
        return {
            // Cambio 12: la clave del caso (avisos_leidos); sin ella, el código.
            id: a.codigo, clave: String(a.clave ?? a.codigo ?? ''), nivel,
            // Título corto, detalle (mis_avisos) y cuándo pasó (si se sabe).
            titulo, detalle, momento: a.momento ?? null, texto: [titulo, detalle].filter(Boolean).join('. '),
            ruta: ruta ?? null, href: ruta ? `../${ruta}` : null, enlace: TEXTO_ENLACE[a.codigo] ?? 'Ver'
        };
    });

    const hojas = (Array.isArray(gruposConAviso) ? gruposConAviso : [])
        .map(g => ({ g, aviso: avisoHojaRuta(g) }))
        .filter(x => x.aviso)
        .map(({ g }) => ({
            id: `hoja-${g.nombre ?? ''}`, clave: claveHojaRuta(g), nivel: 'danger',
            // Cambio 12: «Hoja de ruta sin generar» y el detalle sin repetir esa frase.
            titulo: TITULO_HOJA_RUTA, detalle: detalleHojaRuta(g), momento: g.aviso_hoja_ruta_en ?? null,
            texto: `${TITULO_HOJA_RUTA}. ${detalleHojaRuta(g)}`.trim(),
            ruta: 'frecuencias/hoja-ruta.html', href: '../frecuencias/hoja-ruta.html', enlace: 'Ir a la hoja de ruta'
        }));

    return [...hojas, ...generales]
        .map(a => ({ ...a, icono: ICONO_NIVEL[a.nivel], clase: CLASE_NIVEL[a.nivel], color: COLOR_NIVEL[a.nivel] }))
        .sort((a, b) => ORDEN_NIVEL[a.nivel] - ORDEN_NIVEL[b.nivel]);
}

/**
 * Clave del aviso de la hoja de ruta de un grupo: el grupo y cuándo se
 * revisó (segundos), así un aviso nuevo del mismo grupo vuelve a salir.
 * Mismo formato que las claves de mis_avisos() (avisos_leidos).
 */
export function claveHojaRuta(grupo) {
    const id = String(grupo?.id ?? grupo?.nombre ?? '').replace(/[^A-Za-z0-9_.-]/g, '') || 'grupo';
    const ms = Date.parse(grupo?.aviso_hoja_ruta_en ?? '');
    return `hoja_ruta:${id}:${Number.isFinite(ms) ? Math.floor(ms / 1000) : 0}`;
}

/**
 * Cambio 12: aplica lo que el usuario leyó o descartó (filas de
 * avisos_leidos) a los avisos de armarAvisos(). Los descartados no salen;
 * los demás llevan leido: true|false. Sin filas, todos quedan sin leer.
 * @param {object[]} avisos  armarAvisos()
 * @param {{clave: string, leido_en?: string|null, descartado_en?: string|null}[]} estados
 */
export function aplicarLeidos(avisos = [], estados = []) {
    const porClave = new Map((Array.isArray(estados) ? estados : []).map(e => [e.clave, e]));
    return (Array.isArray(avisos) ? avisos : [])
        .filter(a => !porClave.get(a.clave)?.descartado_en)
        .map(a => ({ ...a, leido: Boolean(porClave.get(a.clave)?.leido_en) }));
}

/** Cuántos avisos faltan por leer (el número rojo de la campana). */
export function avisosSinLeer(avisos = []) {
    return (Array.isArray(avisos) ? avisos : []).filter(a => !a.leido).length;
}

/** Texto del número de la campana: '' si no hay, «99+» desde 100. */
export function textoContadorAvisos(cantidad) {
    const n = Math.max(0, Math.trunc(Number(cantidad) || 0));
    return n === 0 ? '' : n > 99 ? '99+' : String(n);
}

/* ---------- Flujo entre pasos (solo la primera vez) ----------
 * Al guardar en la página de un paso (el primer grupo, la primera
 * plantilla, el primer oficinista y el primer usuario bus activos, el primer
 * bus con plantilla, la primera frecuencia, la primera hoja de ruta)
 * se comparan los pasos de antes y de después con pasosConfiguracion() y
 * pasoActual(), las mismas reglas del panel. siguientePaso.js muestra el aviso.
 */

/** Clave de lo ya avisado cuando la configuración quedó completa. */
export const AVISO_COMPLETA = 'completa';

/**
 * El paso que acaba de pasar de «pendiente» a «hecho» y cuál sigue.
 * null si no cambió ninguno o si la configuración ya estaba completa antes.
 * @param {object[]} antes  pasosConfiguracion() antes de guardar
 * @param {object[]} despues pasosConfiguracion() después de guardar
 * @returns {{completado: object, siguiente: object|null} | null} siguiente null = ya están los 5.
 */
export function pasoRecienCompletado(antes, despues) {
    if (!Array.isArray(antes) || !Array.isArray(despues) || !mostrarConfiguracion(antes)) return null;
    const hechoAntes = new Set(antes.filter(p => p.hecho).map(p => p.id));
    const completado = despues.find(p => p.hecho && !hechoAntes.has(p.id));
    if (!completado) return null;
    return { completado, siguiente: pasoActual(despues) };
}

/**
 * ¿Se muestra el aviso? Solo una vez por paso y nunca después de avisar que
 * la configuración quedó completa.
 * @param {ReturnType<typeof pasoRecienCompletado>} resultado
 * @param {Iterable<string>} avisados ids ya avisados (y AVISO_COMPLETA)
 */
export function debeAvisarPaso(resultado, avisados = []) {
    if (!resultado) return false;
    const ya = new Set(avisados);
    if (ya.has(AVISO_COMPLETA)) return false;
    return !ya.has(resultado.completado.id);
}

/** Lo que se guarda como avisado después de mostrar el aviso. */
export function idsAvisados(resultado) {
    if (!resultado) return [];
    return resultado.siguiente ? [resultado.completado.id] : [resultado.completado.id, AVISO_COMPLETA];
}

/**
 * Texto y enlaces del aviso (href relativos a pages/cooperativa/, como los pasos).
 * @returns {{texto: string, siguiente: {texto: string, href: string}|null, inicio: {texto: string, href: string}}}
 */
export function avisoSiguientePaso(resultado) {
    const inicio = { texto: 'Volver al inicio', href: 'index.html' };
    if (!resultado?.siguiente) {
        return { texto: '¡Listo! Tu cooperativa ya está configurada.', siguiente: null, inicio };
    }
    return {
        texto: '¡Listo!',
        siguiente: { texto: `Siguiente: ${resultado.siguiente.titulo} →`, href: resultado.siguiente.href },
        inicio
    };
}
