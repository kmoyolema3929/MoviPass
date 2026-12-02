// frontend/js/reglasReporte.js
// Reporte del gerente (cambio 1, parte D): ingresos, boletos vendidos,
// recaudación por bus y por socio, y pasajeros en ruta, con filtro de fechas.
// Sin DOM ni Supabase: tests/reglasReporte.test.cjs. Los datos llegan de
// reporte_cooperativa(), que revisa lo mismo (máximo 92 días).

export const MAX_DIAS_REPORTE = 92;

const ES_FECHA = /^\d{4}-\d{2}-\d{2}$/;

function sumarDias(fechaISO, dias) {
    const [a, m, d] = fechaISO.split('-').map(Number);
    return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

function diasEntre(desde, hasta) {
    return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86400000);
}

/** Rango por defecto: los últimos 30 días hasta hoy. */
export function rangoPorDefecto(hoy) {
    return { desde: sumarDias(hoy, -29), hasta: hoy };
}

/** Errores del filtro de fechas, junto a cada campo ({} si está bien). */
export function revisarRango({ desde, hasta }) {
    const errores = {};
    if (!ES_FECHA.test(desde ?? '')) errores.desde = 'Elige la fecha desde.';
    if (!ES_FECHA.test(hasta ?? '')) errores.hasta = 'Elige la fecha hasta.';
    if (errores.desde || errores.hasta) return errores;

    if (desde > hasta) errores.hasta = 'La fecha hasta no puede ser anterior a la fecha desde.';
    else if (diasEntre(desde, hasta) > MAX_DIAS_REPORTE) errores.hasta = `Elige un rango de hasta ${MAX_DIAS_REPORTE} días.`;
    return errores;
}

/** $1234.5 -> "$1,234.50" */
export function dinero(valor) {
    return '$' + Number(valor ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export const NOMBRE_ORIGEN = { APP: 'Aplicación', OFICINA: 'Oficina', EN_RUTA: 'En ruta' };

/** Porcentaje de un valor sobre el total (0 si no hay total). */
export function porcentaje(valor, total) {
    const t = Number(total) || 0;
    return t === 0 ? 0 : Math.round((Number(valor) / t) * 1000) / 10;
}

/** Filas del CSV del reporte (por bus). La primera fila son los títulos. */
export function filasCsvPorBus(reporte) {
    const filas = [['Bus', 'Placa', 'Socio', 'Viajes', 'Boletos', 'Abordados', 'En ruta', 'Ingresos']];
    for (const b of reporte?.por_bus ?? []) {
        filas.push([b.numero_interno, b.placa, b.socio, b.viajes, b.boletos, b.abordados, b.en_ruta, Number(b.ingresos).toFixed(2)]);
    }
    return filas;
}

/** Texto CSV (separado por punto y coma, como abre Excel en español). */
export function aCsv(filas) {
    const celda = v => {
        const texto = String(v ?? '');
        // Evita fórmulas al abrirlo en una hoja de cálculo.
        const seguro = /^[=+\-@]/.test(texto) ? `'${texto}` : texto;
        return /[;"\n]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
    };
    return filas.map(f => f.map(celda).join(';')).join('\r\n');
}
