// frontend/js/formularioBus.js
// Registro de buses (cambio 6, parte 3): reglas del formulario, sin DOM ni
// Supabase, para usarlas en el formulario de un bus y en el lote, y probarlas
// con node --test. La base repite estas reglas (trigger buses_validar).

import { normalizarPlaca } from './validaciones.js';

export const LIMITES_BUS = { numeroInterno: 10, dueno: 120, marcaOtra: 60, chasis: 50 };

export const ESTADOS_OPERATIVOS_BUS = {
    activo: 'Activo',
    mantenimiento: 'En mantenimiento',
    fuera_servicio: 'Fuera de servicio'
};

export function anioMaximoBus(ahora = new Date()) {
    return ahora.getFullYear() + 1;
}

export const FOTO = {
    bucket: 'fotos-buses',
    tipos: ['image/jpeg', 'image/png', 'image/webp'],
    maximo: 2 * 1024 * 1024
};

/** Opción del combo de plantillas que abre el editor para crear una nueva. */
export const CREAR_PLANTILLA = '__crear__';

const limpiar = texto => String(texto ?? '').trim().replace(/\s+/g, ' ');

/** "  12 a " -> "12 A" (igual que la base). */
export function normalizarNumeroInterno(texto) {
    return limpiar(texto).toUpperCase();
}

/** ¿La marca elegida es "Otro"? (entonces se escribe el nombre a mano). */
export function esMarcaOtro(marcas, id) {
    const marca = (marcas ?? []).find(m => String(m.id) === String(id));
    return Boolean(marca) && marca.nombre.trim().toLowerCase() === 'otro';
}

/** Problema de una foto elegida ('' si está bien): solo JPG, PNG o WebP de hasta 2 MB. */
export function validarFoto(archivo) {
    if (!archivo) return '';
    if (!FOTO.tipos.includes(archivo.type)) return 'La foto debe ser una imagen JPG, PNG o WebP.';
    if (archivo.size > FOTO.maximo) return 'La foto pesa más de 2 MB. Elige una más liviana.';
    return '';
}

/** Ruta de la foto en el bucket: <cooperativa>/<bus>-<marca de tiempo>.<extensión>. */
export function rutaFoto(cooperativaId, busId, archivo, ahora = Date.now()) {
    const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[archivo.type] ?? 'jpg';
    return `${cooperativaId}/${busId}-${ahora}.${extension}`;
}

/**
 * Revisa los datos de un bus. Devuelve { campo: problema } (vacío si está bien).
 * valores: { numeroInterno, placa, dueno, grupoId, plantillaId, marcaCarroceriaId,
 *            marcaCarroceriaOtra, marcaChasisId, marcaChasisOtra, chasis }
 * contexto: { buses, idActual, marcasCarroceria, marcasChasis }
 */
