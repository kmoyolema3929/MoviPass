// Despacho del día: el oficinista habilita cada viaje de hoy con chofer y,
// opcionalmente, controlador. Se proponen los habituales del bus; la regla de
// cruce/descanso/ciudad aplica a ambos. El viaje queda "pendiente de inicio".
import { supabase } from '../../js/supabaseClient.js';
import { exigirRoles } from '../../js/guardas.js';
import { obtenerContextoGestion } from '../../js/contextoUsuario.js';
import { mostrarAlerta } from '../../js/alertas.js';
import { formatearFecha, formatearHora } from '../../js/validaciones.js';
import { ponerOpciones } from '../../js/combos.js';
import { conBotonOcupado, limpiarAlEscribir, mostrarErrores } from '../../js/formularios.js';
import { mensajeErrorBase } from '../../js/erroresBase.js';
import {
    disponibilidadDespacho, estadoOperativo, motivoNoHabilitable, nombreCortoUsuarioBus, revisarUsuarioBus,
    textoBus, textoTipoViaje, textoUsuarioBus, usuariosPorFuncion, usuariosQueOperan
} from '../../js/reglasOperacion.js';
import { llegadaAprox, textoLlegada } from '../../js/duracionViaje.js';

const $ = (id) => document.getElementById(id);
const lista = $('listaViajes');

let cooperativas = [];
let despacho = { fecha: '', viajes: [], usuarios_bus: [] };
let habilitandoTodos = false;
let viajesPendientesChofer = new Set();

function el(etiqueta, clase, texto) {
    const nodo = document.createElement(etiqueta);
    if (clase) nodo.className = clase;
    if (texto !== undefined) nodo.textContent = texto;
    return nodo;
}

function cooperativaActual() {
    return $('cooperativa').value || cooperativas[0]?.id || '';
}

async function cargar() {
    const { data, error } = await supabase.rpc('despacho_del_dia', { p_cooperativa_id: cooperativaActual() });
    if (error) throw error;

    despacho = data ?? { fecha: '', viajes: [], usuarios_bus: [] };
    dibujar();
}

function dibujarResumen() {
    const viajes = despacho.viajes ?? [];
    const contar = (estado) => viajes.filter((v) => v.estado_operativo === estado).length;
    const porHabilitar = contar('programado');

    $('fechaDespacho').textContent = despacho.fecha ? formatearFecha(despacho.fecha) : '';
    $('resumenDespacho').textContent = viajes.length === 0
        ? 'Sin viajes hoy.'
        : `Viajes de hoy: ${viajes.length}. Por habilitar: ${porHabilitar} · Pendientes de inicio: ${contar('pendiente_inicio')} · `
          + `En curso: ${contar('en_curso')} · Finalizados: ${contar('finalizado')}.`;

    const btnTodos = $('btnHabilitarTodos');
    if (btnTodos) btnTodos.disabled = habilitandoTodos || porHabilitar === 0;
}

function dibujar() {
    dibujarResumen();
    lista.replaceChildren();

    const viajes = despacho.viajes ?? [];
    const usuarios = usuariosQueOperan(despacho.usuarios_bus);
    const choferes = usuariosPorFuncion(despacho.usuarios_bus, 'chofer');
    const controladores = usuariosPorFuncion(despacho.usuarios_bus, 'controlador');

    if (viajes.length === 0) {
        lista.appendChild(el('p', 'text-muted col-12', 'Hoy no hay viajes de tu cooperativa. Revisa la hoja de ruta.'));
        return;
    }

    if (usuarios.length === 0) {
        lista.appendChild(el('div', 'alert alert-warning col-12',
            'Tu cooperativa no tiene usuarios bus activos. Pide al gerente que los registre para poder habilitar los viajes.'));
    }

    viajes.forEach((viaje) => lista.appendChild(crearTarjeta(viaje, { choferes, controladores })));
}

