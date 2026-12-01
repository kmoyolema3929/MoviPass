// frontend/js/perfil.js
// "Mi perfil" (cambio 3, parte 3.1), para todos los roles: ver y editar los
// datos propios. El rol y el correo no se cambian aquí. La cédula solo se
// puede corregir si la guardada no es válida (perfiles antiguos).
// La base revisa lo mismo (actualizar_mi_perfil y validar_perfil).

import { supabase } from './supabaseClient.js';
import { mostrarAlerta } from './alertas.js';
import { exigirRoles } from './guardas.js';
import { PANEL_POR_ROL, obtenerPerfilPropio } from './auth.js';
import { cedulaValida } from './validaciones.js';
import {
    NOMBRES_CAMPOS, fechaMaximaNacimiento, limpiarTexto, pendientesDelPerfil, revisarDatosPersona,
    revisarNombre, textoEdad
} from './reglasCuenta.js';
import { mensajeErrorBase } from './erroresBase.js';
import { conBotonOcupado, limpiarAlEscribir, mostrarErrores, soloDigitos, validarEnVivo } from './formularios.js';
import { FOTO_PERFIL, iniciales, rutaFotoPerfil, validarImagen } from './marcaCooperativa.js';
import { actualizarFotoEnMarco, urlFotoPerfil } from './diseno.js';

const ROLES = ['administrador', 'cooperativa', 'oficinista', 'cliente', 'bus'];
const NOMBRES_ROL = {
    administrador: 'Superadministrador',
    cooperativa: 'Gerente',
    oficinista: 'Oficinista',
    cliente: 'Cliente',
    bus: 'Usuario bus'
};

const $ = id => document.getElementById(id);
const form = $('formPerfil');
const btnGuardar = $('btnGuardar');
const campos = {
    cedula: $('cedulaInput'),
    nombres: $('nombresInput'),
    apellidos: $('apellidosInput'),
    fecha_nacimiento: $('fechaNacimientoInput'),
    telefono: $('telefonoInput')
};

let perfil = null;
let sugerencia = null;
const parametros = new URLSearchParams(window.location.search);
const veniaACompletar = parametros.get('completar') === '1';

/**
 * Página a la que se vuelve después de completar el perfil (la compra que lo
 * pidió). Solo rutas del mismo sitio dentro de /pages/.
 */
function paginaDeVuelta() {
    const valor = parametros.get('volver');
    if (!valor) return null;
    try {
        const url = new URL(valor, window.location.href);
        if (url.origin !== window.location.origin || !url.pathname.includes('/pages/')) return null;
        return url.href;
    } catch {
        return null;
    }
}

function pintarEdad() {
    const edad = textoEdad(campos.fecha_nacimiento.value);
    $('edadTexto').textContent = edad ? `Edad: ${edad}.` : 'Debes ser mayor de 18 años.';
}

function pintarPendientes() {
    const pendientes = pendientesDelPerfil(perfil);
    const aviso = $('avisoCompletar');

    aviso.classList.toggle('d-none', pendientes.length === 0);
    if (pendientes.length) {
        const lista = pendientes.map(campo => NOMBRES_CAMPOS[campo]).join(', ');
        aviso.textContent = `Antes de continuar, completa o corrige estos datos de tu cuenta: ${lista}.`;
    }

    return pendientes;
}

/** Nombres del boleto más reciente de la cédula de esta cuenta (si hay). */
async function buscarNombresDeBoleto() {
    $('sugerenciaBoleto').classList.add('d-none');
    sugerencia = null;

    if (!cedulaValida(String(perfil.cedula ?? ''))) return;

    try {
        const { data, error } = await supabase.rpc('nombres_de_mi_ultimo_boleto', { p_cedula: perfil.cedula });
        if (error) throw error;
        if (!data?.nombres) return;

        const nombres = limpiarTexto(data.nombres);
        const apellidos = limpiarTexto(data.apellidos);
        const actuales = [limpiarTexto(campos.nombres.value), limpiarTexto(campos.apellidos.value)];

        if (actuales[0] === nombres && actuales[1] === apellidos) return;

        // Si los nombres guardados no son válidos, se precargan directamente.
        if (revisarNombre(actuales[0]) || revisarNombre(actuales[1], 'apellidos')) {
            campos.nombres.value = nombres;
            campos.apellidos.value = apellidos;
            mostrarAlerta('Completamos tus nombres con los de tu boleto más reciente. Revísalos y guarda.', 'info');
            return;
        }

        sugerencia = { nombres, apellidos };
        $('sugerenciaTexto').textContent = `Tu boleto más reciente está a nombre de ${nombres} ${apellidos}.`;
        $('sugerenciaBoleto').classList.remove('d-none');
    } catch (error) {
        // La sugerencia es opcional: si falla, el perfil se usa igual.
        console.error('No se pudieron leer los nombres del último boleto:', error);
    }
}

