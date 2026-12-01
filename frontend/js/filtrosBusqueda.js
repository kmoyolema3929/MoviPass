// frontend/js/filtrosBusqueda.js
// Buscador de viajes (cambio 1, parte B). Sin DOM ni Supabase: se prueba con
// node --test (tests/filtrosBusqueda.test.cjs). Lo usan busqueda.js (el
// formulario) y resultadosBusqueda.js (las tarjetas y los filtros), en la
// portada sin sesión y en «Buscar viajes» del cliente (la misma búsqueda).

/** Máximo de asientos por compra (igual que reglasCompra.MAX_ASIENTOS_COMPRA y la base). */
export const MAX_ASIENTOS_BUSQUEDA = 10;

/** "2026-11-17" -> "2026-11-18" (sin depender de la zona horaria del equipo). */
export function diaSiguiente(fechaISO) {
    const [anio, mes, dia] = String(fechaISO).split('-').map(Number);
    return new Date(Date.UTC(anio, mes - 1, dia + 1)).toISOString().slice(0, 10);
}

/** "2026-11-05" -> "05/11/2026" */
export function fechaCorta(fechaISO) {
    const [anio, mes, dia] = String(fechaISO).slice(0, 10).split('-');
    return `${dia}/${mes}/${anio}`;
}

/**
 * Errores del formulario de búsqueda, junto a cada campo ({} si está bien).
 * Cambio 12 (filtro simple): nada es obligatorio. Sin origen o sin destino se
 * muestran los próximos viajes (como al entrar); con los dos, se busca la ruta.
 * @param {{origen, destino, cuando?, fecha, asientos}} v
 * @param {string} hoy Fecha de hoy en Ecuador (AAAA-MM-DD).
 */
export function revisarBusqueda(v, hoy) {
    const errores = {};

    if (v.origen && v.destino && String(v.origen) === String(v.destino)) {
        errores.destino = 'El origen y el destino deben ser diferentes.';
    }

    // Cambio 12: la fecha es opcional (sin fecha, los próximos viajes desde hoy).
    // Con «Elegir fecha» en Cuándo, hay que elegirla.
    if (v.cuando === 'fecha' && !v.fecha) errores.fecha = 'Elige la fecha del viaje.';
    else if (v.fecha && !/^\d{4}-\d{2}-\d{2}$/.test(v.fecha)) errores.fecha = 'Elige una fecha válida o déjala vacía.';
    else if (v.fecha && v.fecha < hoy) errores.fecha = 'La fecha de viaje no puede ser anterior a hoy.';

    const asientos = String(v.asientos ?? '').trim();
    if (!asientos) errores.asientos = 'Indica cuántos asientos necesitas.';
    else if (!/^\d+$/.test(asientos) || Number(asientos) < 1 || Number(asientos) > MAX_ASIENTOS_BUSQUEDA) {
        errores.asientos = `Elige de 1 a ${MAX_ASIENTOS_BUSQUEDA} asientos.`;
    }

    return errores;
}

/**
 * Criterios para buscar_viajes() a partir de los valores del formulario ya
 * revisados. Sin fecha, fecha = null: la base trae los próximos viajes desde hoy.
 */
export function criteriosBusqueda(v, hoy = fechaEcuador()) {
    // Cambio 12: con «Cuándo» (Hoy, Mañana, Elegir fecha) la fecha sale de ahí;
    // «Esta semana» busca sin fecha y la pantalla deja solo hasta el domingo (hasta).
    const conCuando = v.cuando !== undefined;
    const rango = conCuando ? rangoBusqueda(v.cuando, v.fecha, hoy) : { fecha: v.fecha || null, hasta: null };
    return {
        origenCantonId: Number(v.origen),
        destinoCantonId: Number(v.destino),
        fecha: rango.fecha,
        asientos: Number(v.asientos),
        ...(rango.hasta ? { hasta: rango.hasta } : {}),
        // Cambio 12 (buscador final): «Horario de salida» (lo filtra la base).
        ...(horarioValido(v.horario) ? { horario: v.horario } : {})
    };
}

/**
 * Cambio 12: «Cuándo» para buscar_viajes() (una ruta): Hoy, Mañana y Elegir
 * fecha dan la fecha; Todos y Esta semana van sin fecha (los próximos días);
 * Esta semana deja solo hasta el domingo (hasta).
 */
export function rangoBusqueda(cuando, fecha, hoy) {
    if (cuando === 'hoy') return { fecha: hoy, hasta: null };
    if (cuando === 'manana') return { fecha: sumarDias(hoy, 1), hasta: null };
    if (cuando === 'fecha') return { fecha: fecha || null, hasta: null };
    if (cuando === 'semana') return { fecha: null, hasta: rangoProximos('semana', hoy).hasta };
    return { fecha: null, hasta: null };
}

/* ---------- «Tipo de viaje» (cambio 12) ----------
   Directo = la frecuencia no tiene paradas intermedias. La base cuenta las
   paradas de cada viaje (buscar_viajes y proximos_viajes devuelven
   «paradas»; 20261212100000_busqueda_fecha_opcional_y_paradas.sql). */

