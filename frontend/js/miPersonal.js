// frontend/js/miPersonal.js
// «Mi personal» del gerente (cambio 1, parte E). Una sola página para los
// oficinistas y los usuarios bus (antes gestor-oficinistas.html y
// gestor-usuarios-bus.html, que ahora redirigen aquí):
//  - «+ Nuevo oficinista», «+ Nuevo usuario bus» (con contraseña temporal) y
//    «Asignar cuenta existente»; el formulario cambia según el tipo.
//  - Resumen, búsqueda por nombre o cédula y filtros por tipo, función y estado.
//  - Editar, suspender o activar y quitar de la cooperativa.
// Usa las mismas funciones de la base que antes (cambios 3 y 6).

import { supabase } from './supabaseClient.js';
import { exigirRoles } from './guardas.js';
import { mostrarAlerta } from './alertas.js';
import { asignarCuentaExistente, crearCuentaPersonal, obtenerMiCooperativa } from './cuentasPersonal.js';
import {
    limpiar, mensajeErrorCuenta, mensajeErrorPersonal, revisarCuentaExistente, revisarPersona, revisarUbicacion
} from './personal.js';
import { fechaMaximaNacimiento } from './reglasCuenta.js';
import { limpiarAlEscribir, mostrarErrores, soloDigitos } from './formularios.js';
import { prepararContrasenaTemporal } from './campoContrasenaTemporal.js';
import {
    TIPOS_PERSONAL, camposDelFormulario, detallePersonal, filtrarPersonal, pendientePersonal, resumenPersonal,
    tipoDesdeUrl, tituloFormulario, unirPersonal
} from './reglasPersonal.js';

const $ = id => document.getElementById(id);
const tbody = $('tablaPersonal');
const form = $('formPersonal');
const modal = bootstrap.Modal.getOrCreateInstance($('modalPersonal'));
const btnGuardar = $('btnGuardarPersonal');
const errorPersonal = $('errorPersonal');

const campos = {
    tipo: $('pTipo'), cedula: $('pCedula'), nombres: $('pNombres'), apellidos: $('pApellidos'),
    fecha_nacimiento: $('pFecha'), ubicacion: $('pUbicacion'), funcion: $('pFuncion'), telefono: $('pTelefono'),
    email: $('pCorreo'), password: $('pClave')
};
const clave = prepararContrasenaTemporal(campos.password);

let cooperativaId = null;
let personal = [];
let modo = 'nuevo-oficinista';
let editando = null;
let ocupado = false;

/* ---------- Lista ---------- */

function el(etiqueta, clase = '', texto) {
    const e = document.createElement(etiqueta);
    if (clase) e.className = clase;
    if (texto !== undefined) e.textContent = texto;
    return e;
}

function celda(texto, etiqueta, clase = '') {
    const td = el('td', clase, texto);
    td.dataset.etiqueta = etiqueta;
    return td;
}

function boton(texto, clase, accion, etiquetaAccesible) {
    const b = el('button', `btn btn-sm ${clase}`, texto);
    b.type = 'button';
    if (etiquetaAccesible) b.setAttribute('aria-label', etiquetaAccesible);
    b.addEventListener('click', accion);
    return b;
}

function filaVacia(texto, clase = 'text-muted') {
    const td = el('td', `text-center py-4 ${clase}`, texto);
    td.colSpan = 6;
    const tr = el('tr');
    tr.appendChild(td);
    tbody.replaceChildren(tr);
}

function pintarResumen() {
    const r = resumenPersonal(personal);
    document.querySelectorAll('[data-cifra]').forEach(c => { c.textContent = String(r[c.dataset.cifra] ?? 0); });
}

