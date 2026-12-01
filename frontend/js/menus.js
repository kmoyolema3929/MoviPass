// frontend/js/menus.js
// Menús de cada rol (cambio 1, parte A). Sin DOM ni Supabase: se prueba con
// node --test (tests/menus.test.cjs). diseno.js los dibuja: menú lateral en
// escritorio y, en el teléfono, barra inferior (los "principales") + menú
// desplegable con todo.
//
// Las rutas son relativas a frontend/pages/. "corto" (opcional) es el texto
// de la barra inferior del teléfono cuando el del menú es largo. "tambien" son otras páginas en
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
 * Roles que compran boletos desde la aplicación. Solo el cliente: las cuentas
 * del personal (gerente, oficinista, usuario bus) y del superadministrador son
 * de trabajo; quien quiera comprar crea su propia cuenta de cliente.
 * La base lo revisa en crear_compra_cliente (puede_comprar_en_app).
 */
export const ROLES_COMPRADORES = ['cliente'];

/** Páginas de compra (relativas a pages/): solo para ROLES_COMPRADORES. */
export const PAGINAS_COMPRA = [
    'cliente/buscar.html',
    'seleccion-asientos.html',
    'compra/resumen-compra.html',
    'compra/pago.html',
    'compra/historial.html',
    'compra/boleto.html'
];

/**
 * «Buscar viajes» del cliente (relativa a pages/): la misma búsqueda de la
 * portada dentro de su panel (js/buscador.js).
 */
export const RUTA_BUSCAR = 'cliente/buscar.html';

/** Filtros de una búsqueda que viajan en la dirección (los lee filtrosBusqueda.busquedaDesdeUrl). */
// Cambio 12: también Cuándo (cuando), Tipo de viaje y Cooperativa.
export const PARAMETROS_BUSQUEDA = ['origen', 'destino', 'fecha', 'cuando', 'horario', 'asientos', 'tipo', 'cooperativa'];

/**
 * Enlace a una página del menú. Al de «Buscar viajes» se le pasan los filtros
 * de búsqueda que vengan en la dirección actual (search); los demás
 * parámetros no. Las otras rutas quedan igual.
 * @param {string} ruta    relativa a pages/ (por ejemplo 'cliente/buscar.html')
 * @param {string} search  location.search de la página actual
 */
export function rutaConFiltros(ruta, search = '') {
    if (ruta !== RUTA_BUSCAR) return ruta;
    const actual = new URLSearchParams(search ?? '');
    const filtros = new URLSearchParams();
    for (const clave of PARAMETROS_BUSQUEDA) {
        const valor = actual.get(clave);
        if (valor) filtros.set(clave, valor);
    }
    const consulta = filtros.toString();
    return consulta ? `${ruta}?${consulta}` : ruta;
}

/** ¿La ruta (pathname) es una página de compra? */
export function esPaginaDeCompra(pathname) {
    return PAGINAS_COMPRA.includes(rutaRelativa(pathname));
}

const PERFIL = { id: 'perfil', texto: 'Mi perfil', icono: 'person-circle', ruta: 'perfil.html', grupo: 'Cuenta' };

export const MENUS = {
    administrador: [
        { id: 'inicio', texto: 'Inicio', icono: 'house', ruta: 'administrador/index.html', principal: true },
        // Cambio 12: el superadministrador crea la cooperativa con su usuario
        // (gerente), administra la publicidad y suspende o activa cuentas y
        // cooperativas. Las cooperativas están en «Inicio» (su pestaña del
        // panel; index.html#cooperativas sigue funcionando) y «Usuarios» es
        // la otra pestaña.
        { id: 'publicidad', texto: 'Publicidad', icono: 'megaphone', ruta: 'administrador/publicidad.html', principal: true, grupo: 'Portada' },
        { id: 'usuarios', texto: 'Usuarios', icono: 'people', ruta: 'administrador/index.html#usuarios', principal: true, grupo: 'Cuentas' },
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
        // Cambio 12: «Publicidad» = destacar sus frecuencias en la portada (solo el gerente).
        { id: 'publicidad', texto: 'Publicidad', icono: 'megaphone', ruta: 'cooperativa/publicidad.html', grupo: 'Personal' },
        { id: 'despacho', texto: 'Despacho', icono: 'send-check', ruta: 'oficinista/despacho.html', principal: true, grupo: 'Operación' },
        { id: 'recaudacion', texto: 'Recaudación en ruta', icono: 'cash-coin', ruta: 'oficinista/recaudacion-ruta.html', tambien: ['usuario-bus/recaudacion.html'], grupo: 'Operación' },
        { id: 'reportes', texto: 'Reportes', icono: 'bar-chart-line', ruta: 'cooperativa/reportes.html', grupo: 'Operación' },
        PERFIL
    ],
    oficinista: [
        { id: 'inicio', texto: 'Inicio', icono: 'house', ruta: 'oficinista/index.html', principal: true },
        { id: 'vender', texto: 'Vender en ventanilla', corto: 'Vender', icono: 'ticket-perforated', ruta: 'oficinista/vender.html', principal: true, grupo: 'Ventas' },
        { id: 'validar-pagos', texto: 'Validar pagos', corto: 'Validar', icono: 'patch-check', ruta: 'oficinista/validar-pagos.html', principal: true, grupo: 'Ventas' },
        { id: 'historial', texto: 'Historial de ventas', icono: 'clock-history', ruta: 'oficinista/historial.html', grupo: 'Ventas' },
        { id: 'despacho', texto: 'Despacho', icono: 'send-check', ruta: 'oficinista/despacho.html', principal: true, grupo: 'Operación' },
        { id: 'recaudacion', texto: 'Recaudación en ruta', icono: 'cash-coin', ruta: 'oficinista/recaudacion-ruta.html', tambien: ['usuario-bus/recaudacion.html'], grupo: 'Operación' },
        { id: 'frecuencias', texto: 'Frecuencias', icono: 'signpost-split', ruta: 'frecuencias/gestor-frecuencias.html', grupo: 'Frecuencias' },
        { id: 'hoja-ruta', texto: 'Hoja de ruta', icono: 'calendar3', ruta: 'frecuencias/hoja-ruta.html', grupo: 'Frecuencias' },
        PERFIL
    ],
    bus: [
        { id: 'inicio', texto: 'Mis viajes', icono: 'bus-front', ruta: 'usuario-bus/index.html', tambien: ['usuario-bus/viaje.html'], principal: true },
        { id: 'historial', texto: 'Historial', icono: 'clock-history', ruta: 'usuario-bus/historial.html', principal: true },
        { id: 'recaudacion', texto: 'Recaudación', icono: 'cash-coin', ruta: 'usuario-bus/recaudacion.html', principal: true },
        PERFIL
    ],
    cliente: [
        { id: 'inicio', texto: 'Inicio', icono: 'house', ruta: 'cliente/index.html', principal: true },
        { id: 'comprar', texto: 'Buscar viajes', icono: 'search', ruta: 'cliente/buscar.html', tambien: ['seleccion-asientos.html', 'compra/resumen-compra.html'], principal: true },
        { id: 'compras', texto: 'Mis compras', icono: 'ticket', ruta: 'compra/historial.html', tambien: ['compra/pago.html', 'compra/boleto.html'], principal: true },
        PERFIL
    ]
};