/** Opciones del filtro: valor -> texto. '' = todos. */
export const TIPOS_VIAJE = { '': 'Todos', directo: 'Directo', paradas: 'Con paradas' };

/** Valor válido del filtro ('' si no es uno de los conocidos). */
export function tipoViajeValido(valor) {
    const tipo = String(valor ?? '');
    return tipo && Object.hasOwn(TIPOS_VIAJE, tipo) ? tipo : '';
}

/** Etiqueta de la tarjeta: «Directo», «1 parada», «3 paradas» ('' si no se sabe). */
export function textoParadas(paradas) {
    if (paradas === null || paradas === undefined || paradas === '') return '';
    const n = Number(paradas);
    if (!Number.isInteger(n) || n < 0) return '';
    if (n === 0) return 'Directo';
    return `${n} ${n === 1 ? 'parada' : 'paradas'}`;
}

/**
 * Recorrido de «Ver más» (cambio 12): origen (con la hora de salida), las
 * paradas en su orden (con su hora estimada si la hay) y el destino.
 * Las paradas llegan ya ordenadas de detalle_viaje_publico().
 * @param {{origen: string, destino: string, hora?: string, paradas?: {nombre: string, hora_estimada?: string}[],
 *          llegada?: {hora: string, diaSiguiente?: boolean}|null}} v
 *        llegada (cambio 12): la llegada aproximada (duración de la frecuencia).
 * @returns {{tipo: 'origen'|'parada'|'destino', lugar: string, hora: string, nota: string}[]}
 */
export function recorridoViaje(v = {}) {
    const hora = valor => (valor ? String(valor).slice(0, 5) : '');
    const paradas = (Array.isArray(v.paradas) ? v.paradas : [])
        .filter(p => String(p?.nombre ?? '').trim())
        .map(p => ({ tipo: 'parada', lugar: String(p.nombre).trim(), hora: hora(p.hora_estimada), nota: hora(p.hora_estimada) ? 'hora estimada' : '' }));
    return [
        { tipo: 'origen', lugar: String(v.origen ?? ''), hora: hora(v.hora), nota: 'salida' },
        ...paradas,
        { tipo: 'destino', lugar: String(v.destino ?? ''), hora: hora(v.llegada?.hora),
          nota: v.llegada?.hora ? `llegada aprox.${v.llegada.diaSiguiente ? ' (día siguiente)' : ''}` : 'llegada' }
    ];
}

/** Frase del recorrido: «Viaje directo: sin paradas intermedias.» o «2 paradas intermedias.». */
export function textoRecorrido(paradas) {
    const n = Array.isArray(paradas) ? paradas.length : Number(paradas) || 0;
    if (n === 0) return 'Viaje directo: sin paradas intermedias.';
    return `${n} ${n === 1 ? 'parada intermedia' : 'paradas intermedias'}.`;
}

/** ¿El viaje es del tipo elegido? Sin el dato de paradas (base anterior) no se descarta. */
export function cumpleTipoViaje(viaje, tipo) {
    const filtro = tipoViajeValido(tipo);
    if (!filtro || viaje?.paradas === null || viaje?.paradas === undefined) return true;
    return filtro === 'directo' ? viaje.paradas === 0 : viaje.paradas > 0;
}

/** Viaje para las tarjetas a partir de una fila de buscar_viajes(). */
export function viajeDesdeFila(fila) {
    const precio = Number(fila?.precio);
    if (fila?.precio === null || fila?.precio === '' || !Number.isFinite(precio)) {
        throw new Error('El viaje tiene un precio inválido.');
    }

    return {
        id: String(fila.viaje_id),
        fecha: fila.fecha,
        hora: String(fila.hora ?? ''),
        salidaEn: `${fila.fecha}T${fila.hora}-05:00`,
        origen: fila.origen,
        destino: fila.destino,
        tipo: fila.tipo,
        precio,
        cooperativaId: String(fila.cooperativa_id),
        cooperativaNombre: fila.cooperativa,
        logoUrl: fila.logo_url ?? '',
        colorPrimario: fila.color_primario ?? '',
        colorSecundario: fila.color_secundario ?? '',
        grupoId: fila.grupo_id ? String(fila.grupo_id) : '',
        grupoNombre: fila.grupo ?? '',
        tipoBusNombre: fila.tipo_bus ?? '',
        asientosTotal: Number(fila.asientos_total ?? 0),
        asientosLibres: Number(fila.asientos_libres ?? 0),
        tieneFoto: Boolean(fila.tiene_foto),
        // Cambio 12 (20261210090000_destacados_en_lista.sql): destacada = la
        // frecuencia es destacada; enBloque = este viaje sale como destacado
        // (con «⭐ Destacado», al inicio de su página).
        frecuenciaId: fila.frecuencia_id === null || fila.frecuencia_id === undefined ? '' : String(fila.frecuencia_id),
        destacada: Boolean(fila.destacada),
        ordenDestacado: fila.orden_destacado === null || fila.orden_destacado === undefined
            ? null : Number(fila.orden_destacado),
        enBloque: Boolean(fila.en_bloque),
        // Cambio 12: paradas intermedias (0 = directo); null si la base no lo trae.
        paradas: fila.paradas === null || fila.paradas === undefined ? null : Number(fila.paradas)
    };
}

