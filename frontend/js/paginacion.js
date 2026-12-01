// frontend/js/paginacion.js
// Paginación con números (cambio 12): «« Anterior 1 2 3 … 8 Siguiente »».
// La usan «Viajes disponibles» de la portada (proximosViajes.js, páginas que
// pide a la base) y los resultados del buscador (resultadosBusqueda.js, en la
// portada y en pages/cliente/buscar.html; ahí se pagina en la pantalla) y,
// desde el cambio 12, las tablas del panel del superadministrador
// (inicioAdmin.js: cooperativas y usuarios, también en la pantalla).
//  - La lógica (qué números mostrar, «Mostrando X–Y de Z», el desplazamiento
//    de cada página) no usa el DOM y se prueba con node --test
//    (tests/paginacion.test.cjs).
//  - pintarPaginacion() dibuja el componente pagination de Bootstrap con
//    createElement y textContent (sin innerHTML). En el teléfono solo se ven
//    «Anterior», «3 / 8» y «Siguiente» (movipass.css).

/** Viajes por página. */
export const VIAJES_POR_PAGINA = 10;

/** Filas por página en las tablas (cambio 12: panel del superadministrador). */
export const FILAS_POR_PAGINA = 10;

/** Cómo se llama lo que se pagina (singular y plural). Por defecto, viajes. */
export const UNIDADES_VIAJES = ['viaje', 'viajes'];

/** Cuántas páginas hay (al menos 1). */
export function totalPaginas(total, porPagina = VIAJES_POR_PAGINA) {
    const n = Math.max(0, Math.trunc(Number(total) || 0));
    return Math.max(1, Math.ceil(n / porPagina));
}

/** Página dentro del rango 1..total de páginas. */
export function paginaValida(pagina, paginas) {
    const n = Math.trunc(Number(pagina) || 1);
    return Math.min(Math.max(n, 1), Math.max(1, paginas));
}

/** Desplazamiento (offset) de una página (las páginas empiezan en 1). */
export function desplazamientoPagina(pagina, porPagina = VIAJES_POR_PAGINA) {
    return (Math.max(1, Math.trunc(Number(pagina) || 1)) - 1) * porPagina;
}

/** Los elementos de una página de una lista ya cargada (resultados del buscador). */
export function elementosPagina(lista, pagina, porPagina = VIAJES_POR_PAGINA) {
    const desde = desplazamientoPagina(pagina, porPagina);
    return (lista ?? []).slice(desde, desde + porPagina);
}

/**
 * Números a mostrar: la primera, la última, la actual y una a cada lado;
 * '…' donde se saltan páginas. Si el salto es de una sola página, se muestra
 * ese número en vez de «…» (1 2 3 4, no 1 … 3 4).
 * @returns {(number|'…')[]} p. ej. [1, '…', 4, 5, 6, '…', 12]
 */
export function paginasVisibles(actual, paginas) {
    const total = Math.max(1, Math.trunc(Number(paginas) || 1));
    const pagina = paginaValida(actual, total);
    const elegidas = new Set([1, total, pagina - 1, pagina, pagina + 1].filter(n => n >= 1 && n <= total));
    const ordenadas = [...elegidas].sort((a, b) => a - b);

    const resultado = [];
    for (const n of ordenadas) {
        const anterior = resultado.length ? resultado[resultado.length - 1] : null;
        if (anterior !== null) {
            if (n - anterior === 2) resultado.push(anterior + 1);
            else if (n - anterior > 2) resultado.push('…');
        }
        resultado.push(n);
    }
    return resultado;
}

/**
 * «Mostrando 11–20 de 87 viajes» (o «Mostrando 1 de 1 viaje»).
 * @param {[string, string]} [unidades] singular y plural («cooperativa», «cooperativas»).
 */
export function textoMostrando(pagina, total, porPagina = VIAJES_POR_PAGINA, unidades = UNIDADES_VIAJES) {
    const n = Math.max(0, Math.trunc(Number(total) || 0));
    if (n === 0) return '';
    const desde = Math.min(desplazamientoPagina(pagina, porPagina) + 1, n);
    const hasta = Math.min(desde + porPagina - 1, n);
    const viajes = n === 1 ? unidades[0] : unidades[1];
    return desde === hasta ? `Mostrando ${desde} de ${n} ${viajes}` : `Mostrando ${desde}–${hasta} de ${n} ${viajes}`;
}

