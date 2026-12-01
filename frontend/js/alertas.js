// frontend/js/alertas.js

let temporizador = null;

/**
 * Muestra un mensaje arriba de la página.
 * @param {string} mensaje
 * @param {string} [tipo] success, warning, danger, info...
 * @param {{destacado?: string, duracion?: number}} [opciones] Cambio 12:
 *        destacado: parte del mensaje que se ve en negrita (por ejemplo, el
 *        correo de una cuenta nueva); duracion: milisegundos en pantalla
 *        (0 = hasta que se cierre). Por defecto, 5 segundos.
 */
export function mostrarAlerta(mensaje, tipo = 'danger', { destacado = '', duracion = 5000 } = {}) {
    const contenedor = document.getElementById('alertContainer');
    if (!contenedor) return;

    // Limpiar contenedor de forma segura contra XSS
    contenedor.replaceChildren();
    clearTimeout(temporizador);

    // Crear el elemento de alerta de Bootstrap de forma programática
    const div = document.createElement('div');
    div.className = `alert alert-${tipo} alert-dismissible fade show shadow-sm`;

    // Siempre con textContent (nodos de texto): previene la ejecución de scripts.
    const i = destacado ? mensaje.indexOf(destacado) : -1;
    if (i === -1) {
        div.textContent = mensaje;
    } else {
        const fuerte = document.createElement('strong');
        fuerte.className = 'text-break';
        fuerte.textContent = destacado;
        div.append(mensaje.slice(0, i), fuerte, mensaje.slice(i + destacado.length));
    }

    if (duracion === 0) {
        const cerrar = document.createElement('button');
        cerrar.type = 'button';
        cerrar.className = 'btn-close';
        cerrar.setAttribute('aria-label', 'Cerrar');
        cerrar.addEventListener('click', () => contenedor.replaceChildren());
        div.appendChild(cerrar);
    }

    contenedor.appendChild(div);

    if (duracion > 0) {
        temporizador = setTimeout(() => {
            contenedor.replaceChildren();
        }, duracion);
    }
}
