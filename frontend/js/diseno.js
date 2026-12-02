// frontend/js/diseno.js
// Marco común de las pantallas con sesión (cambio 1, parte A). Lo monta
// guardas.js cuando el usuario tiene acceso:
//  - escritorio: menú lateral fijo con la marca (logo y colores de la
//    cooperativa para gerente, oficinista y usuario bus), el menú del rol,
//    la foto, el nombre y «Cerrar sesión»;
//  - teléfono: barra superior con el botón de menú (el mismo menú lateral
//    como panel desplegable) y barra inferior con los accesos principales;
//  - avisos (mis_avisos; leídos y descartados en avisos_leidos) en la
//    campana y franja fija si el perfil está
//    incompleto.
// El contenido de cada página no cambia: se mueve dentro de .mp-contenido.
// Todo se arma con createElement y textContent (sin innerHTML con datos).

import { supabase } from './supabaseClient.js';
import {
    NOMBRE_ROL,
    agrupar,
    itemActivo,
    itemsInferiores,
    menuDe,
    primerNombre,
    rutaConFiltros,
    textoFranjaPerfil
} from './menus.js';
import { FOTO_PERFIL, iniciales } from './marcaCooperativa.js';
import { FUNCION_FRANJA, LOGO_MOVIPASS } from './franjaPanel.js';
import { NOMBRES_CAMPOS } from './reglasCuenta.js';
import { armarAvisos, aplicarLeidos, avisosSinLeer, horaRelativa, textoContadorAvisos } from './panelGerente.js';

const ICONOS_CSS = 'https://cdn.jsdelivr.net/npm/bootstrap-icons@1.11.3/font/bootstrap-icons.min.css';
const ROLES_CON_COOPERATIVA = ['cooperativa', 'oficinista', 'bus'];

const rutaPagina = ruta => new URL(`../pages/${ruta}`, import.meta.url).href;


/** Logo de MoviPass y, al lado, «MoviPass» (esquina del menú y barra del teléfono). */
function crearMoviPass(etiqueta, clase) {
    const marca = el(etiqueta, clase);
    const logo = el('img', 'mp-logo-movipass');
    logo.src = LOGO_MOVIPASS;
    logo.alt = '';
    logo.width = 40;
    logo.height = 40;
    marca.append(logo, el('strong', 'mp-nombre-movipass', 'MoviPass'));
    return marca;
}
const RUTA_INICIO = new URL('../index.html', import.meta.url).href;

let montado = false;

/* ---------- Utilidades ---------- */

function el(etiqueta, clase = '', texto) {
    const e = document.createElement(etiqueta);
    if (clase) e.className = clase;
    if (texto !== undefined) e.textContent = texto;
    return e;
}

function icono(nombre) {
    const i = el('i', `bi bi-${nombre}`);
    i.setAttribute('aria-hidden', 'true');
    return i;
}

/**
 * Enlace de un elemento del menú. «Buscar viajes» lleva los filtros de
 * búsqueda de la dirección actual (rutaConFiltros); se vuelve a calcular al
 * pulsarlo, porque la búsqueda cambia la dirección sin recargar.
 */
function ponerEnlaceMenu(a, ruta) {
    a.dataset.mpRuta = ruta;
    a.href = rutaPagina(rutaConFiltros(ruta, window.location.search));
}

function actualizarEnlaceMenu(evento) {
    const a = evento.target.closest?.('a[data-mp-ruta]');
    if (a) a.href = rutaPagina(rutaConFiltros(a.dataset.mpRuta, window.location.search));
}

function leerCache(clave) {
    try {
        const valor = JSON.parse(sessionStorage.getItem(clave) ?? 'null');
        if (!valor || (valor.vence && valor.vence < Date.now())) return null;
        return valor.datos;
    } catch {
        return null;
    }
}

function guardarCache(clave, datos, segundos = 600) {
    try {
        sessionStorage.setItem(clave, JSON.stringify({ datos, vence: Date.now() + segundos * 1000 }));
    } catch { /* sin almacenamiento */ }
}

