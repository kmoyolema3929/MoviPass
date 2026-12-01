// frontend/js/franjaPanel.js
// Franja azul del panel (cambio 12), la misma para todos los roles:
//  - izquierda: el nombre de la cooperativa tal como está registrado (sin
//    prefijos) y debajo la fecha; sin cooperativa (superadministrador y
//    cliente), «MoviPass»;
//  - derecha: el logo de la cooperativa (o sus iniciales si no tiene) y, a su
//    lado, el nombre del usuario y debajo su rol. En el usuario bus el rol es
//    su función (Chofer, Controlador o Dueño). Sin cooperativa, el logo de
//    MoviPass.
// datosFranja() no usa el DOM (se prueba con node --test); pintarFranja()
// llena los elementos de la página:
//   #franjaTitulo, #franjaLogo, #franjaUsuario, #franjaRol
// (la fecha, #fechaHoy, la pone cada panel con fechaLarga()).

import { iniciales } from './marcaCooperativa.js';

/**
 * Logo de MoviPass (cambio 12): img/movipass.svg (y movipass.png para el correo
 * y el favicon). Va en la esquina del menú de todos los roles, en las franjas
 * sin cooperativa y en las páginas públicas. No es respaldo del logo de
 * ninguna cooperativa: sin logo, la cooperativa usa sus iniciales.
 */
export const LOGO_MOVIPASS = new URL('../img/movipass.svg', import.meta.url).href;

/** Roles que trabajan en una cooperativa (su franja lleva la cooperativa). */
export const ROLES_CON_COOPERATIVA = ['cooperativa', 'oficinista', 'bus'];

/** Rol que se lee debajo del nombre del usuario. */
export const ROL_FRANJA = {
    administrador: 'Superadministrador',
    cooperativa: 'Gerente',
    oficinista: 'Oficinista',
    bus: 'Usuario bus',
    cliente: 'Cliente'
};

/** Función del usuario bus (su rol en la franja). */
export const FUNCION_FRANJA = { chofer: 'Chofer', controlador: 'Controlador', dueno: 'Dueño' };

/** Nombre completo: «Lina Karla Pol»; sin nombre, lo que va antes de la @ del correo. */
export function nombreCompleto(perfil, correo = '') {
    const nombre = [perfil?.nombres, perfil?.apellidos]
        .map(parte => String(parte ?? '').trim().replace(/\s+/g, ' '))
        .filter(Boolean)
        .join(' ');
    return nombre || String(correo ?? '').split('@')[0] || 'Usuario';
}

/**
 * Textos y logo de la franja.
 * @param {{rol: string, perfil?: object, correo?: string,
 *          cooperativa?: {nombre?: string, logo_url?: string}|null, funcionBus?: string}} datos
 * @returns {{titulo: string, usuario: string, rol: string,
 *            logo: {url: string, iniciales: string, movipass: boolean, nombre: string}}}
 */
export function datosFranja({ rol, perfil = null, correo = '', cooperativa = null, funcionBus = '' } = {}) {
    const usuario = nombreCompleto(perfil, correo ?? perfil?.correo);
    const textoRol = rol === 'bus'
        ? FUNCION_FRANJA[funcionBus] ?? ROL_FRANJA.bus
        : ROL_FRANJA[rol] ?? '';

    const nombreCoop = String(cooperativa?.nombre ?? '').trim();
    if (ROLES_CON_COOPERATIVA.includes(rol)) {
        // Tal como está registrado («Baños», «Transporte Baños»), sin prefijos.
        if (nombreCoop) {
            const logoUrl = String(cooperativa?.logo_url ?? '').trim();
            return {
                titulo: nombreCoop,
                usuario,
                rol: textoRol,
                logo: { url: logoUrl, iniciales: iniciales(nombreCoop), movipass: false, nombre: nombreCoop }
            };
        }
        return { titulo: 'Sin cooperativa', usuario, rol: textoRol, logo: logoMoviPass() };
    }

    return { titulo: 'MoviPass', usuario, rol: textoRol, logo: logoMoviPass() };
}

function logoMoviPass() {
    return { url: LOGO_MOVIPASS, iniciales: 'MP', movipass: true, nombre: 'MoviPass' };
}

/**
 * Llena la franja de la página con datosFranja(). Si el logo de la
 * cooperativa no carga, quedan sus iniciales (nunca otra imagen).
 */
export function pintarFranja(datos, documento = globalThis.document) {
    const $ = id => documento.getElementById(id);
    if ($('franjaTitulo')) $('franjaTitulo').textContent = datos.titulo;
    if ($('franjaUsuario')) $('franjaUsuario').textContent = datos.usuario;
    if ($('franjaRol')) $('franjaRol').textContent = datos.rol;

    const caja = $('franjaLogo');
    if (!caja) return;
    caja.classList.toggle('mp-gerente__logo--movipass', datos.logo.movipass);
    if (datos.logo.url) {
        const img = documento.createElement('img');
        img.alt = '';
        if (!datos.logo.movipass) {
            img.addEventListener('error', () => caja.replaceChildren(documento.createTextNode(datos.logo.iniciales)), { once: true });
        }
        img.src = datos.logo.url;
        caja.replaceChildren(img);
    } else {
        caja.replaceChildren(documento.createTextNode(datos.logo.iniciales));
    }
}
