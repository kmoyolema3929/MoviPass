// frontend/js/vistaCuenta.js
// Ayudas de pantalla de las páginas de la cuenta (cambio 12), compartidas por
// registro, verificar-correo, login, recuperar-contrasena y nueva-contrasena:
//  - marcarPaso(): el indicador «1 Tus datos · 2 Verificar correo · 3 Listo».
//  - conectarOjo(): botón 👁 para mostrar u ocultar una contraseña.
//  - conectarFuerza(): barra de fuerza y requisitos en verde de la contraseña.
//  - conBotonCargando(): botón con spinner y texto de espera mientras se guarda.
//  - mostrarAviso(): mensaje dentro de la tarjeta que no se borra solo.
// La lógica pura está en ayudasCuenta.js.

import { fuerzaPassword, requisitosPassword } from './ayudasCuenta.js';

/**
 * Marca el paso actual (1, 2 o 3): los anteriores con ✓ y el actual con
 * aria-current="step".
 */
export function marcarPaso(actual) {
    document.querySelectorAll('.mp-pasos-cuenta__paso').forEach((paso, i) => {
        const numero = i + 1;
        const hecho = numero < actual;
        paso.classList.toggle('is-hecho', hecho);
        paso.classList.toggle('is-actual', numero === actual);
        if (numero === actual) paso.setAttribute('aria-current', 'step');
        else paso.removeAttribute('aria-current');

        const circulo = paso.querySelector('.mp-pasos-cuenta__numero');
        if (circulo) circulo.textContent = hecho ? '✓' : String(numero);
        const estado = paso.querySelector('.mp-pasos-cuenta__estado');
        if (estado) estado.textContent = hecho ? ' (completado)' : numero === actual ? ' (paso actual)' : '';
    });
}

/** Botón 👁 dentro del campo: muestra u oculta la contraseña. */
export function conectarOjo(boton, campo) {
    if (!boton || !campo) return;
    const pintar = () => {
        const visible = campo.type === 'text';
        boton.setAttribute('aria-label', visible ? 'Ocultar contraseña' : 'Mostrar contraseña');
        boton.setAttribute('aria-pressed', String(visible));
        boton.querySelector('.bi')?.classList.toggle('bi-eye', !visible);
        boton.querySelector('.bi')?.classList.toggle('bi-eye-slash', visible);
    };
    boton.addEventListener('click', () => {
        campo.type = campo.type === 'password' ? 'text' : 'password';
        pintar();
    });
    pintar();
}

/**
 * Barra de fuerza (Muy débil → Muy fuerte) y requisitos que se marcan en verde
 * con ✓ mientras se escribe la contraseña.
 * @param {HTMLInputElement} campo
 * @param {HTMLElement} fuerza contenedor .mp-fuerza (con .mp-fuerza__texto)
 * @param {HTMLUListElement} lista lista .mp-requisitos
 */
export function conectarFuerza(campo, fuerza, lista) {
    if (!campo || !fuerza || !lista) return;
    const pintar = () => {
        const { nivel, texto } = fuerzaPassword(campo.value);
        fuerza.dataset.nivel = String(nivel);
        fuerza.querySelector('.mp-fuerza__texto').textContent = texto ? `Seguridad: ${texto}` : '';

        lista.replaceChildren(...requisitosPassword(campo.value).map(({ texto: requisito, cumple }) => {
            const item = document.createElement('li');
            item.className = cumple ? 'is-cumple' : '';
            const icono = document.createElement('i');
            icono.className = `bi ${cumple ? 'bi-check-circle-fill' : 'bi-circle'}`;
            icono.setAttribute('aria-hidden', 'true');
            const estado = document.createElement('span');
            estado.className = 'visually-hidden';
            estado.textContent = cumple ? ' (cumplido)' : ' (pendiente)';
            item.append(icono, document.createTextNode(` ${requisito}`), estado);
            return item;
        }));
    };
    campo.addEventListener('input', pintar);
    pintar();
}

/**
 * Ejecuta una acción con el botón deshabilitado, un spinner y un texto de
 * espera («Creando cuenta…»). Si la acción devuelve true, el botón queda así
 * (por ejemplo, porque la página va a cambiar).
 */
export async function conBotonCargando(boton, textoOcupado, accion) {
    if (boton.disabled) return;

    const contenido = [...boton.childNodes];
    const spinner = document.createElement('span');
    spinner.className = 'spinner-border spinner-border-sm me-2';
    spinner.setAttribute('aria-hidden', 'true');
    boton.disabled = true;
    boton.setAttribute('aria-busy', 'true');
    boton.replaceChildren(spinner, document.createTextNode(textoOcupado));
    let mantener = false;

    try {
        mantener = Boolean(await accion());
    } finally {
        if (!mantener) {
            boton.replaceChildren(...contenido);
            boton.disabled = false;
            boton.removeAttribute('aria-busy');
        }
    }
}

const ICONOS_AVISO = {
    danger: 'bi-exclamation-octagon-fill',
    warning: 'bi-exclamation-triangle-fill',
    success: 'bi-check-circle-fill',
    info: 'bi-info-circle-fill'
};

/**
 * Mensaje dentro de la tarjeta (#alertContainer, con aria-live). A diferencia
 * de mostrarAlerta(), no se borra solo: se lee con calma. Texto vacío lo quita.
 */
export function mostrarAviso(texto, tipo = 'danger', contenedor = document.getElementById('alertContainer')) {
    if (!contenedor) return;
    contenedor.replaceChildren();
    if (!texto) return;
    const aviso = document.createElement('div');
    aviso.className = `alert alert-${tipo} d-flex gap-2 align-items-start mb-0`;
    const icono = document.createElement('i');
    icono.className = `bi ${ICONOS_AVISO[tipo] ?? ICONOS_AVISO.info} mt-1`;
    icono.setAttribute('aria-hidden', 'true');
    const mensaje = document.createElement('span');
    mensaje.textContent = texto;
    aviso.append(icono, mensaje);
    contenedor.appendChild(aviso);
}
