// frontend/js/formularios.js
// Ayudas de pantalla para los formularios (cambio 3):
//  - Cada campo lleva data-campo="clave" y su mensaje, data-error="clave".
//  - mostrarErrores() pinta el mensaje junto a cada campo y enfoca el primero.
//  - limpiarAlEscribir() quita el error del campo en cuanto se corrige.
//  - conBotonOcupado() deshabilita el botón mientras se guarda (evita el doble envío).
//  - Cambio 12: soloDigitos() (también al pegar, con máximo) y validarEnVivo().

import { limpiarDigitos } from './validaciones.js';

/**
 * @param {HTMLFormElement} form
 * @param {Record<string, string>} errores { clave: mensaje }
 * @returns {boolean} true si no hay errores.
 */
export function mostrarErrores(form, errores = {}) {
    let primero = null;

    form.querySelectorAll('[data-campo]').forEach(campo => {
        const clave = campo.dataset.campo;
        const problema = errores[clave] ?? '';
        const aviso = form.querySelector(`[data-error="${clave}"]`);

        campo.classList.toggle('is-invalid', Boolean(problema));
        campo.setAttribute('aria-invalid', problema ? 'true' : 'false');
        if (aviso) aviso.textContent = problema;
        if (problema && !primero && !campo.disabled && campo.offsetParent !== null) primero = campo;
    });

    primero?.focus();
    return Object.values(errores).every(problema => !problema);
}

/** Muestra un solo error junto a un campo. */
export function mostrarErrorCampo(form, clave, problema) {
    const campo = form.querySelector(`[data-campo="${clave}"]`);
    const aviso = form.querySelector(`[data-error="${clave}"]`);

    campo?.classList.toggle('is-invalid', Boolean(problema));
    if (aviso) aviso.textContent = problema ?? '';
    if (problema) campo?.focus();
}

/** Quita el error de cada campo al escribir o cambiar su valor. */
export function limpiarAlEscribir(form) {
    form.querySelectorAll('[data-campo]').forEach(campo => {
        const limpiar = () => {
            campo.classList.remove('is-invalid');
            campo.removeAttribute('aria-invalid');
        };
        campo.addEventListener('input', limpiar);
        campo.addEventListener('change', limpiar);
    });
}

/**
 * Deja solo dígitos mientras se escribe o se pega (cédula, teléfono, RUC,
 * código). Cambio 12: también recorta al máximo (por defecto, el maxlength
 * del campo). Al pegar «(02) 234-5678» se limpia ANTES de recortar, para que
 * maxlength no corte los dígitos por culpa de los símbolos.
 * @param {HTMLInputElement} campo
 * @param {number} [maximo]
 */
export function soloDigitos(campo, maximo = campo.maxLength > 0 ? campo.maxLength : Infinity) {
    campo.addEventListener('input', () => {
        const limpio = limpiarDigitos(campo.value, maximo);
        if (limpio !== campo.value) campo.value = limpio;
    });

    campo.addEventListener('paste', evento => {
        const pegado = evento.clipboardData?.getData('text');
        if (pegado === undefined) return;
        evento.preventDefault();
        const inicio = campo.selectionStart ?? campo.value.length;
        const fin = campo.selectionEnd ?? campo.value.length;
        const antes = limpiarDigitos(campo.value.slice(0, inicio));
        const valor = limpiarDigitos(antes + pegado + campo.value.slice(fin), maximo);
        campo.value = valor;
        const cursor = Math.min(limpiarDigitos(antes + pegado).length, valor.length);
        campo.setSelectionRange?.(cursor, cursor);
        // Los demás oyentes (validación en vivo, limpiar el error) se enteran.
        campo.dispatchEvent(new Event('input', { bubbles: true }));
    });
}

/**
 * Cambio 12: validación en vivo. El error de un campo sale junto a él al
 * salir del campo (blur) y, una vez mostrado, se actualiza mientras se
 * escribe. Usa las mismas reglas que el envío (revisar devuelve
 * { clave: problema } de todo el formulario). Llamarla después de
 * limpiarAlEscribir() y soloDigitos().
 * @param {HTMLFormElement} form
 * @param {() => Record<string, string>} revisar
 * @returns {{ reiniciar: () => void }} reiniciar: olvida los campos tocados (al abrir otra vez el formulario).
 */
export function validarEnVivo(form, revisar) {
    const tocados = new Set();

    const pintar = campo => {
        const clave = campo.dataset.campo;
        const problema = (revisar() ?? {})[clave] ?? '';
        const aviso = form.querySelector(`[data-error="${clave}"]`);
        campo.classList.toggle('is-invalid', Boolean(problema));
        campo.setAttribute('aria-invalid', problema ? 'true' : 'false');
        if (aviso) aviso.textContent = problema;
    };

    form.querySelectorAll('[data-campo]').forEach(campo => {
        campo.addEventListener('blur', () => {
            if (campo.readOnly || campo.disabled) return;
            tocados.add(campo.dataset.campo);
            pintar(campo);
        });
        campo.addEventListener('input', () => {
            if (tocados.has(campo.dataset.campo)) pintar(campo);
        });
    });

    return { reiniciar: () => tocados.clear() };
}

/**
 * Ejecuta una acción con el botón deshabilitado y un texto de espera.
 * Si la acción devuelve true, el botón queda deshabilitado (por ejemplo,
 * porque la página va a redirigir).
 * @param {HTMLButtonElement} boton
 * @param {string} textoOcupado
 * @param {() => Promise<boolean|void>} accion
 */
export async function conBotonOcupado(boton, textoOcupado, accion) {
    if (boton.disabled) return;

    const textoOriginal = boton.textContent;
    boton.disabled = true;
    boton.textContent = textoOcupado;
    let mantener = false;

    try {
        mantener = Boolean(await accion());
    } finally {
        if (!mantener) {
            boton.disabled = false;
            boton.textContent = textoOriginal;
        }
    }
}

/** Mostrar u ocultar la contraseña con un botón. */
export function conectarVerPassword(boton, campo) {
    if (!boton || !campo) return;

    boton.addEventListener('click', () => {
        const visible = campo.type === 'text';
        campo.type = visible ? 'password' : 'text';
        boton.textContent = visible ? 'Ver' : 'Ocultar';
        boton.setAttribute('aria-pressed', String(!visible));
    });
}
