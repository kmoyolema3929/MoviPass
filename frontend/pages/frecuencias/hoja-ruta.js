// frontend/pages/frecuencias/hoja-ruta.js
// Hoja de ruta automática por grupo de bus (cambio 7, parte 7.2). La rotación
// la hace la base (generar_hoja_ruta); frontend/js/rotacion.js tiene la misma
// regla (con pruebas) y arma la tabla.

import { supabase } from '../../js/supabaseClient.js';
import { exigirRoles } from '../../js/guardas.js';
import { prepararSiguientePaso, revisarSiguientePaso } from '../../js/siguientePaso.js';
import { obtenerContextoGestion, textoError } from '../../js/contextoUsuario.js';
import { mostrarAlerta } from '../../js/alertas.js';
import { fechaHoyEcuador, llenarCombo, ponerOpciones, vaciarCombo } from '../../js/combos.js';
import { obtenerGruposBus } from '../../js/gruposBus.js';
import { sumarDias } from '../../js/validaciones.js';
import { armarTablaHojaRuta, busesQueFaltan, textoFlota } from '../../js/rotacion.js';
import { avisoHojaRuta } from '../../js/reglasOperacion.js';

const $ = id => document.getElementById(id);
const DIAS_MAX = 14;
const DIAS_SEMANA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

const selCooperativa = $('cooperativa');
const selGrupo = $('grupo');
const busesRutaBtn = $('busesRutaBtn');
const busesRutaMenu = $('busesRutaMenu');
const busesRutaTexto = $('busesRutaTexto');
const btnBusesTodos = $('btnBusesTodos');
const btnBusesNinguno = $('btnBusesNinguno');
const inpDesde = $('fechaInicio');
const selDias = $('numeroDias');
const btnGenerar = $('btnGenerar');
const contenedor = $('contenedorHoja');
const avisoFlota = $('flota');
const avisoAutomatico = $('avisoAutomatico');
const resultado = $('resultado');

let rol = null;
let resumen = null; // { frecuencias, buses } del grupo
let turnosActuales = [];
let ocupado = false;

const hoy = () => fechaHoyEcuador();
const limite = () => sumarDias(hoy(), DIAS_MAX);

function mensajeError(error) {
    if (['23502', '23503', '23505', '23514', '40001', '42501', '55006'].includes(error?.code) && error.message) return error.message;
    return textoError(error);
}

