// frontend/js/completarDatos.js
// «Completa tus datos» del gerente (cambio 12). El superadministrador o
// otro gerente crean su cuenta con lo mínimo; en su primer ingreso, después
// de verificar el correo y cambiar la contraseña temporal, guardas.js lo
// trae aquí mientras le falten la cédula o la fecha de nacimiento. Guarda con
// completar_mis_datos() (solo llena lo vacío) y lleva a su panel.
// Si todavía no aceptó los Términos de uso, la misma pantalla trae la
// casilla obligatoria y se guardan con aceptar_terminos().

import { supabase } from './supabaseClient.js';
import { exigirRoles } from './guardas.js';
import { obtenerPerfilPropio, PANEL_POR_ROL } from './auth.js';
import { mostrarAlerta } from './alertas.js';
import { mensajeErrorBase } from './erroresBase.js';
import { conBotonOcupado, limpiarAlEscribir, mostrarErrores, soloDigitos, validarEnVivo } from './formularios.js';
import {
    faltaAceptarTerminos, faltanDatosGerente, fechaMaximaNacimiento, limpiarTexto, revisarAceptacion, revisarDatosGerente
} from './reglasCuenta.js';

const form = document.getElementById('formCompletarDatos');
const btn = document.getElementById('btnGuardarDatos');
const campos = ['cedula', 'fecha_nacimiento', 'telefono']
    .reduce((todos, id) => ({ ...todos, [id]: document.getElementById(id) }), {});

const casillaTerminos = document.getElementById('terminosInput');

let pide = ['cedula', 'fecha_nacimiento'];
let pideTerminos = false;

function irAlPanel() {
    window.location.replace(PANEL_POR_ROL.cooperativa);
}

/** Muestra solo lo que falta (si la cédula ya está, no se vuelve a pedir). */
function prepararCampos(perfil) {
    pide = [];
    if (!limpiarTexto(perfil.cedula)) pide.push('cedula');
    if (!perfil.fecha_nacimiento) pide.push('fecha_nacimiento');
    pideTerminos = faltaAceptarTerminos(perfil);
    form.querySelectorAll('[data-grupo]').forEach(grupo => {
        grupo.hidden = grupo.dataset.grupo === 'terminos' ? !pideTerminos : !pide.includes(grupo.dataset.grupo);
    });
    if (perfil.telefono) campos.telefono.value = perfil.telefono;
    campos[pide[0] ?? 'telefono'].focus();
}

/** Si la base rechaza la cédula o la fecha, marca ese campo. */
function campoDelError(mensaje) {
    if (/cédula/i.test(mensaje) && pide.includes('cedula')) return { cedula: mensaje };
    if (/nacimiento|edad|años/i.test(mensaje) && pide.includes('fecha_nacimiento')) return { fecha_nacimiento: mensaje };
    if (/teléfono/i.test(mensaje)) return { telefono: mensaje };
    return null;
}

form.addEventListener('submit', async evento => {
    evento.preventDefault();
    const datos = Object.fromEntries(Object.entries(campos).map(([k, c]) => [k, c.value]));
    const errores = revisarDatosGerente(datos, { pide });
    const terminos = pideTerminos ? revisarAceptacion(casillaTerminos.checked) : '';
    if (!mostrarErrores(form, terminos ? { ...errores, terminos } : errores)) return;

    await conBotonOcupado(btn, 'Guardando...', async () => {
        const { error } = await supabase.rpc('completar_mis_datos', {
            p_cedula: pide.includes('cedula') ? limpiarTexto(datos.cedula) : null,
            p_fecha_nacimiento: pide.includes('fecha_nacimiento') ? datos.fecha_nacimiento : null,
            p_telefono: limpiarTexto(datos.telefono) || null
        });
        if (error) {
            const mensaje = mensajeErrorBase(error, 'guardar tus datos');
            const enCampo = campoDelError(mensaje);
            if (enCampo) mostrarErrores(form, enCampo);
            else mostrarAlerta(mensaje, 'danger');
            return false;
        }
        if (pideTerminos) {
            const { error: errorTerminos } = await supabase.rpc('aceptar_terminos');
            if (errorTerminos) {
                mostrarAlerta(mensajeErrorBase(errorTerminos, 'guardar tu aceptación de los términos'), 'danger');
                return false;
            }
        }
        mostrarAlerta('¡Listo! Tus datos quedaron guardados.', 'success');
        irAlPanel();
        return true;
    });
});

campos.fecha_nacimiento.max = fechaMaximaNacimiento();
soloDigitos(campos.cedula);
soloDigitos(campos.telefono);
limpiarAlEscribir(form);
// Cambio 12: cada error junto a su campo al salir de él (las mismas reglas del envío).
validarEnVivo(form, () => {
    const datos = Object.fromEntries(Object.entries(campos).map(([k, c]) => [k, c.value]));
    const errores = revisarDatosGerente(datos, { pide });
    const terminos = pideTerminos ? revisarAceptacion(casillaTerminos.checked) : '';
    return terminos ? { ...errores, terminos } : errores;
});

const rol = await exigirRoles(['cooperativa']);
if (rol) {
    try {
        const perfil = await obtenerPerfilPropio();
        // Ya completos (por ejemplo, entró a esta página a mano): a su panel.
        if (!faltanDatosGerente(perfil)) irAlPanel();
        else prepararCampos(perfil);
    } catch (error) {
        console.error('No se pudo leer tu perfil:', error);
        mostrarAlerta(mensajeErrorBase(error, 'leer tu perfil'), 'danger');
    }
}
