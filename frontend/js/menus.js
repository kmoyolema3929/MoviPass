// frontend/js/menus.js
// Menús de cada rol (cambio 1, parte A). Sin DOM ni Supabase: se prueba con
// node --test (tests/menus.test.cjs). diseno.js los dibuja: menú lateral en
// escritorio y, en el teléfono, barra inferior (los "principales") + menú
// desplegable con todo.
//
// Las rutas son relativas a frontend/pages/. "tambien" son otras páginas en
// las que ese elemento queda marcado (por ejemplo, el pago dentro de "Mis
// compras").

export const ROLES = ['administrador', 'cooperativa', 'oficinista', 'bus', 'cliente'];

export const NOMBRE_ROL = {
    administrador: 'Superadministrador',
    cooperativa: 'Gerente',
    oficinista: 'Oficinista',
    bus: 'Usuario bus',
    cliente: 'Cliente'
};

/** Máximo de accesos en la barra inferior del teléfono (más el botón «Menú»). */
export const MAX_INFERIOR = 4;

/**
 * Roles que compran boletos para sí mismos desde la aplicación (cambio 1,
 * parte G). La base lo revisa en crear_compra_cliente (puede_comprar_en_app).
 */
export const ROLES_COMPRADORES = ['cliente', 'oficinista', 'bus', 'cooperativa'];

const PERFIL = { id: 'perfil', texto: 'Mi perfil', icono: 'person-circle', ruta: 'perfil.html', grupo: 'Cuenta' };

// El personal compra para sí mismo sin una segunda cuenta.
const COMPRAS_PERSONAL = [
    { id: 'comprar', texto: 'Comprar boletos', icono: 'ticket-detailed', ruta: 'cliente/buscar.html', tambien: ['seleccion-asientos.html', 'compra/resumen-compra.html'], grupo: 'Mis viajes' },
    { id: 'compras', texto: 'Mis compras', icono: 'bag-check', ruta: 'compra/historial.html', tambien: ['compra/pago.html', 'compra/boleto.html'], grupo: 'Mis viajes' }
];

export const MENUS = {
    administrador: [
        { id: 'inicio', texto: 'Inicio', icono: 'house', ruta: 'administrador/index.html', principal: true },
        { id: 'cooperativas', texto: 'Cooperativas', icono: 'buildings', ruta: 'cooperativa/cooperativas.html', principal: true, grupo: 'Cooperativas' },
        { id: 'gerentes', texto: 'Gerentes', icono: 'person-badge', ruta: 'administrador/gestor-gerentes.html', principal: true, grupo: 'Cooperativas' },
        { id: 'vista-general', texto: 'Vista general', icono: 'grid-1x2', ruta: 'administrador/vista-general.html', grupo: 'Cooperativas' },
        { id: 'publicidad', texto: 'Publicidad', icono: 'megaphone', ruta: 'administrador/publicidad.html', principal: true, grupo: 'Portada' },
        { id: 'frecuencias', texto: 'Frecuencias', icono: 'signpost-split', ruta: 'frecuencias/gestor-frecuencias.html', grupo: 'Operación' },
        { id: 'plantillas', texto: 'Plantillas', icono: 'grid-3x3-gap', ruta: 'cooperativa/plantilla-asientos.html', grupo: 'Operación' },
        PERFIL
    ],
    cooperativa: [
        { id: 'inicio', texto: 'Inicio', icono: 'house', ruta: 'cooperativa/index.html', principal: true },
        // «Frecuencias» es la categoría principal del gerente.
        { id: 'frecuencias', texto: 'Frecuencias', icono: 'signpost-split', ruta: 'frecuencias/gestor-frecuencias.html', principal: true, grupo: 'Frecuencias' },
        { id: 'hoja-ruta', texto: 'Hoja de ruta', icono: 'calendar3', ruta: 'frecuencias/hoja-ruta.html', principal: true, grupo: 'Frecuencias' },
        { id: 'grupos', texto: 'Grupos de bus', icono: 'collection', ruta: 'bus/grupos.html', grupo: 'Flota' },
        { id: 'plantillas', texto: 'Plantillas', icono: 'grid-3x3-gap', ruta: 'cooperativa/plantilla-asientos.html', grupo: 'Flota' },
        { id: 'buses', texto: 'Buses', icono: 'bus-front', ruta: 'bus/buses.html', grupo: 'Flota' },
        { id: 'personal', texto: 'Mi personal', icono: 'people', ruta: 'cooperativa/personal.html', tambien: ['cooperativa/gestor-oficinistas.html', 'cooperativa/gestor-usuarios-bus.html'], grupo: 'Personal' },
        { id: 'mi-cooperativa', texto: 'Mi cooperativa', icono: 'palette', ruta: 'cooperativa/mi-cooperativa.html', grupo: 'Personal' },
        { id: 'despacho', texto: 'Despacho', icono: 'send-check', ruta: 'oficinista/despacho.html', principal: true, grupo: 'Operación' },
        { id: 'recaudacion', texto: 'Recaudación en ruta', icono: 'cash-coin', ruta: 'oficinista/recaudacion-ruta.html', tambien: ['usuario-bus/recaudacion.html'], grupo: 'Operación' },
        { id: 'reportes', texto: 'Reportes', icono: 'bar-chart-line', ruta: 'cooperativa/reportes.html', grupo: 'Operación' },
        ...COMPRAS_PERSONAL,
        PERFIL
    ],
    oficinista: [
        { id: 'inicio', texto: 'Inicio', icono: 'house', ruta: 'oficinista/index.html', principal: true },
        { id: 'vender', texto: 'Vender', icono: 'ticket-perforated', ruta: 'oficinista/vender.html', principal: true, grupo: 'Ventas' },
        { id: 'validar-pagos', texto: 'Validar pagos', icono: 'patch-check', ruta: 'oficinista/validar-pagos.html', principal: true, grupo: 'Ventas' },
        { id: 'historial', texto: 'Historial de ventas', icono: 'clock-history', ruta: 'oficinista/historial.html', grupo: 'Ventas' },
        { id: 'despacho', texto: 'Despacho', icono: 'send-check', ruta: 'oficinista/despacho.html', principal: true, grupo: 'Operación' },
        { id: 'recaudacion', texto: 'Recaudación en ruta', icono: 'cash-coin', ruta: 'oficinista/recaudacion-ruta.html', tambien: ['usuario-bus/recaudacion.html'], grupo: 'Operación' },
        { id: 'frecuencias', texto: 'Frecuencias', icono: 'signpost-split', ruta: 'frecuencias/gestor-frecuencias.html', grupo: 'Frecuencias' },
        { id: 'hoja-ruta', texto: 'Hoja de ruta', icono: 'calendar3', ruta: 'frecuencias/hoja-ruta.html', grupo: 'Frecuencias' },
        ...COMPRAS_PERSONAL,
        PERFIL
    ],
    bus: [
        { id: 'inicio', texto: 'Mis viajes', icono: 'bus-front', ruta: 'usuario-bus/index.html', tambien: ['usuario-bus/viaje.html'], principal: true },
        { id: 'historial', texto: 'Historial', icono: 'clock-history', ruta: 'usuario-bus/historial.html', principal: true },
        { id: 'recaudacion', texto: 'Recaudación', icono: 'cash-coin', ruta: 'usuario-bus/recaudacion.html', principal: true },
        ...COMPRAS_PERSONAL,
        PERFIL
    ],
    cliente: [
        { id: 'inicio', texto: 'Inicio', icono: 'house', ruta: 'cliente/index.html', principal: true },
        { id: 'comprar', texto: 'Buscar viajes', icono: 'search', ruta: 'cliente/buscar.html', tambien: ['seleccion-asientos.html', 'compra/resumen-compra.html'], principal: true },
        { id: 'compras', texto: 'Mis compras', icono: 'ticket', ruta: 'compra/historial.html', tambien: ['compra/pago.html', 'compra/boleto.html'], principal: true },
        PERFIL
    ]
};

