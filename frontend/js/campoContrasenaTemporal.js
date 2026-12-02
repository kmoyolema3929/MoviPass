// frontend/js/campoContrasenaTemporal.js
// Campo «Contraseña» con «Generar contraseña temporal» y «Copiar» (cambio 1,
// parte F). Lo usan la creación del gerente (superadministrador) y del
// personal (gerente). La contraseña se genera con crypto.getRandomValues
// (contrasenaTemporal.js); después la pantalla llama a
// marcar_contrasena_temporal() para que la cambie en su primer ingreso.
//
// Marcado esperado:
//   <div class="input-group has-validation">
//     <input id="password" data-campo="password" ...>
//     <button data-accion="generar">Generar contraseña temporal</button>
//     <button data-accion="copiar">…</button>
//     <div class="invalid-feedback" data-error="password"></div>
//   </div>
//   <div class="form-text" data-aviso="password">…</div>

import { generarContrasenaTemporal } from './contrasenaTemporal.js';

/**
 * @param {HTMLInputElement} campo
 * @returns {{ generada: () => boolean, reiniciar: () => void }}
 */
export function prepararContrasenaTemporal(campo) {
    const grupo = campo.closest('.input-group');
    const generar = grupo?.querySelector('[data-accion="generar"]');
    const copiar = grupo?.querySelector('[data-accion="copiar"]');
    const aviso = campo.form?.querySelector(`[data-aviso="${campo.dataset.campo}"]`);
    const textoAviso = aviso?.textContent ?? '';
    let ultima = '';

    // Se muestra en texto para poder copiarla y entregarla.
    campo.type = 'text';
    campo.autocomplete = 'off';
    campo.spellcheck = false;
    campo.classList.add('font-monospace');

    const actualizarCopiar = () => { if (copiar) copiar.disabled = !campo.value; };

    generar?.addEventListener('click', () => {
        try {
            ultima = generarContrasenaTemporal();
            campo.value = ultima;
            campo.dispatchEvent(new Event('input', { bubbles: true }));
            if (aviso) aviso.textContent = 'Contraseña temporal generada. Cópiala y entrégala: en su primer ingreso deberá cambiarla por una propia.';
        } catch (error) {
            if (aviso) aviso.textContent = error.message;
        }
        actualizarCopiar();
        campo.focus();
        campo.select();
    });

    copiar?.addEventListener('click', async () => {
        if (!campo.value) return;
        try {
            await navigator.clipboard.writeText(campo.value);
            if (aviso) aviso.textContent = 'Copiada. Entrégala de forma privada (no la envíes por un grupo).';
        } catch {
            campo.select();
            if (aviso) aviso.textContent = 'No se pudo copiar sola: ya está seleccionada, cópiala con Ctrl+C.';
        }
    });

    campo.addEventListener('input', actualizarCopiar);
    actualizarCopiar();

    return {
        /** true si la contraseña escrita es la que se generó aquí. */
        generada: () => Boolean(ultima) && campo.value === ultima,
        reiniciar: () => {
            ultima = '';
            campo.value = '';
            if (aviso) aviso.textContent = textoAviso;
            actualizarCopiar();
        }
    };
}
