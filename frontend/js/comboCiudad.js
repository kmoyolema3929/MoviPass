// frontend/js/comboCiudad.js
// Cambio 12 (buscador final): Origen y Destino como lista con buscador
// (combobox), sin librerías. Lo usa busqueda.js en la portada y en «Buscar
// viajes» del cliente (mismo HTML, ver buscador:inicio).
//  - Al tocar el campo (botón) se abre un panel con un cuadro para escribir y
//    una lista simple de ciudades en orden alfabético, con «Cualquier ciudad»
//    primero y, a la derecha de cada una, su provincia en pequeño. Se puede
//    elegir solo tocando, sin escribir. El campo cerrado muestra solo la ciudad.
//  - Lo escrito filtra mientras se escribe, sin tildes ni mayúsculas, por la
//    ciudad o su provincia («sto» → «Santo Domingo»; filtrosBusqueda.coincideCiudad). Sin
//    coincidencias: «No hay viajes desde/hacia esa ciudad».
//  - Patrón combobox de ARIA: el cuadro es role="combobox" con
//    aria-activedescendant sobre la lista (role="listbox" y role="option";
//    cada opción se lee «Ambato, Tungurahua»). Teclado: flechas, Inicio/Fin, Enter elige,
//    Escape cierra sin cambiar, Tab elige la opción activa y sigue.
//  - El <select> oculto guarda el cantón elegido (lo llena busqueda.js); el
//    combobox lo lee al abrirse y avisa con «change» al elegir.
// Todo con createElement y textContent (sin innerHTML).

import { comparable, filtrarGruposCiudades } from './filtrosBusqueda.js';

const TODAS = 'Cualquier ciudad';

/**
 * @param {string} id  id del <select> (origen | destino); el resto de los
 *                     elementos usa ese prefijo (-boton, -panel, -buscar, -lista, -vacio).
 * @returns {{actualizar: Function, cerrar: Function, abierto: Function}|null}
 */
