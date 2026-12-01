// frontend/js/tarjetaViaje.js
// Tarjeta de un viaje tal como la ve el cliente (cambio 1, parte B; cambio 12).
//  - Tarjeta de una línea, en columnas alineadas (cambio 12): cooperativa
//    (logo y nombre), horas («20:00 → 02:00», con «+1» si llega al día
//    siguiente), ruta (con «Directo» o «N paradas»), asientos libres, precio,
//    «Ver más» y «Elegir asientos». Si la tarjeta es angosta (por su
//    propio ancho, no el de la pantalla: igual en la portada y en el panel del
//    cliente), dos líneas; ningún texto se corta, lo que no cabe baja de línea (CSS).
//  - Lista agrupada por fecha (crearListaPorFecha): encabezados «Hoy, viernes
//    28/11», «Mañana, sábado 29/11», «Domingo 30/11»... Las tarjetas no
//    repiten la fecha.
//  - Destacados (cambio 12): cada frecuencia destacada sale una vez como
//    destacada (su próximo viaje), con la etiqueta «⭐ Destacado», en el
//    bloque «Destacados» al inicio de su página (máximo 3 por página, arriba
//    de los encabezados por día, con el día en la tarjeta). Los demás viajes
//    no llevan etiqueta. Cada viaje sale una sola vez.
//  - «Ver más» abre un panel aparte (offcanvas de Bootstrap, a la derecha;
//    en el teléfono a pantalla completa) con la cooperativa, el bus, las
//    paradas, la plantilla en solo lectura con leyenda y «Elegir asientos».
//    El detalle se pide una sola vez por viaje con detalle_viaje_publico().
// La usan «Viajes disponibles» de la portada (proximosViajes.js), los
// resultados del buscador (resultadosBusqueda.js, en la portada y en
// pages/cliente/buscar.html) y las vistas previas de «Mi cooperativa» y
// «Publicidad» del gerente.
// La marca se pinta con marcaDeCooperativa() y marcaViaje.js, igual que en la
// compra. Todo con createElement y textContent (sin innerHTML).

import { detalleViaje, urlFotoBus } from './consultaBusqueda.js';
import { dibujarMapaSoloLectura } from './mapaSoloLectura.js';
import { textoLlegada } from './duracionViaje.js';
import { colorNombreSobreBlanco, marcaDeCooperativa } from './marcaCooperativa.js';
import { crearLogoMarca, ponerVariablesMarca } from './marcaViaje.js';
import {
    agruparPorFecha, diaCorto, diaSemana, fechaCorta, fechaEcuador, separarBloque, textoAsientosLibres,
    textoLibresCorto, textoParadas, textoRecorrido, recorridoViaje, urlSeleccion
} from './filtrosBusqueda.js';

function crearElemento(etiqueta, clases, texto) {
    const elemento = document.createElement(etiqueta);
    if (clases) elemento.className = clases;
    if (texto !== undefined) elemento.textContent = texto;
    return elemento;
}

/** Marca cada parte (data-parte) para las pruebas y los estilos. */
function parte(elemento, nombre) {
    if (!elemento.dataset) elemento.dataset = {}; // en el navegador dataset ya existe (y es de solo lectura)
    elemento.dataset.parte = nombre;
    return elemento;
}

/**
 * Ruta de la selección de asientos. Se calcula desde la página actual:
 *  - index raíz (/index.html)          -> pages/seleccion-asientos.html
 *  - cualquier página dentro de /pages -> ../seleccion-asientos.html
 */
function rutaSeleccionAsientos() {
    const base = document.baseURI;
    if (!base) return 'seleccion-asientos.html'; // respaldo para pruebas/entornos sin URL

    const url = new URL(base);
    const relativa = /\/pages\//.test(url.pathname) ? '../seleccion-asientos.html' : 'pages/seleccion-asientos.html';
    return new URL(relativa, url).href;
}

/** Marca de la cooperativa del viaje (los campos de viajeDesdeFila). */
export function marcaDeViaje(viaje) {
    return marcaDeCooperativa({
        nombre: viaje.cooperativaNombre,
        logo_url: viaje.logoUrl,
        color_primario: viaje.colorPrimario,
        color_secundario: viaje.colorSecundario
    });
}

const textoPrecio = viaje => `$${Number(viaje.precio).toFixed(2)}`;
const textoHora = viaje => viaje.hora.slice(0, 5);