function crearTarjeta(viaje, { choferes, controladores }) {
    const estado = estadoOperativo(viaje.estado_operativo);
    const columna = el('div', 'col-md-6 col-xl-4');
    const tarjeta = el('div', 'card shadow-sm h-100');
    const cuerpo = el('div', 'card-body d-flex flex-column');

    const cabecera = el('div', 'd-flex justify-content-between align-items-start gap-2 mb-2');
    if (viajesPendientesChofer.has(viaje.id)) tarjeta.classList.add('border', 'border-danger');
    const titulo = el('div');
    titulo.append(
        el('div', 'fs-4 fw-bold', formatearHora(viaje.hora)),
        el('div', 'fw-semibold', `${viaje.origen} → ${viaje.destino}`)
    );
    // Cambio 12: llegada aproximada (o que falta la duración en «Frecuencias»).
    const llegada = llegadaAprox(formatearHora(viaje.hora), viaje.duracion_minutos);
    titulo.appendChild(llegada
        ? el('div', 'small text-muted', textoLlegada(llegada))
        : el('div', 'small text-warning-emphasis', 'Sin duración: complétala en Frecuencias.'));
    cabecera.append(titulo, el('span', `badge ${estado.clase}`, estado.texto));

    const datos = el('ul', 'list-unstyled small mb-3');
    const controlador = viaje.controlador_bus ? ` · Controlador: ${nombreCortoUsuarioBus(viaje.controlador_bus)}` : '';
    [
        `Bus ${textoBus(viaje.bus)}${viaje.grupo ? ` · Grupo ${viaje.grupo}` : ''}`,
        `${textoTipoViaje(viaje.tipo)} · Boletos vendidos: ${viaje.boletos}`,
        viaje.usuario_bus ? `Chofer: ${nombreCortoUsuarioBus(viaje.usuario_bus)}${controlador}` : 'Sin chofer habilitado'
    ].forEach((texto) => datos.appendChild(el('li', '', texto)));

    cuerpo.append(cabecera, datos);

    const motivo = motivoNoHabilitable(viaje);
    if (motivo) {
        if (viajesPendientesChofer.has(viaje.id)) {
            cuerpo.appendChild(el('p', 'small text-danger fw-semibold mt-auto mb-0',
                'Pendiente: falta chofer asignado para habilitarlo.'));
        }
        cuerpo.appendChild(el('p', 'small text-muted mt-auto mb-0', motivo));

        // Cambio 4, parte 4.3: lo cobrado por el usuario bus en el camino.
        if (['en_curso', 'finalizado'].includes(viaje.estado_operativo)) {
            const enlace = el('a', 'btn btn-sm btn-outline-dark mt-2 align-self-start', 'Recaudación en ruta');
            enlace.href = `../usuario-bus/recaudacion.html?viaje=${encodeURIComponent(viaje.id)}`;
            cuerpo.appendChild(enlace);
        }
    } else {
        cuerpo.appendChild(crearFormulario(viaje, { choferes, controladores }));
    }

    tarjeta.appendChild(cuerpo);
    columna.appendChild(tarjeta);
    return columna;
}