/* ---------- Destacados dentro de la lista (cambio 12) ----------
   Cada FRECUENCIA destacada sale una sola vez como destacada, con su
   próximo viaje que cumple la búsqueda y los filtros, y con la etiqueta
   «⭐ Destacado». Van hasta MAX_DESTACADOS al inicio de CADA página,
   intercalados por cooperativa y con un orden que rota cada día. Los demás
   viajes (también los otros de esas frecuencias) salen en la lista normal,
   sin etiqueta. Cada viaje sale UNA sola vez y ninguna página pierde viajes.
   En «Viajes disponibles» lo arma la base (proximos_viajes, porque pagina
   ella: en_bloque y el orden ya vienen); en los resultados del buscador lo
   arma ordenarConDestacados() después de los filtros de la pantalla, con
   las mismas reglas (20261210090000_destacados_en_lista.sql). */

/** Máximo de destacados al inicio de cada página (igual que la base). */
export const MAX_DESTACADOS = 3;

/** Día 0 del orden rotativo (igual que destacadas.DIA_BASE y la base). */
export const DIA_BASE_DESTACADOS = '2026-01-01';

/** Días enteros desde DIA_BASE_DESTACADOS hasta fechaISO. */
export function diasDesdeBaseDestacados(fechaISO) {
    return Math.round((Date.parse(`${fechaISO}T00:00:00Z`) - Date.parse(`${DIA_BASE_DESTACADOS}T00:00:00Z`)) / 86400000);
}

const modulo = (a, n) => ((a % n) + n) % n;
// Como ordena la base: uuid como texto (en minúsculas) y bigint como número.
const compararTexto = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const compararId = (a, b) => (/^\d+$/.test(a) && /^\d+$/.test(b)
    ? Number(a) - Number(b) || compararTexto(a, b)
    : compararTexto(a, b));

/**
 * Orden de los destacados del día: intercalados por cooperativa (primero
 * una de cada cooperativa, luego la segunda de cada una...). Con dia = días
 * desde DIA_BASE_DESTACADOS y C = cooperativas:
 *   turno de la cooperativa = (posición por id - dia) mod C
 *   vuelta de la frecuencia = (posición por id en su cooperativa - floor(dia / C)) mod (sus frecuencias)
 * y se ordena por (vuelta, turno). Cada día va primera otra cooperativa y,
 * cada C días, otra frecuencia de cada cooperativa: cada frecuencia tiene su
 * día de ir primera. Igual que proximos_viajes() en la base.
 * @param {object[]} candidatos un viaje por frecuencia (cooperativaId, frecuenciaId)
 * @param {string} hoy fecha de Ecuador (AAAA-MM-DD)
 */
export function ordenDestacados(candidatos, hoy) {
    const lista = [...(candidatos ?? [])];
    if (lista.length === 0) return [];
    const dia = diasDesdeBaseDestacados(hoy);
    const cooperativas = [...new Set(lista.map(v => String(v.cooperativaId)))].sort(compararTexto);
    const ciclo = Math.floor(dia / cooperativas.length);

    const conTurno = [];
    cooperativas.forEach((cooperativa, posicion) => {
        const propias = lista.filter(v => String(v.cooperativaId) === cooperativa)
            .sort((a, b) => compararId(String(a.frecuenciaId), String(b.frecuenciaId)));
        propias.forEach((viaje, i) => conTurno.push({
            viaje,
            vuelta: modulo(i - ciclo, propias.length),
            turno: modulo(posicion - dia, cooperativas.length)
        }));
    });
    return conTurno.sort((a, b) => a.vuelta - b.vuelta || a.turno - b.turno).map(x => x.viaje);
}

/**
 * Cuántos destacados caben: hasta `porPaginaDestacados` al inicio de cada
 * página, en las páginas que hay (en la última, no más que sus viajes).
 */
export function destacadosQueCaben(total, destacados, porPagina, porPaginaDestacados) {
    if (total <= 0 || porPaginaDestacados <= 0) return 0;
    const paginas = Math.ceil(total / porPagina);
    const ultima = total - (paginas - 1) * porPagina;
    return Math.min(destacados, (paginas - 1) * porPaginaDestacados + Math.min(porPaginaDestacados, ultima));
}

