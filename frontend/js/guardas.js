// frontend/js/guardas.js
// Guardas de rol para proteger páginas.
//
// IMPORTANTE: esto solo controla qué ve el usuario en pantalla. La seguridad real
// está en las políticas RLS de Supabase; aunque alguien salte este archivo, la base
// de datos rechaza lo que su rol no puede hacer.

import { obtenerSesion, obtenerPerfilPropio, cerrarSesion as cerrarSesionAuth, RUTA_PRIMERA_CONTRASENA } from './auth.js';
import { pasoPrimerIngreso, pendientesDelPerfil } from './reglasCuenta.js';
import { supabase } from './supabaseClient.js';
import { montarDiseno } from './diseno.js';
import { esPaginaDeCompra } from './menus.js';

// Las rutas se calculan desde la ubicación de ESTE archivo (frontend/js/guardas.js),
// así funcionan desde cualquier carpeta de pages/ sin escribir ../ a mano.
const RUTA_LOGIN = new URL('../pages/login.html', import.meta.url).href;
const RUTA_SIN_ACCESO = new URL('../pages/sin-acceso.html', import.meta.url).href;
const RUTA_INICIO = new URL('../index.html', import.meta.url).href;
export const RUTA_COMPLETAR_DATOS = new URL('../pages/cooperativa/completar-datos.html', import.meta.url).href;

export const RUTA_ACEPTAR_TERMINOS = new URL('../pages/aceptar-terminos.html', import.meta.url).href;

function esPaginaCompletarDatos() {
    return window.location.pathname.endsWith('/cooperativa/completar-datos.html');
}

function esPaginaAceptarTerminos() {
    return window.location.pathname.endsWith('/pages/aceptar-terminos.html');
}

// Ocultar la página desde que se carga este módulo. Así no se alcanza a ver
// contenido protegido mientras se comprueba la sesión de forma asíncrona.
document.documentElement.style.visibility = 'hidden';

// Al abandonar la página se guarda oculta en la caché del navegador (bfcache).
// Si el usuario vuelve con "atrás", primero se revalida la sesión y solo
// después se muestra el contenido.
window.addEventListener('pagehide', () => {
    document.documentElement.style.visibility = 'hidden';
});

/**
 * Añade a la ruta del login la página actual, para volver a ella después de
 * iniciar sesión (por ejemplo: buscar viaje sin sesión -> seleccionar asientos).
 */
function rutaLoginConRetorno(rutaLogin) {
    try {
        const url = new URL(rutaLogin);
        url.searchParams.set(
            'redirect',
            window.location.pathname + window.location.search + window.location.hash
        );
        return url.href;
    } catch {
        return rutaLogin;
    }
}

/** Login con un aviso (por ejemplo, ?motivo=suspendida). */
function rutaLoginConMotivo(rutaLogin, motivo) {
    try {
        const url = new URL(rutaLogin, window.location.href);
        url.searchParams.set('motivo', motivo);
        return url.href;
    } catch {
        return rutaLogin;
    }
}

/**
 * Cambio 12: solo el cliente compra. Una cuenta de trabajo que entra a una
 * página de compra va a sin-acceso.html?motivo=compra&rol=…; esa página
 * arma el botón a su panel con panelDe() (solo roles conocidos).
 */
function rutaSinAccesoCompra(rutaSinAcceso, rol) {
    try {
        const url = new URL(rutaLoginConMotivo(rutaSinAcceso, 'compra'), window.location.href);
        url.searchParams.set('rol', rol);
        return url.href;
    } catch {
        return rutaSinAcceso;
    }
}

/** Cierra la sesión de una cuenta suspendida y lleva al login con el aviso. */
async function sacarCuentaSuspendida(rutaLogin) {
    try {
        await supabase.auth.signOut({ scope: 'local' });
    } catch (error) {
        console.error('No se pudo cerrar la sesión suspendida:', error);
    }
    window.location.replace(rutaLoginConMotivo(rutaLogin, 'suspendida'));
}

// Cambio 12: una cuenta suspendida mientras tenía la sesión abierta sale en
// su siguiente acción (clic en un botón o enlace, o enviar un formulario),
// no solo al cambiar de página. Se revisa el estado como mucho cada 5 s.
// La base ya rechaza lo que intente hacer (rol_actual() es null).
const ESPERA_REVISION_MS = 5000;
let vigilandoSuspension = false;

