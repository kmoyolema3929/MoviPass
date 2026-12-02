// frontend/js/registro.js
// Registro del cliente (cambio 3, parte 3.1). Las reglas están en
// reglasCuenta.js y la base las repite (crear_perfil_al_registrar).
// Después del registro se pide el código de 6 dígitos (verificar-correo.html).
// Cambio 1: si llegó desde un viaje (?redirect=), la vuelta pasa a la
// verificación del correo y, al terminar, regresa a ese viaje.
// Cambio 12: pantalla por pasos y registro mínimo (nombre, apellido, correo,
// contraseña y términos). La cédula y la fecha de nacimiento se piden al
// comprar por primera vez (resumen-compra.js). Mientras se escribe la
// contraseña se ven su fuerza y sus requisitos (ayudasCuenta.js).

import { supabase } from './supabaseClient.js';
import { datosDeSignUp, limpiarCorreo, mensajeErrorAuth, revisarRegistro } from './reglasCuenta.js';
import { limpiarAlEscribir, mostrarErrores } from './formularios.js';
import { PANEL_POR_ROL } from './auth.js';
import { PARAMETRO_RETORNO, conRetorno, rutaDeRetorno } from './retorno.js';
import { CLAVE_CODIGO_ENVIADO } from './ayudasCuenta.js';
import { conBotonCargando, conectarFuerza, conectarOjo, mostrarAviso } from './vistaCuenta.js';

const retorno = rutaDeRetorno(new URLSearchParams(window.location.search).get(PARAMETRO_RETORNO), window.location.href);

// «Iniciar sesión» también conserva la vuelta.
const RUTA_LOGIN = conRetorno('login.html', retorno);
document.querySelectorAll('a[href="login.html"]').forEach(enlace => {
    enlace.href = RUTA_LOGIN;
});

const form = document.getElementById('formRegistro');
const btn = document.getElementById('btnRegistro');
const $ = id => document.getElementById(id);

const campoPassword = $('passRegistro');
const alertas = $('alertContainer');

limpiarAlEscribir(form);
conectarOjo($('verPassword'), campoPassword);

/* ---------- Contraseña: fuerza y requisitos en vivo (vistaCuenta.js) ---------- */

conectarFuerza(campoPassword, $('fuerzaPassword'), $('requisitosPassword'));

/* ---------- Mensajes ---------- */

/** Mensaje general arriba del botón (no se borra solo: se lee con calma). */
const mostrarErrorGeneral = texto => mostrarAviso(texto, 'danger', alertas);

/** «Este correo ya tiene cuenta» junto al correo, con «Iniciar sesión» (conserva la vuelta al viaje). */
function correoYaRegistrado() {
    mostrarErrores(form, { email: 'Este correo ya tiene cuenta.' });
    const aviso = form.querySelector('[data-error="email"]');
    const enlace = document.createElement('a');
    enlace.href = RUTA_LOGIN;
    enlace.textContent = 'Iniciar sesión';
    aviso.append(' ', enlace);
}

function leerDatos() {
    return {
        nombres: $('nombresInput').value,
        apellidos: $('apellidosInput').value,
        email: $('emailRegistro').value,
        password: campoPassword.value,
        terminos: $('terminosInput').checked
    };
}

/* ---------- Crear la cuenta ---------- */

form.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    mostrarErrorGeneral('');

    const datos = leerDatos();
    if (!mostrarErrores(form, revisarRegistro(datos))) return;

    await conBotonCargando(btn, 'Creando cuenta…', async () => {
        const email = limpiarCorreo(datos.email);

        try {
            // El rol NO se envía: la base crea el perfil siempre como 'cliente'.
            const { data, error } = await supabase.auth.signUp({
                email,
                password: datos.password,
                options: { data: datosDeSignUp(datos, 'registro') }
            });

            if (error) {
                const mensaje = mensajeErrorAuth(error);
                if (mensaje === mensajeErrorAuth({ code: 'email_exists' })) correoYaRegistrado();
                else mostrarErrorGeneral(mensaje);
                return false;
            }

            // Con la confirmación por correo activada, un correo repetido no da
            // error: Supabase devuelve un usuario sin "identities".
            if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
                correoYaRegistrado();
                return false;
            }

            // Sin confirmación por correo (no debería pasar): ya hay sesión.
            if (data.session) {
                window.location.replace(retorno ?? PANEL_POR_ROL.cliente);
                return true;
            }

            try {
                sessionStorage.setItem('movipass-correo-verificar', email);
                // Para saber después si un código rechazado ya venció.
                sessionStorage.setItem(CLAVE_CODIGO_ENVIADO, String(Date.now()));
            } catch { /* sin almacenamiento: el correo va en la dirección */ }

            window.location.replace(conRetorno(`verificar-correo.html?correo=${encodeURIComponent(email)}&nuevo=1`, retorno));
            return true;
        } catch (error) {
            console.error('Error al registrarse:', error);
            mostrarErrorGeneral(mensajeErrorAuth(error));
            return false;
        }
    });
});
