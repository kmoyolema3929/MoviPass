// frontend/js/nuevaContrasena.js
// Dos usos:
//  1. Enlace del correo "Reset Password": supabase-js lee el enlace
//     (detectSessionInUrl) y abre una sesión de recuperación; con ella se
//     guarda la contraseña nueva, se cierra la sesión y se vuelve al login.
//  2. Primer ingreso del personal con contraseña temporal (?primera=1,
//     cambio 1): con la sesión normal se guarda la contraseña propia,
//     confirmar_contrasena_cambiada() quita la marca (solo si la contraseña
//     de verdad cambió) y se entra al panel.
// Cambio 12: mismo estilo que el login y el registro (tarjeta de la cuenta),
// con el botón 👁, la barra de fuerza y los requisitos en verde (vistaCuenta.js).

import { supabase } from './supabaseClient.js';
import { destinoDelPerfil, obtenerPerfilPropio, MENSAJES_ACCESO } from './auth.js';
import { mensajeErrorAuth, revisarNuevaPassword } from './reglasCuenta.js';
import { mensajeErrorBase } from './erroresBase.js';
import { limpiarAlEscribir, mostrarErrores } from './formularios.js';
import { conBotonCargando, conectarFuerza, conectarOjo, mostrarAviso } from './vistaCuenta.js';

const form = document.getElementById('formNueva');
const btnGuardar = document.getElementById('btnGuardar');
const campoPassword = document.getElementById('passwordInput');
const campoConfirmacion = document.getElementById('confirmacionInput');
const RUTA_LOGIN = new URL('login.html?motivo=clave-cambiada', window.location.href).href;
const esPrimerIngreso = new URLSearchParams(window.location.search).get('primera') === '1';

function mostrar(id, visible) {
    document.getElementById(id).classList.toggle('d-none', !visible);
}

// Supabase devuelve el error del enlace en la dirección (#error=...&error_code=otp_expired).
function errorEnLaDireccion() {
    const datos = new URLSearchParams(window.location.hash.slice(1) || window.location.search);
    return datos.get('error_code') || datos.get('error');
}

async function iniciarPrimerIngreso() {
    document.getElementById('tituloNueva').textContent = 'Crea tu contraseña';
    document.getElementById('textoNueva').textContent =
        'Entraste con una contraseña temporal. Antes de usar MoviPass, elige una contraseña propia.';
    btnGuardar.textContent = 'Guardar y entrar';

    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    mostrar('cargando', false);

    if (!data.session) {
        mostrar('sinSesionPrimera', true);
        return;
    }

    mostrar('formNueva', true);
    campoPassword.focus();
}

async function iniciar() {
    if (esPrimerIngreso) {
        try {
            await iniciarPrimerIngreso();
        } catch (error) {
            console.error('No se pudo comprobar la sesión:', error);
            mostrar('cargando', false);
            mostrarAviso(mensajeErrorAuth(error), 'danger');
        }
        return;
    }

    if (errorEnLaDireccion()) {
        mostrar('cargando', false);
        mostrar('enlaceInvalido', true);
        return;
    }

    try {
        // getSession espera a que supabase-js termine de leer el enlace.
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;

        mostrar('cargando', false);

        if (!data.session) {
            mostrar('enlaceInvalido', true);
            return;
        }

        // Quita los datos del enlace de la barra de direcciones.
        history.replaceState(null, '', window.location.pathname);
        mostrar('formNueva', true);
        campoPassword.focus();
    } catch (error) {
        console.error('No se pudo leer el enlace:', error);
        mostrar('cargando', false);
        mostrarAviso(mensajeErrorAuth(error), 'danger');
        mostrar('enlaceInvalido', true);
    }
}

/** Primer ingreso: quita la marca en la base y entra al panel. */
async function terminarPrimerIngreso() {
    const { error } = await supabase.rpc('confirmar_contrasena_cambiada');
    if (error) {
        mostrarAviso(mensajeErrorBase(error, 'confirmar tu contraseña nueva'), 'danger');
        return false;
    }

    const { destino, problema } = destinoDelPerfil(await obtenerPerfilPropio());
    if (problema) {
        await supabase.auth.signOut({ scope: 'local' });
        mostrarAviso(MENSAJES_ACCESO[problema], 'warning');
        return false;
    }

    window.location.replace(destino);
    return true;
}

limpiarAlEscribir(form);
conectarOjo(document.getElementById('verPassword'), campoPassword);
conectarOjo(document.getElementById('verConfirmacion'), campoConfirmacion);
conectarFuerza(campoPassword, document.getElementById('fuerzaPassword'), document.getElementById('requisitosPassword'));

form.addEventListener('submit', async (evento) => {
    evento.preventDefault();

    const password = campoPassword.value;
    if (!mostrarErrores(form, revisarNuevaPassword(password, campoConfirmacion.value))) return;

    mostrarAviso('');
    await conBotonCargando(btnGuardar, 'Guardando…', async () => {
        try {
            const { error } = await supabase.auth.updateUser({ password });

            if (error) {
                mostrarErrores(form, { password: mensajeErrorAuth(error) });
                return false;
            }

            if (esPrimerIngreso) return await terminarPrimerIngreso();

            await supabase.auth.signOut({ scope: 'local' });
            window.location.replace(RUTA_LOGIN);
            return true;
        } catch (error) {
            console.error('No se pudo cambiar la contraseña:', error);
            mostrarAviso(mensajeErrorAuth(error), 'danger');
            return false;
        }
    });
});

void iniciar();