function vigilarSuspension(rutaLogin) {
    if (vigilandoSuspension) return;
    vigilandoSuspension = true;

    let ultima = Date.now();
    let revisando = false;

    const revisar = async evento => {
        if (evento.type === 'click' && !evento.target?.closest?.('button, a, [role="button"], input[type="submit"], input[type="button"]')) return;
        if (revisando || Date.now() - ultima < ESPERA_REVISION_MS) return;

        revisando = true;
        ultima = Date.now();
        try {
            if (!(await obtenerSesion())) return;
            const perfil = await obtenerPerfilPropio();
            if (perfil?.estado === 'suspendido') await sacarCuentaSuspendida(rutaLogin);
        } catch (error) {
            console.error('No se pudo revisar el estado de la cuenta:', error);
        } finally {
            revisando = false;
        }
    };

    document.addEventListener('click', revisar, true);
    document.addEventListener('submit', revisar, true);
}

/**
 * Función del usuario bus (chofer, controlador o dueño), de mi_panel_bus().
 * Se guarda en la sesión de la pestaña para no pedirla en cada página. Si
 * falla (por ejemplo, sin la migración 20261211110000), null: menú normal.
 */
async function funcionDelUsuarioBus(usuarioId) {
    const clave = `mp-funcion-bus-${usuarioId}`;
    try {
        const guardada = sessionStorage.getItem(clave);
        if (guardada !== null) return guardada || null;
        const { data, error } = await supabase.rpc('mi_panel_bus');
        if (error) throw error;
        const funcion = data?.funcion ?? null;
        sessionStorage.setItem(clave, funcion ?? '');
        return funcion;
    } catch (error) {
        console.warn('No se pudo leer la función del usuario bus:', error);
        return null;
    }
}

/**
 * Comprueba sesión, estado de la cuenta, contraseña temporal, datos
 * pendientes y rol. Devuelve el rol si tiene acceso, o null tras redirigir.
 * Cambio 1: el perfil incompleto ya no bloquea las páginas (se muestra una
 * franja fija). Cambio 12: tampoco las de compra; la cédula y la fecha que
 * falten se piden en el resumen de la compra (resumen-compra.js). El menú
 * del rol (diseno.js) ya trae «Mi perfil».
 */
async function verificarAcceso(rolesPermitidos, rutaLogin, rutaSinAcceso) {
    try {
        const sesion = await obtenerSesion();

        if (!sesion) {
            window.location.replace(rutaLoginConRetorno(rutaLogin));
            return null;
        }

        const perfil = await obtenerPerfilPropio();

        // Cuenta suspendida: se cierra la sesión en este navegador y se avisa en el login.
        if (perfil?.estado === 'suspendido') {
            await sacarCuentaSuspendida(rutaLogin);
            return null;
        }

        const rol = perfil?.rol ?? null;

        if (!rol || !rolesPermitidos.includes(rol)) {
            // Cuenta de trabajo en una página de compra: se explica por qué.
            // Cambio 12: con su rol, para el botón «Volver a mi panel».
            const destino = rol && esPaginaDeCompra(window.location.pathname)
                ? rutaSinAccesoCompra(rutaSinAcceso, rol)
                : rutaSinAcceso;
            window.location.replace(destino);
            return null;
        }

        // Cuenta creada con contraseña temporal: primero se cambia (cambio 1, parte F).
        // Primer ingreso, en orden (pasoPrimerIngreso):
        //  1. Contraseña temporal: primero se cambia (cambio 1, parte F).
        //  2. Cambio 12: el gerente creado con lo mínimo completa su cédula y
        //     su fecha de nacimiento (y acepta los términos, en la misma pantalla).
        //  3. Cambio 12: quien no aceptó los Términos de uso (personal creado
        //     por otro o cualquier cuenta que se los haya saltado) los acepta.
        const paso = pasoPrimerIngreso(perfil);
        if (paso === 'contrasena') {
            window.location.replace(RUTA_PRIMERA_CONTRASENA);
            return null;
        }
        if (paso === 'datos' && !esPaginaCompletarDatos()) {
            window.location.replace(RUTA_COMPLETAR_DATOS);
            return null;
        }
        if (paso === 'terminos' && !esPaginaAceptarTerminos()) {
            // Con ?redirect= para volver a la página pedida (por ejemplo, una compra).
            window.location.replace(rutaLoginConRetorno(RUTA_ACEPTAR_TERMINOS));
            return null;
        }

        // Datos pendientes: solo la franja que invita a completarlos.
        const pendientes = pendientesDelPerfil(perfil);

        // Cambio 12 (revisión final): el usuario bus dueño tiene su propio menú.
        const funcionBus = rol === 'bus' ? await funcionDelUsuarioBus(perfil.id) : null;

        montarDiseno({ rol, perfil, pendientes, funcionBus });
        conectarBotonCerrarSesion();
        vigilarSuspension(rutaLogin);
        document.documentElement.style.visibility = '';
        return rol;
    } catch (error) {
        console.error('No se pudo verificar el acceso:', error);
        window.location.replace(rutaLoginConRetorno(rutaLogin));
        return null;
    }
}

