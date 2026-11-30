// frontend/js/resultadosBusqueda.js
// Resultados del buscador (cambio 1, parte B): una tarjeta por viaje con el
// logo y los colores de la cooperativa, la ruta en grande, la hora, el precio
// y los asientos libres. «Mostrar más» trae la foto del bus y su plantilla de
// asientos en solo lectura. Filtros por cooperativa y por grupo de bus sobre
// los resultados. Todo con createElement y textContent (sin innerHTML).

import { detalleViaje, urlFotoBus } from './consultaBusqueda.js';
import { dibujarMapaSoloLectura } from './mapaSoloLectura.js';
import { iniciales, variablesMarca } from './marcaCooperativa.js';
import { fechaCorta, filtrarViajes, opcionesFiltro, textoAsientosLibres, textoEstado, urlSeleccion } from './filtrosBusqueda.js';

const formulario = document.getElementById('form-busqueda');
const seccion = document.getElementById('resultados-busqueda');
const estado = document.getElementById('estado-resultados');
const tarjetas = document.getElementById('tarjetas-viajes');
const filtros = document.getElementById('filtros-resultados');
const filtroCooperativa = document.getElementById('filtro-cooperativa');
const filtroGrupo = document.getElementById('filtro-grupo');
let viajesEncontrados = [];

function crearElemento(etiqueta, clases, texto) {
    const elemento = document.createElement(etiqueta);
    elemento.className = clases;
    if (texto !== undefined) elemento.textContent = texto;
    return elemento;
}

/** Marca cada parte de la tarjeta (data-parte) para las pruebas y los estilos. */
function parte(elemento, nombre) {
    if (!elemento.dataset) elemento.dataset = {}; // en el navegador dataset ya existe (y es de solo lectura)
    elemento.dataset.parte = nombre;
    return elemento;
}

/* ---------- Filtros ---------- */

function llenarSelector(selector, opciones, titulo) {
    if (!selector) return;
    const todas = crearElemento('option', '', titulo);
    todas.value = '';
    const elementos = opciones.map(([valor, nombre]) => {
        const opcion = crearElemento('option', '', nombre);
        opcion.value = valor;
        return opcion;
    });
    selector.replaceChildren(todas, ...elementos);
    selector.value = '';
}

function reiniciarFiltros() {
    viajesEncontrados = [];
    llenarSelector(filtroCooperativa, [], 'Todas las cooperativas');
    llenarSelector(filtroGrupo, [], 'Todos los grupos de bus');
    if (filtros) filtros.hidden = true;
}

function mostrarFiltrados() {
    const visibles = filtrarViajes(viajesEncontrados, {
        cooperativa: filtroCooperativa?.value ?? '',
        grupo: filtroGrupo?.value ?? ''
    });
    tarjetas.replaceChildren(...visibles.map(crearTarjeta));
    estado.textContent = textoEstado(viajesEncontrados.length, visibles.length);
}

filtroCooperativa?.addEventListener('change', mostrarFiltrados);
filtroGrupo?.addEventListener('change', mostrarFiltrados);

/* ---------- Tarjeta ---------- */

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

function crearLogo(viaje) {
    const logo = crearElemento('span', 'mp-logo');
    logo.setAttribute('aria-hidden', 'true');
    if (viaje.logoUrl) {
        const img = crearElemento('img', '');
        img.src = viaje.logoUrl;
        img.alt = '';
        img.loading = 'lazy';
        logo.appendChild(img);
    } else {
        logo.textContent = iniciales(viaje.cooperativaNombre);
    }
    return logo;
}

async function mostrarDetalle(viaje, zona, boton) {
    if (zona.dataset.cargado === 'si') return;
    zona.replaceChildren(crearElemento('p', 'small text-muted mb-0', 'Cargando el bus…'));

    try {
        const detalle = await detalleViaje(viaje.id);
        zona.replaceChildren();

        if (!detalle) {
            zona.appendChild(crearElemento('p', 'small text-danger mb-0', 'Este viaje ya no está a la venta. Busca otro horario.'));
            return;
        }

        if (detalle.bus?.foto_ruta) {
            const foto = crearElemento('img', 'mp-viaje__foto mb-2');
            foto.src = urlFotoBus(detalle.bus.foto_ruta);
            foto.alt = `Foto del bus ${detalle.bus.numero_interno ?? ''} de ${viaje.cooperativaNombre}`.trim();
            foto.loading = 'lazy';
            zona.appendChild(foto);
        }

        const datos = [
            ['Bus', [detalle.bus?.numero_interno && `N.º ${detalle.bus.numero_interno}`, detalle.bus?.tipo_bus].filter(Boolean).join(' · ')],
            ['Paradas', (detalle.viaje?.paradas ?? []).map(p => p.nombre).join(', ')]
        ].filter(([, valor]) => valor);

        if (datos.length) {
            const lista = crearElemento('dl', 'row small mb-2');
            for (const [nombre, valor] of datos) {
                lista.append(crearElemento('dt', 'col-4', nombre), crearElemento('dd', 'col-8 mb-1 text-break', valor));
            }
            zona.appendChild(lista);
        }

        const mapa = crearElemento('div', 'vista-previa');
        mapa.setAttribute('aria-label', 'Plantilla de asientos del bus (solo lectura)');
        dibujarMapaSoloLectura(mapa, {
            asientos: detalle.asientos ?? [],
            distribucion: detalle.distribucion ?? null,
            ocupados: detalle.ocupados ?? []
        });
        zona.appendChild(mapa);
        zona.dataset.cargado = 'si';
    } catch (error) {
        console.error('No se pudo cargar el detalle del viaje:', error);
        zona.replaceChildren(crearElemento('p', 'small text-danger mb-0', 'No se pudo cargar el bus. Inténtalo de nuevo.'));
        boton.setAttribute('aria-expanded', 'false');
        zona.hidden = true;
    }
}