export function crearComboCiudad(id) {
    const $ = sufijo => document.getElementById(`${id}${sufijo}`);
    const select = $('');
    const boton = $('-boton');
    const panel = $('-panel');
    const buscador = $('-buscar');
    const lista = $('-lista');
    const vacio = $('-vacio');
    if (!select || !boton || !panel || !buscador || !lista) return null;

    let opciones = [];   // [{valor, texto, nodo}] visibles, en orden
    let activa = -1;     // índice en opciones

    /** Provincias y ciudades del <select> (optgroup / option). */
    function grupos() {
        return [...select.children]
            .filter(n => n.tagName === 'OPTGROUP')
            .map(g => ({ provincia: g.label, ciudades: [...g.children].map(o => ({ id: o.value, texto: o.textContent })) }));
    }

    const textoElegido = () => (select.value ? select.selectedOptions?.[0]?.textContent ?? TODAS : TODAS);

    /** El botón muestra la ciudad elegida. */
    function actualizar() {
        boton.textContent = textoElegido();
        boton.classList.toggle('mp-combo__boton--vacio', !select.value);
    }

    /**
     * Una opción: la ciudad y, a la derecha, su provincia en pequeño. El lector
     * de pantalla la lee «Ambato, Tungurahua» (aria-label).
     */
    function crearOpcion(valor, texto, n, provincia = '') {
        const nodo = document.createElement('div');
        nodo.id = `${id}-opcion-${n}`;
        nodo.className = 'mp-combo__opcion';
        nodo.setAttribute('role', 'option');
        nodo.setAttribute('aria-selected', 'false');
        nodo.dataset.valor = valor;
        const ciudad = document.createElement('span');
        ciudad.className = 'mp-combo__ciudad';
        ciudad.textContent = texto;
        nodo.appendChild(ciudad);
        if (provincia) {
            const lugar = document.createElement('span');
            lugar.className = 'mp-combo__provincia';
            lugar.setAttribute('aria-hidden', 'true');
            lugar.textContent = provincia;
            nodo.appendChild(lugar);
            nodo.setAttribute('aria-label', `${texto}, ${provincia}`);
        }
        if (valor === select.value) nodo.classList.add('mp-combo__opcion--elegida');
        // mousedown: el foco se queda en el cuadro hasta elegir.
        nodo.addEventListener('mousedown', evento => evento.preventDefault());
        nodo.addEventListener('click', () => elegir(valor));
        return nodo;
    }

    /** Dibuja la lista con lo escrito. */
    function pintar(consulta = '') {
        const filtrados = filtrarGruposCiudades(grupos(), consulta);
        const nodos = [];
        opciones = [];
        let n = 0;
        // «Cualquier ciudad» solo sin texto (o si lo escrito coincide con ella).
        if (!consulta.trim()) {
            const nodo = crearOpcion('', TODAS, n++);
            opciones.push({ valor: '', nodo });
            nodos.push(nodo);
        }
        // Una lista simple, en orden alfabético por ciudad (sin títulos de provincia).
        // Al escribir, primero las que empiezan por lo escrito («gua» → Guayaquil
        // antes que Baños de Agua Santa).
        const q = comparable(consulta);
        const empieza = c => (q && comparable(c.texto).startsWith(q) ? 0 : 1);
        const ciudades = filtrados
            .flatMap(g => g.ciudades.map(c => ({ ...c, provincia: g.provincia })))
            .sort((a, b) => empieza(a) - empieza(b)
                || a.texto.localeCompare(b.texto, 'es') || a.provincia.localeCompare(b.provincia, 'es'));
        for (const c of ciudades) {
            const nodo = crearOpcion(c.id, c.texto, n++, c.provincia);
            opciones.push({ valor: c.id, nodo });
            nodos.push(nodo);
        }
        lista.replaceChildren(...nodos);
        const sinCoincidencias = opciones.length === 0;
        if (vacio) vacio.hidden = !sinCoincidencias;
        lista.hidden = sinCoincidencias;
        // Activa: la elegida (sin texto) o la primera que coincide.
        const elegida = opciones.findIndex(o => o.valor === select.value);
        marcar(consulta.trim() ? 0 : Math.max(0, elegida));
    }

    function marcar(indice) {
        opciones[activa]?.nodo.setAttribute('aria-selected', 'false');
        opciones[activa]?.nodo.classList.remove('mp-combo__opcion--activa');
        activa = opciones.length ? Math.min(Math.max(indice, 0), opciones.length - 1) : -1;
        const o = opciones[activa];
        if (!o) {
            buscador.removeAttribute('aria-activedescendant');
            return;
        }
        o.nodo.setAttribute('aria-selected', 'true');
        o.nodo.classList.add('mp-combo__opcion--activa');
        buscador.setAttribute('aria-activedescendant', o.nodo.id);
        o.nodo.scrollIntoView?.({ block: 'nearest' });
    }

    const abierto = () => !panel.hidden;

    function abrir() {
        if (abierto()) return;
        panel.hidden = false;
        boton.setAttribute('aria-expanded', 'true');
        buscador.value = '';
        pintar('');
        buscador.focus();
        document.addEventListener('pointerdown', alTocarFuera, true);
    }

    function cerrar({ enfocar = false } = {}) {
        if (!abierto()) return;
        panel.hidden = true;
        boton.setAttribute('aria-expanded', 'false');
        buscador.removeAttribute('aria-activedescendant');
        document.removeEventListener('pointerdown', alTocarFuera, true);
        if (enfocar) boton.focus();
    }

    function alTocarFuera(evento) {
        if (!panel.contains(evento.target) && !boton.contains(evento.target)) cerrar();
    }

    function elegir(valor, { enfocar = true } = {}) {
        const cambio = select.value !== valor;
        select.value = valor;
        actualizar();
        cerrar({ enfocar });
        if (cambio) select.dispatchEvent(new Event('change', { bubbles: true }));
    }

    boton.addEventListener('click', () => (abierto() ? cerrar() : abrir()));
    boton.addEventListener('keydown', (evento) => {
        if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(evento.key)) {
            evento.preventDefault();
            abrir();
        }
    });

    buscador.addEventListener('input', () => pintar(buscador.value));
    buscador.addEventListener('keydown', (evento) => {
        switch (evento.key) {
        case 'ArrowDown': evento.preventDefault(); marcar(activa + 1); break;
        case 'ArrowUp': evento.preventDefault(); marcar(activa - 1); break;
        case 'Home': evento.preventDefault(); marcar(0); break;
        case 'End': evento.preventDefault(); marcar(opciones.length - 1); break;
        case 'Enter':
            evento.preventDefault();
            if (opciones[activa]) elegir(opciones[activa].valor);
            break;
        case 'Escape':
            evento.preventDefault();
            evento.stopPropagation(); // no cierra el panel «Filtros» del teléfono
            cerrar({ enfocar: true });
            break;
        case 'Tab':
            // Elige la opción activa y deja que el foco siga.
            if (opciones[activa] && buscador.value.trim()) elegir(opciones[activa].valor, { enfocar: false });
            else cerrar();
            break;
        default:
        }
    });

    // Cambios desde fuera (Limpiar, ⇄, la dirección): el botón muestra lo elegido.
    select.addEventListener('change', actualizar);
    actualizar();

    return { actualizar, cerrar, abierto };
}