function asegurarIconos() {
    if (document.querySelector(`link[href="${ICONOS_CSS}"]`)) return;
    const link = el('link');
    link.rel = 'stylesheet';
    link.href = ICONOS_CSS;
    document.head.appendChild(link);
}

/** Título de la página sin " - MoviPass". */
function tituloPagina() {
    return document.title.replace(/\s*[-|–]\s*MoviPass.*$/i, '').replace(/^MoviPass\s*[-|–]\s*/i, '').trim() || 'MoviPass';
}

/* ---------- Partes del marco ---------- */

function crearAvatar(perfil, clase = '') {
    const avatar = el('span', `mp-avatar ${clase}`.trim(), iniciales(`${perfil?.nombres ?? ''} ${perfil?.apellidos ?? ''}`));
    avatar.setAttribute('aria-hidden', 'true');
    avatar.dataset.mpAvatar = '';
    return avatar;
}

/**
 * Esquina superior izquierda del menú (cambio 12): en todos los roles, el
 * logo de MoviPass y «MoviPass». La cooperativa y el rol van en la franja del
 * panel; el logo de la cooperativa, en sus boletos y tarjetas.
 */
function crearMarca(rol) {
    const marca = crearMoviPass('a', 'mp-lateral__marca');
    marca.href = rutaPagina(menuActual(rol)[0]?.ruta ?? 'perfil.html');
    marca.setAttribute('aria-label', 'MoviPass: ir al inicio');
    return marca;
}

function crearMenu(rol, activo) {
    const lista = el('ul', 'mp-menu');
    lista.setAttribute('aria-label', 'Menú principal');

    for (const { grupo, items } of agrupar(menuActual(rol))) {
        if (grupo) {
            const titulo = el('li', 'mp-menu__grupo', grupo);
            titulo.setAttribute('role', 'presentation');
            lista.appendChild(titulo);
        }
        for (const item of items) {
            const li = el('li');
            const a = el('a', 'mp-menu__enlace');
            ponerEnlaceMenu(a, item.ruta);
            a.append(icono(item.icono), el('span', '', item.texto));
            if (activo?.id === item.id) a.setAttribute('aria-current', 'page');
            li.appendChild(a);
            lista.appendChild(li);
        }
    }
    return lista;
}

/** Rol que se lee bajo el nombre: en el usuario bus, su función. */
function rolVisible(rol) {
    if (rol === 'bus' && FUNCION_FRANJA[funcionActual]) return FUNCION_FRANJA[funcionActual];
    return NOMBRE_ROL[rol] ?? rol;
}

function crearUsuario(rol, perfil) {
    const caja = el('div', 'mp-usuario');
    const datos = el('div', 'mp-usuario__datos');
    datos.append(
        el('strong', '', `${perfil?.nombres ?? ''} ${perfil?.apellidos ?? ''}`.trim() || primerNombre(perfil, perfil?.correo)),
        // Cambio 12: el usuario bus ve su función (Chofer, Controlador o Dueño), como en la franja.
        el('small', '', rolVisible(rol))
    );

    // id btnCerrarSesion: guardas.js lo conecta (igual que en las páginas anteriores).
    const salir = el('button', 'btn btn-outline-secondary btn-sm');
    salir.type = 'button';
    salir.id = document.getElementById('btnCerrarSesion') ? 'mpCerrarSesion' : 'btnCerrarSesion';
    salir.title = 'Cerrar sesión';
    salir.setAttribute('aria-label', 'Cerrar sesión');
    salir.appendChild(icono('box-arrow-right'));

    caja.append(crearAvatar(perfil), datos, salir);
    return caja;
}

function crearLateral(rol, perfil, activo) {
    const aside = el('aside', 'mp-lateral offcanvas-lg offcanvas-start');
    aside.id = 'mpLateral';
    aside.tabIndex = -1;
    aside.setAttribute('aria-labelledby', 'mpLateralTitulo');

    const cabecera = el('div', 'offcanvas-header d-lg-none');
    const titulo = el('h2', 'offcanvas-title h5', 'Menú');
    titulo.id = 'mpLateralTitulo';
    const cerrar = el('button', 'btn-close');
    cerrar.type = 'button';
    cerrar.setAttribute('data-bs-dismiss', 'offcanvas');
    cerrar.setAttribute('data-bs-target', '#mpLateral');
    cerrar.setAttribute('aria-label', 'Cerrar el menú');
    cabecera.append(titulo, cerrar);

    const cuerpo = el('div', 'offcanvas-body');
    cuerpo.append(crearMarca(rol), crearMenu(rol, activo), crearUsuario(rol, perfil));

    aside.append(cabecera, cuerpo);
    return aside;
}

