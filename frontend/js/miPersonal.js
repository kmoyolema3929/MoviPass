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
    limpiar, mensajeCuentaCreada, mensajeErrorCuenta, mensajeErrorPersonal, revisarCuentaExistente, revisarGerenteNuevo,
    revisarPersona, revisarUbicacion
} from './personal.js';
import { obtenerSesion } from './auth.js';
import { fechaMaximaNacimiento } from './reglasCuenta.js';
import { limpiarAlEscribir, mostrarErrores, soloDigitos, validarEnVivo } from './formularios.js';
import { prepararContrasenaTemporal } from './campoContrasenaTemporal.js';
import { iniciales } from './marcaCooperativa.js';
import { urlFotoPerfil } from './diseno.js';
import { abrirVentanaEstado } from './ventanaEstado.js';
import { prepararSiguientePaso, revisarSiguientePaso } from './siguientePaso.js';
import {
    TIPOS_PERSONAL, accionesPersonal, camposDelFormulario, detallePersonal, filtrarPersonal, pendientePersonal, resumenPersonal,
    formularioDesdeHash, tipoDesdeUrl, tituloFormulario, unirPersonal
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
let miId = null;
let fotos = new Map();
let personal = [];
let modo = 'nuevo-oficinista';
let editando = null;
let ocupado = false;
let enVivo = null; // validación en vivo (cambio 12)

/* ---------- Lista ---------- */

function el(etiqueta, clase = '', texto) {
    const e = document.createElement(etiqueta);
    if (clase) e.className = clase;
    if (texto !== undefined) e.textContent = texto;
    return e;
}

/** Foto de la persona (o sus iniciales). Decorativa: el nombre va al lado. */
function avatar(p, nombre) {
    const caja = el('span', 'mp-avatar mp-avatar--sm');
    caja.setAttribute('aria-hidden', 'true');
    const texto = iniciales(nombre);
    const url = fotos.get(p.id);
    if (url) {
        const img = el('img');
        img.alt = '';
        img.addEventListener('error', () => { caja.textContent = texto; }, { once: true });
        img.src = url;
        caja.appendChild(img);
    } else {
        caja.textContent = texto;
    }
    return caja;
}

/**
 * URLs firmadas de las fotos del personal (id -> url). Son opcionales: si
 * fallan, la tabla se queda con las iniciales.
 */
async function cargarFotos() {
    try {
        const { data, error } = await supabase.rpc('fotos_de_mi_personal', { p_cooperativa_id: cooperativaId });
        if (error) throw error;
        const pares = await Promise.all((data ?? []).map(async f => {
            try {
                return [f.perfil_id, await urlFotoPerfil(f.foto_ruta)];
            } catch {
                return null;
            }
        }));
        fotos = new Map(pares.filter(Boolean));
        dibujar();
    } catch (error) {
        console.warn('No se pudieron cargar las fotos del personal:', error);
    }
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

        const tdNombre = celda('', 'Nombre');
        const textos = el('div', 'min-w-0');
        textos.append(el('div', 'fw-semibold text-break', nombre), el('div', 'small text-muted', p.cedula));
        const fila = el('div', 'd-flex align-items-center gap-2');
        fila.append(avatar(p, nombre), textos);
        tdNombre.appendChild(fila);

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
        // Cambio 12: a los gerentes (y a sí mismo) no los edita, suspende ni quita.
        const permitido = accionesPersonal(p, miId);
        if (permitido.nota) acciones.appendChild(el('span', 'small text-muted', permitido.nota));
        if (permitido.editar) {
            acciones.appendChild(boton('Editar', 'btn-outline-primary',
                () => abrirFormulario(p.tipo === 'bus' ? 'editar-bus' : 'editar-oficinista', p), `Editar a ${nombre}`));
        }
        if (permitido.estado) {
            acciones.appendChild(boton(p.estado === 'activo' ? 'Suspender' : 'Activar', p.estado === 'activo' ? 'btn-outline-warning' : 'btn-outline-success',
                () => void cambiarEstado(p), `${p.estado === 'activo' ? 'Suspender' : 'Activar'} a ${nombre}`));
        }
        if (permitido.quitar) {
            const quitar = boton('Quitar', 'btn-outline-danger', () => void quitarPersona(p), `Quitar a ${nombre}`);
            if (p.tipo === 'bus' && p.buses) {
                quitar.disabled = true;
                quitar.title = `Está asignado al bus ${p.buses}. Cámbialo primero en Buses.`;
            }
            acciones.appendChild(quitar);
        }
        const tdAcciones = celda('', 'Acciones', 'text-end');
        tdAcciones.appendChild(acciones);

        tr.append(tdNombre, celda(TIPOS_PERSONAL[p.tipo], 'Tipo'), tdDetalle,
            celda(p.tipo === 'bus' ? (p.buses || 'Sin bus') : '—', 'Bus asignado', 'small'), tdEstado, tdAcciones);
        return tr;
    }));
}

