// frontend/js/verificarCorreo.js
// Activar la cuenta con el código de 6 dígitos que envía Supabase Auth
// (plantilla "Confirm signup" con {{ .Token }}). Lo usan el cliente que se
// acaba de registrar y el personal la primera vez que entra.
// Cambio 12: una casilla por dígito (avanza sola, retrocede con Backspace y
// acepta pegar el código), código rechazado en rojo con una sacudida,
// «El código venció» si pasó la vigencia, y estado de éxito antes de ir al
// destino de siempre (el viaje, el panel o cambiar la contraseña temporal).
// La lógica pura está en ayudasCuenta.js.

import { mostrarAlerta } from './alertas.js';
import { supabase } from './supabaseClient.js';
import { MENSAJES_ACCESO, destinoDelPerfil, obtenerPerfilPropio } from './auth.js';
import { limpiarCorreo, mensajeErrorAuth, revisarCodigo, revisarCorreo } from './reglasCuenta.js';
import { limpiarAlEscribir, mostrarErrores } from './formularios.js';
import { PARAMETRO_RETORNO, destinoFinal, rutaDeRetorno } from './retorno.js';
import {
    CLAVE_CODIGO_ENVIADO, LARGO_CODIGO, MENSAJES_CODIGO, codigoCompleto, codigoDesdeCasillas, repartirCodigo,
    tipoErrorCodigo
} from './ayudasCuenta.js';
import { conBotonCargando, marcarPaso } from './vistaCuenta.js';

const $ = id => document.getElementById(id);
const form = $('formVerificar');
const campoCorreo = $('correoInput');
const campoCodigo = $('codigoInput');
const btnVerificar = $('btnVerificar');
const btnReenviar = $('btnReenviar');
const ESPERA_REENVIO = 60; // segundos entre reenvíos
const PAUSA_EXITO = 1600;  // milisegundos con «¡Tu cuenta está lista!» antes de seguir

const parametros = new URLSearchParams(window.location.search);
// Cambio 1: el viaje que eligió antes de registrarse o de entrar (?redirect=).
const retorno = rutaDeRetorno(parametros.get(PARAMETRO_RETORNO), window.location.href);

const leerSesion = clave => {
    try { return sessionStorage.getItem(clave); } catch { return null; }
};
const guardarSesion = (clave, valor) => {
    try {
        if (valor === null) sessionStorage.removeItem(clave);
        else sessionStorage.setItem(clave, valor);
    } catch { /* sin almacenamiento */ }
};

campoCorreo.value = limpiarCorreo(parametros.get('correo') || leerSesion('movipass-correo-verificar') || '');

if (parametros.get('nuevo') === '1') {
    mostrarAlerta(`¡Cuenta creada! Te enviamos un código de ${LARGO_CODIGO} dígitos para activarla.`, 'success');
}

/* ---------- Correo ---------- */

const grupoCorreo = $('grupoCorreo');
const correoMostrado = $('correoMostrado');
const btnCambiarCorreo = $('btnCambiarCorreo');

function mostrarCampoCorreo() {
    grupoCorreo.hidden = false;
    btnCambiarCorreo.hidden = true;
}

if (campoCorreo.value) {
    correoMostrado.textContent = campoCorreo.value;
    grupoCorreo.hidden = true;
    btnCambiarCorreo.hidden = false;
} else {
    $('textoIntro').textContent = `Escribe tu correo y el código de ${LARGO_CODIGO} dígitos que te enviamos.`;
}

btnCambiarCorreo.addEventListener('click', () => {
    mostrarCampoCorreo();
    campoCorreo.focus();
    campoCorreo.select();
});
campoCorreo.addEventListener('input', () => {
    correoMostrado.textContent = limpiarCorreo(campoCorreo.value) || 'tu correo';
});

/* ---------- Casillas del código ---------- */

const contenedorCasillas = $('casillasCodigo');
const errorCodigo = $('error-codigo');