function crearBarra(perfil, rol) {
    const barra = el('header', 'mp-barra no-imprimir');

    const menu = el('button', 'btn-icono mp-solo-movil');
    menu.type = 'button';
    menu.setAttribute('data-bs-toggle', 'offcanvas');
    menu.setAttribute('data-bs-target', '#mpLateral');
    menu.setAttribute('aria-controls', 'mpLateral');
    menu.setAttribute('aria-label', 'Abrir el menú');
    menu.appendChild(icono('list'));

    // En el teléfono, la barra muestra MoviPass (como la esquina del menú);
    // desde lg, el título de la página.
    const marca = crearMoviPass('a', 'mp-barra__marca mp-solo-movil');
    marca.href = rutaPagina(menuActual(rol)[0]?.ruta ?? 'perfil.html');
    marca.setAttribute('aria-label', 'MoviPass: ir al inicio');

    const titulo = el('p', 'mp-barra__titulo', tituloPagina());

    // Campana de avisos (se llena con mis_avisos).
    const avisos = el('div', 'dropdown');
    const campana = el('button', 'btn-icono');
    campana.type = 'button';
    campana.id = 'mpCampana';
    campana.setAttribute('data-bs-toggle', 'dropdown');
    campana.setAttribute('aria-expanded', 'false');
    // Los botones de cada aviso no cierran la lista (solo tocar fuera).
    campana.setAttribute('data-bs-auto-close', 'outside');
    campana.setAttribute('aria-label', 'Avisos');
    campana.appendChild(icono('bell'));
    const lista = el('div', 'dropdown-menu dropdown-menu-end mp-avisos');
    lista.id = 'mpListaAvisos';
    lista.append(cabeceraAvisos(0, 0), vacioAvisos());
    avisos.append(campana, lista);

    const perfilEnlace = el('a', 'btn-icono');
    perfilEnlace.href = rutaPagina('perfil.html');
    perfilEnlace.setAttribute('aria-label', 'Mi perfil');
    perfilEnlace.appendChild(crearAvatar(perfil, 'mp-avatar--sm'));

    barra.append(menu, marca, titulo, avisos, perfilEnlace);
    return barra;
}

function crearFranja(pendientes, rol) {
    const texto = textoFranjaPerfil(pendientes, NOMBRES_CAMPOS, rol);
    if (!texto || window.location.pathname.endsWith('/perfil.html')) return null;

    const franja = el('div', 'mp-franja no-imprimir');
    franja.setAttribute('role', 'status');
    franja.append(icono('exclamation-triangle'), el('span', 'flex-grow-1', texto));
    const enlace = el('a', 'btn btn-warning btn-sm', 'Completar perfil');
    const url = new URL(rutaPagina('perfil.html'));
    url.searchParams.set('completar', '1');
    enlace.href = url.href;
    franja.appendChild(enlace);
    return franja;
}

function crearInferior(rol, activo) {
    const nav = el('nav', 'mp-inferior no-imprimir');
    nav.setAttribute('aria-label', 'Accesos principales');

    for (const item of itemsInferiores(menuActual(rol))) {
        const a = el('a');
        ponerEnlaceMenu(a, item.ruta);
        a.append(icono(item.icono), el('span', 'text-truncate mw-100 px-1', item.corto ?? item.texto));
        if (activo?.id === item.id) a.setAttribute('aria-current', 'page');
        nav.appendChild(a);
    }

    const mas = el('button');
    mas.type = 'button';
    mas.setAttribute('data-bs-toggle', 'offcanvas');
    mas.setAttribute('data-bs-target', '#mpLateral');
    mas.setAttribute('aria-label', 'Abrir el menú completo');
    mas.append(icono('grid'), el('span', '', 'Menú'));
    nav.appendChild(mas);
    return nav;
}

