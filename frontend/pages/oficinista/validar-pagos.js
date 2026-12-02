import { supabase } from '../../js/supabaseClient.js';
import { exigirRoles } from '../../js/guardas.js';
import { obtenerContextoGestion, textoError } from '../../js/contextoUsuario.js';
import { mostrarAlerta } from '../../js/alertas.js';
import { formatearFecha, formatearHora, dinero } from '../../js/validaciones.js'; // <-- Ruta corregida
import { limpiarTexto } from '../../js/reglasCuenta.js';
import { revisarMotivoRechazo } from '../../js/reglasCompra.js';
import { esComprobanteNuevo, textoBus, textoPendientes } from '../../js/reglasOperacion.js';
import { crearBoletoImpreso, datosBoleto } from '../../js/boletoImpreso.js';
import { obtenerSesion } from '../../js/auth.js';
import { marcaDelMarco } from '../../js/diseno.js';
import { llegadasDeViajes } from '../../js/consultaBusqueda.js';
import { detalleTarifa, nodoTarifa } from '../../js/tarifaPasajero.js';

// Cambio 12 (corrección 2): viajes.precio es la tarifa normal; con
// tipos_pasajero se muestra el tipo y el descuento de cada asiento.
const COLUMNAS = `
    id, viaje_id, comprador_id, metodo_pago, estado, total, comprobante_ruta, comprobante_subido_en, creado_en, vence_en,
    viajes ( fecha, precio, frecuencias ( origen, destino, hora ), buses ( placa, numero_interno ) ),
    boletos ( numero_asiento, pasajero_nombres, pasajero_apellidos, pasajero_cedula, tipo_pasajero, precio, estado, codigo )
`;
const TITULO = document.title;

const $ = (id) => document.getElementById(id);
const modalComprobante = bootstrap.Modal.getOrCreateInstance($('modalComprobante'));
const modalRechazo = bootstrap.Modal.getOrCreateInstance($('modalRechazo'));

let idsCooperativas = [];
let cooperativas = [];
let tipos = [];
let compraARechazar = null;
let compraEnVista = null; // la compra del comprobante abierto en la ventana
let idsEnBandeja = new Set(); // compras pendientes de validación que ya se ven
let recargaPendiente = null;
let miId = null; // nadie valida su propia compra (cambio 12: el oficinista ya no compra; queda por seguridad)

const METODOS = { deposito: 'Depósito', transferencia: 'Transferencia', efectivo: 'Efectivo' };

function elemento(etiqueta, clase, texto) {
    const el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto !== undefined) el.textContent = texto;
    return el;
}

function descripcionViaje(compra) {
    const v = compra.viajes;
    if (!v) return 'Viaje no disponible';
    return `${v.frecuencias.origen} → ${v.frecuencias.destino} · ${formatearFecha(v.fecha)} ${formatearHora(v.frecuencias.hora)}`;
}

function boletosActivos(compra) {
    return (compra.boletos ?? [])
        .filter((b) => b.estado !== 'anulado')
        .sort((a, b) => a.numero_asiento - b.numero_asiento);
}

/** Tipo de pasajero y tarifa del asiento: «Tercera edad · $9.50 → $4.75 (50 %)». */
function tarifaDe(boleto, compra) {
    return detalleTarifa(boleto, { tipos, precioNormal: compra.viajes?.precio });
}

/**
 * Pasajeros de la compra (en la tarjeta y en la ventana del comprobante):
 * asiento, nombre, cédula y, debajo, el tipo de pasajero con su tarifa.
 */
function listaPasajeros(compra) {
    const lista = elemento('ul', 'list-unstyled mb-0 mp-pasajeros');
    boletosActivos(compra).forEach((b) => {
        const li = elemento('li', 'mp-pasajeros__fila');
        const quien = elemento('div', 'mp-pasajeros__quien');
        quien.append(
            elemento('span', 'badge text-bg-light border me-2', `Asiento ${b.numero_asiento}`),
            elemento('span', 'fw-semibold me-2', `${b.pasajero_nombres} ${b.pasajero_apellidos}`),
            elemento('span', 'small text-muted text-nowrap', `C.I. ${b.pasajero_cedula}`)
        );
        li.append(quien, nodoTarifa(tarifaDe(b, compra), 'mp-tarifa small'));
        lista.appendChild(li);
    });
    return lista;
}