/**
 * Lista completa en el orden de las páginas: en cada página primero sus
 * destacados (enBloque: true, hasta `max`) y luego los demás por fecha y hora.
 * Recibe los viajes YA filtrados y por fecha y hora: un destacado que no
 * cumple los filtros no está y no aparece. Cada frecuencia destacada sale
 * una vez como destacada, con su primer viaje de la lista; sus otros viajes
 * van en la lista normal. Si no hay páginas para todos los destacados, los
 * que no caben van en la lista normal. No cambia la lista original ni repite
 * viajes: devuelve copias con enBloque y ordenDestacado (null fuera del bloque).
 * @param {object[]} viajes de viajeDesdeFila()
 * @param {{hoy?: string, porPagina?: number, max?: number}} [opciones]
 */
export function ordenarConDestacados(viajes, { hoy = fechaEcuador(), porPagina = 10, max = MAX_DESTACADOS } = {}) {
    const lista = viajes ?? [];
    const l = Math.max(1, Math.trunc(Number(porPagina)) || 1);
    const k = Math.min(Math.max(0, Math.trunc(Number(max)) || 0), l);

    // El próximo viaje de cada frecuencia destacada (el primero de la lista).
    const primeros = new Map();
    for (const v of lista) {
        const frecuencia = String(v.frecuenciaId ?? '');
        if (v.destacada && frecuencia && !primeros.has(frecuencia)) primeros.set(frecuencia, v);
    }
    const caben = destacadosQueCaben(lista.length, primeros.size, l, k);
    const bloque = ordenDestacados([...primeros.values()], hoy).slice(0, caben);
    const enBloque = new Set(bloque);
    const normales = lista.filter(v => !enBloque.has(v));

    // Página por página: sus destacados y luego los normales hasta llenarla.
    const resultado = [];
    let b = 0;
    let n = 0;
    while (b < bloque.length || n < normales.length) {
        const inicio = resultado.length;
        for (let i = 0; i < k && b < bloque.length; i++, b++) {
            resultado.push({ ...bloque[b], enBloque: true, ordenDestacado: b });
        }
        while (resultado.length - inicio < l && n < normales.length) {
            resultado.push({ ...normales[n++], enBloque: false, ordenDestacado: null });
        }
    }
    return resultado;
}

/**
 * Separa los viajes de UNA página: el bloque «Destacados» (enBloque) y el
 * resto, cada parte en su orden. Cada página puede traer su bloque.
 * @returns {{bloque: object[], resto: object[]}}
 */
export function separarBloque(viajes) {
    const bloque = [];
    const resto = [];
    for (const v of viajes ?? []) (v.enBloque ? bloque : resto).push(v);
    return { bloque, resto };
}

/**
 * Opciones únicas para un filtro, ordenadas por nombre: [[valor, nombre]].
 * El grupo de bus es de cada cooperativa: su nombre lleva la cooperativa.
 */
export function opcionesFiltro(viajes, tipo) {
    const mapa = new Map();
    for (const v of viajes ?? []) {
        if (tipo === 'cooperativa') mapa.set(v.cooperativaId, v.cooperativaNombre);
        else if (tipo === 'grupo' && v.grupoId) mapa.set(v.grupoId, `${v.grupoNombre} · ${v.cooperativaNombre}`);
    }
    return [...mapa].sort((a, b) => String(a[1]).localeCompare(String(b[1]), 'es'));
}

/** Viajes que cumplen los filtros (vacío = todos). No cambia la lista original. */
export function filtrarViajes(viajes, { cooperativa = '', grupo = '', tipo = '', hasta = '' } = {}) {
    return (viajes ?? []).filter(v =>
        (!cooperativa || v.cooperativaId === cooperativa) && (!grupo || v.grupoId === grupo)
        && cumpleTipoViaje(v, tipo) && (!hasta || String(v.fecha) <= hasta));
}

/** Texto de los asientos libres de la tarjeta. */
export function textoAsientosLibres(libres) {
    const n = Number(libres) || 0;
    if (n === 0) return 'Sin asientos libres';
    if (n === 1) return '¡Último asiento libre!';
    if (n <= 5) return `¡Últimos ${n} asientos libres!`;
    return `${n} asientos libres`;
}

/** Asientos libres en la tarjeta compacta (cambio 12): «40 libres», «¡Últimos 3!». */
export function textoLibresCorto(libres) {
    const n = Number(libres) || 0;
    if (n === 0) return 'Sin asientos';
    if (n === 1) return '¡Último!';
    if (n <= 5) return `¡Últimos ${n}!`;
    return `${n} libres`;
}

/** "2026-11-28" -> "28/11" (fecha corta de la tarjeta compacta). */
export function fechaDiaMes(fechaISO) {
    return fechaCorta(fechaISO).slice(0, 5);
}

/** Tipo de la frecuencia como lo ve el cliente (igual que frecuenciasForm.TIPOS_FRECUENCIA). */
export function textoTipoViaje(tipo) {
    return { directa: 'Directa', compartida: 'Con paradas' }[tipo] ?? '';
}

/**
 * Texto del estado de los resultados.
 * @param {{conFecha?: boolean}} [opciones] conFecha: false si se buscó sin fecha (próximos viajes).
 */