/**
 * Cambio 12: las horas juntas, siempre en el mismo lugar: «20:00 → 02:00» y,
 * si llega al día siguiente, un «+1» pequeño («Llega al día siguiente»). Sin
 * duración en la frecuencia, solo la salida.
 */
function crearHoras(viaje) {
    const horas = crearElemento('span', 'mp-viaje__hora');
    horas.appendChild(crearElemento('span', 'mp-viaje__salida', textoHora(viaje)));
    if (viaje.llegada?.hora) {
        const flecha = crearElemento('span', 'mp-viaje__flecha', ' → ');
        flecha.setAttribute('aria-hidden', 'true');
        horas.append(flecha, crearElemento('span', 'mp-viaje__llegada-hora', viaje.llegada.hora));
        horas.title = `Sale ${textoHora(viaje)} · ${textoLlegada(viaje.llegada)}`;
        if (viaje.llegada.diaSiguiente) {
            const masUno = crearElemento('sup', 'mp-viaje__mas-uno', '+1');
            masUno.title = 'Llega al día siguiente';
            masUno.setAttribute('aria-label', 'llega al día siguiente');
            horas.appendChild(masUno);
        }
    }
    return horas;
}
const claseLibres = viaje => (viaje.asientosLibres <= 5 ? 'text-bg-warning' : 'text-bg-light border');

/**
 * Asientos del filtro del buscador (#asientos), para abrir la selección con
 * esa cantidad de pasajeros (cambio 12). '' donde no hay buscador (vistas
 * previas del gerente).
 */
function asientosDelFiltro() {
    return globalThis.document?.getElementById?.('asientos')?.value ?? '';
}

/**
 * Enlace «Elegir asientos» del viaje (la sesión se pide ahí y vuelve a este
 * viaje). Lleva los asientos del filtro; se recalcula al pulsarlo por si
 * cambiaron después de dibujar la tarjeta.
 */
function crearEnlaceElegir(viaje, clases) {
    const enlace = crearElemento('a', clases, 'Elegir asientos');
    const actualizar = () => { enlace.href = urlSeleccion(rutaSeleccionAsientos(), viaje.id, asientosDelFiltro()); };
    actualizar();
    for (const tipo of ['click', 'auxclick', 'contextmenu']) enlace.addEventListener?.(tipo, actualizar);
    enlace.setAttribute('aria-label',
        `Elegir asientos: ${viaje.cooperativaNombre}, ${viaje.origen} a ${viaje.destino}, ${textoHora(viaje)}`);
    return enlace;
}

/* =====================================================================
   Panel «Ver más» (uno solo para toda la página)
   ===================================================================== */

const ID_PANEL = 'panel-viaje';
let panel = null;         // { raiz, cabecera, cuerpo, pie }
let disparador = null;    // botón «Ver más» que abrió el panel (vuelve el foco ahí)
let viajeAbierto = null;  // id del viaje que muestra el panel
const detalles = new Map(); // id del viaje -> Promise del detalle (se pide una sola vez)

function crearPanel() {
    const raiz = crearElemento('div', 'offcanvas offcanvas-end mp-panel-viaje mp-marca-viaje');
    raiz.id = ID_PANEL;
    raiz.tabIndex = -1;
    raiz.setAttribute('aria-labelledby', `${ID_PANEL}-titulo`);
    const cabecera = crearElemento('div', 'mp-panel-viaje__cabecera');
    const cuerpo = crearElemento('div', 'offcanvas-body mp-panel-viaje__cuerpo');
    const pie = crearElemento('div', 'mp-panel-viaje__pie');
    raiz.append(cabecera, cuerpo, pie);
    document.body?.appendChild(raiz);
    // Al cerrar (✕, Escape o tocando fuera) el foco vuelve al «Ver más» de la tarjeta.
    raiz.addEventListener('hidden.bs.offcanvas', () => {
        if (disparador?.isConnected) disparador.focus();
    });
    return { raiz, cabecera, cuerpo, pie };
}

/** El panel de la página (se crea la primera vez). Exportado para las pruebas. */
export function panelViaje() {
    panel ??= crearPanel();
    return panel;
}

