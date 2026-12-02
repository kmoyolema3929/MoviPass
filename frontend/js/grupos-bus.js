// frontend/js/grupos-bus.js
// Pantalla "Grupos de bus" del gerente de la cooperativa (cambio 6, parte 1).

import { supabase } from './supabaseClient.js';
import { exigirRoles } from './guardas.js';
import { prepararSiguientePaso, revisarSiguientePaso } from './siguientePaso.js';
import {
    mensajeErrorGrupo,
    normalizarNombreGrupo,
    obtenerGruposBus,
    textoBuses,
    validarNombreGrupo
} from './gruposBus.js';

let cooperativa = null;
let grupos = [];
let ocupado = false;

const mensaje = document.getElementById('mensaje');
const nombreCoop = document.getElementById('nombreCoop');
const formulario = document.getElementById('formGrupo');
const campos = document.getElementById('camposGrupo');
const grupoId = document.getElementById('grupoId');
const nombre = document.getElementById('nombreGrupo');
const avisoNombre = document.getElementById('avisoNombre');
const titulo = document.getElementById('tituloFormulario');
const botonGuardar = document.getElementById('btnGuardarGrupo');
const botonCancelar = document.getElementById('btnCancelarEdicion');
const tabla = document.getElementById('tablaGrupos');
const detalleGrupo = document.getElementById('detalleGrupo');
const tituloDetalleGrupo = document.getElementById('tituloDetalleGrupo');
const tablaBusesGrupo = document.getElementById('tablaBusesGrupo');
const btnCerrarDetalle = document.getElementById('btnCerrarDetalle');
const selectOficinista = document.getElementById('oficinistaGrupo');
const btnCrearGrupo = document.getElementById('btnCrearGrupo');
const modalGrupoEl = document.getElementById('modalGrupo');
const modalGrupo = modalGrupoEl ? new bootstrap.Modal(modalGrupoEl) : null;

let grupoSeleccionadoId = null;
let oficinistas = [];

function mostrarMensaje(texto, tipo = 'info') {
    mensaje.textContent = texto;
    mensaje.className = `alert alert-${tipo}`;
}

function ocultarMensaje() {
    mensaje.classList.add('d-none');
}

function mostrarEstadoTabla(texto) {
    const fila = document.createElement('tr');
    const celda = document.createElement('td');
    celda.colSpan = 4;
    celda.className = 'text-center text-muted py-4';
    celda.textContent = texto;
    fila.appendChild(celda);
    tabla.replaceChildren(fila);
}

function cambiarOcupado(valor) {
    ocupado = valor;
    campos.disabled = valor || !cooperativa;
    botonGuardar.textContent = valor
        ? 'Guardando...'
        : grupoId.value ? 'Guardar cambios' : 'Crear grupo';

    tabla.querySelectorAll('button').forEach(boton => {
        boton.disabled = valor || boton.dataset.bloqueado === 'si';
    });
}

function limpiarFormulario() {
    formulario.reset();
    formulario.classList.remove('was-validated');
    nombre.setCustomValidity('');
    grupoId.value = '';
    if (selectOficinista) selectOficinista.value = '';
    titulo.textContent = 'Nuevo grupo';
    botonGuardar.textContent = 'Crear grupo';
    botonCancelar.classList.remove('d-none');
}

function editar(grupo) {
    if (ocupado) return;

    limpiarFormulario();
    grupoId.value = grupo.id;
    nombre.value = grupo.nombre;
    if (selectOficinista) selectOficinista.value = grupo.oficinista_id ?? '';
    titulo.textContent = `Editar «${grupo.nombre}»`;
    botonGuardar.textContent = 'Guardar cambios';
    botonCancelar.classList.remove('d-none');
    modalGrupo?.show();
    setTimeout(() => nombre.focus(), 200);
}

function boton(texto, clase, etiqueta, accion) {
    const elemento = document.createElement('button');
    elemento.type = 'button';
    elemento.className = `btn btn-sm ${clase}`;
    elemento.textContent = texto;
    elemento.setAttribute('aria-label', etiqueta);
    elemento.addEventListener('click', accion);
    return elemento;
}

function nombreOficinista(id) {
    const o = oficinistas.find(x => x.id === id);
    if (!o) return 'Sin asignar';
    const nombre = `${o.nombres ?? ''} ${o.apellidos ?? ''}`.trim() || 'Sin nombre';
    const ubicacion = String(o.ubicacion_oficina ?? '').trim();
    return ubicacion ? `${nombre} — ${ubicacion}` : nombre;
}

function poblarOficinistas() {
    if (!selectOficinista) return;
    const actual = selectOficinista.value;
    selectOficinista.innerHTML = '<option value="">Sin oficinista asignada</option>';
    oficinistas.forEach(o => {
        const opt = document.createElement('option');
        opt.value = o.id;
        opt.textContent = nombreOficinista(o.id);
        selectOficinista.appendChild(opt);
    });
    if (actual) selectOficinista.value = actual;
}