function pintarPerfil() {
    $('correoTexto').textContent = perfil.correo || '—';
    $('rolTexto').textContent = NOMBRES_ROL[perfil.rol] ?? perfil.rol;

    campos.cedula.value = perfil.cedula ?? '';
    campos.nombres.value = perfil.nombres ?? '';
    campos.apellidos.value = perfil.apellidos ?? '';
    campos.fecha_nacimiento.value = perfil.fecha_nacimiento ?? '';
    campos.telefono.value = perfil.telefono ?? '';

    // La cédula solo se corrige si la guardada no es válida.
    const corregirCedula = !cedulaValida(String(perfil.cedula ?? ''));
    campos.cedula.readOnly = !corregirCedula;
    $('ayudaCedula').textContent = corregirCedula
        ? 'La cédula guardada no es válida: escríbela de nuevo.'
        : 'La cédula no se puede cambiar.';

    pintarEdad();
    pintarPendientes();
}

async function cargar() {
    perfil = await obtenerPerfilPropio();
    if (!perfil) return;

    pintarPerfil();
    void pintarFoto();
    btnGuardar.disabled = false;
    await buscarNombresDeBoleto();
}

$('btnUsarBoleto').addEventListener('click', () => {
    if (!sugerencia) return;
    campos.nombres.value = sugerencia.nombres;
    campos.apellidos.value = sugerencia.apellidos;
    $('sugerenciaBoleto').classList.add('d-none');
    campos.nombres.focus();
});

form.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    if (!perfil) return;

    const datos = Object.fromEntries(Object.entries(campos).map(([clave, campo]) => [clave, campo.value]));
    if (!mostrarErrores(form, revisarDatosPersona(datos))) return;

    await conBotonOcupado(btnGuardar, 'Guardando...', async () => {
        try {
            const { error } = await supabase.rpc('actualizar_mi_perfil', {
                p_cedula: limpiarTexto(datos.cedula),
                p_nombres: limpiarTexto(datos.nombres),
                p_apellidos: limpiarTexto(datos.apellidos),
                p_telefono: limpiarTexto(datos.telefono) || null,
                p_fecha_nacimiento: datos.fecha_nacimiento
            });

            if (error) throw error;

            const teniaPendientes = pendientesDelPerfil(perfil).length > 0;
            perfil = await obtenerPerfilPropio();

            if ((veniaACompletar || teniaPendientes) && pendientesDelPerfil(perfil).length === 0) {
                window.location.replace(paginaDeVuelta() ?? PANEL_POR_ROL[perfil.rol] ?? '../index.html');
                return true;
            }

            pintarPerfil();
            // Sin foto, las iniciales (aquí y en el menú) siguen al nombre nuevo.
            if (!perfil.foto_ruta) {
                void pintarFoto();
                actualizarFotoEnMarco('', perfil);
            }
            mostrarAlerta('Tus datos se guardaron.', 'success');
            await buscarNombresDeBoleto();
            return false;
        } catch (error) {
            console.error('No se pudo guardar el perfil:', error);
            const mensaje = mensajeErrorBase(error, 'guardar tus datos');

            // Cédula repetida: el mensaje va junto al campo.
            if (error?.code === '23505') mostrarErrores(form, { cedula: mensaje });
            else mostrarAlerta(mensaje, 'danger');
            return false;
        }
    });
});

/* ---------- Foto de perfil (cambio 1) ---------- */

const fotoInput = $('fotoInput');
const errorFoto = $('errorFoto');
const btnQuitarFoto = $('btnQuitarFoto');
let ocupadoFoto = false;