export function revisarBus(valores, contexto = {}) {
    const { buses = [], idActual = '', marcasCarroceria = [], marcasChasis = [] } = contexto;
    const errores = {};
    const otros = buses.filter(bus => bus.id !== idActual);

    const numero = normalizarNumeroInterno(valores.numeroInterno);
    if (!numero) {
        errores.numeroInterno = 'Escribe el número de unidad / disco.';
    } else if (numero.length > LIMITES_BUS.numeroInterno) {
        errores.numeroInterno = `Máximo ${LIMITES_BUS.numeroInterno} caracteres.`;
    } else if (otros.some(bus => String(bus.numero_interno ?? '').toUpperCase() === numero)) {
        errores.numeroInterno = 'Ya tienes un bus con ese número de unidad / disco.';
    }

    const placa = normalizarPlaca(valores.placa);
    if (!placa.placa) {
        errores.placa = 'Escribe la placa.';
    } else if (!placa.valida) {
        errores.placa = 'Formato de placa no válido. Usa 3 letras y 4 números, por ejemplo ABC-1234.';
    } else if (otros.some(bus => bus.placa === placa.placa)) {
        errores.placa = 'Ya existe un bus con esta placa.';
    }

    const duenoUsuarioId = String(valores.duenoUsuarioId ?? '').trim();
    const dueno = limpiar(valores.dueno);
    if (valores.duenoUsuarioId !== undefined) {
        if (!duenoUsuarioId) errores.duenoUsuarioId = 'Selecciona la cuenta del dueño o socio.';
        else if (dueno && dueno.length > LIMITES_BUS.dueno) errores.duenoUsuarioId = `Máximo ${LIMITES_BUS.dueno} caracteres.`;
    } else {
        if (dueno.length < 2) errores.dueno = 'Escribe el dueño o socio (mínimo 2 caracteres).';
        else if (dueno.length > LIMITES_BUS.dueno) errores.dueno = `Máximo ${LIMITES_BUS.dueno} caracteres.`;
    }

    const anioMax = anioMaximoBus();
    const anio = Number(valores.anio);
    if (!Number.isInteger(anio) || anio < 1990 || anio > anioMax) {
        errores.anio = `Escribe un año entre 1990 y ${anioMax}.`;
    }

    if (!ESTADOS_OPERATIVOS_BUS[valores.estadoOperativo]) {
        errores.estadoOperativo = 'Elige el estado operativo del bus.';
    }

    if (!valores.grupoId) errores.grupoId = 'Elige el grupo del bus.';

    if (!valores.plantillaId || valores.plantillaId === CREAR_PLANTILLA) {
        errores.plantillaId = 'Elige la plantilla de asientos.';
    }

    if (!valores.marcaCarroceriaId) {
        errores.marcaCarroceriaId = 'Elige la marca de carrocería.';
    } else if (esMarcaOtro(marcasCarroceria, valores.marcaCarroceriaId)) {
        const otra = limpiar(valores.marcaCarroceriaOtra);
        if (!otra) errores.marcaCarroceriaOtra = 'Escribe la marca de carrocería.';
        else if (otra.length > LIMITES_BUS.marcaOtra) errores.marcaCarroceriaOtra = `Máximo ${LIMITES_BUS.marcaOtra} caracteres.`;
    }

    if (valores.marcaChasisId && esMarcaOtro(marcasChasis, valores.marcaChasisId)) {
        const otra = limpiar(valores.marcaChasisOtra);
        if (!otra) errores.marcaChasisOtra = 'Escribe la marca de chasis.';
        else if (otra.length > LIMITES_BUS.marcaOtra) errores.marcaChasisOtra = `Máximo ${LIMITES_BUS.marcaOtra} caracteres.`;
    }

    if (limpiar(valores.chasis).length > LIMITES_BUS.chasis) {
        errores.chasis = `Máximo ${LIMITES_BUS.chasis} caracteres.`;
    }

    const problemaUsuario = revisarUsuarioBusDelBus(valores.usuarioBusId, otros, 'chofer');
    if (problemaUsuario) errores.usuarioBusId = problemaUsuario;

    const problemaControlador = revisarUsuarioBusDelBus(valores.controladorBusId, otros, 'controlador');
    if (problemaControlador) errores.controladorBusId = problemaControlador;

    return errores;
}

/* ---------- Tripulación habitual del bus ----------
   buses.usuario_bus_id: chofer habitual (función «chofer»).
   buses.controlador_bus_id: controlador habitual (función «controlador»).
   Cada uno solo puede ser habitual de un bus; la base lo exige. */

const nombreUsuario = usuario => `${limpiar(usuario?.nombres)} ${limpiar(usuario?.apellidos)}`.trim();
export const esChofer = usuario => usuario?.funcion_bus === 'chofer';
export const esControladorBus = usuario => usuario?.funcion_bus === 'controlador';
export const esDuenoBus = usuario => usuario?.funcion_bus === 'dueno';
const textoDelBus = bus => (bus?.placa ? `${bus.numero_interno} (${bus.placa})` : String(bus?.numero_interno ?? ''));

const CAMPO_USUARIO_BUS = { chofer: 'usuario_bus_id', controlador: 'controlador_bus_id' };
const NOMBRE_FUNCION_BUS = { chofer: 'chofer', controlador: 'controlador' };

