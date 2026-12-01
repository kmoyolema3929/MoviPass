// frontend/js/recuperarContrasena.js
// Pide el correo y Supabase envía el enlace (plantilla "Reset Password").
// El enlace abre nueva-contrasena.html, que debe estar en las direcciones de
// redirección permitidas de Supabase (Authentication -> URL Configuration).
// Cambio 12: mismo estilo que el login (tarjeta de la cuenta); el aviso va
// dentro de la tarjeta y «Volver a iniciar sesión» conserva la vuelta al viaje.

import { supabase } from './supabaseClient.js';
import { esErrorDeConexion, limpiarCorreo, mensajeErrorAuth, revisarCorreo } from './reglasCuenta.js';
import { limpiarAlEscribir, mostrarErrores } from './formularios.js';
import { PARAMETRO_RETORNO, conRetorno, rutaDeRetorno } from './retorno.js';
import { conBotonCargando, mostrarAviso } from './vistaCuenta.js';

const form = document.getElementById('formRecuperar');
const campoCorreo = document.getElementById('correoInput');
const btnEnviar = document.getElementById('btnEnviar');
const RUTA_NUEVA = new URL('nueva-contrasena.html', window.location.href).href;

// Llegó desde el login de una compra (?redirect=): volver al login sin perderla.
const retorno = rutaDeRetorno(new URLSearchParams(window.location.search).get(PARAMETRO_RETORNO), window.location.href);
document.querySelectorAll('a[href="login.html"]').forEach(enlace => {
    enlace.href = conRetorno('login.html', retorno);
});

limpiarAlEscribir(form);

form.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    mostrarAviso('');

    const correo = limpiarCorreo(campoCorreo.value);
    if (!mostrarErrores(form, { correo: revisarCorreo(correo) })) return;

    await conBotonCargando(btnEnviar, 'Enviando…', async () => {
        try {
            const { error } = await supabase.auth.resetPasswordForEmail(correo, { redirectTo: RUTA_NUEVA });

            // Por seguridad no se dice si el correo existe: solo se avisan
            // los problemas de conexión y de demasiados intentos.
            if (error && (esErrorDeConexion(error) || /rate limit|too many|security purposes/i.test(`${error.code} ${error.message}`))) {
                mostrarAviso(mensajeErrorAuth(error), 'danger');
                return false;
            }
            if (error) console.error('Recuperar contraseña:', error);

            form.classList.add('d-none');
            document.getElementById('enviado').classList.remove('d-none');
            return true;
        } catch (error) {
            console.error('No se pudo enviar el enlace:', error);
            mostrarAviso(mensajeErrorAuth(error), 'danger');
            return false;
        }
    });
});