export function textoEstado(total, visibles, { conFecha = true, semana = false } = {}) {
    if (total === 0 && semana) return 'No se encontraron viajes para el origen, destino y asientos elegidos esta semana.';
    if (visibles === 0 && semana) return 'No hay viajes esta semana que coincidan con los filtros. Prueba con «Todos».';
    if (total === 0 && !conFecha) {
        return `No se encontraron viajes para el origen, destino y asientos elegidos en los próximos ${DIAS_PROXIMOS} días.`;
    }
    if (total === 0) return 'No se encontraron viajes para el origen, destino, fecha y asientos elegidos. Prueba con otra fecha.';
    if (visibles === 0) return 'No hay viajes que coincidan con los filtros seleccionados.';
    return `${visibles} ${visibles === 1 ? 'viaje encontrado' : 'viajes encontrados'}.`;
}

/**
 * Dirección de la selección de asientos de un viaje (relativa a la página base dada).
 * Cambio 12: con los asientos del filtro (2 a 10), la selección abre con esa
 * cantidad de pasajeros (&asientos=); con 1, sin valor o inválido no se agrega.
 */
export function urlSeleccion(base, viajeId, asientos) {
    const url = `${base}?viaje_id=${encodeURIComponent(viajeId)}`;
    const texto = String(asientos ?? '').trim();
    const n = Number(texto);
    return /^\d+$/.test(texto) && n > 1 && n <= MAX_ASIENTOS_BUSQUEDA ? `${url}&asientos=${n}` : url;
}

/**
 * Parámetros de la dirección para repetir una búsqueda
 * (?origen=&destino=&fecha=&asientos=&tipo=). Cambio 12: sin fecha (o con una
 * fecha pasada o inválida) queda vacía: los próximos viajes desde hoy.
 */
export function busquedaDesdeUrl(search, hoy) {
    const p = new URLSearchParams(search ?? '');
    const entero = valor => (/^\d+$/.test(valor ?? '') ? valor : '');
    const fecha = p.get('fecha') ?? '';
    return {
        origen: entero(p.get('origen')),
        destino: entero(p.get('destino')),
        fecha: /^\d{4}-\d{2}-\d{2}$/.test(fecha) && fecha >= hoy ? fecha : '',
        asientos: entero(p.get('asientos')) || '1',
        tipo: tipoViajeValido(p.get('tipo')),
        // Cambio 12: «Cuándo» (hoy, manana, semana; con fecha, «Elegir fecha») y la cooperativa.
        cuando: /^\d{4}-\d{2}-\d{2}$/.test(fecha) && fecha >= hoy ? 'fecha' : cuandoValido(p.get('cuando')),
        cooperativa: /^[0-9a-f-]{36}$/i.test(p.get('cooperativa') ?? '') ? p.get('cooperativa') : '',
        // Cambio 12 (buscador final): «Horario de salida».
        horario: horarioValido(p.get('horario'))
    };
}

/** Cambio 12: valores de «Cuándo» que se guardan en la dirección (?cuando=); otro = «todos». */
export function cuandoValido(valor) {
    return ['hoy', 'manana', 'semana'].includes(valor) ? valor : 'todos';
}

/**
 * Cambio 12: la dirección con todos los filtros del buscador (al buscar o al
 * cambiar Cuándo, Tipo o Cooperativa): origen y destino (solo los dos
 * juntos), fecha («Elegir fecha») o cuando (hoy, manana, semana), asientos
 * (si no es 1), tipo y cooperativa. Conserva los demás parámetros.
 * @param {string} search location.search actual
 * @param {{origen, destino, cuando, fecha, asientos, tipo, cooperativa}} v valores del formulario
 */
export function consultaConFiltros(search, v) {
    const p = new URLSearchParams(search ?? '');
    for (const clave of ['origen', 'destino', 'fecha', 'cuando', 'horario', 'asientos', 'tipo', 'cooperativa']) p.delete(clave);
    if (v.origen && v.destino) {
        p.set('origen', String(v.origen));
        p.set('destino', String(v.destino));
    }
    if (v.cuando === 'fecha' && v.fecha) p.set('fecha', String(v.fecha));
    else if (cuandoValido(v.cuando) !== 'todos') p.set('cuando', v.cuando);
    if (horarioValido(v.horario)) p.set('horario', v.horario);
    if (String(v.asientos ?? '1') !== '1' && v.asientos) p.set('asientos', String(v.asientos));
    if (tipoViajeValido(v.tipo)) p.set('tipo', v.tipo);
    if (v.cooperativa) p.set('cooperativa', String(v.cooperativa));
    const consulta = p.toString();
    return consulta ? `?${consulta}` : '';
}

/**
 * Cambio 12: las ciudades de una lista (Origen o Destino) agrupadas por
 * provincia, las dos en orden alfabético: [{provincia, ciudades: [{id, texto}]}].
 * @param {object[]} cantones  catálogo (id, provincia_id, nombre, ciudad, etiqueta)
 * @param {object[]} provincias  catálogo (id, nombre)
 * @param {Iterable|null} ids  cantones con viajes (ciudades_con_viajes); null = todos
 * @param {Array} [extra] cantones que deben estar aunque no tengan viajes (el de la dirección)
 */