function fechaCorta(iso) {
    const [a, m, d] = iso.split('-').map(Number);
    const dia = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
    return `${DIAS_SEMANA[dia]} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
}

function fechasDelRango() {
    const desde = inpDesde.value || hoy();
    return Array.from({ length: Number(selDias.value) }, (_, i) => sumarDias(desde, i));
}

function mostrarResultado(texto, tipo) {
    resultado.className = `alert alert-${tipo}`;
    resultado.textContent = texto;
}

function el(etiqueta, clase = '', texto) {
    const nodo = document.createElement(etiqueta);
    if (clase) nodo.className = clase;
    if (texto !== undefined) nodo.textContent = texto;
    return nodo;
}

/* ---------- Carga ---------- */

async function cargarGrupos() {
    resumen = null;
    contenedor.replaceChildren(el('p', 'text-center py-3 text-muted mb-0', 'Elige un grupo de bus.'));
    avisoFlota.classList.add('d-none');
    avisoAutomatico.classList.add('d-none');
    btnGenerar.disabled = true;
    busesRutaBtn.disabled = true;
    busesRutaTexto.textContent = 'Primero elige el grupo';
    busesRutaMenu.innerHTML = '<div class="text-muted small px-2">Primero elige el grupo</div>';

    if (!selCooperativa.value) {
        vaciarCombo(selGrupo, 'Primero elige la cooperativa');
        return;
    }

    const grupos = await llenarCombo(selGrupo, {
        cargar: () => obtenerGruposBus(selCooperativa.value),
        inicial: 'Selecciona un grupo...',
        vacio: 'La cooperativa no tiene grupos de bus',
        error: 'No se pudieron cargar los grupos.',
        alReintentar: () => void cargarHoja()
    });

    if (grupos && selGrupo.value) await cargarHoja();
}

async function cargarHoja() {
    const grupoId = selGrupo.value;
    if (!grupoId) return;

    contenedor.replaceChildren(el('p', 'text-center py-3 text-muted mb-0', 'Cargando hoja de ruta...'));

    try {
        const fechas = fechasDelRango();
        const [r1, r2, r3] = await Promise.all([
            supabase.rpc('resumen_grupo_hoja_ruta', { p_grupo_id: grupoId }),
            supabase.rpc('obtener_hoja_ruta', { p_grupo_id: grupoId, p_desde: fechas[0], p_hasta: fechas.at(-1) }),
            supabase.from('grupos_bus').select('nombre, aviso_hoja_ruta, aviso_hoja_ruta_en').eq('id', grupoId).maybeSingle()
        ]);

        if (r1.error) throw r1.error;
        if (r2.error) throw r2.error;
        if (r3.error) console.error('No se pudo leer el aviso de la hoja de ruta:', r3.error);

        resumen = r1.data;
        turnosActuales = r2.data ?? [];
        poblarBuses();
        mostrarAvisoAutomatico(r3.error ? null : r3.data);
        mostrarFlota();
        dibujarTabla(armarTablaHojaRuta({ frecuencias: resumen.frecuencias, turnos: turnosActuales, fechas }));
    } catch (error) {
        console.error('No se pudo cargar la hoja de ruta:', error);
        contenedor.replaceChildren(el('p', 'text-center py-3 text-danger mb-0', mensajeError(error)));
    }
}

// Cambio 4.4: lo que impidió la generación nocturna (se borra al generar bien).
function mostrarAvisoAutomatico(grupo) {
    const aviso = avisoHojaRuta(grupo);
    avisoAutomatico.classList.toggle('d-none', !aviso);
    if (!aviso) return;

    avisoAutomatico.replaceChildren(
        el('strong', '', 'La generación automática no se pudo hacer. '),
        document.createTextNode(`${aviso.texto} ${aviso.cuando}`.trim()),
        el('div', 'small mt-1', 'Corrige el problema (por ejemplo, agrega buses con plantilla al grupo) y genera la hoja de ruta: el aviso se quita solo.')
    );
}

function busesElegiblesDelResumen() {
    return (resumen?.buses ?? []).filter(b => b.con_plantilla && (b.estado_operativo ?? 'activo') === 'activo');
}

function actualizarTextoBuses() {
    const checks = Array.from(busesRutaMenu.querySelectorAll('input[type="checkbox"]:not(:disabled)'));
    const seleccionados = checks.filter(c => c.checked);
    if (!checks.length) {
        busesRutaTexto.textContent = 'Este grupo no tiene buses elegibles';
        return;
    }
    if (seleccionados.length === 0) busesRutaTexto.textContent = 'Selecciona buses';
    else if (seleccionados.length === checks.length) busesRutaTexto.textContent = `Todos los buses (${seleccionados.length})`;
    else busesRutaTexto.textContent = `${seleccionados.length} bus${seleccionados.length === 1 ? '' : 'es'} seleccionado${seleccionados.length === 1 ? '' : 's'}`;
}

function poblarBuses() {
    const buses = resumen?.buses ?? [];
    busesRutaMenu.innerHTML = '';

    if (!buses.length) {
        busesRutaBtn.disabled = true;
        busesRutaTexto.textContent = 'Este grupo no tiene buses';
        busesRutaMenu.innerHTML = '<div class="text-muted small px-2">Este grupo no tiene buses</div>';
        return;
    }

    const elegibles = new Set(busesElegiblesDelResumen().map(b => b.id));
    for (const b of buses) {
        const id = `busRuta_${b.id}`;
        const wrap = document.createElement('div');
        wrap.className = 'form-check px-2 py-1';

        const input = document.createElement('input');
        input.className = 'form-check-input ms-0 me-2';
        input.type = 'checkbox';
        input.id = id;
        input.value = b.id;
        input.disabled = !elegibles.has(b.id);
        input.checked = elegibles.has(b.id);

        const label = document.createElement('label');
        label.className = `form-check-label ${input.disabled ? 'text-muted' : ''}`;
        label.htmlFor = id;
        const etiquetas = [];
        if (!b.con_plantilla) etiquetas.push('sin plantilla');
        if ((b.estado_operativo ?? 'activo') !== 'activo') etiquetas.push('no activo');
        label.textContent = `Bus ${b.numero_interno} · ${b.placa}${etiquetas.length ? ` (${etiquetas.join(', ')})` : ''}`;

        input.addEventListener('change', () => {
            actualizarTextoBuses();
            if (resumen) mostrarFlota();
        });

        wrap.append(input, label);
        busesRutaMenu.appendChild(wrap);
    }

    busesRutaBtn.disabled = false;
    actualizarTextoBuses();
}

function idsBusesSeleccionados() {
    return Array.from(busesRutaMenu.querySelectorAll('input[type="checkbox"]:checked'))
        .map(c => c.value)
        .filter(Boolean);
}

function mostrarFlota() {
    const frecuencias = (resumen?.frecuencias ?? []).filter(f => f.activa).length;
    const seleccionados = idsBusesSeleccionados().length;
    const elegiblesTotal = busesElegiblesDelResumen().length;
    const totalPlantilla = (resumen?.buses ?? []).filter(b => b.con_plantilla).length;
    const faltan = frecuencias === 0 || busesQueFaltan(frecuencias, seleccionados) > 0;
    const sinPlantilla = (resumen?.buses ?? []).filter(b => !b.con_plantilla).map(b => b.numero_interno);
    const noActivos = (resumen?.buses ?? []).filter(b => (b.estado_operativo ?? 'activo') !== 'activo' && b.con_plantilla).map(b => b.numero_interno);
    const notas = [];
    if (sinPlantilla.length) notas.push(`Sin plantilla (no entran): ${sinPlantilla.join(', ')}.`);
    if (noActivos.length) notas.push(`No activos (no entran): ${noActivos.join(', ')}.`);

    avisoFlota.className = `alert ${faltan ? 'alert-danger' : 'alert-info'}`;
    let texto = textoFlota(frecuencias, seleccionados);
    if (elegiblesTotal < totalPlantilla && totalPlantilla > 0) {
        texto += ` (${elegiblesTotal} de ${totalPlantilla} buses con plantilla están elegibles: activos con plantilla).`;
    }
    if (notas.length) texto += ` ${notas.join(' ')}`;
    avisoFlota.textContent = texto;

    btnGenerar.disabled = faltan || ocupado || !selGrupo.value;
    btnGenerar.title = faltan ? 'No se puede generar: selecciona más buses activos con plantilla o ajusta la rotación.' : '';
}

/* ---------- Tabla ---------- */

function textoBuses(celda) {
    return celda.buses.map(b => b.numero_interno).join(', ');
}

function busesDelDia(fecha) {
    const mapa = new Map();
    turnosActuales.filter(t => t.fecha === fecha).forEach(t => {
        if (t.bus_id && !mapa.has(t.bus_id)) {
            mapa.set(t.bus_id, { id: t.bus_id, numero_interno: t.numero_interno, placa: t.placa });
        }
    });
    return Array.from(mapa.values()).sort((a, b) => String(a.numero_interno).localeCompare(String(b.numero_interno), 'es', { numeric: true }));
}

async function cambiarBusCelda(fila, celda, busActual, busNuevoId) {
    if (ocupado || !busNuevoId || busNuevoId === busActual.id) return;
    const candidatos = busesDelDia(celda.fecha);
    const nuevo = candidatos.find(b => b.id === busNuevoId);
    const nombreNuevo = nuevo ? `${nuevo.numero_interno} (${nuevo.placa})` : 'el bus elegido';
    const nombreActual = `${busActual.numero_interno} (${busActual.placa})`;

    if (!confirm(`${fechaCorta(celda.fecha)} - ${fila.etiqueta}: ¿cambiar ${nombreActual} por ${nombreNuevo}? Si el bus elegido ya está asignado ese día, se intercambiarán.`)) {
        await cargarHoja();
        return;
    }

    ocupado = true;
    try {
        let error;
        if (fila.tipo === 'frecuencia') {
            const hojaRutaId = busActual.hoja_ruta_id ?? celda.hoja_ruta_id;
            ({ error } = await supabase.rpc('cambiar_bus_frecuencia_hoja_ruta', {
                p_hoja_ruta_id: hojaRutaId,
                p_bus_nuevo_id: busNuevoId
            }));
        } else {
            ({ error } = await supabase.rpc('cambiar_bus_parada_hoja_ruta', {
                p_grupo_id: selGrupo.value,
                p_fecha: celda.fecha,
                p_tipo: fila.tipo,
                p_posicion: busActual.posicion,
                p_bus_nuevo_id: busNuevoId
            }));
        }

        if (error) throw error;
        mostrarResultado(`Se cambió ${nombreActual} por ${nombreNuevo} el ${fechaCorta(celda.fecha)}.`, 'success');
    } catch (error) {
        console.error('No se pudo cambiar el bus:', error);
        mostrarResultado(mensajeError(error), 'danger');
    } finally {
        ocupado = false;
        await cargarHoja();
    }
}

function dibujarTabla({ filas, columnas }) {
    const tabla = el('table', 'table table-bordered align-middle mb-0 hoja-ruta');
    const cabecera = el('thead', 'table-dark');
    const filaCabecera = el('tr');
    filaCabecera.appendChild(el('th', '', 'Frecuencia / parada'));

    columnas.forEach(columna => {
        const th = el('th', 'text-center');
        th.appendChild(el('div', '', fechaCorta(columna.fecha)));

        if (!columna.generado) {
            th.appendChild(el('div', 'small fw-normal text-warning', 'sin generar'));
        } else if (columna.boletos > 0) {
            th.appendChild(el('div', 'small fw-normal', `Boletos: ${columna.boletos}`));
        } else if (columna.fecha >= hoy()) {
            const borrar = el('button', 'btn btn-link btn-sm text-white-50 p-0', 'Borrar día');
            borrar.type = 'button';
            borrar.addEventListener('click', () => void borrarDia(columna.fecha));
            th.appendChild(borrar);
        }

        filaCabecera.appendChild(th);
    });

    cabecera.appendChild(filaCabecera);

    const cuerpo = el('tbody');

    filas.forEach(fila => {
        const tr = el('tr', fila.tipo === 'frecuencia' ? '' : 'fila-parada');
        const titulo = el('td', fila.tipo === 'frecuencia' ? '' : 'fst-italic', fila.etiqueta);
        if (fila.tipo === 'frecuencia' && !fila.activa) titulo.appendChild(el('span', 'badge bg-secondary ms-1', 'Inactiva'));
        tr.appendChild(titulo);

        fila.celdas.forEach(celda => {
            const td = el('td');

            if (celda.buses.length === 0) {
                td.appendChild(el('span', 'sin-generar', '—'));
            } else {
                const opcionesDia = busesDelDia(celda.fecha);
                const editable = celda.fecha >= hoy() && opcionesDia.length > 0;

                celda.buses.forEach((busActual, idx) => {
                    const wrap = el('div', idx > 0 ? 'mt-1' : '');
                    if (editable) {
                        const select = document.createElement('select');
                        select.className = 'form-select form-select-sm';
                        select.setAttribute('aria-label', `Bus para ${fila.etiqueta} el ${fechaCorta(celda.fecha)}`);
                        select.title = `Bus ${busActual.numero_interno}`;
                        opcionesDia.forEach(op => {
                            const option = document.createElement('option');
                            option.value = op.id;
                            option.textContent = `${op.numero_interno}`;
                            option.selected = op.id === busActual.id;
                            select.appendChild(option);
                        });
                        select.addEventListener('change', () => void cambiarBusCelda(fila, celda, busActual, select.value));
                        wrap.appendChild(select);
                    } else {
                        const bus = el('div', 'bus', `${busActual.numero_interno}`);
                        bus.title = `Bus ${busActual.numero_interno}`;
                        wrap.appendChild(bus);
                    }
                    td.appendChild(wrap);
                });

                if (celda.boletos) td.appendChild(el('div', 'small text-muted mt-1', `Boletos: ${celda.boletos}`));
            }

            tr.appendChild(td);
        });

        cuerpo.appendChild(tr);
    });

    tabla.append(cabecera, cuerpo);
    contenedor.replaceChildren(tabla);
}

/* ---------- Acciones ---------- */

async function generar() {
    if (ocupado || !selGrupo.value) return;

    const fechas = fechasDelRango();
    const desde = fechas[0];
    const hasta = fechas.at(-1);

    if (desde < hoy()) {
        mostrarResultado('No se pueden generar días pasados: elige desde hoy.', 'warning');
        return;
    }

    if (hasta > limite()) {
        mostrarResultado(`Solo se puede generar hasta 14 días de anticipación (hasta el ${fechaCorta(limite())}). Elige menos días.`, 'warning');
        return;
    }

    const busesSeleccionados = idsBusesSeleccionados();
    const activas = (resumen?.frecuencias ?? []).filter(f => f.activa).length;
    const faltan = busesQueFaltan(activas, busesSeleccionados.length);
    if (faltan > 0) {
        mostrarResultado(`Faltan ${faltan} ${faltan === 1 ? 'bus' : 'buses'} para generar la hoja de ruta. Selecciona más buses.`, 'warning');
        return;
    }

    const confirmar = `¿Generar la hoja de ruta del ${fechaCorta(desde)} al ${fechaCorta(hasta)} con ${busesSeleccionados.length} ${busesSeleccionados.length === 1 ? 'bus seleccionado' : 'buses seleccionados'}? ` +
        'Los días que ya estaban generados se rehacen, menos los que tienen boletos vendidos.';
    if (!confirm(confirmar)) return;

    ocupado = true;
    btnGenerar.disabled = true;
    btnGenerar.textContent = 'Generando...';

    try {
        let { data, error } = await supabase.rpc('generar_hoja_ruta', {
            p_grupo_id: selGrupo.value,
            p_desde: desde,
            p_hasta: hasta,
            p_buses: busesSeleccionados
        });

        // Compatibilidad si la BD aún no tiene el parámetro p_buses.
        let seleccionIgnorada = false;
        if (error && (error.code === 'PGRST202' || /could not find the function|schema cache/i.test(String(error.message ?? '')))) {
            ({ data, error } = await supabase.rpc('generar_hoja_ruta', {
                p_grupo_id: selGrupo.value,
                p_desde: desde,
                p_hasta: hasta
            }));
            seleccionIgnorada = !error;
        }

        if (error) throw error;

        const generados = data?.generados ?? [];
        const conservados = data?.conservados ?? [];
        let texto = `Se ${generados.length === 1 ? 'generó 1 día' : `generaron ${generados.length} días`}.`;

        if (conservados.length) {
            texto += ' Se conservaron (tienen boletos vendidos): ' +
                conservados.map(c => `${fechaCorta(c.fecha)} (${c.boletos} ${c.boletos === 1 ? 'boleto' : 'boletos'})`).join(', ') + '.';
        }
        if (seleccionIgnorada) {
            texto += ' Nota: la base de datos aún no soporta elegir buses específicos; se usaron todos los buses elegibles del grupo. Aplica la migración más reciente.';
        }

        mostrarResultado(texto, (conservados.length || seleccionIgnorada) ? 'warning' : 'success');
        void revisarSiguientePaso();
    } catch (error) {
        console.error('No se pudo generar la hoja de ruta:', error);
        mostrarResultado(mensajeError(error), 'danger');
    } finally {
        ocupado = false;
        btnGenerar.textContent = 'Generar';
        await cargarHoja();
    }
}

async function usarReten(celda, fila, busReten) {
    if (ocupado) return;
    if (!confirm(`${fechaCorta(celda.fecha)} · ${fila.etiqueta}: ¿poner el bus ${busReten.numero_interno} (retén) en lugar del ${textoBuses(celda)}?`)) return;

    ocupado = true;
    try {
        const { error } = await supabase.rpc('reemplazar_con_reten', { p_hoja_ruta_id: celda.hoja_ruta_id });
        if (error) throw error;
        mostrarResultado(`Listo: el bus ${busReten.numero_interno} hace ${fila.etiqueta} el ${fechaCorta(celda.fecha)} y el ${textoBuses(celda)} queda de retén.`, 'success');
    } catch (error) {
        console.error('No se pudo usar el retén:', error);
        mostrarResultado(mensajeError(error), 'danger');
    } finally {
        ocupado = false;
        await cargarHoja();
    }
}

async function borrarDia(fecha) {
    if (ocupado) return;
    if (!confirm(`¿Borrar la hoja de ruta del ${fechaCorta(fecha)} de este grupo? Ese día no se podrá vender hasta que lo generes otra vez.`)) return;

    ocupado = true;
    try {
        const { error } = await supabase.rpc('borrar_dia_hoja_ruta', { p_grupo_id: selGrupo.value, p_fecha: fecha });
        if (error) throw error;
        mostrarResultado(`Se borró la hoja de ruta del ${fechaCorta(fecha)}.`, 'success');
    } catch (error) {
        console.error('No se pudo borrar el día:', error);
        mostrarResultado(mensajeError(error), 'danger');
    } finally {
        ocupado = false;
        await cargarHoja();
    }
}

/* ---------- Inicio ---------- */

async function iniciar() {
    rol = await exigirRoles(['cooperativa', 'oficinista']);
    if (!rol) return;
    void prepararSiguientePaso(rol); // cambio 12: aviso «¡Listo! Siguiente…» la primera vez (solo el gerente)
    // Cambio 1: el menú del rol (diseno.js) lleva a cada panel; ya no hay «Volver».

    inpDesde.value = hoy();
    inpDesde.max = limite();

    try {
        const { cooperativas } = await obtenerContextoGestion();

        ponerOpciones(selCooperativa, cooperativas, {
            inicial: 'Selecciona una cooperativa...',
            vacio: 'Tu cuenta no tiene cooperativas asignadas'
        });
        $('grupoCooperativa').classList.toggle('d-none', cooperativas.length === 1);

        if (cooperativas.length === 0) {
            contenedor.replaceChildren(el('p', 'text-center py-3 text-danger mb-0', 'Tu cuenta no está asignada a una cooperativa.'));
            return;
        }

        await cargarGrupos();
    } catch (error) {
        console.error('Error al iniciar la hoja de ruta:', error);
        mostrarAlerta(mensajeError(error), 'danger');
    }
}

selCooperativa.addEventListener('change', () => void cargarGrupos());
selGrupo.addEventListener('change', () => { resultado.className = 'alert d-none'; void cargarHoja(); });
btnBusesTodos?.addEventListener('click', () => {
    busesRutaMenu.querySelectorAll('input[type="checkbox"]:not(:disabled)').forEach(c => { c.checked = true; });
    actualizarTextoBuses();
    if (resumen) mostrarFlota();
});
btnBusesNinguno?.addEventListener('click', () => {
    busesRutaMenu.querySelectorAll('input[type="checkbox"]').forEach(c => { c.checked = false; });
    actualizarTextoBuses();
    if (resumen) mostrarFlota();
});
inpDesde.addEventListener('change', () => { if (!inpDesde.value) inpDesde.value = hoy(); void cargarHoja(); });
selDias.addEventListener('change', () => void cargarHoja());
btnGenerar.addEventListener('click', () => void generar());

iniciar();