/* ---------- Componente ---------- */

function crear(etiqueta, clases, texto) {
    const e = document.createElement(etiqueta);
    if (clases) e.className = clases;
    if (texto !== undefined) e.textContent = texto;
    return e;
}

/**
 * Dibuja «Mostrando…» y la paginación en el contenedor (se oculta si hay una
 * sola página).
 * @param {HTMLElement} contenedor
 * @param {{pagina: number, total: number, porPagina?: number, alCambiar: (pagina: number) => void,
 *          unidades?: [string, string]}} opciones unidades: cómo se llama lo que se pagina (por defecto, viajes).
 */
export function pintarPaginacion(contenedor, { pagina, total, porPagina = VIAJES_POR_PAGINA, alCambiar, unidades = UNIDADES_VIAJES }) {
    if (!contenedor) return;
    const paginas = totalPaginas(total, porPagina);
    if (paginas <= 1) {
        contenedor.replaceChildren();
        contenedor.hidden = true;
        return;
    }
    const actual = paginaValida(pagina, paginas);

    const texto = crear('p', 'mp-paginacion__texto', textoMostrando(actual, total, porPagina, unidades));
    const nav = crear('nav');
    nav.setAttribute('aria-label', `Paginación de ${unidades[1]}`);
    const lista = crear('ul', 'pagination pagination-sm justify-content-center flex-wrap mb-0');

    /** Un botón de la paginación (deshabilitado o actual cuando corresponde). */
    const boton = (etiqueta, destino, { deshabilitado = false, esActual = false, clase = '', nombre = '' } = {}) => {
        const item = crear('li', `page-item${deshabilitado ? ' disabled' : ''}${esActual ? ' active' : ''}${clase ? ` ${clase}` : ''}`);
        const b = crear('button', 'page-link', etiqueta);
        b.type = 'button';
        if (nombre) b.setAttribute('aria-label', nombre);
        if (deshabilitado) b.disabled = true;
        if (esActual) b.setAttribute('aria-current', 'page');
        else if (!deshabilitado) b.addEventListener('click', () => alCambiar?.(destino));
        item.appendChild(b);
        return item;
    };

    lista.appendChild(boton('Anterior', actual - 1, { deshabilitado: actual === 1, nombre: 'Página anterior' }));

    for (const n of paginasVisibles(actual, paginas)) {
        if (n === '…') {
            const salto = crear('li', 'page-item disabled mp-paginacion__numero');
            const puntos = crear('span', 'page-link', '…');
            puntos.setAttribute('aria-hidden', 'true');
            salto.appendChild(puntos);
            lista.appendChild(salto);
        } else {
            lista.appendChild(boton(String(n), n, { esActual: n === actual, clase: 'mp-paginacion__numero', nombre: `Página ${n}` }));
        }
    }

    // Teléfono: «3 / 8» en lugar de los números.
    const resumen = crear('li', 'page-item disabled mp-paginacion__resumen');
    const contenido = crear('span', 'page-link');
    const corto = crear('span', '', `${actual} / ${paginas}`);
    corto.setAttribute('aria-hidden', 'true');
    contenido.append(corto, crear('span', 'visually-hidden', `Página ${actual} de ${paginas}`));
    resumen.appendChild(contenido);
    lista.appendChild(resumen);

    lista.appendChild(boton('Siguiente', actual + 1, { deshabilitado: actual === paginas, nombre: 'Página siguiente' }));

    nav.appendChild(lista);
    contenedor.replaceChildren(texto, nav);
    contenedor.hidden = false;
}

/** Lleva la vista al título de la lista, con scroll suave (sin animación si el usuario la redujo). */
export function irAlTitulo(titulo) {
    if (!titulo) return;
    const reducir = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    titulo.scrollIntoView?.({ behavior: reducir ? 'auto' : 'smooth', block: 'start' });
    titulo.focus?.({ preventScroll: true });
}
