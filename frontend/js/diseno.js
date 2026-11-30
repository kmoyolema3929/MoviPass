// frontend/js/diseno.js
// Marco común de las pantallas con sesión (cambio 1, parte A). Lo monta
// guardas.js cuando el usuario tiene acceso:
//  - escritorio: menú lateral fijo con la marca (logo y colores de la
//    cooperativa para gerente, oficinista y usuario bus), el menú del rol,
//    la foto, el nombre y «Cerrar sesión»;
//  - teléfono: barra superior con el botón de menú (el mismo menú lateral
//    como panel desplegable) y barra inferior con los accesos principales;
//  - avisos (mis_avisos) en la campana y franja fija si el perfil está
//    incompleto.
// El contenido de cada página no cambia: se mueve dentro de .mp-contenido.
// Todo se arma con createElement y textContent (sin innerHTML con datos).

import { supabase } from './supabaseClient.js';
import {
    NOMBRE_ROL,
    agrupar,
    enlaceAviso,
    itemActivo,
    itemsInferiores,
    menuDe,
    primerNombre,
    textoFranjaPerfil
} from './menus.js';
import { FOTO_PERFIL, iniciales, variablesMarca } from './marcaCooperativa.js';
import { NOMBRES_CAMPOS } from './reglasCuenta.js';

const ICONOS_CSS = 'https://cdn.jsdelivr.net/npm/bootstrap-icons@1.11.3/font/bootstrap-icons.min.css';
const ROLES_CON_COOPERATIVA = ['cooperativa', 'oficinista', 'bus'];

const rutaPagina = ruta => new URL(`../pages/${ruta}`, import.meta.url).href;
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

function crearMarca(rol) {
    const marca = el('a', 'mp-lateral__marca');
    marca.href = rutaPagina(menuDe(rol)[0]?.ruta ?? 'perfil.html');

    const logo = el('span', 'mp-logo', 'MP');
    logo.dataset.mpLogo = '';
    const textos = el('span');
    const nombre = el('strong', '', 'MoviPass');
    nombre.dataset.mpNombreMarca = '';
    textos.append(nombre, el('small', '', NOMBRE_ROL[rol] ?? ''));
    marca.append(logo, textos);
    return marca;
}

function crearMenu(rol, activo) {
    const lista = el('ul', 'mp-menu');
    lista.setAttribute('aria-label', 'Menú principal');

    for (const { grupo, items } of agrupar(menuDe(rol))) {
        if (grupo) {
            const titulo = el('li', 'mp-menu__grupo', grupo);
            titulo.setAttribute('role', 'presentation');
            lista.appendChild(titulo);
        }
        for (const item of items) {
            const li = el('li');
            const a = el('a', 'mp-menu__enlace');
            a.href = rutaPagina(item.ruta);
            a.append(icono(item.icono), el('span', '', item.texto));
            if (activo?.id === item.id) a.setAttribute('aria-current', 'page');
            li.appendChild(a);
            lista.appendChild(li);
        }
    }
    return lista;
}