function crearTarjeta(viaje) {
    const columna = crearElemento('div', 'col-12 col-md-6 col-xl-4');
    const tarjeta = crearElemento('article', 'card h-100 mp-viaje');
    // Colores de la cooperativa solo en su tarjeta.
    for (const [nombre, valor] of Object.entries(variablesMarca({
        color_primario: viaje.colorPrimario, color_secundario: viaje.colorSecundario
    }))) {
        tarjeta.style?.setProperty?.(nombre, valor);
    }
    const cuerpo = crearElemento('div', 'card-body d-flex flex-column gap-2');

    // Cooperativa (logo y nombre) y grupo de bus.
    const cabecera = parte(crearElemento('div', 'd-flex align-items-center gap-2'), 'cooperativa');
    const nombres = crearElemento('div', 'min-w-0');
    nombres.append(
        parte(crearElemento('h3', 'h6 mb-0 text-break', viaje.cooperativaNombre), 'nombre'),
        crearElemento('small', 'text-muted', [viaje.grupoNombre, viaje.tipoBusNombre].filter(Boolean).join(' · '))
    );
    cabecera.append(crearLogo(viaje), nombres);

    // Ruta en grande.
    const ruta = parte(crearElemento('p', 'mp-viaje__ruta', `${viaje.origen} → ${viaje.destino}`), 'ruta');

    // Hora, fecha, precio y asientos libres.
    const datos = parte(crearElemento('div', 'd-flex flex-wrap align-items-end justify-content-between gap-2'), 'datos');
    const cuando = crearElemento('div', '');
    cuando.append(
        parte(crearElemento('div', 'mp-viaje__hora', viaje.hora.slice(0, 5)), 'hora'),
        parte(crearElemento('small', 'text-muted', fechaCorta(viaje.fecha)), 'fecha')
    );
    const cobro = crearElemento('div', 'text-end');
    cobro.append(
        parte(crearElemento('div', 'mp-viaje__precio', `$${Number(viaje.precio).toFixed(2)}`), 'precio'),
        crearElemento('small', 'text-muted', 'por pasajero')
    );
    datos.append(cuando, cobro);

    const libres = parte(crearElemento('span',
        `badge align-self-start ${viaje.asientosLibres <= 5 ? 'text-bg-warning' : 'text-bg-light border'}`,
        textoAsientosLibres(viaje.asientosLibres)), 'libres');

    // Detalle: foto del bus y plantilla (se carga al abrir).
    const idDetalle = `detalle-${viaje.id}`;
    const zona = parte(crearElemento('div', 'border-top pt-2'), 'detalle');
    zona.id = idDetalle;
    zona.hidden = true;

    const mas = parte(crearElemento('button', 'btn btn-link px-0 align-self-start', 'Mostrar más'), 'mostrar-mas');
    mas.type = 'button';
    mas.setAttribute('aria-expanded', 'false');
    mas.setAttribute('aria-controls', idDetalle);
    mas.addEventListener('click', () => {
        const abrir = zona.hidden;
        zona.hidden = !abrir;
        mas.setAttribute('aria-expanded', String(abrir));
        mas.textContent = abrir ? 'Mostrar menos' : 'Mostrar más';
        if (abrir) void mostrarDetalle(viaje, zona, mas);
    });

    // Elegir asientos (la sesión se pide aquí; vuelve a este viaje después del login).
    const enlace = parte(crearElemento('a', 'btn btn-primary mt-auto', 'Elegir asientos'), 'enlace');
    enlace.href = urlSeleccion(rutaSeleccionAsientos(), viaje.id);
    enlace.setAttribute('aria-label',
        `Elegir asientos: ${viaje.cooperativaNombre}, ${viaje.origen} a ${viaje.destino}, ${viaje.hora.slice(0, 5)}`);

    cuerpo.append(cabecera, ruta, datos, libres, mas, zona, enlace);
    tarjeta.appendChild(cuerpo);
    columna.appendChild(tarjeta);
    return columna;
}

/* ---------- Eventos del formulario ---------- */

formulario.addEventListener('busqueda:cargando', () => {
    reiniciarFiltros();
    seccion.hidden = false;
    seccion.setAttribute('aria-busy', 'true');
    tarjetas.replaceChildren();
    estado.textContent = 'Buscando viajes…';
});

formulario.addEventListener('busqueda:resultados', (evento) => {
    reiniciarFiltros();
    viajesEncontrados = evento.detail;
    llenarSelector(filtroCooperativa, opcionesFiltro(viajesEncontrados, 'cooperativa'), 'Todas las cooperativas');
    llenarSelector(filtroGrupo, opcionesFiltro(viajesEncontrados, 'grupo'), 'Todos los grupos de bus');
    if (filtros) filtros.hidden = viajesEncontrados.length === 0;
    seccion.hidden = false;
    seccion.removeAttribute('aria-busy');
    mostrarFiltrados();
});

formulario.addEventListener('busqueda:error', () => {
    reiniciarFiltros();
    tarjetas.replaceChildren();
    estado.textContent = '';
    seccion.removeAttribute('aria-busy');
    seccion.hidden = true;
});