export function revisarUsuarioBusDelBus(usuarioBusId, otrosBuses = [], funcion = 'chofer') {
    if (!usuarioBusId) return '';
    const campo = CAMPO_USUARIO_BUS[funcion] ?? 'usuario_bus_id';
    const otro = otrosBuses.find(bus => bus[campo] === usuarioBusId);
    if (!otro) return '';
    const nombreFuncion = NOMBRE_FUNCION_BUS[funcion] ?? 'usuario bus';
    return `Ese ${nombreFuncion} ya es el ${nombreFuncion} habitual del bus ${textoDelBus(otro)}. Quítalo de ese bus primero.`;
}

export function opcionesUsuarioBus(usuarios = [], buses = [], busActualId = '', funcion = 'chofer') {
    const campo = CAMPO_USUARIO_BUS[funcion] ?? 'usuario_bus_id';
    const actual = buses.find(bus => bus.id === busActualId)?.[campo] ?? '';
    const nombreFuncion = NOMBRE_FUNCION_BUS[funcion] ?? 'usuario bus';
    return (usuarios ?? [])
        .filter(u => (u.estado === 'activo' && u.funcion_bus === funcion) || u.id === actual)
        .map(u => {
            const otro = buses.find(bus => bus.id !== busActualId && bus[campo] === u.id);
            const extra = [u.estado !== 'activo' ? 'suspendido' : '', otro ? `ya es ${nombreFuncion} del bus ${textoDelBus(otro)}` : '']
                .filter(Boolean).join(', ');
            return { id: u.id, texto: `${nombreUsuario(u)}${extra ? ` (${extra})` : ''}`, ocupado: Boolean(otro), nombre: nombreUsuario(u) };
        })
        .sort((a, b) => a.texto.localeCompare(b.texto, 'es'));
}

export function opcionesChoferBus(usuarios = [], buses = [], busActualId = '') {
    return opcionesUsuarioBus(usuarios, buses, busActualId, 'chofer');
}

export function opcionesControladorBus(usuarios = [], buses = [], busActualId = '') {
    return opcionesUsuarioBus(usuarios, buses, busActualId, 'controlador');
}

export function opcionesDuenoBus(usuarios = [], buses = [], busActualId = '') {
    const actual = buses.find(bus => bus.id === busActualId)?.dueno_usuario_id ?? '';
    return (usuarios ?? [])
        .filter(u => (u.estado === 'activo' && esDuenoBus(u)) || u.id === actual)
        .map(u => ({ id: u.id, texto: `${nombreUsuario(u)}${u.estado !== 'activo' ? ' (suspendido)' : ''}`, nombre: nombreUsuario(u) }))
        .sort((a, b) => a.texto.localeCompare(b.texto, 'es'));
}

export function textoUsuarioBusDelBus(bus, usuarios = [], campo = 'usuario_bus_id') {
    const id = bus?.[campo];
    if (!id) return 'Sin asignar';
    const usuario = (usuarios ?? []).find(u => u.id === id);
    return usuario ? nombreUsuario(usuario) : 'Asignado';
}

export function textoChoferDelBus(bus, usuarios = []) {
    return textoUsuarioBusDelBus(bus, usuarios, 'usuario_bus_id');
}

export function textoControladorDelBus(bus, usuarios = []) {
    return textoUsuarioBusDelBus(bus, usuarios, 'controlador_bus_id');
}

export function textoEstadoOperativo(estado) {
    return ESTADOS_OPERATIVOS_BUS[estado] ?? 'Activo';
}

export function claseEstadoOperativo(estado) {
    if (estado === 'mantenimiento') return 'text-bg-warning';
    if (estado === 'fuera_servicio') return 'text-bg-danger';
    return 'text-bg-success';
}

export function busEstaActivo(bus) {
    return (bus?.estado_operativo ?? 'activo') === 'activo';
}