const casillas = Array.from({ length: LARGO_CODIGO }, (_, i) => {
    const casilla = document.createElement('input');
    casilla.type = 'text';
    casilla.className = 'form-control mp-codigo__casilla';
    casilla.inputMode = 'numeric';
    casilla.autocomplete = i === 0 ? 'one-time-code' : 'off';
    casilla.setAttribute('aria-label', `Dígito ${i + 1} de ${LARGO_CODIGO}`);
    casilla.setAttribute('aria-describedby', 'error-codigo');
    return casilla;
});
contenedorCasillas.replaceChildren(...casillas);

const valores = () => casillas.map(c => c.value);

function quitarErrorCodigo() {
    contenedorCasillas.classList.remove('is-error');
    casillas.forEach(c => c.classList.remove('is-invalid'));
    errorCodigo.textContent = '';
}

/** Copia el código armado a #codigoInput y habilita «Verificar código» si está completo. */
function actualizarCodigo() {
    campoCodigo.value = codigoDesdeCasillas(valores());
    btnVerificar.disabled = !codigoCompleto(campoCodigo.value);
}

function poner(nuevos, enfocar) {
    nuevos.forEach((valor, i) => { casillas[i].value = valor; });
    quitarErrorCodigo();
    actualizarCodigo();
    casillas[enfocar]?.focus();
    casillas[enfocar]?.select();
}

casillas.forEach((casilla, i) => {
    // Al entrar en una casilla se selecciona su dígito: lo que se escriba lo reemplaza.
    casilla.addEventListener('focus', () => casilla.select());

    casilla.addEventListener('input', () => {
        if (!casilla.value) {
            quitarErrorCodigo();
            actualizarCodigo();
            return;
        }
        // Un dígito o varios (autocompletar del teléfono): se reparten desde aquí.
        const actuales = valores();
        actuales[i] = '';
        const { valores: nuevos, siguiente } = repartirCodigo(actuales, casilla.value, i);
        poner(nuevos, siguiente);
    });

    casilla.addEventListener('paste', (evento) => {
        evento.preventDefault();
        const texto = evento.clipboardData?.getData('text') ?? '';
        const { valores: nuevos, siguiente } = repartirCodigo(valores(), texto, i);
        poner(nuevos, siguiente);
    });

    casilla.addEventListener('keydown', (evento) => {
        if (evento.key === 'Backspace' && !casilla.value && i > 0) {
            evento.preventDefault();
            casillas[i - 1].value = '';
            casillas[i - 1].focus();
            quitarErrorCodigo();
            actualizarCodigo();
        } else if (evento.key === 'ArrowLeft' && i > 0) {
            evento.preventDefault();
            casillas[i - 1].focus();
        } else if (evento.key === 'ArrowRight' && i < casillas.length - 1) {
            evento.preventDefault();
            casillas[i + 1].focus();
        }
    });
});

/** Código rechazado: casillas en rojo con una sacudida y el mensaje. */
function marcarCodigoErroneo(mensaje) {
    casillas.forEach(c => c.classList.add('is-invalid'));
    contenedorCasillas.classList.remove('is-error');
    void contenedorCasillas.offsetWidth; // vuelve a empezar la sacudida
    contenedorCasillas.classList.add('is-error');
    errorCodigo.textContent = mensaje;
    casillas[0].focus();
}

(campoCorreo.value ? casillas[0] : campoCorreo).focus();
limpiarAlEscribir(form);
actualizarCodigo();

/* ---------- Verificar ---------- */

function mostrarExito({ destino, debeCambiar }) {
    form.hidden = true;
    marcarPaso(3);
    $('tituloVerificar').textContent = '¡Listo!';
    $('subtituloVerificar').textContent = 'Tu correo quedó verificado.';
    $('textoExito').textContent = debeCambiar ? 'Ahora crea tu contraseña nueva…'
        : retorno ? 'Te llevamos a tu viaje…' : 'Te llevamos a tu panel…';
    $('exitoVerificar').hidden = false;
    $('tituloExito').focus();
    setTimeout(() => window.location.replace(destino), PAUSA_EXITO);
}