async function cargar() {
    const [ofi, bus, ger] = await Promise.all([
        supabase.rpc('obtener_oficinistas_de_cooperativa', { p_cooperativa_id: cooperativaId }),
        supabase.rpc('obtener_usuarios_bus_de_cooperativa', { p_cooperativa_id: cooperativaId }),
        supabase.rpc('obtener_gerentes_de_cooperativa', { p_cooperativa_id: cooperativaId })
    ]);
    if (ofi.error) throw ofi.error;
    if (bus.error) throw bus.error;
    if (ger.error) throw ger.error;

    personal = unirPersonal(ofi.data, bus.data, ger.data);
    pintarResumen();
    dibujar();
    void cargarFotos();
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
    $('notaGerente').hidden = modo !== 'nuevo-gerente';
    $('tituloPersonal').textContent = tituloFormulario(modo, editando);
    btnGuardar.textContent = modo.startsWith('editar') ? 'Guardar cambios'
        : modo === 'existente' ? 'Asignar cuenta'
            : modo === 'nuevo-bus' ? 'Crear usuario bus'
                : modo === 'nuevo-gerente' ? 'Crear gerente' : 'Crear oficinista';
}

function abrirFormulario(nuevoModo, persona = null) {
    if (ocupado || !cooperativaId) return;

    modo = nuevoModo;
    editando = persona;
    form.reset();
    clave.reiniciar();
    enVivo?.reiniciar();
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
        case 'nuevo-gerente':
            return revisarGerenteNuevo(datos);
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
    // Cambio 12: otro gerente de la cooperativa, con lo mínimo y contraseña
    // temporal; la cédula y la fecha las completa él en su primer ingreso.
    // Cambio 12: las cuentas nuevas quedan con el correo ya confirmado
    // (confirmar_correo_personal); el mensaje muestra el correo bien visible.
    if (modo === 'nuevo-gerente') {
        const creada = await crearCuentaPersonal({
            datos, cooperativaId, rol: 'cooperativa', temporal: true
        });
        return mensajeCuentaCreada({
            ...creada,
            inicio: '¡Gerente creado!',
            extra: 'En su primer ingreso cambiará la contraseña y completará su cédula y fecha de nacimiento.'
        });
    }

    if (modo === 'nuevo-oficinista' || modo === 'nuevo-bus') {
        const bus = modo === 'nuevo-bus';
        const creada = await crearCuentaPersonal({
            datos: bus ? datos : { ...datos, telefono: '' },
            cooperativaId,
            rol: bus ? 'bus' : 'oficinista',
            ubicacion: bus ? null : limpiar(datos.ubicacion),
            funcion: bus ? datos.funcion : null,
            temporal: true
        });
        return mensajeCuentaCreada({
            ...creada,
            inicio: `¡${bus ? 'Usuario bus' : 'Oficinista'} creado!`,
            extra: bus ? 'Ya puedes asignarlo a un bus en Buses.' : ''
        });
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
        if (typeof mensaje === 'string') {
            mostrarAlerta(mensaje, /no se pudo/i.test(mensaje) ? 'warning' : 'success');
        } else {
            // Cuenta nueva: se queda en pantalla hasta cerrarla (hay que entregar el correo).
            mostrarAlerta(mensaje.texto, mensaje.tipo, { destacado: mensaje.destacado, duracion: 0 });
        }
        await recargar();
        void revisarSiguientePaso(); // cambio 12: paso «Personal» de la configuración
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

// Cambio 12: la misma ventana y la misma función de la base que usa el
// superadministrador (cambiar_estado_cuenta), con motivo al suspender.
async function cambiarEstado(p) {
    if (ocupado) return;
    const suspender = p.estado === 'activo';
    const nombre = `${p.nombres} ${p.apellidos}`.trim();

    ocupado = true;
    try {
        const hecho = await abrirVentanaEstado({
            accion: suspender ? 'suspender' : 'activar',
            titulo: suspender ? 'Suspender cuenta' : 'Activar cuenta',
            datos: [['Nombre', nombre], ['Tipo', TIPOS_PERSONAL[p.tipo]], ['Cédula', p.cedula]],
            avisos: suspender
                ? ['No podrá entrar a MoviPass hasta que lo actives. Si tiene la sesión abierta, se cerrará en su siguiente acción.']
                : [],
            accionError: suspender ? 'suspender la cuenta' : 'activar la cuenta',
            alConfirmar: async motivo => {
                const { error } = await supabase.rpc('cambiar_estado_cuenta', {
                    p_usuario_id: p.id, p_estado: suspender ? 'suspendido' : 'activo', p_motivo: motivo
                });
                if (error) throw error;
            }
        });
        if (!hecho) return;
        mostrarAlerta(`La cuenta de ${nombre} ${suspender ? 'quedó suspendida' : 'está activa otra vez'}.`, 'success');
        await recargar();
        // Activar a un oficinista o usuario bus puede completar el paso «Personal».
        if (!suspender) void revisarSiguientePaso();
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
// Cambio 12: cada error junto a su campo al salir de él (las mismas reglas del envío).
enVivo = validarEnVivo(form, () => revisar(valores()));
document.querySelectorAll('[data-nuevo]').forEach(b => b.addEventListener('click', () => abrirFormulario(b.dataset.nuevo)));
$('buscarPersonal').addEventListener('input', dibujar);
for (const id of ['filtroTipo', 'filtroFuncion', 'filtroEstado']) $(id).addEventListener('change', dibujar);

// Desde las direcciones antiguas (?tipo=oficinista|bus) se filtra por ese tipo.
$('filtroTipo').value = tipoDesdeUrl(window.location.search);

const rol = await exigirRoles(['cooperativa']);
if (rol) {
    void prepararSiguientePaso(rol); // cambio 12: aviso «¡Listo! Siguiente…» la primera vez
    try {
        cooperativaId = await obtenerMiCooperativa();
        miId = (await obtenerSesion())?.user?.id ?? null;
        if (!cooperativaId) {
            filaVacia('Tu cuenta no está asignada a una cooperativa. Contacta al superadministrador de MoviPass.', 'text-danger');
        } else {
            document.querySelectorAll('[data-nuevo]').forEach(b => { b.disabled = false; });
            await cargar();
            // Cambio 12: desde «Configura tu cooperativa» (personal.html#nuevo-oficinista
            // o #nuevo-bus) se abre ese formulario.
            const formulario = formularioDesdeHash(window.location.hash);
            if (formulario) abrirFormulario(formulario);
        }
    } catch (error) {
        console.error('No se pudo cargar el personal:', error);
        filaVacia(mensajeErrorPersonal(error), 'text-danger');
    }
}
