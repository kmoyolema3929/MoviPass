// frontend/js/asistenteCooperativa.js
// Ventana de la cooperativa del superadministrador (cambio 12). Antes vivía
// en cooperativas.js (cooperativa/cooperativas.html); ahora la usa el panel
// (administrador/index.html, pestaña «Cooperativas»). Un solo formulario para
// tres cosas:
//  - Nueva cooperativa: 3 pasos (cooperativa -> usuario de la cooperativa
//    (gerente) con contraseña temporal -> confirmar). Si la cooperativa se
//    crea pero el usuario no (por ejemplo, correo repetido), se corrige y se
//    vuelve a intentar solo el usuario.
//  - Editar: solo el paso 1.
//  - Asignar usuario: a una cooperativa sin gerente activo, el mismo paso 2
//    (Nombre, Apellido, Correo y Contraseña temporal) y confirmar.
// El gerente completa su cédula y fecha de nacimiento en su primer ingreso.
// Las reglas están en reglasCooperativa.js y personal.js; la base las repite.

import { supabase } from './supabaseClient.js';
import { mostrarAlerta } from './alertas.js';
import { cooperativaParaGuardar, revisarCooperativa } from './reglasCooperativa.js';
import { crearCuentaPersonal } from './cuentasPersonal.js';
import { TEXTO_ENTREGA, mensajeCuentaCreada, mensajeErrorCuenta, revisarGerenteNuevo } from './personal.js';
import { mensajeErrorBase } from './erroresBase.js';
import { limpiarAlEscribir, mostrarErrores as marcarErrores, soloDigitos, validarEnVivo } from './formularios.js';
import { MAXIMO_DIGITOS } from './validaciones.js';
import { prepararContrasenaTemporal } from './campoContrasenaTemporal.js';
import { COLUMNAS_SUSPENSION_COOPERATIVA } from './estadoCooperativa.js';

export const COLUMNAS_COOPERATIVA = `id, nombre, ruc, direccion, telefono, estado, ${COLUMNAS_SUSPENSION_COOPERATIVA}`;

/** Mensaje claro para los errores de la base (sin textos técnicos). */
export function textoErrorCooperativa(error) {
    if (error?.code === '23505') return 'Ya existe una cooperativa con ese RUC.';
    if (error?.code === '23503') return 'La cooperativa tiene registros relacionados (buses, frecuencias o personal) y no se puede eliminar. Suspéndela.';
    if (error?.code === 'PGRST116') return 'No se encontró el registro o no tienes permiso para modificarlo.';
    return mensajeErrorBase(error);
}

/** El disparador validar_cooperativa dice en su mensaje qué campo falló. */
function campoDelError(error) {
    const texto = mensajeErrorBase(error);
    const campo = /RUC/i.test(texto) ? 'ruc'
        : /dirección/i.test(texto) ? 'direccion'
            : /teléfono/i.test(texto) ? 'telefono'
                : 'nombre';
    return { [campo]: texto };
}

function el(etiqueta, clase = '', texto) {
    const e = document.createElement(etiqueta);
    if (clase) e.className = clase;
    if (texto !== undefined) e.textContent = texto;
    return e;
}

/**
 * Conecta la ventana (#modalCooperativa) de la página.
 * @param {object} opciones
 * @param {(cambio: {tipo: 'creada'|'editada'|'asignada'|'sin-usuario', cooperativa: object}) => void|Promise<void>} opciones.alCambiar
 *        Se llama después de guardar (la página vuelve a cargar su lista).
 * @returns {{abrirNueva: Function, abrirEditar: Function, abrirAsignarUsuario: Function, ocupado: () => boolean}}
 */