/* ---------- Datos que llegan después (sin bloquear la página) ---------- */

// Cooperativa del personal (para los boletos que imprime: ver marcaDelMarco).
let marcaActual = null;

/**
 * Cooperativa del personal. Cambio 12: ya no va en la esquina del menú (ahí
 * va MoviPass en todos los roles); su logo y su nombre salen en la franja del
 * panel (franjaPanel.js) y en los boletos que imprime el personal. Los colores
 * del panel son los de MoviPass; los de la cooperativa son para lo que ven
 * los clientes (tarjetas de viaje, compra y boleto).
 */
function aplicarMarca(cooperativa) {
    marcaActual = cooperativa ?? null;
}

/**
 * Logo y colores de la cooperativa del personal ({ nombre, logo_url,
 * color_primario, color_secundario }) o null si aún no se cargan. Los boletos
 * que imprime el personal (ventanilla, validación de pagos y venta en ruta)
 * los llevan, porque los recibe el pasajero.
 */
export function marcaDelMarco() {
    return marcaActual;
}

async function cargarMarca(rol, usuarioId) {
    if (!ROLES_CON_COOPERATIVA.includes(rol)) return;

    const clave = `mp-marca-${usuarioId}`;
    const guardada = leerCache(clave);
    if (guardada) aplicarMarca(guardada);

    try {
        const { data, error } = await supabase.rpc('mi_cooperativa_marca');
        if (error) throw error;
        const cooperativa = data?.[0] ?? null;
        guardarCache(clave, cooperativa);
        aplicarMarca(cooperativa);
    } catch (error) {
        console.warn('No se pudieron cargar los colores de la cooperativa:', error);
    }
}

function pintarFoto(url, perfil) {
    document.querySelectorAll('[data-mp-avatar]').forEach(avatar => {
        if (!url) return;
        const img = el('img');
        img.src = url;
        img.alt = '';
        img.addEventListener('error', () => {
            avatar.textContent = iniciales(`${perfil?.nombres ?? ''} ${perfil?.apellidos ?? ''}`);
        }, { once: true });
        avatar.replaceChildren(img);
    });
}

/** URL firmada de la foto de perfil (bucket privado). Se guarda mientras sea válida. */
export async function urlFotoPerfil(ruta) {
    if (!ruta) return '';
    const clave = `mp-foto-${ruta}`;
    const guardada = leerCache(clave);
    if (guardada) return guardada;

    const { data, error } = await supabase.storage.from(FOTO_PERFIL.bucket).createSignedUrl(ruta, FOTO_PERFIL.segundosUrl);
    if (error) throw error;
    guardarCache(clave, data.signedUrl, FOTO_PERFIL.segundosUrl - 120);
    return data.signedUrl;
}

async function cargarFoto(perfil) {
    if (!perfil?.foto_ruta) return;
    try {
        pintarFoto(await urlFotoPerfil(perfil.foto_ruta), perfil);
    } catch (error) {
        console.warn('No se pudo cargar la foto de perfil:', error);
    }
}

/* ---------- Campana de avisos ----------
 * Cambio 12 (corrección 1): los avisos se calculan (mis_avisos() y, para
 * quien gestiona la hoja de ruta, los grupos cuya hoja de ruta automática no
 * se pudo generar). Lo que se guarda, por usuario, es cuáles leyó y cuáles
 * descartó (tabla avisos_leidos, con RLS; se cambia con
 * marcar_avisos_leidos() y descartar_aviso()).
 *  - Toda la fila es clickeable: marca el aviso como leído y lleva a su pantalla.
 *  - Cada fila: icono en un círculo del color del nivel, título corto,
 *    detalle (máximo 3 líneas), hora relativa y un punto si no se ha leído.
 *  - Acciones como iconos (al pasar el mouse; en el teléfono, siempre):
 *    check «Marcar como leída» y X «Descartar».
 *  - Arriba: «Avisos» con los no leídos y «Marcar todas como leídas».
 *  - El número rojo cuenta solo los no leídos.
 */