function pintarCabecera(viaje, marca) {
    const { cabecera } = panelViaje();
    const fila = crearElemento('div', 'd-flex align-items-center gap-2');
    const titulo = parte(crearElemento('h2', 'mp-panel-viaje__titulo', `Cooperativa ${viaje.cooperativaNombre}`), 'panel-titulo');
    titulo.id = `${ID_PANEL}-titulo`;
    const cerrar = crearElemento('button', 'mp-panel-viaje__cerrar');
    cerrar.type = 'button';
    cerrar.setAttribute('data-bs-dismiss', 'offcanvas');
    cerrar.setAttribute('aria-label', 'Cerrar');
    const equis = crearElemento('span', '', '✕');
    equis.setAttribute('aria-hidden', 'true');
    cerrar.appendChild(equis);
    fila.append(crearLogoMarca(marca), titulo, cerrar);

    const ruta = parte(crearElemento('p', 'mp-panel-viaje__ruta', `${viaje.origen} → ${viaje.destino}`), 'panel-ruta');
    const dia = diaSemana(viaje.fecha);
    const cuando = parte(crearElemento('p', 'mp-panel-viaje__cuando',
        `${dia.charAt(0).toUpperCase()}${dia.slice(1)} ${fechaCorta(viaje.fecha)} · ${textoHora(viaje)}`
        + (viaje.llegada?.hora ? ` · ${textoLlegada(viaje.llegada)}` : '')), 'panel-cuando');
    cabecera.replaceChildren(fila, ruta, cuando);
}

function pintarPie(viaje, { aLaVenta = true } = {}) {
    const { pie } = panelViaje();
    const cobro = crearElemento('div', 'mp-panel-viaje__cobro');
    cobro.append(
        parte(crearElemento('span', 'mp-viaje__precio', textoPrecio(viaje)), 'panel-precio'),
        crearElemento('small', 'text-muted', 'por pasajero'),
        parte(crearElemento('span', `badge ms-auto ${claseLibres(viaje)}`, textoAsientosLibres(viaje.asientosLibres)), 'panel-libres')
    );
    const enlace = parte(crearEnlaceElegir(viaje, 'btn btn-primary btn-lg w-100'), 'panel-enlace');
    if (!aLaVenta) {
        enlace.removeAttribute('href');
        enlace.className = 'btn btn-primary btn-lg w-100 disabled';
        enlace.setAttribute('aria-disabled', 'true');
        enlace.tabIndex = -1;
    }
    pie.replaceChildren(cobro, enlace);
}

/** Leyenda de la plantilla: libre, ocupado, VIP, cama, baño y bloqueado. */
function crearLeyenda() {
    const lista = parte(crearElemento('ul', 'mp-panel-viaje__leyenda'), 'leyenda');
    const items = [
        ['normal', '', 'Libre'],
        ['normal', ' muestra--ocupada', 'Ocupado'],
        ['vip', '', 'VIP'],
        ['cama', '', 'Cama'],
        ['especial', '', 'Baño', '🚻'],
        ['bloqueado', '', 'Bloqueado']
    ];
    for (const [tipo, extra, texto, icono] of items) {
        const item = crearElemento('li');
        const muestra = crearElemento('span', `muestra${extra}`, icono);
        muestra.setAttribute('data-tipo', tipo);
        muestra.setAttribute('aria-hidden', 'true');
        item.append(muestra, crearElemento('span', '', texto));
        lista.appendChild(item);
    }
    return lista;
}