export function prepararAsistenteCooperativa({ alCambiar }) {
    const $ = id => document.getElementById(id);
    const formulario = $('formCooperativa');
    const modal = bootstrap.Modal.getOrCreateInstance($('modalCooperativa'));
    const btnGuardar = $('btnGuardar');
    const btnAtras = $('btnAtras');
    const errorFormulario = $('errorFormulario');

    const campoCoop = { nombre: $('nombre'), ruc: $('ruc'), direccion: $('direccion'), telefono: $('telefono') };
    // Cambio 12: solo lo mínimo; la cédula y la fecha las completa el gerente.
    const campoGerente = { nombres: $('gNombres'), apellidos: $('gApellidos'), email: $('gCorreo'), password: $('gClave') };
    const clave = prepararContrasenaTemporal(campoGerente.password);

    let ocupado = false;
    let modo = 'nueva';     // 'nueva' (3 pasos), 'editar' (paso 1) o 'asignar' (pasos 2 y 3)
    let paso = 1;
    let creadaId = null;    // cooperativa ya creada (asignar, o si falló el usuario)
    let nombreCoop = '';
    let enVivo = null;      // validación en vivo (se conecta al final)

    const valores = campos => Object.fromEntries(Object.entries(campos).map(([k, c]) => [k, c.value]));

    function mostrarErrorGeneral(texto) {
        errorFormulario.textContent = texto;
        errorFormulario.classList.toggle('d-none', !texto);
    }

    function bloquear(valor) {
        ocupado = valor;
        btnGuardar.disabled = valor;
        btnAtras.disabled = valor;
    }

    function textoBoton(numero) {
        if (modo === 'editar') return 'Guardar cambios';
        if (numero < 3) return 'Siguiente';
        return creadaId ? 'Crear usuario' : 'Crear cooperativa y usuario';
    }

    function irAlPaso(numero) {
        paso = numero;
        formulario.querySelectorAll('[data-paso-contenido]').forEach(zona => {
            zona.hidden = Number(zona.dataset.pasoContenido) !== numero;
        });
        formulario.querySelectorAll('#pasos li').forEach(li => {
            const n = Number(li.dataset.paso);
            li.classList.toggle('hecho', n < numero);
            if (n === numero) li.setAttribute('aria-current', 'step');
            else li.removeAttribute('aria-current');
        });

        // Los pasos se ven al crear una cooperativa nueva.
        $('pasos').hidden = modo !== 'nueva';
        btnAtras.hidden = modo === 'editar' || numero === 1 || (numero === 2 && creadaId);
        btnGuardar.textContent = textoBoton(numero);

        // Con la cooperativa ya creada, sus datos no se cambian aquí.
        Object.values(campoCoop).forEach(c => { c.readOnly = Boolean(creadaId); });

        const primero = formulario.querySelector(`[data-paso-contenido="${numero}"] input:not([readonly])`);
        primero?.focus();
    }

    function limpiarFormulario() {
        formulario.reset();
        clave.reiniciar();
        $('cooperativaId').value = '';
        creadaId = null;
        nombreCoop = '';
        enVivo?.reiniciar();
        marcarErrores(formulario, {});
        mostrarErrorGeneral('');
    }

    function ponerCooperativa(c) {
        $('cooperativaId').value = c.id;
        campoCoop.nombre.value = c.nombre ?? '';
        campoCoop.ruc.value = c.ruc ?? '';
        campoCoop.direccion.value = c.direccion ?? '';
        campoCoop.telefono.value = c.telefono ?? '';
        nombreCoop = c.nombre ?? '';
    }

    function abrirNueva() {
        if (ocupado) return;
        modo = 'nueva';
        limpiarFormulario();
        $('tituloModal').textContent = 'Nueva cooperativa';
        irAlPaso(1);
        modal.show();
    }

    function abrirEditar(c) {
        if (ocupado || !c) return;
        modo = 'editar';
        limpiarFormulario();
        ponerCooperativa(c);
        $('tituloModal').textContent = `Editar ${c.nombre}`;
        irAlPaso(1);
        modal.show();
    }

    /** Cambio 12: usuario (gerente) para una cooperativa sin gerente activo. */
    function abrirAsignarUsuario(c) {
        if (ocupado || !c) return;
        modo = 'asignar';
        limpiarFormulario();
        ponerCooperativa(c);
        creadaId = c.id;
        $('tituloModal').textContent = `Asignar usuario a ${c.nombre}`;
        irAlPaso(2);
        modal.show();
    }

    function pintarResumen() {
        const coop = cooperativaParaGuardar(valores(campoCoop));
        const g = valores(campoGerente);
        const datos = [
            ...(modo === 'asignar'
                ? [['Cooperativa', nombreCoop]]
                : [['Cooperativa', coop.nombre], ['RUC', coop.ruc], ['Dirección', coop.direccion], ['Teléfono', coop.telefono]]),
            ['Gerente', `${g.nombres.trim()} ${g.apellidos.trim()}`], ['Correo', g.email.trim()],
            ['Contraseña', clave.generada() ? 'Temporal (generada)' : 'Temporal (escrita)']
        ];
        // Cambio 12: el correo, bien visible (es su usuario), y qué entregarle.
        $('resumenNueva').replaceChildren(...datos.flatMap(([n, v]) =>
            [el('dt', 'col-4', n), el('dd', `col-8 text-break${n === 'Correo' ? ' fw-bold fs-6' : ''}`, v)]));
        $('avisoEntrega').textContent = TEXTO_ENTREGA;
    }

    async function guardarEdicion() {
        const id = $('cooperativaId').value;
        bloquear(true);
        try {
            const { data, error } = await supabase.from('cooperativas')
                .update(cooperativaParaGuardar(valores(campoCoop))).eq('id', id).select(COLUMNAS_COOPERATIVA).single();
            if (error) throw error;
            modal.hide();
            mostrarAlerta('Cooperativa actualizada.', 'success');
            await alCambiar({ tipo: 'editada', cooperativa: data });
        } catch (error) {
            if (error?.code === '23505') marcarErrores(formulario, { ruc: textoErrorCooperativa(error) });
            else if (['23514', 'P0001'].includes(error?.code)) marcarErrores(formulario, campoDelError(error));
            else mostrarErrorGeneral(textoErrorCooperativa(error));
        } finally {
            bloquear(false);
            btnGuardar.textContent = textoBoton(paso);
        }
    }

    async function crearCooperativaYUsuario() {
        bloquear(true);
        btnGuardar.textContent = 'Creando...';
        const asignando = modo === 'asignar';

        try {
            // 1. La cooperativa (si no existe: nueva y sin un intento anterior).
            if (!creadaId) {
                const { data, error } = await supabase.from('cooperativas')
                    .insert(cooperativaParaGuardar(valores(campoCoop))).select(COLUMNAS_COOPERATIVA).single();
                if (error) {
                    irAlPaso(1);
                    if (error.code === '23505') marcarErrores(formulario, { ruc: textoErrorCooperativa(error) });
                    else if (['23514', 'P0001'].includes(error.code)) marcarErrores(formulario, campoDelError(error));
                    else mostrarErrorGeneral(textoErrorCooperativa(error));
                    return;
                }
                creadaId = data.id;
                nombreCoop = data.nombre;
                await alCambiar({ tipo: 'sin-usuario', cooperativa: data });
            }

            // 2. El usuario de la cooperativa (gerente), con contraseña temporal.
            try {
                // Cambio 12: queda con el correo ya confirmado (confirmar_correo_personal).
                const { correo, avisoTemporal, avisoCorreo } = await crearCuentaPersonal({
                    datos: valores(campoGerente),
                    cooperativaId: creadaId,
                    rol: 'cooperativa',
                    temporal: true
                });
                const cooperativa = { id: creadaId, nombre: nombreCoop };
                modal.hide();
                const mensaje = mensajeCuentaCreada({
                    inicio: asignando ? `¡Usuario asignado a ${nombreCoop}!` : '¡Cooperativa y usuario creados!',
                    correo, avisoTemporal, avisoCorreo,
                    extra: 'En su primer ingreso cambiará la contraseña y completará su cédula y fecha de nacimiento.'
                });
                // Se queda en pantalla hasta cerrarlo: hay que entregar el correo.
                mostrarAlerta(mensaje.texto, mensaje.tipo, { destacado: mensaje.destacado, duracion: 0 });
                creadaId = null;
                await alCambiar({ tipo: asignando ? 'asignada' : 'creada', cooperativa });
            } catch (error) {
                console.error('No se pudo crear el usuario de la cooperativa:', error);
                irAlPaso(2);
                mostrarErrorGeneral(asignando
                    ? `No se pudo crear el usuario: ${mensajeErrorCuenta(error)}`
                    : `La cooperativa se creó, pero su usuario no: ${mensajeErrorCuenta(error)} ` +
                        'Corrige los datos y vuelve a intentar, o asígnalo después con «Asignar usuario».');
            }
        } finally {
            bloquear(false);
            irAlPaso(paso);
        }
    }

    btnAtras.addEventListener('click', () => irAlPaso(Math.max(modo === 'asignar' ? 2 : 1, paso - 1)));

    formulario.addEventListener('submit', async (evento) => {
        evento.preventDefault();
        if (ocupado) return;
        mostrarErrorGeneral('');

        if (paso === 1) {
            if (!creadaId && !marcarErrores(formulario, revisarCooperativa(valores(campoCoop)))) return;
            if (modo === 'editar') {
                await guardarEdicion();
                return;
            }
            irAlPaso(2);
            return;
        }

        if (paso === 2) {
            // Cambio 12: el gerente se crea con lo mínimo; el resto lo completa él.
            if (!marcarErrores(formulario, revisarGerenteNuevo(valores(campoGerente)))) return;
            pintarResumen();
            irAlPaso(3);
            return;
        }

        await crearCooperativaYUsuario();
    });

    // Cambio 12: RUC y teléfono solo con números (también al pegar) y con su
    // máximo (13 y 10); cada error sale junto a su campo al salir de él y se
    // actualiza mientras se escribe. Las mismas reglas que «Siguiente».
    soloDigitos(campoCoop.ruc, MAXIMO_DIGITOS.ruc);
    soloDigitos(campoCoop.telefono, MAXIMO_DIGITOS.telefonoContacto);
    limpiarAlEscribir(formulario);
    enVivo = validarEnVivo(formulario, () => ({
        ...revisarCooperativa(valores(campoCoop)),
        ...revisarGerenteNuevo(valores(campoGerente))
    }));

    return { abrirNueva, abrirEditar, abrirAsignarUsuario, ocupado: () => ocupado };
}