async function cargarOficinistas() {
    const { data, error } = await supabase.rpc('obtener_oficinistas_de_cooperativa', {
        p_cooperativa_id: cooperativa.id
    });
    if (error) throw error;
    oficinistas = (data ?? []).filter(o => o.estado === 'activo');
    poblarOficinistas();
}

function cerrarDetalleGrupo() {
    grupoSeleccionadoId = null;
    detalleGrupo.classList.add('d-none');
    tablaBusesGrupo.innerHTML = '<tr><td colspan="4" class="text-center text-muted py-3">Selecciona un grupo para ver sus buses.</td></tr>';
}

function estadoBusTexto(estado) {
    const mapa = { activo: 'Activo', mantenimiento: 'En mantenimiento', fuera_servicio: 'Fuera de servicio' };
    return mapa[estado] || estado || 'Activo';
}

function mostrarBusesGrupo(buses) {
    if (!buses.length) {
        tablaBusesGrupo.innerHTML = '<tr><td colspan="4" class="text-center text-muted py-3">Este grupo no tiene buses.</td></tr>';
        return;
    }

    tablaBusesGrupo.replaceChildren();
    buses.forEach(bus => {
        const tr = document.createElement('tr');
        const td = (texto) => { const c = document.createElement('td'); c.textContent = texto ?? ''; return c; };
        tr.append(
            td(bus.numero_interno),
            td(bus.placa),
            td(bus.dueno && bus.dueno !== 'Por registrar' ? bus.dueno : 'Sin dueño registrado'),
            td(estadoBusTexto(bus.estado_operativo))
        );
        if ((bus.estado_operativo ?? 'activo') !== 'activo') tr.classList.add('table-warning');
        tablaBusesGrupo.appendChild(tr);
    });
}

async function verBuses(grupo) {
    if (ocupado) return;
    grupoSeleccionadoId = grupo.id;
    detalleGrupo.classList.remove('d-none');
    tituloDetalleGrupo.textContent = `Buses del grupo «${grupo.nombre}»`;
    tablaBusesGrupo.innerHTML = '<tr><td colspan="4" class="text-center text-muted py-3">Cargando buses...</td></tr>';

    try {
        const { data, error } = await supabase
            .from('buses')
            .select('id, numero_interno, placa, dueno, estado_operativo')
            .eq('cooperativa_id', cooperativa.id)
            .eq('grupo_id', grupo.id)
            .order('numero_interno', { ascending: true });

        if (error) throw error;
        // Si el usuario seleccionó otro grupo mientras cargaba, ignorar.
        if (grupoSeleccionadoId !== grupo.id) return;
        mostrarBusesGrupo(data ?? []);
    } catch (error) {
        console.error('Error al cargar buses del grupo:', error);
        tablaBusesGrupo.innerHTML = '<tr><td colspan="4" class="text-center text-danger py-3">No se pudieron cargar los buses del grupo.</td></tr>';
    }
}

function mostrarGrupos() {
    if (grupos.length === 0) {
        mostrarEstadoTabla('Aún no tienes grupos. Crea el primero con el formulario.');
        cerrarDetalleGrupo();
        return;
    }

    tabla.replaceChildren();

    grupos.forEach(grupo => {
        const fila = document.createElement('tr');

        const celdaNombre = document.createElement('td');
        celdaNombre.className = 'text-break';
        celdaNombre.textContent = grupo.nombre;

        const celdaOficinista = document.createElement('td');
        celdaOficinista.className = 'text-break';
        celdaOficinista.textContent = grupo.oficinista_id ? nombreOficinista(grupo.oficinista_id) : 'Sin asignar';
        if (!grupo.oficinista_id) celdaOficinista.classList.add('text-muted');

        const celdaBuses = document.createElement('td');
        celdaBuses.textContent = textoBuses(grupo.buses);

        const acciones = document.createElement('td');
        acciones.className = 'text-nowrap';

        const ver = boton('Ver buses', 'btn-outline-secondary', `Ver buses del grupo ${grupo.nombre}`,
            () => verBuses(grupo));

        const editarBtn = boton('Editar', 'btn-outline-primary ms-2', `Editar el grupo ${grupo.nombre}`,
            () => editar(grupo));

        const eliminar = boton('Eliminar', 'btn-outline-danger ms-2', `Eliminar el grupo ${grupo.nombre}`,
            () => eliminarGrupo(grupo));

        // Con buses no se puede eliminar (la base también lo impide).
        if (grupo.buses > 0) {
            eliminar.dataset.bloqueado = 'si';
            eliminar.disabled = true;
            eliminar.title = 'Primero cambia sus buses a otro grupo.';
        }

        acciones.append(ver, editarBtn, eliminar);
        fila.append(celdaNombre, celdaOficinista, celdaBuses, acciones);
        tabla.appendChild(fila);
    });
}

async function cargarGrupos() {
    mostrarEstadoTabla('Cargando grupos...');
    grupos = await obtenerGruposBus(cooperativa.id);
    mostrarGrupos();
}