/** Columnas de public.buses a partir de los valores del formulario (ya revisados). */
export function datosDelBus(valores, contexto = {}) {
    const { marcasCarroceria = [], marcasChasis = [] } = contexto;
    const entero = valor => (valor ? Number(valor) : null);
    const texto = valor => limpiar(valor) || null;

    return {
        numero_interno: normalizarNumeroInterno(valores.numeroInterno),
        placa: normalizarPlaca(valores.placa).placa,
        anio: Number(valores.anio),
        estado_operativo: valores.estadoOperativo || 'activo',
        dueno: limpiar(valores.dueno),
        grupo_id: valores.grupoId,
        plantilla_id: valores.plantillaId,
        marca_carroceria_id: entero(valores.marcaCarroceriaId),
        marca_carroceria_otra: esMarcaOtro(marcasCarroceria, valores.marcaCarroceriaId) ? texto(valores.marcaCarroceriaOtra) : null,
        marca_chasis_id: entero(valores.marcaChasisId),
        marca_chasis_otra: esMarcaOtro(marcasChasis, valores.marcaChasisId) ? texto(valores.marcaChasisOtra) : null,
        chasis: texto(valores.chasis),
        usuario_bus_id: valores.usuarioBusId || null,
        controlador_bus_id: valores.controladorBusId || null,
        dueno_usuario_id: valores.duenoUsuarioId || null
    };
}

export const MENSAJE_USUARIO_BUS_OCUPADO = 'Ese chofer ya es el chofer habitual de otro bus.';
export const MENSAJE_CONTROLADOR_BUS_OCUPADO = 'Ese controlador ya es el controlador habitual de otro bus.';

/** Mensaje claro para los errores de la base al guardar o eliminar un bus. */
export function mensajeErrorBus(error, accion = 'guardar') {
    const texto = `${error?.message ?? ''} ${error?.details ?? ''}`;

    switch (error?.code) {
        case '23505':
            if (/controlador_bus|buses_controlador_bus_unico/i.test(texto)) return MENSAJE_CONTROLADOR_BUS_OCUPADO;
            if (/usuario_bus|buses_usuario_bus_unico/i.test(texto)) return MENSAJE_USUARIO_BUS_OCUPADO;
            return /numero_interno/i.test(texto)
                ? 'Ya tienes un bus con ese número de unidad / disco.'
                : 'Ya existe un bus con esta placa.';

        case '55006': // boletos vendidos que quedarían sin asiento o en otro lugar
            return error.message;

        case '23503':
            if (accion === 'eliminar') {
                return 'No se puede eliminar el bus porque tiene registros relacionados (hojas de ruta o boletos).';
            }
            if (/grupo/i.test(texto)) return 'El grupo elegido ya no está disponible. Recarga la página.';
            if (/plantilla/i.test(texto)) return 'La plantilla elegida ya no está disponible. Recarga la página.';
            if (/usuario bus/i.test(texto)) return error.message;
            return 'La cooperativa ya no está disponible. Recarga la página.';

        case '23502': // dato obligatorio (mensaje de la base en español)
            return error.message || 'Revisa los campos obligatorios.';

        case '42501':
            return 'No tienes permisos para realizar esta operación.';

        case 'PGRST116':
            return 'El bus ya no está disponible o tus permisos cambiaron. Recarga la página.';

        case '23514':
            // Mensajes de la base sobre el chofer habitual o la cuenta del dueño.
            if (/chofer|dueño/i.test(error?.message ?? '')) return error.message;
            return 'Revisa los campos obligatorios y la longitud de los datos.';

        case '22001':
            return 'Revisa los campos obligatorios y la longitud de los datos.';

        default:
            return `No se pudo ${accion} el bus. Revisa tu conexión e inténtalo nuevamente.`;
    }
}

/** Nombre de la marca para mostrar ("Otro" muestra el texto escrito). */
export function nombreMarca(marcas, id, otra) {
    if (!id) return '';
    if (otra) return otra;
    return (marcas ?? []).find(m => String(m.id) === String(id))?.nombre ?? '';
}
