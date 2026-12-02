// frontend/js/miCooperativa.js
// «Mi cooperativa» del gerente (cambio 1, parte D): logo y colores.
//  - El logo se sube al bucket público logos-cooperativas (carpeta de la
//    cooperativa) y se guarda con actualizar_marca_cooperativa(), que solo
//    cambia el logo y los colores de SU cooperativa (las políticas de UPDATE
//    de cooperativas son solo del administrador). El nombre no se edita.
//  - Vista previa en vivo (cambio 12): la tarjeta de viaje tal como la ven
//    los clientes (tarjetaViaje.js), con el logo y los colores elegidos.
//    Son para los clientes: el panel del personal usa los colores de MoviPass.
//  - Cuenta para transferencias (cambio 12, revisión final): se guarda con
//    actualizar_cuenta_pago() y se lee con mi_cuenta_pago() (tabla privada
//    cooperativas_cuenta_pago). El cliente la ve solo al pagar su compra.
//    Es un paso obligatorio de «Configura tu cooperativa» (panelGerente.js):
//    el panel y el asistente llevan aquí con #formCuenta y, al guardarla la
//    primera vez, sale el aviso «¡Listo! Siguiente…» (siguientePaso.js).

import { supabase } from './supabaseClient.js';
import { exigirRoles } from './guardas.js';
import { mostrarAlerta } from './alertas.js';
import { mensajeErrorBase } from './erroresBase.js';
import { conBotonOcupado, limpiarAlEscribir, mostrarErrores, soloDigitos, validarEnVivo } from './formularios.js';
import { obtenerSesion } from './auth.js';
import { aplicarMarcaEnMarco } from './diseno.js';
import {
    COLORES_MOVIPASS, LOGO, avisoContraste, iniciales, normalizarColor, revisarMarca, rutaDesdeUrlLogo, rutaLogo,
    validarImagen
} from './marcaCooperativa.js';
import { crearTarjeta, marcaDeViaje } from './tarjetaViaje.js';
import { ponerVariablesMarca } from './marcaViaje.js';
import { fechaHoyEcuador } from './combos.js';
import { BANCOS_SUGERIDOS, normalizarCuentaPago, revisarCuentaPago } from './reglasCuentaPago.js';
import { prepararSiguientePaso, revisarSiguientePaso } from './siguientePaso.js';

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

/** Viaje de ejemplo con el logo y los colores elegidos (aún sin guardar). */
function viajeDeEjemplo() {
    return {
        id: 'ejemplo',
        origen: 'Ambato',
        destino: 'Quito',
        fecha: fechaHoyEcuador(),
        hora: '08:30:00',
        precio: 8.5,
        cooperativaId: cooperativa?.id ?? '',
        cooperativaNombre: cooperativa?.nombre ?? 'Tu cooperativa',
        logoUrl: urlLogoActual(),
        colorPrimario: colorPrimario.value,
        colorSecundario: colorSecundario.value,
        grupoNombre: 'Grupo A',
        tipoBusNombre: 'Interprovincial',
        asientosTotal: 40,
        asientosLibres: 23
    };
}