function crearCampoUsuario(viaje, usuarios, { id, etiqueta, campo, campoBus, requerido, vacio, notaHabitual, notaNoDisponible, notaSinHabitual }) {
    const idCampo = `${id}-${viaje.id}`;
    const label = el('label', 'form-label small fw-semibold', etiqueta);
    label.htmlFor = idCampo;
    const select = el('select', 'form-select');
    select.id = idCampo;
    select.required = requerido;
    select.dataset.campo = campo;
    select.setAttribute('aria-describedby', `${idCampo}-error`);

    const disponibilidad = disponibilidadDespacho(viaje, usuarios, { campoUsuario: campo, campoBus });
    ponerOpciones(select, usuarios, {
        valor: (u) => u.id,
        texto: textoUsuarioBus,
        porDefecto: disponibilidad.porDefecto,
        unica: false,
        vacio
    });
    if (!requerido) select.insertAdjacentHTML('afterbegin', '<option value="">Sin asignar</option>');
    if (disponibilidad.porDefecto) select.value = disponibilidad.porDefecto;
    else if (!requerido) select.value = viaje?.[campo]?.id ?? '';

    for (const { usuario, motivo } of disponibilidad.ocupados) {
        const opcion = [...select.options].find((o) => o.value === usuario.id);
        if (!opcion) continue;
        opcion.disabled = true;
        opcion.textContent = `${textoUsuarioBus(usuario)} — ${motivo}`;
    }

    const aviso = el('div', 'invalid-feedback');
    aviso.id = `${idCampo}-error`;
    aviso.dataset.error = campo;

    const habitual = viaje.bus?.[campoBus];
    const nota = el('div', 'form-text', !habitual ? notaSinHabitual
        : viaje.no_disponibles?.[habitual] ? notaNoDisponible : notaHabitual);

    const extras = [];
    if (disponibilidad.cruceActual) {
        extras.push(el('div', 'alert alert-warning small py-2 px-3 mt-2 mb-0',
            `La asignación actual se cruza con otro viaje: ${disponibilidad.cruceActual}`));
    }
    if (disponibilidad.ocupados.length) {
        const detalle = el('details', 'mp-despacho__ocupados small mt-2');
        detalle.appendChild(el('summary', '', `No disponibles (${disponibilidad.ocupados.length})`));
        const listaOcupados = el('ul', 'mb-0 ps-3');
        disponibilidad.ocupados.forEach(({ usuario, motivo: m }) => {
            const li = el('li');
            li.append(el('strong', '', textoUsuarioBus(usuario)), document.createTextNode(`: ${m}`));
            listaOcupados.appendChild(li);
        });
        detalle.appendChild(listaOcupados);
        extras.push(detalle);
    }

    return { label, select, aviso, nota, extras, disponibilidad };
}

function crearFormulario(viaje, { choferes, controladores }) {
    const form = el('form', 'mt-auto');
    form.noValidate = true;

    const chofer = crearCampoUsuario(viaje, choferes, {
        id: 'chofer', etiqueta: 'Chofer *', campo: 'usuario_bus', campoBus: 'usuario_bus_id', requerido: true,
        vacio: 'No hay choferes activos',
        notaHabitual: 'Por defecto, el chofer habitual de este bus. * Campo obligatorio',
        notaNoDisponible: 'El chofer habitual de este bus no está disponible: elige otro chofer. * Campo obligatorio',
        notaSinHabitual: 'Este bus no tiene chofer habitual: elige un chofer. * Campo obligatorio'
    });
    if (viajesPendientesChofer.has(viaje.id)) {
        chofer.select.classList.add('is-invalid');
        chofer.aviso.textContent = 'Elige un chofer para habilitar este viaje.';
        chofer.select.dataset.habilitarTodosFalta = 'si';
    }
    const controlador = crearCampoUsuario(viaje, controladores, {
        id: 'controlador', etiqueta: 'Controlador (opcional)', campo: 'controlador_bus', campoBus: 'controlador_bus_id', requerido: false,
        vacio: 'No hay controladores activos',
        notaHabitual: 'Por defecto, el controlador habitual de este bus. Puedes dejarlo sin asignar.',
        notaNoDisponible: 'El controlador habitual de este bus no está disponible: elige otro o déjalo sin asignar.',
        notaSinHabitual: 'Este bus no tiene controlador habitual. Puedes dejarlo sin asignar.'
    });

    const acciones = el('div', 'd-flex flex-wrap gap-2 mt-3');
    const habilitado = viaje.estado_operativo === 'pendiente_inicio';
    const btnHabilitar = el('button', 'btn btn-primary flex-grow-1', habilitado ? 'Guardar cambios' : 'Habilitar viaje');
    btnHabilitar.type = 'submit';
    acciones.appendChild(btnHabilitar);

    if (habilitado) {
        const btnQuitar = el('button', 'btn btn-outline-danger', 'Quitar habilitación');
        btnQuitar.type = 'button';
        btnQuitar.addEventListener('click', () => quitar(viaje, btnQuitar));
        acciones.appendChild(btnQuitar);
    }

    form.append(
        chofer.label, chofer.select, chofer.aviso, chofer.nota, ...chofer.extras,
        el('div', 'mt-3'),
        controlador.label, controlador.select, controlador.aviso, controlador.nota, ...controlador.extras,
        acciones
    );
    limpiarAlEscribir(form);

    form.addEventListener('submit', (evento) => {
        evento.preventDefault();
        const errores = {
            usuario_bus: revisarUsuarioBus(chofer.select.value, choferes, viaje.no_disponibles, { requerido: true, etiqueta: 'chofer' }),
            controlador_bus: revisarUsuarioBus(controlador.select.value, controladores, viaje.no_disponibles, { requerido: false, etiqueta: 'controlador' })
        };
        if (chofer.select.value && chofer.select.value === controlador.select.value) {
            errores.controlador_bus = 'El chofer y el controlador no pueden ser la misma persona.';
        }
        if (!mostrarErrores(form, errores)) return;
        habilitar(viaje, chofer.select.value, controlador.select.value || null, btnHabilitar, form);
    });

    return form;
}