async function guardar(evento) {
    evento.preventDefault();
    if (ocupado || !cooperativa) return;

    ocultarMensaje();

    const idActual = grupoId.value;
    nombre.value = normalizarNombreGrupo(nombre.value);

    const problema = validarNombreGrupo(nombre.value, grupos, idActual);
    nombre.setCustomValidity(problema);
    avisoNombre.textContent = problema;
    formulario.classList.add('was-validated');

    if (problema) {
        nombre.focus();
        return;
    }

    const anterior = grupos.find(grupo => grupo.id === idActual);
    const oficinistaId = selectOficinista?.value || null;

    if (anterior && anterior.nombre === nombre.value && (anterior.oficinista_id ?? null) === oficinistaId) {
        limpiarFormulario();
        return;
    }

    cambiarOcupado(true);

    try {
        const datos = { nombre: nombre.value, oficinista_id: oficinistaId };
        const consulta = idActual
            ? supabase.from('grupos_bus').update(datos)
                .eq('id', idActual).eq('cooperativa_id', cooperativa.id)
            : supabase.from('grupos_bus').insert({ ...datos, cooperativa_id: cooperativa.id });

        const { error } = await consulta.select('id').single();
        if (error) throw error;

        const texto = idActual
            ? `Grupo «${nombre.value}» actualizado.`
            : `Grupo «${nombre.value}» creado.`;

        const idGuardado = idActual;
        modalGrupo?.hide();
        limpiarFormulario();
        await cargarGrupos();
        if (grupoSeleccionadoId && grupoSeleccionadoId === idGuardado) {
            const actualizado = grupos.find(g => g.id === idGuardado);
            if (actualizado) void verBuses(actualizado);
        }
        mostrarMensaje(texto, 'success');
        void revisarSiguientePaso();
    } catch (error) {
        console.error('Error al guardar el grupo:', error);
        mostrarMensaje(mensajeErrorGrupo(error, 'guardar'), 'danger');
    } finally {
        cambiarOcupado(false);
    }
}

async function eliminarGrupo(grupo) {
    if (ocupado || grupo.buses > 0) return;

    if (!window.confirm(`¿Deseas eliminar el grupo «${grupo.nombre}»?`)) return;

    ocultarMensaje();
    cambiarOcupado(true);

    try {
        const { error } = await supabase
            .from('grupos_bus')
            .delete()
            .eq('id', grupo.id)
            .eq('cooperativa_id', cooperativa.id)
            .select('id')
            .single();

        if (error) throw error;

        if (grupoId.value === grupo.id) limpiarFormulario();
        if (grupoSeleccionadoId === grupo.id) cerrarDetalleGrupo();

        await cargarGrupos();
        mostrarMensaje(`Grupo «${grupo.nombre}» eliminado.`, 'success');
    } catch (error) {
        console.error('Error al eliminar el grupo:', error);
        mostrarMensaje(mensajeErrorGrupo(error, 'eliminar'), 'danger');
        // Puede que otro usuario le haya agregado buses: se actualiza la tabla.
        await cargarGrupos().catch(() => {});
    } finally {
        cambiarOcupado(false);
    }
}

async function obtenerCooperativa() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return null;

    const { data, error } = await supabase
        .from('cooperativas_usuarios')
        .select('cooperativa_id, cooperativas(nombre)')
        .eq('perfil_id', session.user.id)
        .limit(1)
        .maybeSingle();

    if (error) throw error;
    if (!data) return null;

    return { id: data.cooperativa_id, nombre: data.cooperativas?.nombre ?? 'tu cooperativa' };
}

formulario.addEventListener('submit', guardar);
botonCancelar.addEventListener('click', limpiarFormulario);
btnCerrarDetalle?.addEventListener('click', cerrarDetalleGrupo);
btnCrearGrupo?.addEventListener('click', () => {
    if (ocupado || !cooperativa) return;
    limpiarFormulario();
    modalGrupo?.show();
});
modalGrupoEl?.addEventListener('hidden.bs.modal', () => {
    if (!ocupado) limpiarFormulario();
});
nombre.addEventListener('input', () => nombre.setCustomValidity(''));

async function iniciar() {
    mostrarEstadoTabla('Comprobando acceso...');

    try {
        const rol = await exigirRoles(['cooperativa']);
        if (!rol) return;
        void prepararSiguientePaso(rol); // cambio 12: aviso «¡Listo! Siguiente…» la primera vez

        cooperativa = await obtenerCooperativa();

        if (!cooperativa) {
            mostrarMensaje('Tu cuenta aún no tiene una cooperativa asignada. Contacta al superadministrador de MoviPass.', 'warning');
            mostrarEstadoTabla('Sin cooperativa asignada.');
            return;
        }

        nombreCoop.textContent = cooperativa.nombre;
        await cargarOficinistas().catch(e => console.error('No se pudieron cargar oficinistas:', e));
        await cargarGrupos();
    } catch (error) {
        console.error('Error al cargar los grupos:', error);
        mostrarMensaje('No se pudieron cargar los grupos. Revisa tu conexión y vuelve a intentar.', 'danger');
        mostrarEstadoTabla('No se pudo cargar el listado de grupos.');
    } finally {
        cambiarOcupado(false);
    }
}

iniciar();
