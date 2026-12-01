// frontend/js/marcaViaje.js
// Cambio 12: logo, nombre y colores de la cooperativa del viaje en todo el
// recorrido de compra (selección de asientos, resumen, pago, boleto y
// «Mis compras»). Los datos llegan de detalle_viaje_publico() y mis_compras();
// la lógica de colores está en marcaCooperativa.js (se prueba sin DOM).

import { marcaDeCooperativa } from './marcaCooperativa.js';

/** Pone las variables CSS de la marca en el nodo (solo afecta a lo que tiene dentro). */
export function ponerVariablesMarca(nodo, marca) {
    for (const [nombre, valor] of Object.entries(marca.variables)) {
        nodo.style.setProperty(nombre, valor);
    }
}

/**
 * Logo de la cooperativa (o sus iniciales si no subió logo). Es decorativo:
 * el nombre siempre va al lado.
 */
export function crearLogoMarca(marca, clase = '') {
    const logo = document.createElement('span');
    logo.className = `mp-logo ${clase}`.trim();
    logo.setAttribute('aria-hidden', 'true');
    if (marca.logoUrl) {
        const img = document.createElement('img');
        img.src = marca.logoUrl;
        img.alt = '';
        img.loading = 'lazy';
        // Si la imagen no carga, quedan las iniciales.
        img.addEventListener('error', () => { logo.textContent = marca.iniciales; });
        logo.appendChild(img);
    } else {
        logo.textContent = marca.iniciales;
    }
    return logo;
}

/**
 * Llena la franja de la cooperativa y aplica sus colores a la página (al
 * <main>, no al marco ni a la barra de MoviPass).
 * @param {HTMLElement} franja  contenedor .mp-marca-franja de la página
 * @param {object} cooperativa  { nombre, logo_url, color_primario, color_secundario }
 * @param {string} [detalle]    texto bajo el nombre
 */
export function mostrarMarcaViaje(franja, cooperativa, detalle = 'Viaje operado por esta cooperativa') {
    const marca = marcaDeCooperativa(cooperativa);
    const ambito = franja.closest('main') ?? franja;
    ambito.classList.add('mp-marca-viaje');
    ponerVariablesMarca(ambito, marca);

    const textos = document.createElement('div');
    textos.className = 'min-w-0';
    const nombre = document.createElement('strong');
    nombre.className = 'mp-marca-franja__nombre';
    nombre.textContent = marca.nombre;
    textos.appendChild(nombre);
    if (detalle) {
        const sub = document.createElement('span');
        sub.className = 'mp-marca-franja__detalle';
        sub.textContent = detalle;
        textos.appendChild(sub);
    }

    franja.replaceChildren(crearLogoMarca(marca), textos);
    franja.hidden = false;
    return marca;
}