/** Roles que gestionan la hoja de ruta (ven sus avisos en la campana). */
const ROLES_HOJA_RUTA = ['cooperativa', 'oficinista'];

let avisosActuales = [];
let rolAvisos = null;

async function cargarAvisos(rol) {
    const lista = document.getElementById('mpListaAvisos');
    const campana = document.getElementById('mpCampana');
    if (!lista || !campana) return;
    rolAvisos = rol;

    try {
        // La política de grupos_bus ya deja ver solo los de su cooperativa.
        const [propios, grupos] = await Promise.all([
            supabase.rpc('mis_avisos'),
            ROLES_HOJA_RUTA.includes(rol)
                ? supabase.from('grupos_bus').select('id, nombre, aviso_hoja_ruta, aviso_hoja_ruta_en').not('aviso_hoja_ruta', 'is', null)
                : Promise.resolve({ data: [] })
        ]);
        if (propios.error) throw propios.error;
        if (grupos.error) console.warn('No se pudieron cargar los avisos de la hoja de ruta:', grupos.error);

        // La misma lógica que usaba el panel del gerente (panelGerente.js).
        const avisos = armarAvisos(propios.data ?? [], grupos.error ? [] : grupos.data ?? [], rol);

        // Lo que este usuario ya leyó o descartó (solo las claves de ahora).
        let estados = [];
        const claves = [...new Set(avisos.map(a => a.clave))];
        if (claves.length) {
            const leidos = await supabase.from('avisos_leidos').select('clave, leido_en, descartado_en').in('clave', claves);
            if (leidos.error) console.warn('No se pudo saber qué avisos ya leíste:', leidos.error);
            else estados = leidos.data ?? [];
        }

        avisosActuales = aplicarLeidos(avisos, estados);
        pintarAvisos(lista, campana, avisosActuales);
    } catch (error) {
        console.warn('No se pudieron cargar los avisos:', error);
    }
}

/** Guarda en la base; si falla, se vuelve a cargar lo que hay. */
async function guardarEstadoAvisos(llamada) {
    const { error } = await llamada;
    if (error) {
        console.warn('No se pudo guardar el aviso:', error);
        void cargarAvisos(rolAvisos);
    }
}

function marcarLeidos(claves) {
    const pendientes = claves.filter(c => avisosActuales.some(a => a.clave === c && !a.leido));
    if (pendientes.length === 0) return Promise.resolve();
    avisosActuales = avisosActuales.map(a => (pendientes.includes(a.clave) ? { ...a, leido: true } : a));
    repintarAvisos();
    return guardarEstadoAvisos(supabase.rpc('marcar_avisos_leidos', { p_claves: pendientes }));
}

function descartarAviso(clave) {
    avisosActuales = avisosActuales.filter(a => a.clave !== clave);
    repintarAvisos();
    return guardarEstadoAvisos(supabase.rpc('descartar_aviso', { p_clave: clave }));
}

function repintarAvisos() {
    const lista = document.getElementById('mpListaAvisos');
    const campana = document.getElementById('mpCampana');
    if (lista && campana) pintarAvisos(lista, campana, avisosActuales);
}

