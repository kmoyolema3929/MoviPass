// frontend/js/retorno.js
// Vuelta a la página pedida después de iniciar sesión, o de registrarse y
// verificar el correo (cambio 1): por ejemplo, el viaje que eligió en el
// buscador sin sesión. Sin DOM ni Supabase (tests/retorno.test.cjs).
//
// guardas.js envía al login con ?redirect=<ruta>. El login y el registro la
// pasan a la siguiente página; solo se acepta una ruta del mismo sitio dentro
// de /pages/, para evitar redirecciones a otros sitios.

export const PARAMETRO_RETORNO = 'redirect';

/**
 * Ruta segura de vuelta (URL completa) o null.
 * @param {string|null} valor  Lo que llegó en ?redirect=
 * @param {string} base        window.location.href de la página actual
 */
export function rutaDeRetorno(valor, base) {
    if (!valor) return null;
    try {
        const url = new URL(valor, base);
        const origen = new URL(base).origin;
        if (url.origin !== origen) return null;
        if (!url.pathname.includes('/pages/')) return null;
        if (!/^https?:$/.test(url.protocol)) return null;
        return url.href;
    } catch {
        return null;
    }
}

/** La ruta de vuelta como la guarda guardas.js (sin el sitio): /pages/...?... */
export function retornoRelativo(rutaSegura) {
    if (!rutaSegura) return null;
    const url = new URL(rutaSegura);
    return url.pathname + url.search + url.hash;
}

/**
 * Agrega ?redirect= a un enlace o dirección relativa (por ejemplo
 * "registro.html" o "verificar-correo.html?correo=x"). Sin vuelta, la deja igual.
 */
export function conRetorno(enlace, rutaSegura) {
    const relativa = retornoRelativo(rutaSegura);
    if (!relativa) return enlace;
    const [ruta, consulta = ''] = String(enlace).split('?');
    const parametros = new URLSearchParams(consulta);
    parametros.set(PARAMETRO_RETORNO, relativa);
    return `${ruta}?${parametros.toString()}`;
}

/**
 * A dónde ir después de entrar: con contraseña temporal, primero se cambia
 * (destino del perfil); si no, a la página pedida o al panel.
 */
export function destinoFinal({ destino, debeCambiarContrasena, retorno }) {
    if (debeCambiarContrasena) return destino;
    return retorno || destino;
}