function haceCuanto(fechaISO) {
    const minutos = Math.max(0, Math.round((Date.now() - new Date(fechaISO).getTime()) / 60000));
    if (minutos < 1) return 'hace un momento';
    if (minutos < 60) return `hace ${minutos} min`;
    const horas = Math.floor(minutos / 60);
    if (horas < 24) return `hace ${horas} h`;
    return `hace ${Math.floor(horas / 24)} d`;
}

function enCuanto(fechaISO) {
    const minutos = Math.round((new Date(fechaISO).getTime() - Date.now()) / 60000);
    if (minutos <= 0) return 'vencida';
    if (minutos < 60) return `en ${minutos} min`;
    return `en ${Math.floor(minutos / 60)} h ${minutos % 60} min`;
}

async function cargar() {
    const [pendientes, espera] = await Promise.all([
        supabase.from('compras').select(COLUMNAS)
            .eq('estado', 'pendiente_validacion')
            .in('cooperativa_id', idsCooperativas)
            .order('comprobante_subido_en', { ascending: true }),
        supabase.from('compras').select(COLUMNAS)
            .eq('estado', 'pendiente_comprobante')
            .in('cooperativa_id', idsCooperativas)
            .order('vence_en', { ascending: true })
    ]);

    if (pendientes.error) throw pendientes.error;
    if (espera.error) throw espera.error;

    dibujarPendientes(pendientes.data ?? []);
    dibujarEspera(espera.data ?? []);
}

function dibujarPendientes(compras) {
    const lista = $('listaPendientes');
    lista.replaceChildren();
    idsEnBandeja = new Set(compras.map((c) => c.id));
    $('contadorPendientes').textContent = compras.length;
    $('textoPendientes').textContent = textoPendientes(compras.length);
    document.title = compras.length ? `(${compras.length}) ${TITULO}` : TITULO;

    if (compras.length === 0) {
        lista.appendChild(elemento('p', 'text-muted', 'No hay pagos pendientes de validación.'));
        return;
    }

    compras.forEach((compra) => {
        const tarjeta = elemento('div', 'card shadow-sm mb-3');
        // Cambio 12: la campana lleva a esta compra (#compra-<id>).
        tarjeta.id = `compra-${compra.id}`;
        tarjeta.tabIndex = -1;
        const cuerpo = elemento('div', 'card-body');

        const cabecera = elemento('div', 'd-flex flex-wrap justify-content-between gap-2 mb-2');
        const izquierda = elemento('div');
        izquierda.append(
            elemento('div', 'h6 mb-1', descripcionViaje(compra)),
            elemento('div', 'small text-muted',
                `Bus ${textoBus(compra.viajes?.buses)} · Comprobante subido ${haceCuanto(compra.comprobante_subido_en)}`)
        );
        const derecha = elemento('div', 'text-end');
        derecha.append(
            elemento('span', 'badge bg-info text-dark me-2', METODOS[compra.metodo_pago] ?? compra.metodo_pago),
            elemento('span', 'fw-bold fs-5', dinero(compra.total))
        );
        cabecera.append(izquierda, derecha);

        const tabla = listaPasajeros(compra);
        tabla.classList.replace('mb-0', 'mb-3');

        const acciones = elemento('div', 'd-flex flex-wrap gap-2');

        const btnVer = elemento('button', 'btn btn-outline-primary', 'Ver comprobante');
        btnVer.type = 'button';
        btnVer.addEventListener('click', () => verComprobante(compra, btnVer));

        const btnAprobar = elemento('button', 'btn btn-success', 'Aprobar y emitir boletos');
        btnAprobar.type = 'button';
        btnAprobar.addEventListener('click', () => aprobar(compra, btnAprobar));

        const btnRechazar = elemento('button', 'btn btn-outline-danger', 'Rechazar');
        btnRechazar.type = 'button';
        btnRechazar.addEventListener('click', () => abrirRechazo(compra));

        // Cambio 1: nadie aprueba ni rechaza su propia compra (la base también lo
        // impide con compras_no_validar_propia). Cambio 12: solo los clientes
        // compran, así que ya no puede darse; se deja por seguridad, sin textos.
        if (compra.comprador_id && compra.comprador_id === miId) {
            acciones.append(btnVer);
        } else {
            acciones.append(btnVer, btnAprobar, btnRechazar);
        }
        cuerpo.append(cabecera, tabla, acciones);
        tarjeta.appendChild(cuerpo);
        lista.appendChild(tarjeta);
    });
}