/** Contenido del panel con el detalle del viaje. */
function pintarDetalle(viaje, detalle) {
    const { cuerpo } = panelViaje();
    const piezas = [];

    // Bus: foto, número interno, marca y grupo. (El tipo, directo o con
    // paradas, sale de sus paradas en «Recorrido», más abajo.)
    // Cambio 12: arriba, la foto del bus del viaje (buses.foto_ruta, bucket
    // público fotos-buses; la ruta la da detalle_viaje_publico(), sin abrir la
    // tabla buses). Sin foto, o si no carga, no queda ningún espacio ni otra
    // imagen en su lugar (nunca el logo de la cooperativa).
    const bus = parte(crearElemento('section', 'mp-panel-viaje__seccion'), 'bus');
    if (detalle.bus?.foto_ruta) {
        const foto = parte(crearElemento('img', 'mp-viaje__foto'), 'foto');
        foto.alt = `Foto del bus ${detalle.bus.numero_interno ?? ''} de ${viaje.cooperativaNombre}`.trim();
        foto.loading = 'lazy';
        foto.addEventListener('error', () => foto.remove(), { once: true });
        foto.src = urlFotoBus(detalle.bus.foto_ruta);
        bus.appendChild(foto);
    }
    const datos = parte(crearElemento('dl', 'mp-panel-viaje__datos'), 'datos-bus');
    const filas = [
        ['Bus', detalle.bus?.numero_interno ? `N.º ${detalle.bus.numero_interno}` : ''],
        ['Marca', detalle.bus?.marca ?? ''],
        ['Grupo', detalle.bus?.grupo ?? viaje.grupoNombre ?? '']
    ].filter(([, valor]) => valor);
    for (const [nombre, valor] of filas) {
        datos.append(crearElemento('dt', '', nombre), crearElemento('dd', 'text-break', valor));
    }
    if (filas.length) bus.appendChild(datos);
    if (bus.children.length) piezas.push(bus);

    // Cambio 12: recorrido completo, del origen al destino, con las paradas en
    // orden y su hora estimada (detalle_viaje_publico). Si es directo, lo dice.
    const paradas = detalle.viaje?.paradas ?? [];
    const recorrido = parte(crearElemento('section', 'mp-panel-viaje__seccion'), 'paradas');
    recorrido.append(
        crearElemento('h3', 'mp-panel-viaje__subtitulo', 'Recorrido'),
        parte(crearElemento('p', 'small text-muted mb-2', textoRecorrido(paradas)), 'tipo-recorrido')
    );
    const lista = parte(crearElemento('ol', 'mp-panel-viaje__recorrido'), 'lista-recorrido');
    for (const punto of recorridoViaje({
        origen: detalle.viaje?.origen ?? viaje.origen,
        destino: detalle.viaje?.destino ?? viaje.destino,
        hora: detalle.viaje?.hora ?? viaje.hora,
        llegada: viaje.llegada ?? null,
        paradas
    })) {
        const item = crearElemento('li', `mp-panel-viaje__punto mp-panel-viaje__punto--${punto.tipo}`);
        const detalleHora = [punto.hora, punto.nota].filter(Boolean).join(' · ');
        item.append(crearElemento('span', 'mp-panel-viaje__lugar', punto.lugar));
        if (detalleHora) item.append(crearElemento('span', 'mp-panel-viaje__hora-punto', detalleHora));
        lista.appendChild(item);
    }
    recorrido.appendChild(lista);
    piezas.push(recorrido);

    // Plantilla en solo lectura con leyenda.
    const asientos = parte(crearElemento('section', 'mp-panel-viaje__seccion'), 'asientos');
    asientos.appendChild(crearElemento('h3', 'mp-panel-viaje__subtitulo', 'Asientos'));
    const mapa = parte(crearElemento('div', 'vista-previa'), 'mapa');
    mapa.setAttribute('aria-label', 'Plantilla de asientos del bus (solo lectura)');
    dibujarMapaSoloLectura(mapa, {
        asientos: detalle.asientos ?? [],
        distribucion: detalle.distribucion ?? null,
        ocupados: detalle.ocupados ?? []
    });
    asientos.append(crearLeyenda(), mapa);
    piezas.push(asientos);

    cuerpo.replaceChildren(...piezas);
}

function mostrarMensaje(texto, clase, accion) {
    const { cuerpo } = panelViaje();
    const caja = parte(crearElemento('div', 'mp-panel-viaje__estado'), 'panel-estado');
    caja.setAttribute('role', 'status');
    caja.appendChild(crearElemento('p', clase, texto));
    if (accion) caja.appendChild(accion);
    cuerpo.replaceChildren(caja);
}

async function cargarDetalle(viaje) {
    mostrarMensaje('Cargando…', 'text-muted mb-0');
    const { cuerpo } = panelViaje();
    cuerpo.setAttribute('aria-busy', 'true');

    if (!detalles.has(viaje.id)) detalles.set(viaje.id, detalleViaje(viaje.id));
    try {
        const detalle = await detalles.get(viaje.id);
        if (viajeAbierto !== viaje.id) return; // se abrió otro viaje mientras cargaba
        if (!detalle) {
            mostrarMensaje('Este viaje ya no está a la venta. Elige otro viaje.', 'text-danger fw-semibold mb-0');
            pintarPie(viaje, { aLaVenta: false });
            return;
        }
        pintarDetalle(viaje, detalle);
    } catch (error) {
        detalles.delete(viaje.id); // así «Reintentar» vuelve a pedirlo
        if (viajeAbierto !== viaje.id) return;
        console.error('No se pudo cargar el detalle del viaje:', error);
        const reintentar = crearElemento('button', 'btn btn-outline-primary btn-sm', 'Reintentar');
        reintentar.type = 'button';
        reintentar.addEventListener('click', () => void cargarDetalle(viaje));
        mostrarMensaje('No se pudo cargar el bus. Revisa tu conexión.', 'text-danger mb-2', reintentar);
    } finally {
        if (viajeAbierto === viaje.id) cuerpo.removeAttribute('aria-busy');
    }
}