async function pintarFoto() {
    const caja = $('fotoPerfil');
    const texto = iniciales(`${perfil?.nombres ?? ''} ${perfil?.apellidos ?? ''}`);
    btnQuitarFoto.classList.toggle('d-none', !perfil?.foto_ruta);

    if (!perfil?.foto_ruta) {
        caja.textContent = texto;
        return;
    }

    try {
        const img = document.createElement('img');
        img.alt = '';
        // Si la imagen no carga (enlace vencido o archivo borrado), quedan las iniciales.
        img.addEventListener('error', () => { caja.textContent = texto; }, { once: true });
        img.src = await urlFotoPerfil(perfil.foto_ruta);
        caja.replaceChildren(img);
    } catch (error) {
        console.warn('No se pudo mostrar la foto:', error);
        caja.textContent = texto;
    }
}

function mostrarErrorFoto(texto) {
    fotoInput.classList.toggle('is-invalid', Boolean(texto));
    errorFoto.textContent = texto;
}

/** Guarda la ruta nueva (o null) y borra el archivo anterior. */
async function guardarFoto(rutaNueva) {
    const { data: anterior, error } = await supabase.rpc('actualizar_mi_foto', { p_ruta: rutaNueva });
    if (error) throw error;

    if (anterior) {
        const { error: errorBorrar } = await supabase.storage.from(FOTO_PERFIL.bucket).remove([anterior]);
        if (errorBorrar) console.warn('No se pudo borrar la foto anterior:', errorBorrar);
    }

    perfil = { ...perfil, foto_ruta: rutaNueva };
    await pintarFoto();
    actualizarFotoEnMarco(rutaNueva ? await urlFotoPerfil(rutaNueva) : '', perfil);
}

fotoInput.addEventListener('change', async () => {
    const archivo = fotoInput.files[0];
    mostrarErrorFoto('');
    if (!archivo || ocupadoFoto || !perfil) return;

    const problema = validarImagen(archivo, FOTO_PERFIL, 'La foto');
    if (problema) {
        mostrarErrorFoto(problema);
        return;
    }

    ocupadoFoto = true;
    fotoInput.disabled = true;
    const ruta = rutaFotoPerfil(perfil.id, crypto.randomUUID(), archivo.type);

    try {
        const { error } = await supabase.storage.from(FOTO_PERFIL.bucket)
            .upload(ruta, archivo, { contentType: archivo.type, upsert: false });
        if (error) throw error;

        try {
            await guardarFoto(ruta);
        } catch (error) {
            // Si no se guardó en el perfil, no se deja el archivo suelto.
            await supabase.storage.from(FOTO_PERFIL.bucket).remove([ruta]);
            throw error;
        }
        mostrarAlerta('Tu foto se guardó.', 'success');
    } catch (error) {
        console.error('No se pudo guardar la foto:', error);
        mostrarErrorFoto(mensajeErrorBase(error, 'guardar la foto'));
    } finally {
        ocupadoFoto = false;
        fotoInput.disabled = false;
        fotoInput.value = '';
    }
});

btnQuitarFoto.addEventListener('click', async () => {
    if (ocupadoFoto || !perfil?.foto_ruta) return;
    if (!confirm('¿Quitar tu foto de perfil?')) return;

    ocupadoFoto = true;
    try {
        await guardarFoto(null);
        mostrarAlerta('Quitamos tu foto.', 'success');
    } catch (error) {
        mostrarErrorFoto(mensajeErrorBase(error, 'quitar la foto'));
    } finally {
        ocupadoFoto = false;
    }
});

campos.fecha_nacimiento.max = fechaMaximaNacimiento();
campos.fecha_nacimiento.addEventListener('input', pintarEdad);
soloDigitos(campos.cedula);
soloDigitos(campos.telefono);
limpiarAlEscribir(form);
// Cambio 12: cada error junto a su campo al salir de él (las mismas reglas del envío).
validarEnVivo(form, () => revisarDatosPersona(
    Object.fromEntries(Object.entries(campos).map(([clave, campo]) => [clave, campo.value]))));

// Todos los roles (cambio 1: con datos pendientes se ve la franja fija en
// las demás páginas; aquí se completan).
const rol = await exigirRoles(ROLES);

if (rol) {
    try {
        await cargar();
    } catch (error) {
        console.error('No se pudo cargar el perfil:', error);
        mostrarAlerta(mensajeErrorBase(error, 'cargar tu perfil'), 'danger');
    }
}