function crearUsuario(rol, perfil) {
    const caja = el('div', 'mp-usuario');
    const datos = el('div', 'mp-usuario__datos');
    datos.append(
        el('strong', '', `${perfil?.nombres ?? ''} ${perfil?.apellidos ?? ''}`.trim() || primerNombre(perfil, perfil?.correo)),
        el('small', '', NOMBRE_ROL[rol] ?? rol)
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

function crearBarra(perfil) {
    const barra = el('header', 'mp-barra no-imprimir');

    const menu = el('button', 'btn-icono mp-solo-movil');
    menu.type = 'button';
    menu.setAttribute('data-bs-toggle', 'offcanvas');
    menu.setAttribute('data-bs-target', '#mpLateral');
    menu.setAttribute('aria-controls', 'mpLateral');
    menu.setAttribute('aria-label', 'Abrir el menú');
    menu.appendChild(icono('list'));

    const titulo = el('p', 'mp-barra__titulo', tituloPagina());

    // Campana de avisos (se llena con mis_avisos).
    const avisos = el('div', 'dropdown');
    const campana = el('button', 'btn-icono');
    campana.type = 'button';
    campana.id = 'mpCampana';
    campana.setAttribute('data-bs-toggle', 'dropdown');
    campana.setAttribute('aria-expanded', 'false');
    campana.setAttribute('aria-label', 'Avisos');
    campana.appendChild(icono('bell'));
    const lista = el('div', 'dropdown-menu dropdown-menu-end mp-avisos');
    lista.id = 'mpListaAvisos';
    lista.appendChild(el('span', 'dropdown-item-text text-muted small py-3', 'No tienes avisos.'));
    avisos.append(campana, lista);

    const perfilEnlace = el('a', 'btn-icono');
    perfilEnlace.href = rutaPagina('perfil.html');
    perfilEnlace.setAttribute('aria-label', 'Mi perfil');
    perfilEnlace.appendChild(crearAvatar(perfil, 'mp-avatar--sm'));

    barra.append(menu, titulo, avisos, perfilEnlace);
    return barra;
}

function crearFranja(pendientes) {
    const texto = textoFranjaPerfil(pendientes, NOMBRES_CAMPOS);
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

    for (const item of itemsInferiores(menuDe(rol))) {
        const a = el('a');
        a.href = rutaPagina(item.ruta);
        a.append(icono(item.icono), el('span', 'text-truncate mw-100 px-1', item.texto));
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

function aplicarMarca(cooperativa) {
    const variables = variablesMarca(cooperativa);
    for (const [nombre, valor] of Object.entries(variables)) {
        document.documentElement.style.setProperty(nombre, valor);
    }

    if (!cooperativa) return;

    const nombre = document.querySelector('[data-mp-nombre-marca]');
    if (nombre) nombre.textContent = cooperativa.nombre;

    const logo = document.querySelector('[data-mp-logo]');
    if (logo) {
        if (cooperativa.logo_url) {
            const img = el('img');
            img.src = cooperativa.logo_url;
            img.alt = `Logo de ${cooperativa.nombre}`;
            logo.replaceChildren(img);
        } else {
            logo.textContent = iniciales(cooperativa.nombre);
        }
    }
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

async function cargarAvisos(rol) {
    const lista = document.getElementById('mpListaAvisos');
    const campana = document.getElementById('mpCampana');
    if (!lista || !campana) return;

    try {
        const { data, error } = await supabase.rpc('mis_avisos');
        if (error) throw error;

        const avisos = data ?? [];
        campana.querySelector('.mp-contador')?.remove();
        if (avisos.length === 0) return;

        const contador = el('span', 'mp-contador', String(avisos.length));
        campana.appendChild(contador);
        campana.setAttribute('aria-label', `Avisos (${avisos.length})`);

        const iconos = { danger: 'exclamation-octagon text-danger', warning: 'exclamation-triangle text-warning', info: 'info-circle text-info' };
        lista.replaceChildren(...avisos.map(aviso => {
            const ruta = enlaceAviso(aviso.codigo, rol);
            const item = el(ruta ? 'a' : 'span', 'dropdown-item d-flex gap-2');
            if (ruta) item.href = rutaPagina(ruta);
            item.append(icono(iconos[aviso.nivel] ?? 'info-circle'), el('span', '', aviso.mensaje));
            return item;
        }));
    } catch (error) {
        console.warn('No se pudieron cargar los avisos:', error);
    }
}

/* ---------- Montaje ---------- */

/**
 * Arma el marco una sola vez por página.
 * @param {{rol: string, perfil: object, pendientes?: string[]}} datos
 */
export function montarDiseno({ rol, perfil, pendientes = [] }) {
    if (montado || document.body.dataset.diseno === 'ninguno') return;
    montado = true;

    asegurarIconos();

    const activo = itemActivo(menuDe(rol), window.location.pathname);
    const contenido = el('div', 'mp-contenido');

    // Todo lo que tenía la página (menos los scripts) pasa al área de contenido.
    for (const nodo of [...document.body.childNodes]) {
        if (nodo.nodeName === 'SCRIPT') continue;
        contenido.appendChild(nodo);
    }

    const franja = crearFranja(pendientes);
    contenido.prepend(...[crearBarra(perfil), franja].filter(Boolean));

    const partes = [crearLateral(rol, perfil, activo), contenido];

    // La pantalla del viaje del usuario bus ya tiene su propia barra inferior.
    const tieneBarraPropia = Boolean(document.querySelector('.barra-inferior'));
    if (!tieneBarraPropia) {
        partes.push(crearInferior(rol, activo));
        document.body.classList.add('mp-con-inferior');
    }

    document.body.prepend(...partes);
    document.body.classList.add('mp-app');
    document.body.dataset.rol = rol;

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