/** Número (solo los no leídos) y lista completa, del más grave al más leve. */
function pintarAvisos(lista, campana, avisos) {
    campana.querySelector('.mp-contador')?.remove();
    const sinLeer = avisosSinLeer(avisos);
    const contador = textoContadorAvisos(sinLeer);
    if (contador) campana.appendChild(el('span', 'mp-contador', contador));
    campana.setAttribute('aria-label', sinLeer ? `Avisos (${sinLeer} sin leer)` : 'Avisos');

    const cabecera = cabeceraAvisos(sinLeer, avisos.length, avisos);
    if (avisos.length === 0) {
        lista.replaceChildren(cabecera, vacioAvisos());
        return;
    }

    const filas = el('ul', 'mp-avisos__lista');
    filas.append(...avisos.map(aviso => {
        const fila = el('li', `mp-aviso-fila mp-aviso-fila--${aviso.nivel}${aviso.leido ? ' mp-aviso-fila--leido' : ''}`);

        // Icono del nivel dentro de un círculo de color suave.
        const circulo = el('span', 'mp-aviso-fila__icono');
        circulo.appendChild(icono(aviso.icono));

        const cuerpo = el('div', 'mp-aviso-fila__cuerpo');

        // Título: es el enlace (o botón) que cubre toda la fila.
        const cabeza = el('div', 'mp-aviso-fila__cabeza');
        const enlace = el(aviso.ruta ? 'a' : 'button', 'mp-aviso-fila__titulo');
        if (aviso.ruta) enlace.href = rutaPagina(aviso.ruta);
        else enlace.type = 'button';
        if (!aviso.leido) enlace.appendChild(el('span', 'visually-hidden', 'Sin leer: '));
        enlace.appendChild(document.createTextNode(aviso.titulo || aviso.texto));
        cabeza.appendChild(enlace);
        if (!aviso.leido) {
            const punto = el('span', 'mp-aviso-fila__punto');
            punto.setAttribute('aria-hidden', 'true');
            cabeza.appendChild(punto);
        }
        cuerpo.appendChild(cabeza);

        // Detalle: máximo 3 líneas (completo en su pantalla y al pasar el mouse).
        if (aviso.detalle) {
            const detalle = el('p', 'mp-aviso-fila__detalle', aviso.detalle);
            detalle.title = aviso.detalle;
            cuerpo.appendChild(detalle);
        }

        // Debajo, la hora relativa («hace 5 min», «ayer»), si el aviso la tiene.
        const cuando = horaRelativa(aviso.momento);
        if (cuando) cuerpo.appendChild(el('span', 'mp-aviso-fila__hora', cuando));

        // Acciones (iconos, arriba a la derecha): check y X.
        const acciones = el('div', 'mp-aviso-fila__acciones');
        if (!aviso.leido) {
            const leer = botonAccionAviso('check2', 'Marcar como leída', `Marcar como leída: ${aviso.titulo || aviso.texto}`);
            leer.addEventListener('click', () => void marcarLeidos([aviso.clave]));
            acciones.appendChild(leer);
        }
        const quitar = botonAccionAviso('x-lg', 'Descartar', '');
        quitar.classList.add('mp-avisos__quitar');
        quitar.setAttribute('aria-label', `Descartar el aviso: ${aviso.texto}`);
        quitar.addEventListener('click', () => void descartarAviso(aviso.clave));
        acciones.appendChild(quitar);

        fila.append(circulo, cuerpo, acciones);

        enlace.addEventListener('click', evento => {
            if (aviso.leido) return; // ya leído: el enlace sigue normal
            evento.preventDefault();
            const destino = aviso.ruta ? enlace.href : null;
            // Se marca y luego se va; si la base tarda, se va igual al segundo.
            const listo = marcarLeidos([aviso.clave]);
            if (destino) {
                const ir = () => window.location.assign(destino);
                Promise.race([listo, new Promise(r => setTimeout(r, 1000))]).then(ir, ir);
            }
        });

        return fila;
    }));

    lista.replaceChildren(cabecera, filas);
}

/** Encabezado: «Avisos» con los no leídos y «Marcar todas como leídas» (enlace pequeño). */
function cabeceraAvisos(sinLeer, total, avisos = []) {
    const cabecera = el('div', 'mp-avisos__cabecera');
    const titulo = el('span', 'mp-avisos__titulo', 'Avisos');
    if (sinLeer) {
        const numero = el('span', 'mp-avisos__nuevos', String(sinLeer));
        numero.setAttribute('aria-label', `${sinLeer} sin leer`);
        titulo.appendChild(numero);
    }
    cabecera.appendChild(titulo);
    if (total && sinLeer) {
        const todas = el('button', 'mp-avisos__todas', 'Marcar todas como leídas');
        todas.type = 'button';
        todas.addEventListener('click', () => void marcarLeidos(avisos.map(a => a.clave)));
        cabecera.appendChild(todas);
    }
    return cabecera;
}

