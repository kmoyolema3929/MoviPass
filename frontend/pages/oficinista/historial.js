// frontend/pages/oficinista/historial.js
// «Historial de ventas» del oficinista (cambio 12, corrección 4): todas las
// ventas de su cooperativa con historial_ventas():
//  - canal (Ventanilla, Aplicación, En ruta), estado y fechas (opcionales);
//    la fecha es la de la venta (aprobación, venta o cobro), en hora de
//    Ecuador: la base compara días de Ecuador (antes se enviaban
//    T00:00:00-05:00 desde aquí);
//  - quién la aprobó, vendió o cobró, y el cliente si compró en la aplicación;
//  - cada asiento con su tipo de pasajero y tarifa (tarifaPasajero.js);
//  - «Imprimir boletos» de una venta (un boleto por hoja, con su QR).

import { supabase } from '../../js/supabaseClient.js';
import { exigirRoles } from '../../js/guardas.js';
import { obtenerContextoGestion, textoError } from '../../js/contextoUsuario.js';
import { mostrarAlerta } from '../../js/alertas.js';
import { formatearFecha, formatearHora, dinero } from '../../js/validaciones.js';
import { textoBus } from '../../js/reglasOperacion.js';
import { detalleTarifa, nodoTarifa } from '../../js/tarifaPasajero.js';
import { crearBoletoImpreso, datosBoleto } from '../../js/boletoImpreso.js';
import { marcaDelMarco } from '../../js/diseno.js';
import { llegadasDeViajes } from '../../js/consultaBusqueda.js';
import { CANALES, textoCanal, textoResponsable, resumenPorCanal } from '../../js/panelOficinista.js';

const METODOS = { deposito: 'Depósito', transferencia: 'Transferencia', efectivo: 'Efectivo' };

const ESTADOS = {
    aprobada: ['Aprobada', 'text-bg-success'],
    rechazada: ['Rechazada', 'text-bg-danger'],
    vencida: ['Vencida', 'text-bg-secondary'],
    pendiente_validacion: ['Pendiente de validación', 'text-bg-warning'],
    pendiente_comprobante: ['Esperando comprobante', 'text-bg-light border']
};

// Boletos que se pueden imprimir: los que tienen código (emitido o abordado).
const CON_QR = ['emitido', 'abordado'];

const $ = (id) => document.getElementById(id);
const lista = $('listaVentas');

let cooperativa = null;
let tipos = [];

function elemento(etiqueta, clase, texto) {
    const el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto !== undefined) el.textContent = texto;
    return el;
}

function icono(nombre) {
    const i = elemento('i', `bi bi-${nombre}`);
    i.setAttribute('aria-hidden', 'true');
    return i;
}

function mensajeLista(texto, clase = 'text-muted') {
    lista.replaceChildren(elemento('p', clase, texto));
    $('resumenLista').textContent = '';
}

const hoyEcuador = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Guayaquil' });