/** Menú de un rol ([] si el rol no existe). */
export function menuDe(rol) {
    return MENUS[rol] ? [...MENUS[rol]] : [];
}

/** Panel (primera opción) de un rol, relativo a pages/. */
export function panelDe(rol) {
    return MENUS[rol]?.[0]?.ruta ?? null;
}

/** Ruta de la página actual relativa a pages/ ("" si está fuera de pages/). */
export function rutaRelativa(pathname) {
    const ruta = decodeURIComponent(String(pathname ?? '')).replace(/\\/g, '/');
    const i = ruta.lastIndexOf('/pages/');
    return i === -1 ? '' : ruta.slice(i + '/pages/'.length);
}

/** Elemento del menú que corresponde a la página actual (o null). */
export function itemActivo(items, pathname) {
    const actual = rutaRelativa(pathname);
    if (!actual) return null;
    return items.find(i => i.ruta === actual)
        ?? items.find(i => (i.tambien ?? []).includes(actual))
        ?? null;
}

/** Elementos agrupados en el orden del menú: [{ grupo, items }]. Los sin grupo van primero. */
export function agrupar(items) {
    const grupos = [];
    for (const item of items) {
        const nombre = item.grupo ?? '';
        let g = grupos.find(x => x.grupo === nombre);
        if (!g) {
            g = { grupo: nombre, items: [] };
            grupos.push(g);
        }
        g.items.push(item);
    }
    return grupos.sort((a, b) => (a.grupo === '' ? -1 : 0) - (b.grupo === '' ? -1 : 0));
}

/** Accesos de la barra inferior del teléfono: los principales, como máximo MAX_INFERIOR. */
export function itemsInferiores(items) {
    return items.filter(i => i.principal).slice(0, MAX_INFERIOR);
}

/** Página a la que lleva cada aviso de mis_avisos() según el rol (relativa a pages/). */
export function enlaceAviso(codigo, rol) {
    switch (codigo) {
        case 'perfil_incompleto':
            return 'perfil.html';
        case 'contrasena_temporal':
            return 'nueva-contrasena.html?primera=1';
        case 'compra_sin_comprobante':
            return 'compra/historial.html';
        case 'comprobantes_por_aprobar':
            return rol === 'oficinista' ? 'oficinista/validar-pagos.html' : 'cooperativa/reportes.html';
        case 'destacadas_por_vencer':
        case 'destacadas_vencidas':
            return 'frecuencias/gestor-frecuencias.html';
        default:
            return null;
    }
}

/** Nombre corto para el saludo ("María José" -> "María"). */
export function primerNombre(perfil, correo = '') {
    const nombre = String(perfil?.nombres ?? '').trim().split(/\s+/)[0];
    return nombre || String(correo).split('@')[0] || 'Usuario';
}

/** Texto de los datos que faltan en el perfil para la franja fija. */
export function textoFranjaPerfil(pendientes, nombres) {
    if (!pendientes?.length) return '';
    const lista = pendientes.map(p => nombres?.[p] ?? p);
    const texto = lista.length === 1
        ? lista[0]
        : `${lista.slice(0, -1).join(', ')} y ${lista[lista.length - 1]}`;
    return `Completa tu perfil: falta ${texto}. Lo necesitas para comprar boletos.`;
}
