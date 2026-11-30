// frontend/js/mapaSoloLectura.js
// Mapa de asientos de solo lectura (cambio 1, «Mostrar más» del buscador).
// Usa lo mismo que la selección de asientos: los asientos del bus y la
// distribución de su plantilla (baño, pasillo, puerta...), que devuelve
// detalle_viaje_publico(). Se dibuja con las celdas de la vista previa de
// plantillas (.vista-bus / .vista-celda) y marca los ocupados.

import { columnasDelMapa, crearCeldaEspecial, especialesPorPiso } from './celdasEspeciales.js';

function el(etiqueta, clase = '', texto) {
    const e = document.createElement(etiqueta);
    if (clase) e.className = clase;
    if (texto !== undefined) e.textContent = texto;
    return e;
}

/**
 * @param {HTMLElement} contenedor
 * @param {{asientos: object[], distribucion: any, ocupados: number[]}} datos
 */
export function dibujarMapaSoloLectura(contenedor, { asientos = [], distribucion = null, ocupados = [] }) {
    contenedor.replaceChildren();

    if (!asientos.length) {
        contenedor.appendChild(el('p', 'small text-muted mb-0', 'Este bus todavía no tiene asientos configurados.'));
        return;
    }

    const especiales = especialesPorPiso(distribucion);
    const ocupadosSet = new Set(ocupados.map(Number));
    const pisos = [...new Set(asientos.map(a => Number(a.piso ?? 1)))].sort((a, b) => a - b);

    for (const piso of pisos) {
        const delPiso = asientos.filter(a => Number(a.piso ?? 1) === piso);
        const especialesPiso = especiales.get(piso) ?? [];

        const caja = el('div', 'vista-piso');
        if (pisos.length > 1) caja.appendChild(el('p', 'small text-muted text-center mb-1', `Piso ${piso}`));

        const bus = el('div', 'vista-bus');
        const maxColumna = Math.max(...delPiso.map(a => Number(a.columna)), ...especialesPiso.map(c => c.columna));
        const filas = [...new Set([...delPiso.map(a => Number(a.fila)), ...especialesPiso.map(c => c.fila)])]
            .sort((a, b) => a - b);
        const porPosicion = new Map(delPiso.map(a => [`${a.fila}-${a.columna}`, a]));
        const especialPorPosicion = new Map(especialesPiso.map(c => [`${c.fila}-${c.columna}`, c]));

        const grid = el('div', 'vista-cuadricula');
        grid.style.gridTemplateColumns = columnasDelMapa(maxColumna, filas, especialesPiso, '1.9rem', '1rem');

        for (const fila of filas) {
            for (let columna = 1; columna <= maxColumna; columna++) {
                const asiento = porPosicion.get(`${fila}-${columna}`);
                const especial = especialPorPosicion.get(`${fila}-${columna}`);

                if (asiento) {
                    const ocupado = ocupadosSet.has(Number(asiento.numero));
                    const celda = el('span', `vista-celda${ocupado ? ' ocupada' : ''}`, String(asiento.numero));
                    celda.dataset.tipo = asiento.tipo === 'bloqueado' ? 'bloqueado' : asiento.tipo || 'normal';
                    celda.title = asiento.tipo === 'bloqueado' ? `Asiento ${asiento.numero}: no se vende`
                        : `Asiento ${asiento.numero}: ${ocupado ? 'ocupado' : 'libre'}`;
                    grid.appendChild(celda);
                } else if (especial) {
                    grid.appendChild(crearCeldaEspecial(especial, 'vista-celda'));
                } else {
                    grid.appendChild(el('span'));
                }
            }
        }

        bus.appendChild(grid);
        caja.appendChild(bus);
        contenedor.appendChild(caja);
    }

    const libres = asientos.filter(a => a.tipo !== 'bloqueado' && !ocupadosSet.has(Number(a.numero))).length;
    const leyenda = el('p', 'small text-muted mt-2 mb-0 text-center');
    leyenda.textContent = `${libres} libres · los asientos tachados ya están ocupados. Elige los tuyos en el siguiente paso.`;
    contenedor.appendChild(leyenda);
}