function dibujarEspera(compras) {
    const tbody = $('tablaEspera');
    tbody.replaceChildren();
    $('contadorEspera').textContent = compras.length;

    if (compras.length === 0) {
        const tr = elemento('tr');
        const td = elemento('td', 'text-center text-muted py-3', 'No hay compras esperando comprobante.');
        td.colSpan = 5;
        tr.appendChild(td);
        tbody.appendChild(tr);
        return;
    }

    compras.forEach((compra) => {
        const tr = elemento('tr');
        tr.append(
            elemento('td', '', descripcionViaje(compra)),
            elemento('td', '', boletosActivos(compra).map((b) => b.numero_asiento).join(', ')),
            elemento('td', '', METODOS[compra.metodo_pago] ?? compra.metodo_pago),
            elemento('td', '', dinero(compra.total)),
            elemento('td', '', compra.vence_en ? enCuanto(compra.vence_en) : '-')
        );
        tbody.appendChild(tr);
    });
}

async function verComprobante(compra, boton) {
    boton.disabled = true;

    try {
        const { data, error } = await supabase.storage
            .from('comprobantes')
            .createSignedUrl(compra.comprobante_ruta, 300);

        if (error) throw error;

        const contenido = $('contenidoComprobante');
        contenido.replaceChildren();
        contenido.classList.remove('mp-comprobante--ampliado');
        $('montoComprobante').textContent = dinero(compra.total);
        $('viajeComprobante').textContent = descripcionViaje(compra);
        const pasajeros = boletosActivos(compra);
        $('detalleComprobante').textContent = [
            METODOS[compra.metodo_pago] ?? compra.metodo_pago,
            `${pasajeros.length === 1 ? 'Asiento' : 'Asientos'} ${pasajeros.map((b) => b.numero_asiento).join(', ')}`,
            compra.comprobante_subido_en ? `subido ${haceCuanto(compra.comprobante_subido_en)}` : ''
        ].filter(Boolean).join(' · ');
        // Cambio 12: cada asiento con su tipo de pasajero y tarifa.
        $('pasajerosComprobante').replaceChildren(listaPasajeros(compra));

        // Aprobar o rechazar desde la misma ventana (nadie valida su propia compra).
        compraEnVista = compra;
        const propia = Boolean(compra.comprador_id && compra.comprador_id === miId);
        $('btnAprobarModal').hidden = propia;
        $('btnRechazarModal').hidden = propia;
        $('btnAmpliar').hidden = true;

        if (compra.comprobante_ruta.toLowerCase().endsWith('.pdf')) {
            const marco = document.createElement('iframe');
            marco.src = data.signedUrl;
            marco.title = 'Comprobante de pago';
            marco.style.width = '100%';
            marco.style.height = '70vh';
            marco.style.border = '0';
            contenido.appendChild(marco);
        } else {
            const imagen = document.createElement('img');
            imagen.src = data.signedUrl;
            imagen.alt = 'Comprobante de pago';
            imagen.className = 'mp-comprobante__imagen';
            // Clic en la imagen o «Ampliar»: tamaño real (se recorre con scroll).
            imagen.addEventListener('click', alternarAmpliado);
            contenido.appendChild(imagen);
            ponerAmpliado(false);
            $('btnAmpliar').hidden = false;
        }

        $('enlaceComprobante').href = data.signedUrl;
        modalComprobante.show();
    } catch (error) {
        console.error('No se pudo abrir el comprobante:', error);
        mostrarAlerta(`No se pudo abrir el comprobante. ${textoError(error)}`, 'danger');
    } finally {
        boton.disabled = false;
    }
}

$('modalComprobante').addEventListener('hidden.bs.modal', () => {
    $('contenidoComprobante').replaceChildren(); // se borra el enlace temporal
    compraEnVista = null;
});

/* Imagen ampliable (cambio 12, revisión final) */
function ponerAmpliado(ampliado) {
    $('contenidoComprobante').classList.toggle('mp-comprobante--ampliado', ampliado);
    const boton = $('btnAmpliar');
    boton.setAttribute('aria-pressed', String(ampliado));
    boton.querySelector('i').className = `bi bi-zoom-${ampliado ? 'out' : 'in'} me-1`;
    boton.querySelector('span').textContent = ampliado ? 'Ajustar a la pantalla' : 'Ampliar';
}