function dibujar() {
    const visibles = filtrarPersonal(personal, {
        texto: $('buscarPersonal').value,
        tipo: $('filtroTipo').value,
        funcion: $('filtroFuncion').value,
        estado: $('filtroEstado').value
    });

    $('estadoLista').textContent = personal.length ? `${visibles.length} de ${personal.length} personas.` : '';

    if (personal.length === 0) return filaVacia('Todavía no tienes personal. Crea tu primer oficinista o usuario bus.');
    if (visibles.length === 0) return filaVacia('Nadie coincide con la búsqueda.');

    tbody.replaceChildren(...visibles.map(p => {
        const tr = el('tr');
        const nombre = `${p.nombres} ${p.apellidos}`.trim();
        if (p.estado !== 'activo') tr.className = 'table-secondary';

        const tdNombre = celda(nombre, 'Nombre', 'fw-semibold text-break');
        tdNombre.appendChild(el('div', 'small text-muted fw-normal', p.cedula));

        const tdDetalle = celda(detallePersonal(p), 'Ubicación o función', 'text-break');
        const pendiente = pendientePersonal(p);
        if (pendiente) {
            tdDetalle.textContent = '';
            const aviso = el('span', 'badge text-bg-warning', detallePersonal(p));
            aviso.title = pendiente;
            tdDetalle.appendChild(aviso);
        }

        const tdEstado = celda('', 'Estado');
        tdEstado.appendChild(el('span', `badge ${p.estado === 'activo' ? 'text-bg-success' : 'text-bg-secondary'}`,
            p.estado === 'activo' ? 'Activo' : 'Suspendido'));

        const acciones = el('div', 'd-flex flex-wrap gap-1 justify-content-end');
        const quitar = boton('Quitar', 'btn-outline-danger', () => void quitarPersona(p), `Quitar a ${nombre}`);
        if (p.tipo === 'bus' && p.buses) {
            quitar.disabled = true;
            quitar.title = `Está asignado al bus ${p.buses}. Cámbialo primero en Buses.`;
        }
        acciones.append(
            boton('Editar', 'btn-outline-primary', () => abrirFormulario(p.tipo === 'bus' ? 'editar-bus' : 'editar-oficinista', p), `Editar a ${nombre}`),
            boton(p.estado === 'activo' ? 'Suspender' : 'Activar', p.estado === 'activo' ? 'btn-outline-warning' : 'btn-outline-success',
                () => void cambiarEstado(p), `${p.estado === 'activo' ? 'Suspender' : 'Activar'} a ${nombre}`),
            quitar
        );
        const tdAcciones = celda('', 'Acciones', 'text-end');
        tdAcciones.appendChild(acciones);

        tr.append(tdNombre, celda(TIPOS_PERSONAL[p.tipo], 'Tipo'), tdDetalle,
            celda(p.tipo === 'bus' ? (p.buses || 'Sin bus') : '—', 'Bus asignado', 'small'), tdEstado, tdAcciones);
        return tr;
    }));
}

async function cargar() {
    const [ofi, bus] = await Promise.all([
        supabase.rpc('obtener_oficinistas_de_cooperativa', { p_cooperativa_id: cooperativaId }),
        supabase.rpc('obtener_usuarios_bus_de_cooperativa', { p_cooperativa_id: cooperativaId })
    ]);
    if (ofi.error) throw ofi.error;
    if (bus.error) throw bus.error;

    personal = unirPersonal(ofi.data, bus.data);
    pintarResumen();
    dibujar();
}

async function recargar() {
    try {
        await cargar();
    } catch (error) {
        console.error('No se pudo cargar el personal:', error);
        filaVacia(mensajeErrorPersonal(error), 'text-danger');
    }
}

/* ---------- Formulario ---------- */

function aplicarModo() {
    const visibles = camposDelFormulario(modo, campos.tipo.value);
    form.querySelectorAll('[data-grupo]').forEach(grupo => {
        grupo.hidden = !visibles.includes(grupo.dataset.grupo);
    });
    $('notaExistente').hidden = modo !== 'existente';
    $('tituloPersonal').textContent = tituloFormulario(modo, editando);
    btnGuardar.textContent = modo.startsWith('editar') ? 'Guardar cambios'
        : modo === 'existente' ? 'Asignar cuenta'
            : modo === 'nuevo-bus' ? 'Crear usuario bus' : 'Crear oficinista';
}

