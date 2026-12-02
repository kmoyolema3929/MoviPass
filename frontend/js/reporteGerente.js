// frontend/js/reporteGerente.js
// Reporte del gerente por fechas de viaje (cambio 1, parte D), dentro de
// reportes.html: ingresos, boletos vendidos, recaudación por bus y por socio,
// pasajeros embarcados y vendidos en ruta, por canal y por día. Los datos
// llegan de reporte_cooperativa() (solo su cooperativa; máximo 92 días).

import { supabase } from './supabaseClient.js';
import { exigirRoles } from './guardas.js';
import { obtenerMiCooperativa } from './cuentasPersonal.js';
import { mensajeErrorBase } from './erroresBase.js';
import { mostrarErrores } from './formularios.js';
import { fechaHoyEcuador } from './combos.js';
import { formatearFecha } from './validaciones.js';
import { NOMBRE_ORIGEN, aCsv, dinero, filasCsvPorBus, porcentaje, rangoPorDefecto, revisarRango } from './reglasReporte.js';

const $ = id => document.getElementById(id);
const form = $('formReporte');
const estado = $('estadoReporte');

let cooperativaId = null;
let ultimo = null;
let consultando = false;

function el(etiqueta, clase = '', texto) {
    const e = document.createElement(etiqueta);
    if (clase) e.className = clase;
    if (texto !== undefined) e.textContent = texto;
    return e;
}

/** Tabla con encabezados; en el teléfono cada fila se ve como tarjeta. */
function tabla(encabezados, filas, vacio) {
    if (!filas.length) return el('p', 'small text-muted mb-0', vacio);

    const caja = el('div', 'mp-tabla mp-tabla--apilada');
    const t = el('table', 'table table-sm align-middle mb-0');
    const thead = el('thead');
    const tr = el('tr');
    encabezados.forEach(([texto, clase = '']) => tr.appendChild(el('th', clase, texto)));
    thead.appendChild(tr);
    const tbody = el('tbody');
    filas.forEach(fila => {
        const fil = el('tr');
        fila.forEach((valor, i) => {
            const td = el('td', encabezados[i][1] ?? '', String(valor ?? '—'));
            td.dataset.etiqueta = encabezados[i][0];
            fil.appendChild(td);
        });
        tbody.appendChild(fil);
    });
    t.append(thead, tbody);
    caja.appendChild(t);
    return caja;
}

function cifra(valor, etiqueta) {
    const col = el('div', 'col-6 col-md-4 col-xl-2');
    const caja = el('div', 'mp-cifra h-100');
    caja.append(el('div', 'mp-cifra__valor', valor), el('div', 'mp-cifra__etiqueta', etiqueta));
    col.appendChild(caja);
    return col;
}

function pintar(r) {
    const t = r.totales ?? {};
    $('cifrasReporte').replaceChildren(
        cifra(dinero(t.ingresos), 'Ingresos'),
        cifra(String(t.boletos ?? 0), 'Boletos vendidos'),
        cifra(String(t.viajes ?? 0), 'Viajes con ventas'),
        cifra(String(t.abordados ?? 0), 'Pasajeros embarcados'),
        cifra(String(t.en_ruta_pasajeros ?? 0), 'Vendidos en ruta'),
        cifra(dinero(t.en_ruta_ingresos), 'Cobrado en ruta')
    );

    const derecha = 'text-end';
    $('tablaPorBus').replaceChildren(tabla(
        [['Bus'], ['Socio'], ['Viajes', derecha], ['Boletos', derecha], ['En ruta', derecha], ['Ingresos', derecha]],
        (r.por_bus ?? []).map(b => [`${b.numero_interno} (${b.placa})`, b.socio, b.viajes, b.boletos, b.en_ruta, dinero(b.ingresos)]),
        'No hubo ventas en esas fechas.'));

    $('tablaPorSocio').replaceChildren(tabla(
        [['Socio'], ['Buses', derecha], ['Boletos', derecha], ['Ingresos', derecha]],
        (r.por_socio ?? []).map(s => [s.socio, s.buses, s.boletos, dinero(s.ingresos)]),
        'Sin datos.'));

    $('tablaPorOrigen').replaceChildren(tabla(
        [['Canal'], ['Boletos', derecha], ['Ingresos', derecha], ['%', derecha]],
        (r.por_origen ?? []).map(o => [NOMBRE_ORIGEN[o.origen] ?? o.origen, o.boletos, dinero(o.ingresos), `${porcentaje(o.ingresos, t.ingresos)} %`]),
        'Sin datos.'));

    $('tablaPorDia').replaceChildren(tabla(
        [['Fecha'], ['Boletos', derecha], ['Ingresos', derecha]],
        (r.por_dia ?? []).map(d => [formatearFecha(d.fecha), d.boletos, dinero(d.ingresos)]),
        'Sin datos.'));
}

async function consultar() {
    if (consultando || !cooperativaId) return;

    const rango = { desde: $('reporteDesde').value, hasta: $('reporteHasta').value };
    if (!mostrarErrores(form, revisarRango(rango))) return;

    consultando = true;
    $('btnReporte').disabled = true;
    estado.textContent = 'Calculando el reporte…';

    try {
        const { data, error } = await supabase.rpc('reporte_cooperativa', {
            p_cooperativa_id: cooperativaId, p_desde: rango.desde, p_hasta: rango.hasta
        });
        if (error) throw error;

        ultimo = data;
        pintar(data);
        estado.textContent = `Del ${formatearFecha(rango.desde)} al ${formatearFecha(rango.hasta)}.`;
        $('btnCsv').disabled = !(data?.por_bus ?? []).length;
    } catch (error) {
        console.error('No se pudo calcular el reporte:', error);
        estado.textContent = mensajeErrorBase(error, 'calcular el reporte');
        $('btnCsv').disabled = true;
    } finally {
        consultando = false;
        $('btnReporte').disabled = false;
    }
}

form.addEventListener('submit', evento => {
    evento.preventDefault();
    void consultar();
});

$('btnCsv').addEventListener('click', () => {
    if (!ultimo) return;
    // BOM para que Excel lea bien las tildes.
    const blob = new Blob(['﻿' + aCsv(filasCsvPorBus(ultimo))], { type: 'text/csv;charset=utf-8' });
    const enlace = el('a');
    enlace.href = URL.createObjectURL(blob);
    enlace.download = `recaudacion-por-bus_${ultimo.desde}_${ultimo.hasta}.csv`;
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    URL.revokeObjectURL(enlace.href);
});

const { desde, hasta } = rangoPorDefecto(fechaHoyEcuador());
$('reporteDesde').value = desde;
$('reporteHasta').value = hasta;

const rol = await exigirRoles(['cooperativa']);
if (rol) {
    try {
        cooperativaId = await obtenerMiCooperativa();
        if (cooperativaId) await consultar();
        else estado.textContent = 'Tu cuenta no está asignada a una cooperativa.';
    } catch (error) {
        estado.textContent = mensajeErrorBase(error, 'cargar el reporte');
    }
}