function alternarAmpliado() {
    ponerAmpliado(!$('contenidoComprobante').classList.contains('mp-comprobante--ampliado'));
}

$('btnAmpliar').addEventListener('click', alternarAmpliado);

$('btnAprobarModal').addEventListener('click', async () => {
    const compra = compraEnVista;
    if (!compra) return;
    modalComprobante.hide();
    await aprobar(compra, $('btnAprobarModal'));
});

$('btnRechazarModal').addEventListener('click', () => {
    const compra = compraEnVista;
    if (!compra) return;
    modalComprobante.hide();
    abrirRechazo(compra);
});

/* ---------- Aprobar / rechazar ---------- */

async function aprobar(compra, boton) {
    if (boton.disabled) return;

    const asientos = boletosActivos(compra).map((b) => b.numero_asiento).join(', ');
    if (!confirm(`¿Confirmas que recibiste ${dinero(compra.total)}?\nSe emitirán los boletos de los asientos: ${asientos}.`)) return;

    boton.disabled = true;

    try {
        const { error } = await supabase.rpc('aprobar_pago', { p_compra_id: compra.id });
        if (error) throw error;

        mostrarAlerta('Pago aprobado. Los boletos con código QR fueron emitidos. La venta queda en «Historial de ventas» (canal Aplicación).', 'success');
        await mostrarEmitidos(compra);
    } catch (error) {
        console.error('Error al aprobar el pago:', error);
        mostrarAlerta(textoError(error), 'danger');
    } finally {
        await recargar();
    }
}

function abrirRechazo(compra) {
    compraARechazar = compra;
    $('motivoRechazo').value = '';
    $('motivoRechazo').classList.remove('is-invalid');
    modalRechazo.show();
}

$('motivoRechazo').addEventListener('input', () => $('motivoRechazo').classList.remove('is-invalid'));

$('btnConfirmarRechazo').addEventListener('click', async () => {
    const boton = $('btnConfirmarRechazo');
    if (boton.disabled) return;

    const motivo = limpiarTexto($('motivoRechazo').value);
    const problema = revisarMotivoRechazo(motivo);

    $('motivoRechazo').classList.toggle('is-invalid', Boolean(problema));
    $('errorMotivoRechazo').textContent = problema;
    if (problema) {
        $('motivoRechazo').focus();
        return;
    }
    if (!compraARechazar) return;

    boton.disabled = true;

    try {
        const { error } = await supabase.rpc('rechazar_pago', {
            p_compra_id: compraARechazar.id,
            p_motivo: motivo
        });
        if (error) throw error;

        modalRechazo.hide();
        mostrarAlerta('Pago rechazado. Los asientos quedaron libres.', 'success');
    } catch (error) {
        console.error('Error al rechazar el pago:', error);
        modalRechazo.hide();
        mostrarAlerta(textoError(error), 'danger');
    } finally {
        compraARechazar = null;
        boton.disabled = false;
        await recargar();
    }
});

/* ---------- Boletos emitidos al aprobar ---------- */