function abrirFormulario(nuevoModo, persona = null) {
    if (ocupado || !cooperativaId) return;

    modo = nuevoModo;
    editando = persona;
    form.reset();
    clave.reiniciar();
    mostrarErrores(form, {});
    errorPersonal.classList.add('d-none');

    if (persona) {
        campos.cedula.value = persona.cedula;
        campos.nombres.value = persona.nombres;
        campos.apellidos.value = persona.apellidos;
        campos.telefono.value = persona.telefono;
        campos.funcion.value = persona.funcion;
        campos.ubicacion.value = persona.ubicacion;
    }

    aplicarModo();
    modal.show();
}

const valores = () => Object.fromEntries(Object.entries(campos).map(([k, c]) => [k, c.value]));

/** Errores del formulario según lo que se hace (solo de los campos que se ven). */
function revisar(datos) {
    switch (modo) {
        case 'nuevo-oficinista': {
            const errores = revisarPersona({ ...datos, telefono: '' });
            const ubicacion = revisarUbicacion(datos.ubicacion);
            return ubicacion ? { ...errores, ubicacion } : errores;
        }
        case 'nuevo-bus':
            return revisarPersona(datos, { funcion: true });
        case 'existente':
            return revisarCuentaExistente(datos, { funcion: datos.tipo === 'bus', ubicacion: datos.tipo !== 'bus' });
        case 'editar-oficinista': {
            const ubicacion = revisarUbicacion(datos.ubicacion);
            return ubicacion ? { ubicacion } : {};
        }
        case 'editar-bus':
            return revisarPersona(datos, { cuenta: false, funcion: true });
        default:
            return {};
    }
}

async function guardar(datos) {
    if (modo === 'nuevo-oficinista' || modo === 'nuevo-bus') {
        const bus = modo === 'nuevo-bus';
        const { avisoTemporal } = await crearCuentaPersonal({
            datos: bus ? datos : { ...datos, telefono: '' },
            cooperativaId,
            rol: bus ? 'bus' : 'oficinista',
            ubicacion: bus ? null : limpiar(datos.ubicacion),
            funcion: bus ? datos.funcion : null,
            temporal: true
        });
        return avisoTemporal || `¡${bus ? 'Usuario bus' : 'Oficinista'} creado! Le llegará un código a su correo: entra con ese código y la contraseña temporal.` +
            (bus ? ' Ya puedes asignarlo a un bus en Buses.' : '');
    }

    if (modo === 'existente') {
        const bus = datos.tipo === 'bus';
        await asignarCuentaExistente({
            cedula: datos.cedula,
            email: datos.email,
            cooperativaId,
            rol: bus ? 'bus' : 'oficinista',
            ubicacion: bus ? null : limpiar(datos.ubicacion),
            funcion: bus ? datos.funcion : null
        });
        return `¡Cuenta asignada como ${bus ? 'usuario bus' : 'oficinista'} de tu cooperativa!`;
    }

    if (modo === 'editar-oficinista') {
        const { error } = await supabase.rpc('actualizar_ubicacion_oficinista', {
            p_perfil_id: editando.id, p_ubicacion: limpiar(datos.ubicacion)
        });
        if (error) throw error;
        return 'Ubicación actualizada.';
    }

    const { error } = await supabase.rpc('actualizar_usuario_bus', {
        p_perfil_id: editando.id,
        p_cedula: limpiar(datos.cedula),
        p_nombres: limpiar(datos.nombres),
        p_apellidos: limpiar(datos.apellidos),
        p_telefono: limpiar(datos.telefono) || null,
        p_funcion_bus: datos.funcion
    });
    if (error) throw error;
    return 'Datos actualizados.';
}