function pintarVista() {
    // La misma tarjeta que ven los clientes en los resultados de búsqueda.
    const tarjeta = crearTarjeta(viajeDeEjemplo());
    tarjeta.className = 'col-12';
    $('vistaTarjeta').replaceChildren(tarjeta);

    $('textoPrimario').textContent = colorPrimario.value;
    $('textoSecundario').textContent = colorSecundario.value;
    $('avisoContraste').textContent = avisoContraste(colorPrimario.value);

    const muestra = $('muestraLogo');
    ponerVariablesMarca(muestra, marcaDeViaje(viajeDeEjemplo()));
    pintarLogo(muestra, urlLogoActual());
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

/* ---------- Cuenta para transferencias ---------- */

const formCuenta = $('formCuenta');
const CAMPOS_CUENTA = {
    banco: $('cuentaBanco'),
    tipo_cuenta: $('cuentaTipo'),
    numero_cuenta: $('cuentaNumero'),
    titular: $('cuentaTitular'),
    identificacion_titular: $('cuentaIdentificacion')
};

$('listaBancos').replaceChildren(...BANCOS_SUGERIDOS.map(banco => Object.assign(document.createElement('option'), { value: banco })));
soloDigitos(CAMPOS_CUENTA.numero_cuenta);
soloDigitos(CAMPOS_CUENTA.identificacion_titular);
limpiarAlEscribir(formCuenta);
validarEnVivo(formCuenta, () => revisarCuentaPago(valoresCuenta()));

function valoresCuenta() {
    return Object.fromEntries(Object.entries(CAMPOS_CUENTA).map(([clave, campo]) => [clave, campo.value]));
}

function pintarEstadoCuenta(registrada) {
    const estado = $('estadoCuenta');
    estado.className = `badge ${registrada ? 'text-bg-success' : 'text-bg-warning'}`;
    estado.textContent = registrada ? 'Registrada' : 'Sin registrar';
}

function ponerCuenta(cuenta) {
    for (const [clave, campo] of Object.entries(CAMPOS_CUENTA)) {
        campo.value = cuenta?.[clave] ?? (clave === 'tipo_cuenta' ? 'ahorros' : '');
    }
    pintarEstadoCuenta(Boolean(cuenta));
}

async function cargarCuenta() {
    const { data, error } = await supabase.rpc('mi_cuenta_pago', { p_cooperativa_id: cooperativa.id });
    if (error) throw error;
    ponerCuenta(data ?? null);
    $('btnGuardarCuenta').disabled = false;
}

formCuenta.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    if (!cooperativa) return;
    const valores = normalizarCuentaPago(valoresCuenta());
    if (!mostrarErrores(formCuenta, revisarCuentaPago(valores))) return;

    await conBotonOcupado($('btnGuardarCuenta'), 'Guardando...', async () => {
        const { data, error } = await supabase.rpc('actualizar_cuenta_pago', {
            p_cooperativa_id: cooperativa.id,
            p_banco: valores.banco,
            p_tipo_cuenta: valores.tipo_cuenta,
            p_numero_cuenta: valores.numero_cuenta,
            p_titular: valores.titular,
            p_identificacion_titular: valores.identificacion_titular
        });
        if (error) {
            console.error('No se pudo guardar la cuenta:', error);
            mostrarAlerta(mensajeErrorBase(error, 'guardar la cuenta para transferencias'), 'danger');
            return false;
        }
        ponerCuenta(data);
        mostrarAlerta('Guardamos la cuenta para transferencias. Tus clientes ya pueden pagar con transferencia o depósito.', 'success');
        void revisarSiguientePaso(); // paso «Cuenta para transferencias» de la configuración
        return false;
    });
});

/** Baja al formulario de la cuenta y pone el cursor en el primer campo vacío. */
function irAFormularioCuenta() {
    formCuenta.scrollIntoView({ block: 'start' });
    const vacio = Object.values(CAMPOS_CUENTA).find(campo => !campo.value) ?? CAMPOS_CUENTA.banco;
    vacio.focus({ preventScroll: true });
}

/* ---------- Inicio ---------- */

const rol = await exigirRoles(['cooperativa']);
void prepararSiguientePaso(rol); // aviso «¡Listo! Siguiente…» la primera vez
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
            try {
                await cargarCuenta();
            } catch (error) {
                console.error('No se pudo cargar la cuenta para transferencias:', error);
                $('estadoCuenta').textContent = 'Sin datos';
                mostrarAlerta(mensajeErrorBase(error, 'cargar la cuenta para transferencias'), 'danger');
            }
            // Desde el panel, el asistente o la campana: directo al formulario.
            if (window.location.hash === '#formCuenta') irAFormularioCuenta();
        }
    } catch (error) {
        console.error('No se pudo cargar la cooperativa:', error);
        mostrarAlerta(mensajeErrorBase(error, 'cargar tu cooperativa'), 'danger');
    }
}