async function habilitar(viaje, usuarioBusId, controladorBusId, boton, form) {
    await conBotonOcupado(boton, 'Guardando...', async () => {
        const { error } = await supabase.rpc('habilitar_viaje', {
            p_viaje_id: viaje.id,
            p_usuario_bus_id: usuarioBusId,
            p_controlador_bus_id: controladorBusId
        });

        if (error) {
            console.error('No se pudo habilitar el viaje:', error);
            mostrarErrores(form, { usuario_bus: mensajeErrorBase(error, 'habilitar el viaje') });
            return;
        }

        const usuario = despacho.usuarios_bus.find((u) => u.id === usuarioBusId);
        const controlador = despacho.usuarios_bus.find((u) => u.id === controladorBusId);
        const detalle = controlador ? `${textoUsuarioBus(usuario)} y ${textoUsuarioBus(controlador)}` : textoUsuarioBus(usuario);
        mostrarAlerta(`Viaje de las ${formatearHora(viaje.hora)} habilitado a ${detalle}. Queda pendiente de inicio.`, 'success');
        await recargar();
    });
}

function viajesPorHabilitar() {
    return (despacho.viajes ?? []).filter((v) => v.estado_operativo === 'programado');
}

async function habilitarTodos() {
    const btn = $('btnHabilitarTodos');
    const pendientes = viajesPorHabilitar();
    if (habilitandoTodos || pendientes.length === 0 || !btn) return;

    habilitandoTodos = true;
    btn.disabled = true;
    const textoOriginal = btn.innerHTML;
    btn.textContent = 'Habilitando...';

    const sinChofer = [];
    const habilitados = [];
    const errores = [];
    viajesPendientesChofer = new Set();

    for (const viaje of pendientes) {
        const choferSelect = $(`chofer-${viaje.id}`);
        const controladorSelect = $(`controlador-${viaje.id}`);
        const choferId = choferSelect?.value ?? '';
        const controladorId = controladorSelect?.value || null;
        const choferes = usuariosPorFuncion(despacho.usuarios_bus, 'chofer');
        const controladores = usuariosPorFuncion(despacho.usuarios_bus, 'controlador');
        const problemaChofer = revisarUsuarioBus(choferId, choferes, viaje.no_disponibles, {
            requerido: true, etiqueta: 'chofer'
        });
        const problemaControlador = revisarUsuarioBus(controladorId ?? '', controladores, viaje.no_disponibles, {
            requerido: false, etiqueta: 'controlador'
        });
        const mismoUsuario = choferId && choferId === controladorId;

        if (problemaChofer || problemaControlador || mismoUsuario) {
            const razones = [];
            if (problemaChofer) razones.push(problemaChofer);
            if (problemaControlador) razones.push(problemaControlador);
            if (mismoUsuario) razones.push('El chofer y el controlador no pueden ser la misma persona.');
            sinChofer.push({ viaje, razones });
            if (problemaChofer) viajesPendientesChofer.add(viaje.id);
            continue;
        }

        try {
            const { error } = await supabase.rpc('habilitar_viaje', {
                p_viaje_id: viaje.id,
                p_usuario_bus_id: choferId,
                p_controlador_bus_id: controladorId
            });
            if (error) throw error;

            const chofer = despacho.usuarios_bus.find((u) => u.id === choferId);
            const controlador = despacho.usuarios_bus.find((u) => u.id === controladorId);
            habilitados.push({
                viaje,
                detalle: controlador
                    ? `${textoUsuarioBus(chofer)} y ${textoUsuarioBus(controlador)}`
                    : textoUsuarioBus(chofer)
            });
        } catch (error) {
            console.error('No se pudo habilitar el viaje en lote:', error);
            errores.push({ viaje, mensaje: mensajeErrorBase(error, 'habilitar el viaje') });
        }
    }

    try {
        await recargar();
    } finally {
        habilitandoTodos = false;
        if ($('btnHabilitarTodos')) $('btnHabilitarTodos').disabled = viajesPorHabilitar().length === 0;
        btn.innerHTML = textoOriginal;
    }

    const partes = [`Se habilitaron ${habilitados.length} de ${pendientes.length} viajes.`];
    if (habilitados.length) {
        partes.push('Habilitados: ' + habilitados.map(h => `${formatearHora(h.viaje.hora)} (${h.detalle})`).join(', ') + '.');
    }
    if (sinChofer.length) {
        partes.push(`Quedaron ${sinChofer.length} pendientes por chofer/controlador: ` + sinChofer.map(p =>
            `${formatearHora(p.viaje.hora)}: ${p.razones.join(' ')}`).join(' | ') + '.');
    }
    if (errores.length) {
        partes.push(`Fallaron ${errores.length} por un error de base: ` + errores.map(e =>
            `${formatearHora(e.viaje.hora)}: ${e.mensaje}`).join(' | ') + '.');
    }
    mostrarAlerta(partes.join(' '), sinChofer.length || errores.length ? 'warning' : 'success');
}