form.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    if (ocupado) return;
    errorPersonal.classList.add('d-none');

    const datos = valores();
    if (!mostrarErrores(form, revisar(datos))) return;

    ocupado = true;
    btnGuardar.disabled = true;
    const texto = btnGuardar.textContent;
    btnGuardar.textContent = 'Guardando...';

    try {
        const mensaje = await guardar(datos);
        modal.hide();
        mostrarAlerta(mensaje, /no se pudo/i.test(mensaje) ? 'warning' : 'success');
        await recargar();
    } catch (error) {
        console.error('No se pudo guardar:', error);
        errorPersonal.textContent = modo.startsWith('nuevo') ? mensajeErrorCuenta(error) : mensajeErrorPersonal(error);
        errorPersonal.classList.remove('d-none');
    } finally {
        ocupado = false;
        btnGuardar.disabled = false;
        btnGuardar.textContent = texto;
    }
});

campos.tipo.addEventListener('change', aplicarModo);

/* ---------- Suspender y quitar ---------- */

async function cambiarEstado(p) {
    if (ocupado) return;
    const nuevo = p.estado === 'activo' ? 'suspendido' : 'activo';
    const nombre = `${p.nombres} ${p.apellidos}`.trim();
    if (!confirm(`¿${nuevo === 'activo' ? 'Activar' : 'Suspender'} a ${nombre}?${nuevo === 'suspendido' ? ' No podrá entrar a MoviPass hasta que lo actives.' : ''}`)) return;

    ocupado = true;
    try {
        const { error } = await supabase.rpc(p.tipo === 'bus' ? 'cambiar_estado_usuario_bus' : 'cambiar_estado_oficinista',
            { p_perfil_id: p.id, p_estado: nuevo });
        if (error) throw error;
        mostrarAlerta('Estado actualizado.', 'success');
        await recargar();
    } catch (error) {
        mostrarAlerta(mensajeErrorPersonal(error), 'danger');
    } finally {
        ocupado = false;
    }
}

async function quitarPersona(p) {
    if (ocupado) return;
    const nombre = `${p.nombres} ${p.apellidos}`.trim();
    if (!confirm(`¿Quitar a ${nombre} de tu cooperativa? Su cuenta volverá a ser de cliente.`)) return;

    ocupado = true;
    try {
        const { error } = await supabase.rpc(p.tipo === 'bus' ? 'quitar_usuario_bus' : 'quitar_oficinista', { p_perfil_id: p.id });
        if (error) throw error;
        mostrarAlerta(`${nombre} ya no es parte de tu personal. Su cuenta vuelve a ser de cliente.`, 'success');
        await recargar();
    } catch (error) {
        mostrarAlerta(mensajeErrorPersonal(error), 'danger');
        await recargar();
    } finally {
        ocupado = false;
    }
}

/* ---------- Inicio ---------- */

limpiarAlEscribir(form);
campos.fecha_nacimiento.max = fechaMaximaNacimiento();
soloDigitos(campos.cedula);
soloDigitos(campos.telefono);
document.querySelectorAll('[data-nuevo]').forEach(b => b.addEventListener('click', () => abrirFormulario(b.dataset.nuevo)));
$('buscarPersonal').addEventListener('input', dibujar);
for (const id of ['filtroTipo', 'filtroFuncion', 'filtroEstado']) $(id).addEventListener('change', dibujar);

// Desde las direcciones antiguas (?tipo=oficinista|bus) se filtra por ese tipo.
$('filtroTipo').value = tipoDesdeUrl(window.location.search);

const rol = await exigirRoles(['cooperativa']);
if (rol) {
    try {
        cooperativaId = await obtenerMiCooperativa();
        if (!cooperativaId) {
            filaVacia('Tu cuenta no está asignada a una cooperativa. Contacta al superadministrador de MoviPass.', 'text-danger');
        } else {
            document.querySelectorAll('[data-nuevo]').forEach(b => { b.disabled = false; });
            await cargar();
        }
    } catch (error) {
        console.error('No se pudo cargar el personal:', error);
        filaVacia(mensajeErrorPersonal(error), 'text-danger');
    }
}