export function gruposCiudades(cantones, provincias, ids = null, extra = []) {
    const permitidos = ids ? new Set([...ids, ...extra].filter(Boolean).map(String)) : null;
    const nombreProvincia = new Map((provincias ?? []).map(pr => [String(pr.id), String(pr.nombre)]));
    const grupos = new Map();
    for (const c of cantones ?? []) {
        if (permitidos && !permitidos.has(String(c.id))) continue;
        const provincia = nombreProvincia.get(String(c.provincia_id)) ?? 'Otras';
        if (!grupos.has(provincia)) grupos.set(provincia, []);
        grupos.get(provincia).push({ id: String(c.id), texto: etiquetaCiudad(c) });
    }
    const orden = (a, b) => a.localeCompare(b, 'es');
    return [...grupos]
        .sort(([a], [b]) => orden(a, b))
        .map(([provincia, ciudades]) => ({ provincia, ciudades: ciudades.sort((a, b) => orden(a.texto, b.texto)) }));
}

/** Nombre de la ciudad en la lista (igual que lugares.etiquetaCanton). */
function etiquetaCiudad(c) {
    if (c?.etiqueta) return String(c.etiqueta).trim();
    const nombre = String(c?.nombre ?? '').trim();
    const ciudad = String(c?.ciudad ?? '').trim();
    return !ciudad || ciudad.toLowerCase() === nombre.toLowerCase() ? nombre : `${nombre} (${ciudad})`;
}

/* ---------- Cambio 12 (buscador final): horario de salida ---------- */

/** Botones de «Horario de salida»: valor -> texto ('' = cualquiera). Igual que _en_horario() en la base. */
export const HORARIOS = {
    '': 'Cualquiera',
    madrugada: 'Madrugada',
    manana: 'Por la mañana',
    tarde: 'Por la tarde',
    noche: 'Por la noche'
};

/** Rango de cada horario (para el título del botón). */
export const RANGOS_HORARIO = {
    madrugada: '00:00–05:59',
    manana: '06:00–11:59',
    tarde: '12:00–17:59',
    noche: '18:00–23:59'
};

/** Horario válido para la dirección y la base ('' = cualquiera). */
export function horarioValido(valor) {
    return ['madrugada', 'manana', 'tarde', 'noche'].includes(valor) ? valor : '';
}

/* ---------- Cambio 12 (buscador final): ciudades con buscador ---------- */

/** Sin tildes, mayúsculas ni espacios sobrantes (igual que lugares.textoComparable). */
export function comparable(texto) {
    return String(texto ?? '').trim().toLowerCase().normalize('NFD')
        .replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ');
}

/**
 * ¿La ciudad coincide con lo escrito? Sin tildes ni mayúsculas. Vale si el
 * nombre (o su provincia) lo contiene, o si una palabra empieza como lo
 * escrito y tiene sus letras en orden: «sto» → «Santo Domingo».
 */
export function coincideCiudad(texto, consulta, provincia = '') {
    const q = comparable(consulta);
    if (!q) return true;
    const t = comparable(texto);
    if (t.includes(q) || comparable(provincia).includes(q)) return true;
    const palabras = t.split(/[\s()-]+/).filter(Boolean);
    // Cada palabra escrita debe coincidir con alguna del nombre («sto dom» → «Santo Domingo»).
    return q.split(' ').every(parte => t.includes(parte) || palabras.some((palabra) => {
        if (!palabra.startsWith(parte[0])) return false;
        let i = 0;
        for (const letra of palabra) if (letra === parte[i]) i++;
        return i === parte.length;
    }));
}

/** Grupos (de gruposCiudades) con solo las ciudades que coinciden; sin grupos vacíos. */
export function filtrarGruposCiudades(grupos, consulta) {
    return (grupos ?? [])
        .map(g => ({ provincia: g.provincia, ciudades: g.ciudades.filter(c => coincideCiudad(c.texto, consulta, g.provincia)) }))
        .filter(g => g.ciudades.length > 0);
}

/**
 * Ciudades posibles en una lista según lo elegido en la otra (pares origen-destino
 * de ciudades_con_viajes). Sin pares o sin ciudad elegida: null (todas las de esa lista).
 * @param {string[][]|null} pares [[origen, destino], ...]
 * @param {'origen'|'destino'} lista la lista que se arma
 * @param {string} otra lo elegido en la otra lista
 */
export function ciudadesPosibles(pares, lista, otra) {
    if (!pares || !otra) return null;
    const [mia, suya] = lista === 'destino' ? [1, 0] : [0, 1];
    return new Set(pares.filter(p => p[suya] === String(otra)).map(p => p[mia]));
}