async function quitar(viaje, boton) {
    if (!confirm(`¿Quitar la habilitación del viaje de las ${formatearHora(viaje.hora)}? El usuario bus ya no lo verá.`)) return;

    await conBotonOcupado(boton, 'Quitando...', async () => {
        const { error } = await supabase.rpc('quitar_habilitacion', { p_viaje_id: viaje.id });

        if (error) {
            console.error('No se pudo quitar la habilitación:', error);
            mostrarAlerta(mensajeErrorBase(error, 'quitar la habilitación'), 'danger');
            return;
        }

        mostrarAlerta('Se quitó la habilitación. El viaje vuelve a "Programado".', 'success');
        await recargar();
    });
}

async function recargar() {
    try {
        await cargar();
    } catch (error) {
        console.error('Error al cargar el despacho:', error);
        lista.replaceChildren(el('p', 'text-danger col-12', 'No se pudieron cargar los viajes de hoy.'));
        mostrarAlerta(mensajeErrorBase(error, 'cargar los viajes de hoy'), 'danger');
    }
}

$('btnActualizar').addEventListener('click', recargar);
$('btnHabilitarTodos')?.addEventListener('click', () => habilitarTodos());
$('cooperativa').addEventListener('change', recargar);

async function iniciar() {
    const rol = await exigirRoles(['oficinista']);
    if (!rol) return;
    // Cambio 1: el menú del rol (diseno.js) lleva a cada panel; ya no hay «Volver».

    try {
        ({ cooperativas } = await obtenerContextoGestion());

        if (cooperativas.length === 0) {
            lista.replaceChildren(el('p', 'text-danger col-12',
                'Tu cuenta aún no está asignada a una cooperativa. Contacta al superadministrador de MoviPass.'));
            return;
        }

        ponerOpciones($('cooperativa'), cooperativas, { valor: (c) => c.id, texto: (c) => c.nombre });
        $('filaCooperativa').classList.toggle('d-none', cooperativas.length < 2);

        await recargar();
        // Los estados cambian cuando el usuario bus inicia o termina; no se
        // recarga mientras el oficinista está eligiendo en un formulario.
        setInterval(() => {
            if (!lista.contains(document.activeElement)) recargar();
        }, 60000);
    } catch (error) {
        console.error('Error al iniciar el despacho:', error);
        mostrarAlerta(mensajeErrorBase(error, 'cargar el despacho'), 'danger');
    }
}

iniciar();
