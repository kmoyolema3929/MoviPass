// frontend/js/miCooperativa.js
// «Mi cooperativa» del gerente (cambio 1, parte D): logo y colores.
//  - El logo se sube al bucket público logos-cooperativas (carpeta de la
//    cooperativa) y se guarda con actualizar_marca_cooperativa(), que solo
//    cambia el logo y los colores de SU cooperativa (las políticas de UPDATE
//    de cooperativas son solo del administrador). El nombre no se edita.
//  - Vista previa en vivo con los colores elegidos.

import { supabase } from './supabaseClient.js';
import { exigirRoles } from './guardas.js';
import { mostrarAlerta } from './alertas.js';
import { mensajeErrorBase } from './erroresBase.js';
import { mostrarErrores } from './formularios.js';
import { obtenerSesion } from './auth.js';
import { aplicarMarcaEnMarco } from './diseno.js';
import {
    COLORES_MOVIPASS, LOGO, avisoContraste, iniciales, normalizarColor, revisarMarca, rutaDesdeUrlLogo, rutaLogo,
    validarImagen, variablesMarca
} from './marcaCooperativa.js';

const $ = id => document.getElementById(id);
const form = $('formMarca');
const logoInput = $('logoInput');
const colorPrimario = $('colorPrimario');
const colorSecundario = $('colorSecundario');
const btnGuardar = $('btnGuardarMarca');

let cooperativa = null;     // { id, nombre, logo_url, color_primario, color_secundario }
let usuarioId = null;
let quitarLogo = false;
let urlTemporal = '';
let ocupado = false;

/* ---------- Vista previa ---------- */

function pintarLogo(caja, url) {
    if (url) {
        const img = document.createElement('img');
        img.src = url;
        img.alt = '';
        caja.replaceChildren(img);
    } else {
        caja.textContent = iniciales(cooperativa?.nombre);
    }
}

function urlLogoActual() {
    if (urlTemporal) return urlTemporal;
    if (quitarLogo) return '';
    return cooperativa?.logo_url ?? '';
}

function pintarVista() {
    const vista = $('vistaMarca');
    for (const [nombre, valor] of Object.entries(variablesMarca({
        color_primario: colorPrimario.value, color_secundario: colorSecundario.value
    }))) {
        vista.style.setProperty(nombre, valor);
    }
    $('vistaSecundario').style.background = colorSecundario.value;
    $('vistaSecundario').style.color = variablesMarca({ color_secundario: colorSecundario.value })['--mp-marca-2-texto'];
    $('vistaNombre').textContent = cooperativa?.nombre ?? 'Tu cooperativa';
    $('textoPrimario').textContent = colorPrimario.value;
    $('textoSecundario').textContent = colorSecundario.value;
    $('avisoContraste').textContent = avisoContraste(colorPrimario.value);

    pintarLogo($('muestraLogo'), urlLogoActual());
    pintarLogo($('vistaLogo'), urlLogoActual());
    $('btnQuitarLogo').hidden = !urlLogoActual();
}

function ponerValores() {
    colorPrimario.value = normalizarColor(cooperativa.color_primario) || COLORES_MOVIPASS.primario;
    colorSecundario.value = normalizarColor(cooperativa.color_secundario) || COLORES_MOVIPASS.secundario;
    quitarLogo = false;
    limpiarArchivo();
    pintarVista();
}

function limpiarArchivo() {
    if (urlTemporal) URL.revokeObjectURL(urlTemporal);
    urlTemporal = '';
    logoInput.value = '';
}

/* ---------- Eventos ---------- */

logoInput.addEventListener('change', () => {
    const archivo = logoInput.files[0];
    if (urlTemporal) URL.revokeObjectURL(urlTemporal);
    urlTemporal = '';

    const problema = archivo ? validarImagen(archivo, LOGO, 'El logo') : '';
    mostrarErrores(form, { logo: problema });
    if (archivo && !problema) {
        urlTemporal = URL.createObjectURL(archivo);
        quitarLogo = false;
    } else if (problema) {
        logoInput.value = '';
    }
    pintarVista();
});

