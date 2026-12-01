// frontend/js/aceptarTerminos.js
// «Antes de continuar» (cambio 12): toda cuenta que todavía no aceptó los
// Términos de uso y la Política de privacidad (personal creado por otro o
// cualquier cuenta que se los haya saltado) los acepta en su primer ingreso.
// guardas.js la trae aquí antes de cualquier página (después de cambiar la
// contraseña temporal). Al gerente al que le faltan datos se le pide en
// «Completa tus datos». Guarda con aceptar_terminos() y lleva a su panel.

import { supabase } from './supabaseClient.js';
import { exigirRoles } from './guardas.js';
import { obtenerPerfilPropio, PANEL_POR_ROL } from './auth.js';
import { mostrarAlerta } from './alertas.js';
import { mensajeErrorBase } from './erroresBase.js';
import { conBotonOcupado, limpiarAlEscribir, mostrarErrores } from './formularios.js';
import { faltaAceptarTerminos, revisarAceptacion } from './reglasCuenta.js';
import { PARAMETRO_RETORNO, rutaDeRetorno } from './retorno.js';

const form = document.getElementById('formAceptarTerminos');
const btn = document.getElementById('btnAceptarTerminos');
const casilla = document.getElementById('terminosInput');

let rol = null;

// Vuelve a la página que pidió (guardas.js manda ?redirect=), solo si es una
// ruta segura del mismo sitio (retorno.js); si no, a su panel.
function continuar() {
    const retorno = rutaDeRetorno(new URLSearchParams(window.location.search).get(PARAMETRO_RETORNO), window.location.href);
    window.location.replace(retorno ?? PANEL_POR_ROL[rol] ?? PANEL_POR_ROL.cliente);
}

form.addEventListener('submit', async evento => {
    evento.preventDefault();
    const problema = revisarAceptacion(casilla.checked);
    if (!mostrarErrores(form, problema ? { terminos: problema } : {})) return;

    await conBotonOcupado(btn, 'Guardando...', async () => {
        const { error } = await supabase.rpc('aceptar_terminos');
        if (error) {
            mostrarAlerta(mensajeErrorBase(error, 'guardar tu aceptación'), 'danger');
            return false;
        }
        continuar();
        return true;
    });
});

limpiarAlEscribir(form);

rol = await exigirRoles(['administrador', 'cooperativa', 'oficinista', 'bus', 'cliente']);
if (rol) {
    try {
        // Ya aceptados (por ejemplo, entró a esta página a mano): a su panel.
        if (!faltaAceptarTerminos(await obtenerPerfilPropio())) continuar();
        else casilla.focus();
    } catch (error) {
        console.error('No se pudo leer tu perfil:', error);
        mostrarAlerta(mensajeErrorBase(error, 'leer tu perfil'), 'danger');
    }
}