/** Fecha y hora de la venta en hora de Ecuador: «30/11/2026 14:05». */
function fechaHora(iso) {
    const partes = new Intl.DateTimeFormat('es-EC', {
        timeZone: 'America/Guayaquil', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
    }).formatToParts(new Date(iso));
    const p = Object.fromEntries(partes.map((x) => [x.type, x.value]));
    return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

/** "Desde" no puede ser posterior a "Hasta" (mensaje junto al campo). */
function rangoValido() {
    const desde = $('filtroDesde').value;
    const hasta = $('filtroHasta').value;
    const problema = desde && hasta && desde > hasta ? '"Hasta" no puede ser anterior a "Desde".' : '';

    $('filtroHasta').classList.toggle('is-invalid', Boolean(problema));
    $('errorFiltroHasta').textContent = problema;
    return !problema;
}

async function buscar() {
    if (!rangoValido()) {
        $('filtroHasta').focus();
        return;
    }

    mensajeLista('Cargando...');

    const { data, error } = await supabase.rpc('historial_ventas', {
        p_cooperativa_id: cooperativa.id,
        p_canal: $('filtroCanal').value || null,
        p_estado: $('filtroEstado').value || null,
        p_desde: $('filtroDesde').value || null,
        p_hasta: $('filtroHasta').value || null
    });
    if (error) throw error;

    dibujar(data ?? {});
}

/* ---------- Resumen por canal ---------- */

function dibujarResumen(datos) {
    const caja = $('resumenCanales');
    const canales = resumenPorCanal(datos.por_canal);
    const total = elemento('div', 'mp-historial__canal mp-historial__canal--total');
    total.append(elemento('span', 'small text-muted', 'Total aprobado'), elemento('strong', 'fs-5', dinero(datos.total_aprobado ?? 0)));
    caja.replaceChildren(total, ...canales.map((c) => {
        const tarjeta = elemento('div', 'mp-historial__canal');
        const titulo = elemento('span', 'small text-muted');
        titulo.append(icono(`${CANALES[c.origen].icono} me-1`), c.texto);
        tarjeta.append(titulo, elemento('strong', '', c.total),
            elemento('span', 'small text-muted', `${c.ventas} ${c.ventas === 1 ? 'venta' : 'ventas'}`));
        return tarjeta;
    }));
}

/* ---------- Lista de ventas ---------- */

function dibujar(datos) {
    const ventas = Array.isArray(datos.ventas) ? datos.ventas : [];
    dibujarResumen(datos);

    if (ventas.length === 0) {
        mensajeLista('No hay ventas con esos filtros.');
        return;
    }

    lista.replaceChildren(...ventas.map(tarjetaVenta));

    const total = Number(datos.total_registros) || ventas.length;
    $('resumenLista').textContent = total > ventas.length
        ? `Se muestran las ${ventas.length} ventas más recientes de ${total}. Usa los filtros para ver otras.`
        : `Ventas: ${ventas.length}.`;
}

function tarjetaVenta(venta) {
    const v = venta.viaje ?? {};
    const boletos = (venta.boletos ?? []).filter((b) => b.estado !== 'anulado');
    const imprimibles = boletos.filter((b) => CON_QR.includes(b.estado) && b.codigo);
    const [textoEstado, claseEstado] = ESTADOS[venta.estado] ?? [venta.estado, 'text-bg-secondary'];
    const canal = CANALES[venta.origen] ?? CANALES.APP;

    const tarjeta = elemento('article', 'card shadow-sm mp-venta');
    const cuerpo = elemento('div', 'card-body');

    // Fila 1: canal, estado, fecha y total.
    const cabecera = elemento('div', 'd-flex justify-content-between align-items-start gap-2');
    const etiquetas = elemento('div', 'd-flex flex-wrap align-items-center gap-2 min-w-0');
    const badgeCanal = elemento('span', `badge ${canal.clase}`);
    badgeCanal.append(icono(`${canal.icono} me-1`), textoCanal(venta.origen));
    etiquetas.append(badgeCanal, elemento('span', `badge ${claseEstado}`, textoEstado),
        elemento('span', 'small text-muted', fechaHora(venta.momento ?? venta.creado_en)));
    cabecera.append(etiquetas, elemento('strong', 'fs-5 text-nowrap', dinero(venta.total)));

    // Fila 2: viaje.
    const viaje = elemento('div', 'fw-semibold mt-2 text-break',
        v.origen ? `${v.origen} → ${v.destino} · ${formatearFecha(v.fecha)} ${formatearHora(v.hora)} · Bus ${textoBus(v.bus)}` : 'Viaje no disponible');

    // Fila 3: quién, cliente y método.
    const detalle = [
        textoResponsable(venta.responsable),
        venta.cliente ? `Cliente: ${venta.cliente}` : '',
        METODOS[venta.metodo_pago] ?? venta.metodo_pago
    ].filter(Boolean).join(' · ');
    cuerpo.append(cabecera, viaje, elemento('div', 'small text-muted', detalle));

    if (venta.motivo_rechazo) {
        cuerpo.appendChild(elemento('p', 'text-danger small mb-0 mt-1', `Motivo del rechazo: ${venta.motivo_rechazo}`));
    }

    // Boletos (se despliegan) e imprimir.
    const acciones = elemento('div', 'd-flex flex-wrap gap-2 mt-2');
    const btnVer = elemento('button', 'btn btn-sm btn-outline-primary',
        `Ver ${boletos.length === 1 ? 'boleto' : 'boletos'} (${boletos.length})`);
    btnVer.type = 'button';
    btnVer.setAttribute('aria-expanded', 'false');
    acciones.appendChild(btnVer);

    if (imprimibles.length > 0) {
        const btnImprimir = elemento('button', 'btn btn-sm btn-outline-secondary');
        btnImprimir.type = 'button';
        btnImprimir.append(icono('printer me-1'), imprimibles.length === 1 ? 'Imprimir boleto' : 'Imprimir boletos');
        btnImprimir.addEventListener('click', () => imprimir(venta, imprimibles));
        acciones.appendChild(btnImprimir);
    }

    const panel = elemento('div', 'mt-2');
    panel.hidden = true;
    panel.id = `boletos-${venta.id}`;
    btnVer.setAttribute('aria-controls', panel.id);
    if (boletos.length === 0) {
        panel.appendChild(elemento('p', 'text-muted small mb-0', 'Sin boletos vigentes.'));
    } else {
        const ul = elemento('ul', 'list-unstyled mb-0 mp-pasajeros');
        boletos.forEach((b) => {
            const li = elemento('li', 'mp-pasajeros__fila');
            const quien = elemento('div', 'mp-pasajeros__quien');
            quien.append(
                elemento('span', 'badge text-bg-light border me-2', `Asiento ${b.numero_asiento}`),
                elemento('span', 'fw-semibold me-2', `${b.pasajero_nombres} ${b.pasajero_apellidos}`),
                elemento('span', 'small text-muted text-nowrap me-2', `C.I. ${b.pasajero_cedula}`),
                elemento('span', 'small font-monospace text-nowrap', b.codigo ?? 'Sin emitir')
            );
            li.append(quien, nodoTarifa(detalleTarifa(b, { tipos, precioNormal: v.precio }), 'mp-tarifa small'));
            ul.appendChild(li);
        });
        panel.appendChild(ul);
    }

    btnVer.addEventListener('click', () => {
        panel.hidden = !panel.hidden;
        btnVer.setAttribute('aria-expanded', String(!panel.hidden));
    });

    cuerpo.append(acciones, panel);
    tarjeta.appendChild(cuerpo);
    return tarjeta;
}

/* ---------- Imprimir los boletos de una venta ---------- */

async function imprimir(venta, boletos) {
    const v = venta.viaje ?? {};
    // Cambio 12: llegada aproximada (historial_ventas trae el id del viaje).
    const llegada = v.id ? (await llegadasDeViajes([v.id])).get(v.id) ?? null : null;
    const datosViaje = {
        origen: v.origen,
        destino: v.destino,
        fecha: v.fecha,
        hora: v.hora,
        bus: textoBus(v.bus),
        precio: v.precio,
        cooperativa: cooperativa?.nombre ?? '',
        llegada,
        marca: marcaDelMarco()
    };
    const zona = $('zonaImpresion');
    zona.replaceChildren(...boletos
        .slice()
        .sort((a, b) => a.numero_asiento - b.numero_asiento)
        .map((b) => crearBoletoImpreso(datosBoleto(b, datosViaje, { tipos, origen: venta.origen }))));
    zona.classList.remove('d-none');
    // El QR se dibuja al poner la tarjeta en la página; se espera un momento.
    setTimeout(() => window.print(), 300);
}

window.addEventListener('afterprint', () => {
    const zona = $('zonaImpresion');
    zona.classList.add('d-none');
    zona.replaceChildren();
});

/* ---------- Inicio ---------- */

async function ejecutarBusqueda() {
    try {
        await buscar();
    } catch (error) {
        console.error('Error al cargar el historial:', error);
        mensajeLista('No se pudo cargar el historial.', 'text-danger');
        mostrarAlerta(textoError(error), 'danger');
    }
}

$('formFiltros').addEventListener('submit', (evento) => {
    evento.preventDefault();
    void ejecutarBusqueda();
});

$('btnHoy').addEventListener('click', () => {
    $('filtroDesde').value = hoyEcuador();
    $('filtroHasta').value = hoyEcuador();
    void ejecutarBusqueda();
});

async function iniciar() {
    const rol = await exigirRoles(['oficinista']);
    if (!rol) return;

    try {
        const { cooperativas } = await obtenerContextoGestion();
        cooperativa = cooperativas[0] ?? null;

        if (!cooperativa) {
            mensajeLista('Tu cuenta aún no está asignada a una cooperativa. Contacta al superadministrador de MoviPass.', 'text-danger');
            return;
        }

        const { data: tarifas } = await supabase.from('tipos_pasajero').select('codigo, nombre, descuento');
        tipos = tarifas ?? [];

        // ?canal=APP (por ejemplo, desde «Ventas en la aplicación» del panel) y ?hoy=1.
        const parametros = new URLSearchParams(window.location.search);
        if (CANALES[parametros.get('canal')]) $('filtroCanal').value = parametros.get('canal');
        if (parametros.get('hoy') === '1') {
            $('filtroDesde').value = hoyEcuador();
            $('filtroHasta').value = hoyEcuador();
        }

        await ejecutarBusqueda();
    } catch (error) {
        console.error('Error al iniciar el historial:', error);
        mensajeLista('No se pudo cargar el historial.', 'text-danger');
        mostrarAlerta(textoError(error), 'danger');
    }
}

iniciar();