form.addEventListener('submit', async (evento) => {
    evento.preventDefault();

    const correo = limpiarCorreo(campoCorreo.value);
    const codigo = campoCodigo.value.replace(/\s/g, '');

    const errores = { correo: revisarCorreo(correo), codigo: revisarCodigo(codigo) };
    if (errores.correo) mostrarCampoCorreo();
    if (!mostrarErrores(form, errores)) {
        if (errores.codigo) marcarCodigoErroneo(errores.codigo);
        return;
    }

    await conBotonCargando(btnVerificar, 'Verificando…', async () => {
        try {
            const { error } = await supabase.auth.verifyOtp({ email: correo, token: codigo, type: 'email' });

            if (error) {
                const enviado = Number(leerSesion(CLAVE_CODIGO_ENVIADO));
                const tipo = tipoErrorCodigo(error, { enviadoEn: enviado > 0 ? enviado : null });
                if (tipo === 'otro') mostrarAlerta(mensajeErrorAuth(error), 'danger');
                else marcarCodigoErroneo(MENSAJES_CODIGO[tipo]);
                return false;
            }

            guardarSesion('movipass-correo-verificar', null);
            guardarSesion(CLAVE_CODIGO_ENVIADO, null);

            const perfil = await obtenerPerfilPropio();
            const { destino, problema } = destinoDelPerfil(perfil);

            if (problema) {
                await supabase.auth.signOut({ scope: 'local' });
                mostrarAlerta(`Tu correo quedó verificado. ${MENSAJES_ACCESO[problema]}`, 'warning');
                return false;
            }

            // Vuelve al viaje que eligió (salvo que primero deba cambiar la contraseña temporal).
            mostrarExito({
                destino: destinoFinal({ destino, debeCambiarContrasena: perfil?.debe_cambiar_contrasena, retorno }),
                debeCambiar: Boolean(perfil?.debe_cambiar_contrasena)
            });
            return true;
        } catch (error) {
            console.error('No se pudo verificar el código:', error);
            mostrarAlerta(mensajeErrorAuth(error), 'danger');
            return false;
        }
    });
    // Si volvió a habilitarse, solo con el código completo.
    if (!form.hidden) actualizarCodigo();
});

/* ---------- Reenviar ---------- */

function esperarReenvio(segundos) {
    btnReenviar.disabled = true;
    let restante = segundos;

    const pintar = () => {
        btnReenviar.textContent = restante > 0 ? `Reenviar código (${restante} s)` : 'Reenviar código';
    };
    pintar();

    const reloj = setInterval(() => {
        restante -= 1;
        pintar();
        if (restante <= 0) {
            clearInterval(reloj);
            btnReenviar.disabled = false;
        }
    }, 1000);
}

btnReenviar.addEventListener('click', async () => {
    const correo = limpiarCorreo(campoCorreo.value);
    if (revisarCorreo(correo)) mostrarCampoCorreo();
    if (!mostrarErrores(form, { correo: revisarCorreo(correo) })) return;

    btnReenviar.disabled = true;

    try {
        const { error } = await supabase.auth.resend({ type: 'signup', email: correo });
        if (error) throw error;

        guardarSesion(CLAVE_CODIGO_ENVIADO, String(Date.now()));
        poner(Array(LARGO_CODIGO).fill(''), 0);
        mostrarAlerta('Te enviamos un código nuevo. Usa el del último correo.', 'success');
        esperarReenvio(ESPERA_REENVIO);
    } catch (error) {
        console.error('No se pudo reenviar el código:', error);
        mostrarAlerta(mensajeErrorAuth(error), 'danger');
        btnReenviar.disabled = false;
    }
});