/**
 * Cambio 12 (revisión final): el usuario bus con función «dueño» no conduce
 * ni vende; su menú es su panel («Mis buses», con lo recaudado) y su perfil.
 */
export const MENU_DUENO_BUS = [
    { id: 'inicio', texto: 'Mis buses', icono: 'bus-front', ruta: 'usuario-bus/index.html', principal: true },
    PERFIL
];

/**
 * Menú de un rol ([] si el rol no existe). Con rol 'bus', la función
 * (cooperativas_usuarios.funcion_bus) decide: el dueño tiene el suyo.
 */
export function menuDe(rol, funcionBus = null) {
    if (rol === 'bus' && funcionBus === 'dueno') return [...MENU_DUENO_BUS];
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

/**
 * Página a la que lleva cada aviso de mis_avisos() según el rol (relativa a pages/).
 * @param {string} [refId] cambio 12: el caso del aviso (ref_id), para ir
 *        directo a esa compra (su pago o su comprobante en «Validar pagos»).
 */
export function enlaceAviso(codigo, rol, refId = null) {
    const ref = refId ? encodeURIComponent(String(refId)) : '';
    switch (codigo) {
        case 'perfil_incompleto':
            return 'perfil.html';
        case 'contrasena_temporal':
            return 'nueva-contrasena.html?primera=1';
        case 'compra_sin_comprobante':
            return ref ? `compra/pago.html?compra_id=${ref}` : 'compra/historial.html';
        case 'comprobantes_por_aprobar':
            if (rol !== 'oficinista') return 'cooperativa/reportes.html';
            return ref ? `oficinista/validar-pagos.html#compra-${ref}` : 'oficinista/validar-pagos.html';
        case 'cuenta_pago_faltante':
            // Cambio 12 (revisión final): la cuenta para transferencias.
            return 'cooperativa/mi-cooperativa.html#formCuenta';
        case 'frecuencias_sin_duracion':
            // Cambio 12: la duración de cada frecuencia (Despacho la necesita).
            return 'frecuencias/gestor-frecuencias.html';
        case 'destacadas_por_vencer':
        case 'destacadas_vencidas':
            // Cambio 12: el gerente las gestiona en su página «Publicidad».
            return rol === 'cooperativa' ? 'cooperativa/publicidad.html' : 'frecuencias/gestor-frecuencias.html';
        default:
            return null;
    }
}

/** Nombre corto para el saludo ("María José" -> "María"). */
export function primerNombre(perfil, correo = '') {
    const nombre = String(perfil?.nombres ?? '').trim().split(/\s+/)[0];
    return nombre || String(correo).split('@')[0] || 'Usuario';
}

/**
 * Texto de los datos que faltan en el perfil para la franja fija. Solo a los
 * roles que compran se les dice que lo necesitan para comprar boletos.
 */
export function textoFranjaPerfil(pendientes, nombres, rol = 'cliente') {
    if (!pendientes?.length) return '';
    const lista = pendientes.map(p => nombres?.[p] ?? p);
    const texto = lista.length === 1
        ? lista[0]
        : `${lista.slice(0, -1).join(', ')} y ${lista[lista.length - 1]}`;
    const motivo = ROLES_COMPRADORES.includes(rol)
        ? 'Lo necesitas para comprar boletos.'
        : 'Es el primer paso para usar el sistema.';
    return `Completa tu perfil: falta ${texto}. ${motivo}`;
}