/**
 * Exige que el usuario tenga uno de los roles permitidos.
 * Mientras se comprueba, la página permanece oculta (así no se ve un instante
 * contenido al que no se tiene acceso).
 * - Sin sesión o con error: redirige al login.
 * - Con un rol no permitido: redirige a sin-acceso.
 * - Se vuelve a comprobar al regresar con el botón "atrás", al restaurar la
 *   página desde la caché del navegador (bfcache), al cambiar de pestaña y
 *   cuando otra pestaña cierra la sesión. Así, después de cerrar sesión el
 *   botón "atrás" no muestra una copia autenticada de la página.
 * - Cuenta suspendida: cierra la sesión y vuelve al login con el aviso.
 * - Contraseña temporal: lleva a cambiarla antes de cualquier página.
 * - Gerente sin cédula o sin fecha de nacimiento (creado con lo mínimo,
 *   cambio 12): lleva a «Completa tus datos» (cooperativa/completar-datos.html).
 * - Sin los Términos de uso aceptados (cambio 12): lleva a aceptarlos
 *   (aceptar-terminos.html) antes de cualquier página.
 * - Perfil con datos pendientes (sin cédula, nombres cortos o sin fecha de
 *   nacimiento): franja fija para completarlo; no bloquea ninguna página.
 * - Con acceso: arma el marco del rol (diseno.js).
 * @param {string[]} rolesPermitidos Roles que pueden ver la página.
 * @returns {Promise<string|null>} El rol del usuario, o null si fue redirigido.
 */
export async function exigirRoles(
    rolesPermitidos,
    rutaLogin = RUTA_LOGIN,
    rutaSinAcceso = RUTA_SIN_ACCESO
) {
    document.documentElement.style.visibility = 'hidden';

    let comprobando = false;
    let accesoDenegado = false;

    async function revalidar() {
        if (comprobando || accesoDenegado) return;

        comprobando = true;
        document.documentElement.style.visibility = 'hidden';

        try {
            const rol = await verificarAcceso(rolesPermitidos, rutaLogin, rutaSinAcceso);

            if (!rol) accesoDenegado = true;
        } finally {
            comprobando = false;
        }
    }

    // Al volver con "atrás" o al restaurar la página desde bfcache, el navegador
    // puede mostrarla sin volver a ejecutar los scripts. En ese caso se repite
    // la comprobación antes de dejar ver el contenido.
    window.addEventListener('pageshow', (evento) => {
        const oculta = document.documentElement.style.visibility === 'hidden';
        if (evento.persisted || oculta) void revalidar();
    });

    // Algunos navegadores restauran el historial sin marcar persisted.
    window.addEventListener('popstate', () => {
        void revalidar();
    });

    // Al recuperar el foco de la pestaña, por si la sesión se cerró mientras
    // estaba en segundo plano.
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void revalidar();
    });

    // La sesión vive en sessionStorage (supabaseClient.js), una por pestaña;
    // este evento solo aplica si el almacenamiento vuelve a ser compartido.
    window.addEventListener('storage', (evento) => {
        if (!evento.key || !evento.key.includes('-auth-token')) return;
        if (evento.newValue === null) void revalidar();
    });

    const rol = await verificarAcceso(rolesPermitidos, rutaLogin, rutaSinAcceso);
    if (!rol) accesoDenegado = true;

    return rol;
}

/** Cierra la sesión y vuelve a la página principal. */
export function cerrarSesion(redireccion = RUTA_INICIO) {
    return cerrarSesionAuth(redireccion);
}

// Cualquier botón con id="btnCerrarSesion" cierra la sesión.
// Se comprueba readyState porque este módulo también puede cargarse después
// de DOMContentLoaded (por ejemplo, desde una guarda asíncrona).
function conectarBotonCerrarSesion() {
    const btnCerrarSesion = document.getElementById('btnCerrarSesion');
    if (!btnCerrarSesion || btnCerrarSesion.dataset.cerrarSesionListo === 'true') {
        return;
    }

    btnCerrarSesion.dataset.cerrarSesionListo = 'true';
    btnCerrarSesion.addEventListener('click', () => {
        btnCerrarSesion.disabled = true;
        void cerrarSesion();
    });
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', conectarBotonCerrarSesion);
} else {
    conectarBotonCerrarSesion();
}