/**
 * Abre el panel «Ver más» de un viaje.
 * @param {object} viaje de viajeDesdeFila()
 * @param {HTMLElement} boton el «Ver más» que lo abrió (recibe el foco al cerrar)
 */
export function abrirDetalle(viaje, boton) {
    const { raiz } = panelViaje();
    disparador = boton;
    viajeAbierto = viaje.id;
    const marca = marcaDeViaje(viaje);
    ponerVariablesMarca(raiz, marca);
    pintarCabecera(viaje, marca);
    pintarPie(viaje);
    globalThis.bootstrap?.Offcanvas?.getOrCreateInstance(raiz)?.show();
    return cargarDetalle(viaje);
}

/* =====================================================================
   Tarjeta y lista
   ===================================================================== */

/**
 * Da nombre al logo de la tarjeta: «Logo de la cooperativa Baños» como alt
 * de la imagen (o, con iniciales, como etiqueta del logo) y como title.
 */
function nombrarLogo(logo, nombreCooperativa) {
    const texto = `Logo de la cooperativa ${nombreCooperativa}`;
    logo.removeAttribute('aria-hidden');
    logo.title = texto;
    const img = logo.children?.[0]; // con logo subido, una <img>; sin logo, las iniciales como texto
    if (img) {
        img.alt = texto;
        img.title = texto;
    } else {
        logo.setAttribute('role', 'img');
        logo.setAttribute('aria-label', texto);
    }
}

/** Texto de la etiqueta de los viajes de frecuencias destacadas. */
export const ETIQUETA_DESTACADO = '⭐ Destacado';

/**
 * Tarjeta de una línea de un viaje.
 * @param {object} viaje de viajeDesdeFila()
 * @param {{conDia?: boolean, hoy?: string}} [opciones] conDia: muestra el día
 *        («Hoy», «Mañana», «Dom 30/11»), para el bloque «Destacados», que no
 *        tiene encabezados por día.
 */