/** Sin avisos: icono y «No tienes avisos». */
function vacioAvisos() {
    const vacio = el('div', 'mp-avisos__vacio');
    vacio.append(icono('bell-slash'), el('p', '', 'No tienes avisos'));
    return vacio;
}

/** Acción de un aviso: icono pequeño, con su texto en el tooltip y en aria-label. */
function botonAccionAviso(nombreIcono, texto, etiqueta) {
    const boton = el('button', 'mp-aviso-fila__accion');
    boton.type = 'button';
    boton.title = texto;
    boton.setAttribute('aria-label', etiqueta || texto);
    boton.appendChild(icono(nombreIcono));
    return boton;
}

/* ---------- Montaje ---------- */

// Cambio 12 (revisión final): la función del usuario bus (el dueño tiene otro menú).
let funcionActual = null;
const menuActual = (rol) => menuDe(rol, funcionActual);

/**
 * Arma el marco una sola vez por página.
 * @param {{rol: string, perfil: object, pendientes?: string[]}} datos
 */
export function montarDiseno({ rol, perfil, pendientes = [], funcionBus = null }) {
    if (montado || document.body.dataset.diseno === 'ninguno') return;
    montado = true;
    funcionActual = funcionBus;

    asegurarIconos();

    const activo = itemActivo(menuActual(rol), window.location.pathname);
    const contenido = el('div', 'mp-contenido');

    // Todo lo que tenía la página (menos los scripts) pasa al área de contenido.
    for (const nodo of [...document.body.childNodes]) {
        if (nodo.nodeName === 'SCRIPT') continue;
        contenido.appendChild(nodo);
    }

    const franja = crearFranja(pendientes, rol);
    contenido.prepend(...[crearBarra(perfil, rol), franja].filter(Boolean));

    const partes = [crearLateral(rol, perfil, activo), contenido];

    // La pantalla del viaje del usuario bus ya tiene su propia barra inferior.
    // Cambio 12 (corrección): se busca en el contenido (todavía fuera del
    // documento); antes no se encontraba y, en el teléfono, la barra del menú
    // tapaba las pestañas Validar, Vender y Manifiesto.
    const tieneBarraPropia = Boolean(contenido.querySelector('.barra-inferior'));
    if (!tieneBarraPropia) {
        partes.push(crearInferior(rol, activo));
        document.body.classList.add('mp-con-inferior');
    }

    document.body.prepend(...partes);
    document.body.classList.add('mp-app');
    document.body.dataset.rol = rol;

    // Antes de seguir un enlace del menú, su dirección con los filtros de ahora.
    for (const tipo of ['click', 'auxclick', 'contextmenu']) document.addEventListener(tipo, actualizarEnlaceMenu, true);

    // Al elegir una opción en el teléfono se cierra el menú.
    document.getElementById('mpLateral').addEventListener('click', evento => {
        if (!evento.target.closest('a.mp-menu__enlace')) return;
        window.bootstrap?.Offcanvas.getInstance(document.getElementById('mpLateral'))?.hide();
    });

    void cargarMarca(rol, perfil?.id);
    void cargarFoto(perfil);
    void cargarAvisos(rol);
}

/**
 * Aplica en el marco el logo y los colores recién guardados en «Mi cooperativa»
 * y actualiza la copia guardada en la sesión (las demás páginas los ven al abrir).
 */
export function aplicarMarcaEnMarco(cooperativa, usuarioId) {
    if (usuarioId) guardarCache(`mp-marca-${usuarioId}`, cooperativa);
    aplicarMarca(cooperativa);
}

/** Cambia la foto del marco (después de subirla o quitarla en «Mi perfil»). */
export function actualizarFotoEnMarco(url, perfil) {
    if (url) {
        pintarFoto(url, perfil);
        return;
    }
    document.querySelectorAll('[data-mp-avatar]').forEach(avatar => {
        avatar.textContent = iniciales(`${perfil?.nombres ?? ''} ${perfil?.apellidos ?? ''}`);
    });
}

/** Para las pruebas y para «Cerrar sesión» de páginas sin marco. */
export const RUTAS = { inicio: RUTA_INICIO, pagina: rutaPagina };