/** Cambio 12: cuántos de «Más filtros» están activos (Tipo de viaje y Cooperativa). */
export function cantidadMasFiltros({ tipo = '', cooperativa = '' } = {}) {
    return (tipoViajeValido(tipo) ? 1 : 0) + (cooperativa ? 1 : 0);
}

/** Texto del botón: «Más filtros» o «Más filtros · 1». */
export function textoMasFiltros(cantidad) {
    return cantidad > 0 ? `Más filtros · ${cantidad}` : 'Más filtros';
}

/** Consulta de la dirección con el «Tipo de viaje» elegido ('' lo quita). Conserva lo demás. */
export function consultaConTipo(search, tipo) {
    const p = new URLSearchParams(search ?? '');
    const valor = tipoViajeValido(tipo);
    if (valor) p.set('tipo', valor);
    else p.delete('tipo');
    const consulta = p.toString();
    return consulta ? `?${consulta}` : '';
}

/**
 * Consulta de la dirección con la búsqueda hecha (?origen=&destino=&fecha=&asientos=),
 * para que al volver de «Elegir asientos» o al recargar se repita con los
 * mismos filtros (busquedaDesdeUrl la lee). Conserva los demás parámetros.
 * @param {string} search  location.search actual
 * @param {{origenCantonId, destinoCantonId, fecha, asientos}} criterios  de criteriosBusqueda()
 */
export function consultaConBusqueda(search, criterios) {
    const p = new URLSearchParams(search ?? '');
    p.set('origen', String(criterios.origenCantonId));
    p.set('destino', String(criterios.destinoCantonId));
    // Cambio 12: sin fecha (próximos viajes desde hoy) no va en la dirección.
    if (criterios.fecha) p.set('fecha', String(criterios.fecha));
    else p.delete('fecha');
    p.set('asientos', String(criterios.asientos));
    return `?${p.toString()}`;
}

/* ---------- Próximos viajes de la portada (cambio 12) ---------- */

/** Días hacia adelante que muestra «Próximos viajes» (igual que proximos_viajes() en la base). */
export const DIAS_PROXIMOS = 14;

/** Filtros rápidos: valor -> texto del botón. «todos» es la lista inicial. */
export const FILTROS_PROXIMOS = {
    todos: 'Todos',
    hoy: 'Hoy',
    manana: 'Mañana',
    semana: 'Esta semana'
};

/** Cambio 12: los botones de «Cuándo» del buscador (los de arriba y «Elegir fecha»). */
export const OPCIONES_CUANDO = { ...FILTROS_PROXIMOS, fecha: 'Elegir fecha' };

/** "2026-11-24" + 3 -> "2026-11-27" (sin depender de la zona horaria del equipo). */
export function sumarDias(fechaISO, dias) {
    const [anio, mes, dia] = String(fechaISO).split('-').map(Number);
    return new Date(Date.UTC(anio, mes - 1, dia + Number(dias))).toISOString().slice(0, 10);
}

/** Domingo de la semana de la fecha (lunes a domingo); si ya es domingo, la misma fecha. */
export function finDeSemana(fechaISO) {
    const [anio, mes, dia] = String(fechaISO).split('-').map(Number);
    const diaSemana = new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay(); // 0 = domingo
    return sumarDias(fechaISO, diaSemana === 0 ? 0 : 7 - diaSemana);
}

/**
 * Fechas (desde, hasta) para proximos_viajes() según el filtro rápido.
 * @param {string} filtro todos | hoy | manana | semana (otro valor = todos)
 * @param {string} hoy Fecha de hoy en Ecuador (AAAA-MM-DD), de fechaHoyEcuador().
 */
export function rangoProximos(filtro, hoy, fecha = '') {
    const limite = sumarDias(hoy, DIAS_PROXIMOS);
    // Cambio 12: «Elegir fecha» (solo ese día).
    if (filtro === 'fecha' && /^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { desde: fecha, hasta: fecha };
    if (filtro === 'hoy') return { desde: hoy, hasta: hoy };
    if (filtro === 'manana') {
        const manana = sumarDias(hoy, 1);
        return { desde: manana, hasta: manana };
    }
    if (filtro === 'semana') {
        const domingo = finDeSemana(hoy);
        return { desde: hoy, hasta: domingo < limite ? domingo : limite };
    }
    return { desde: hoy, hasta: limite };
}

/* ---------- Lista agrupada por fecha (cambio 12) ---------- */

const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** Fecha de hoy en Ecuador (AAAA-MM-DD), sin depender de la zona horaria del equipo. */
export function fechaEcuador(ahora = new Date()) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(ahora);
}

/** Nombre del día de la semana de una fecha AAAA-MM-DD («viernes»). */
export function diaSemana(fechaISO) {
    const [anio, mes, dia] = String(fechaISO).split('-').map(Number);
    return DIAS_SEMANA[new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay()];
}

/**
 * Encabezado de un día en la lista: «Hoy, viernes 28/11», «Mañana, sábado
 * 29/11» y, los demás días, «Domingo 30/11».
 * @param {string} fechaISO
 * @param {string} hoy Fecha de hoy en Ecuador (AAAA-MM-DD).
 */