async function mostrarEmitidos(compra) {
    const seccion = $('emitidos');
    const contenedor = $('boletosEmitidos');

    try {
        const { data, error } = await supabase.from('compras').select(COLUMNAS).eq('id', compra.id).maybeSingle();
        if (error) throw error;
        if (!data) return;

        const v = data.viajes;
        // Cambio 12: llegada aproximada (sin la fila si la frecuencia no tiene duración).
        const llegada = (await llegadasDeViajes([data.viaje_id])).get(data.viaje_id) ?? null;
        const datosViaje = {
            origen: v?.frecuencias?.origen,
            destino: v?.frecuencias?.destino,
            fecha: v?.fecha,
            hora: v?.frecuencias?.hora,
            bus: textoBus(v?.buses),
            precio: v?.precio, // tarifa normal: el boleto muestra el descuento
            cooperativa: cooperativas[0]?.nombre ?? '',
            llegada,
            // Cambio 12: el boleto lo recibe el pasajero, con el logo y los colores de la cooperativa.
            marca: marcaDelMarco()
        };

        contenedor.replaceChildren(...(data.boletos ?? [])
            .filter((b) => b.estado === 'emitido' && b.codigo)
            .sort((a, b) => a.numero_asiento - b.numero_asiento)
            .map((b) => crearBoletoImpreso(datosBoleto(b, datosViaje, { tipos, origen: 'APP' }))));

        seccion.classList.remove('d-none');
        seccion.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (error) {
        console.error('No se pudieron mostrar los boletos emitidos:', error);
    }
}

$('btnImprimirEmitidos').addEventListener('click', () => window.print());
$('btnCerrarEmitidos').addEventListener('click', () => {
    $('emitidos').classList.add('d-none');
    $('boletosEmitidos').replaceChildren();
});

/* ---------- Aviso en tiempo real (Supabase Realtime) ---------- */

function recargarEnUnMomento() {
    clearTimeout(recargaPendiente);
    recargaPendiente = setTimeout(recargar, 400); // varios cambios seguidos = una sola recarga
}

function marcarEnVivo(conectado) {
    const marca = $('estadoEnVivo');
    marca.className = `badge ${conectado ? 'text-bg-success' : 'text-bg-secondary'}`;
    marca.textContent = conectado ? '● En vivo' : 'Sin aviso en vivo (se actualiza cada minuto)';
}

function escucharComprobantes() {
    idsCooperativas.forEach((id) => {
        supabase
            .channel(`comprobantes-${id}`)
            .on('postgres_changes',
                { event: '*', schema: 'public', table: 'compras', filter: `cooperativa_id=eq.${id}` },
                (cambio) => {
                    if (esComprobanteNuevo(cambio, idsEnBandeja)) {
                        mostrarAlerta('Llegó un comprobante nuevo para revisar.', 'info');
                        const contador = $('contadorPendientes');
                        contador.classList.add('aviso-nuevo');
                        setTimeout(() => contador.classList.remove('aviso-nuevo'), 3000);
                    }
                    recargarEnUnMomento();
                })
            .subscribe((estado) => marcarEnVivo(estado === 'SUBSCRIBED'));
    });
}

/* ---------- Inicio ---------- */

async function recargar() {
    try {
        await cargar();
    } catch (error) {
        console.error('Error al cargar los pagos:', error);
        $('listaPendientes').replaceChildren(elemento('p', 'text-danger', 'No se pudieron cargar los pagos.'));
        mostrarAlerta(textoError(error), 'danger');
    }
}

$('btnActualizar').addEventListener('click', recargar);

/**
 * Cambio 12: el aviso de la campana lleva a validar-pagos.html#compra-<id>.
 * Se resalta esa compra; si ya no está pendiente, se dice dónde buscarla.
 */
function irACompraDelEnlace() {
    if (!window.location.hash.startsWith('#compra-')) return;
    const tarjeta = document.getElementById(decodeURIComponent(window.location.hash.slice(1)));
    if (!tarjeta) {
        mostrarAlerta('Ese comprobante ya fue revisado. Búscalo en «Historial de ventas».', 'info');
        return;
    }
    document.querySelectorAll('.mp-resaltado').forEach((t) => t.classList.remove('mp-resaltado'));
    tarjeta.classList.add('mp-resaltado');
    tarjeta.scrollIntoView({ block: 'start' });
    tarjeta.focus({ preventScroll: true });
}

window.addEventListener('hashchange', irACompraDelEnlace);

async function iniciar() {
    const rol = await exigirRoles(['oficinista']);
    if (!rol) return;

    try {
        miId = (await obtenerSesion())?.user?.id ?? null;
        ({ cooperativas } = await obtenerContextoGestion());
        idsCooperativas = cooperativas.map((c) => c.id);

        if (idsCooperativas.length === 0) {
            $('listaPendientes').replaceChildren(
                elemento('p', 'text-danger', 'Tu cuenta aún no está asignada a una cooperativa. Contacta al superadministrador de MoviPass.')
            );
            return;
        }

        const { data: tarifas } = await supabase.from('tipos_pasajero').select('codigo, nombre, descuento');
        tipos = tarifas ?? [];

        await recargar();
        irACompraDelEnlace();
        escucharComprobantes();
        setInterval(recargar, 60000); // respaldo si se corta el aviso en vivo
    } catch (error) {
        console.error('Error al iniciar:', error);
        mostrarAlerta(textoError(error), 'danger');
    }
}

iniciar();