$('btnQuitarLogo').addEventListener('click', () => {
    limpiarArchivo();
    quitarLogo = true;
    pintarVista();
});

$('btnColoresMoviPass').addEventListener('click', () => {
    colorPrimario.value = COLORES_MOVIPASS.primario;
    colorSecundario.value = COLORES_MOVIPASS.secundario;
    pintarVista();
});

colorPrimario.addEventListener('input', pintarVista);
colorSecundario.addEventListener('input', pintarVista);

/* ---------- Guardar ---------- */

form.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    if (ocupado || !cooperativa) return;

    const archivo = logoInput.files[0] ?? null;
    const errores = {
        ...revisarMarca({ colorPrimario: colorPrimario.value, colorSecundario: colorSecundario.value }),
        logo: archivo ? validarImagen(archivo, LOGO, 'El logo') : ''
    };
    if (!mostrarErrores(form, errores)) return;

    ocupado = true;
    btnGuardar.disabled = true;
    btnGuardar.textContent = 'Guardando...';
    let rutaNueva = '';

    try {
        let logoUrl = quitarLogo ? null : cooperativa.logo_url ?? null;

        if (archivo) {
            rutaNueva = rutaLogo(cooperativa.id, crypto.randomUUID(), archivo.type);
            const { error } = await supabase.storage.from(LOGO.bucket)
                .upload(rutaNueva, archivo, { contentType: archivo.type, upsert: false });
            if (error) throw error;
            logoUrl = supabase.storage.from(LOGO.bucket).getPublicUrl(rutaNueva).data.publicUrl;
        }

        // Los colores de MoviPass se guardan vacíos (así siguen a MoviPass si cambia).
        const primario = normalizarColor(colorPrimario.value);
        const secundario = normalizarColor(colorSecundario.value);
        const { data, error } = await supabase.rpc('actualizar_marca_cooperativa', {
            p_cooperativa_id: cooperativa.id,
            p_logo_url: logoUrl,
            p_color_primario: primario === COLORES_MOVIPASS.primario ? null : primario,
            p_color_secundario: secundario === COLORES_MOVIPASS.secundario ? null : secundario
        });
        if (error) throw error;
        rutaNueva = '';

        // El logo anterior ya no se usa.
        const anterior = rutaDesdeUrlLogo(cooperativa.logo_url);
        if (anterior && cooperativa.logo_url !== data.logo_url) {
            const { error: errorBorrar } = await supabase.storage.from(LOGO.bucket).remove([anterior]);
            if (errorBorrar) console.warn('No se pudo borrar el logo anterior:', errorBorrar);
        }

        cooperativa = { ...cooperativa, ...data };
        aplicarMarcaEnMarco(cooperativa, usuarioId);
        ponerValores();
        mostrarAlerta('Guardamos el logo y los colores de tu cooperativa.', 'success');
    } catch (error) {
        console.error('No se pudo guardar la marca:', error);
        if (rutaNueva) await supabase.storage.from(LOGO.bucket).remove([rutaNueva]);
        mostrarAlerta(mensajeErrorBase(error, 'guardar el logo y los colores'), 'danger');
    } finally {
        ocupado = false;
        btnGuardar.disabled = false;
        btnGuardar.textContent = 'Guardar cambios';
    }
});

/* ---------- Inicio ---------- */

const rol = await exigirRoles(['cooperativa']);
if (rol) {
    try {
        usuarioId = (await obtenerSesion())?.user?.id ?? null;
        const { data, error } = await supabase.rpc('mi_cooperativa_marca');
        if (error) throw error;
        cooperativa = data?.[0] ?? null;

        if (!cooperativa) {
            mostrarAlerta('Tu cuenta no está asignada a una cooperativa. Contacta al superadministrador de MoviPass.', 'warning');
        } else {
            ponerValores();
            btnGuardar.disabled = false;
        }
    } catch (error) {
        console.error('No se pudo cargar la cooperativa:', error);
        mostrarAlerta(mensajeErrorBase(error, 'cargar tu cooperativa'), 'danger');
    }
}