export function tituloDia(fechaISO, hoy) {
    const nombre = diaSemana(fechaISO);
    const fecha = fechaDiaMes(fechaISO);
    if (fechaISO === hoy) return `Hoy, ${nombre} ${fecha}`;
    if (fechaISO === sumarDias(hoy, 1)) return `Mañana, ${nombre} ${fecha}`;
    return `${nombre.charAt(0).toUpperCase()}${nombre.slice(1)} ${fecha}`;
}

/**
 * Día corto en la tarjeta del bloque «Destacados» (ahí no hay encabezado por
 * día): «Hoy», «Mañana» o «Dom 30/11».
 */
export function diaCorto(fechaISO, hoy) {
    if (fechaISO === hoy) return 'Hoy';
    if (fechaISO === sumarDias(hoy, 1)) return 'Mañana';
    const nombre = diaSemana(fechaISO).slice(0, 3);
    return `${nombre.charAt(0).toUpperCase()}${nombre.slice(1)} ${fechaDiaMes(fechaISO)}`;
}

/**
 * Agrupa los viajes de UNA página por fecha, en el orden en que llegan
 * (ya vienen por fecha y hora). Cada página se agrupa por separado: si una
 * página empieza a mitad de un día, su primer grupo repite el encabezado.
 * @returns {{fecha: string, titulo: string, viajes: object[]}[]}
 */
export function agruparPorFecha(viajes, hoy) {
    const grupos = [];
    for (const viaje of viajes ?? []) {
        const ultimo = grupos[grupos.length - 1];
        if (ultimo && ultimo.fecha === viaje.fecha) ultimo.viajes.push(viaje);
        else grupos.push({ fecha: viaje.fecha, titulo: tituloDia(viaje.fecha, hoy), viajes: [viaje] });
    }
    return grupos;
}

/** Texto del estado de «Próximos viajes». conTipo (cambio 12): con un «Tipo de viaje» elegido. */
export function textoProximos(visibles, filtro = 'todos', conCooperativa = false, conTipo = false, fecha = '', conHorario = false) {
    if (visibles === 0) {
        if (filtro === 'todos' && !conCooperativa && !conTipo && !conHorario) {
            return 'Por ahora no hay viajes a la venta. Vuelve más tarde o busca tu ruta con el buscador.';
        }
        const cuando = filtro === 'fecha' && fecha ? `para el ${fechaDiaMes(fecha)}`
            : ({ hoy: 'para hoy', manana: 'para mañana', semana: 'para esta semana' }[filtro] ?? 'en los próximos días');
        return `No hay viajes ${conTipo ? 'de ese tipo ' : ''}${conHorario ? 'en ese horario ' : ''}a la venta ${cuando}${conCooperativa ? ' con esta cooperativa' : ''}. Prueba con otro filtro.`;
    }
    return `${visibles} ${visibles === 1 ? 'viaje' : 'viajes'} a la venta.`;
}

/* ---------- Distribución de la portada (cambio 12) ---------- */

/** Contador de la cabecera: «12 viajes»; con más páginas por cargar, «12+ viajes». */
export function textoContador(cantidad, hayMas = false) {
    const n = Math.max(0, Number(cantidad) || 0);
    return `${n}${hayMas ? '+' : ''} ${n === 1 && !hayMas ? 'viaje' : 'viajes'}`;
}

/**
 * Resumen de los filtros para el botón «Filtros» del teléfono:
 * «Ambato → Loja · 27/11 · 1 asiento · Directo». Sin fecha o sin tipo, no
 * se nombran.
 * @param {{origen: string, destino: string, fecha: string, asientos: string, tipo?: string}} v textos
 *        elegidos (tipo: el valor del filtro «Tipo de viaje»)
 */
export function resumenFiltros(v) {
    // Cambio 12: sin origen ni destino, todos los viajes (con lo demás elegido).
    const partes = [!v?.origen && !v?.destino ? 'Todos los viajes' : `${v.origen || 'Cualquier ciudad'} → ${v.destino || 'Cualquier ciudad'}`];
    if (/^\d{4}-\d{2}-\d{2}$/.test(v?.fecha ?? '')) partes.push(fechaDiaMes(v.fecha));
    else if (['hoy', 'manana', 'semana'].includes(v?.cuando)) partes.push(FILTROS_PROXIMOS[v.cuando]);
    // Cambio 12 (buscador final): el horario de salida, si se eligió.
    if (horarioValido(v?.horario)) partes.push(HORARIOS[v.horario]);
    const n = Number(v.asientos);
    if (Number.isInteger(n) && n > 0) partes.push(`${n} ${n === 1 ? 'asiento' : 'asientos'}`);
    const tipo = tipoViajeValido(v.tipo);
    if (tipo) partes.push(TIPOS_VIAJE[tipo]);
    return partes.join(' · ');
}