export function crearTarjeta(viaje, { conDia = false, hoy = fechaEcuador() } = {}) {
    const marca = marcaDeViaje(viaje);
    const columna = crearElemento('div', 'col-12');
    // Colores de la cooperativa solo en su tarjeta (.mp-marca-viaje).
    const tarjeta = crearElemento('article',
        `card mp-viaje mp-viaje-linea mp-marca-viaje${viaje.enBloque ? ' mp-viaje--destacado' : ''}`);
    ponerVariablesMarca(tarjeta, marca);
    tarjeta.setAttribute('aria-label',
        `${viaje.enBloque ? 'Destacado. ' : ''}${viaje.cooperativaNombre}: ${viaje.origen} a ${viaje.destino}, ${fechaCorta(viaje.fecha)} ${textoHora(viaje)}`
        + (viaje.llegada?.hora ? `, llega ${viaje.llegada.hora}${viaje.llegada.diaSiguiente ? ' del día siguiente' : ''}` : ''));
    const fila = crearElemento('div', 'mp-viaje__fila');

    // Primer bloque: logo y, al lado, el nombre (con su color principal si se
    // lee sobre blanco; si no, el color de texto normal). Cambio 12: sin la
    // etiqueta «COOPERATIVA»: logo y nombre bastan.
    const cooperativa = parte(crearElemento('div', 'mp-viaje__coop'), 'cooperativa');
    const logo = crearLogoMarca(marca);
    nombrarLogo(logo, viaje.cooperativaNombre);
    const textos = crearElemento('div', 'mp-viaje__coop-textos');
    const nombre = parte(crearElemento('span', 'mp-viaje__nombre', viaje.cooperativaNombre), 'nombre');
    nombre.title = viaje.cooperativaNombre;
    const colorNombre = colorNombreSobreBlanco(viaje.colorPrimario);
    if (colorNombre) tarjeta.style.setProperty('--mp-marca-nombre', colorNombre);
    textos.append(nombre);
    cooperativa.append(logo, textos);

    const hora = parte(crearHoras(viaje), 'hora');
    // La ruta se lee completa: si no cabe en una línea, pasa a dos o más (nunca «…»).
    const textoRuta = `${viaje.origen} → ${viaje.destino}`;
    const ruta = parte(crearElemento('span', 'mp-viaje__ruta', textoRuta), 'ruta');
    ruta.title = textoRuta;
    // Cambio 12: «Directo» o «N paradas», junto a la ruta (baja de línea si no cabe).
    const trayecto = parte(crearElemento('div', 'mp-viaje__trayecto'), 'trayecto');
    trayecto.appendChild(ruta);
    const etiquetaParadas = textoParadas(viaje.paradas);
    if (etiquetaParadas) {
        const tipo = parte(crearElemento('span', `mp-viaje__tipo${viaje.paradas === 0 ? ' mp-viaje__tipo--directo' : ''}`,
            etiquetaParadas), 'tipo-viaje');
        tipo.title = viaje.paradas === 0
            ? 'Viaje directo: sin paradas intermedias'
            : `Con ${etiquetaParadas} ${viaje.paradas === 1 ? 'intermedia' : 'intermedias'}`;
        trayecto.appendChild(tipo);
    }
    const libres = parte(crearElemento('span', `badge mp-viaje__libres ${claseLibres(viaje)}`,
        textoLibresCorto(viaje.asientosLibres)), 'libres');
    libres.title = textoAsientosLibres(viaje.asientosLibres);
    const precio = parte(crearElemento('span', 'mp-viaje__precio', textoPrecio(viaje)), 'precio');

    const mas = parte(crearElemento('button', 'btn btn-link btn-sm mp-viaje__mas', 'Ver más'), 'mostrar-mas');
    mas.type = 'button';
    mas.setAttribute('aria-haspopup', 'dialog');
    mas.setAttribute('aria-controls', ID_PANEL);
    mas.setAttribute('aria-label', `Ver más: ${viaje.cooperativaNombre}, ${viaje.origen} a ${viaje.destino}, ${textoHora(viaje)}`);
    mas.addEventListener('click', () => void abrirDetalle(viaje, mas));

    const enlace = parte(crearEnlaceElegir(viaje, 'btn btn-primary btn-sm mp-viaje__elegir'), 'enlace');

    // En la tarjeta angosta la fila se parte en dos líneas aquí (ver movipass.css).
    const salto = crearElemento('span', 'mp-viaje__salto');
    salto.setAttribute('aria-hidden', 'true');

    // En el bloque «Destacados» no hay encabezado por día: el día va encima de
    // la hora (en la misma columna, para no quitarle ancho a la ruta).
    let cuando = hora;
    if (conDia) {
        cuando = crearElemento('span', 'mp-viaje__cuando');
        cuando.append(parte(crearElemento('span', 'mp-viaje__dia', diaCorto(viaje.fecha, hoy)), 'dia-viaje'), hora);
    }

    fila.append(cooperativa, cuando, trayecto, salto, libres, precio, mas, enlace);
    tarjeta.appendChild(fila);

    // Viaje que sale como destacado (enBloque): «⭐ Destacado», una pestaña
    // sobre el borde de la tarjeta (no le quita ancho a la ruta). Los otros
    // viajes de una frecuencia destacada no la llevan.
    if (viaje.enBloque) {
        const destacado = parte(crearElemento('span', 'badge mp-viaje__destacado', ETIQUETA_DESTACADO), 'destacado');
        destacado.title = 'Viaje destacado por la cooperativa';
        tarjeta.appendChild(destacado);
    }
    columna.appendChild(tarjeta);
    return columna;
}

/**
 * Tarjetas de UNA página: primero el bloque «Destacados» (si la página lo
 * trae: máximo 3, ver separarBloque) y después los demás viajes
 * agrupados por fecha, con un encabezado por día.
 * @param {object[]} viajes de viajeDesdeFila(), el bloque primero y luego por fecha y hora
 * @param {string} [hoy] fecha de hoy en Ecuador (AAAA-MM-DD)
 * @returns {HTMLElement[]} encabezados y tarjetas, para la fila (.row) de la lista
 */
export function crearListaPorFecha(viajes, hoy = fechaEcuador()) {
    const nodos = [];
    const { bloque, resto } = separarBloque(viajes);
    if (bloque.length) {
        nodos.push(parte(crearElemento('h3', 'col-12 mp-dia mp-dia--destacados', 'Destacados'), 'titulo-destacados'));
        nodos.push(...bloque.map(v => crearTarjeta(v, { conDia: true, hoy })));
    }
    for (const grupo of agruparPorFecha(resto, hoy)) {
        nodos.push(parte(crearElemento('h3', 'col-12 mp-dia', grupo.titulo), 'dia'));
        nodos.push(...grupo.viajes.map(v => crearTarjeta(v, { hoy })));
    }
    return nodos;
}
