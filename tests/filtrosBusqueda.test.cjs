// Ejecutar: node --test tests/filtrosBusqueda.test.cjs
// Buscador de viajes (cambio 1, parte B): revisión del formulario, filas de
// buscar_viajes, filtros por cooperativa y grupo de bus, textos.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const cargar = () => import('../frontend/js/filtrosBusqueda.js');
const HOY = '2026-11-22';

const valido = {
    provinciaOrigen: '18', origen: '1801', provinciaDestino: '17', destino: '1701', fecha: HOY, asientos: '2'
};

test('revisarBusqueda: todo correcto no tiene errores', async () => {
    const { revisarBusqueda } = await cargar();
    assert.deepEqual(revisarBusqueda(valido, HOY), {});
    assert.deepEqual(revisarBusqueda({ ...valido, fecha: '2026-12-01', asientos: '10' }, HOY), {});
});

test('revisarBusqueda: un mensaje claro junto a cada campo', async () => {
    const { revisarBusqueda } = await cargar();
    const e = revisarBusqueda({ asientos: '' }, HOY);
    // Cambio 12 (filtro simple): origen y destino no son obligatorios (sin ellos,
    // los próximos viajes).
    assert.equal(e.origen, undefined);
    assert.equal(e.destino, undefined);
    assert.deepEqual(revisarBusqueda({ ...valido, origen: '', destino: '' }, HOY), {});
    // «Elegir fecha» sin fecha.
    assert.equal(revisarBusqueda({ ...valido, cuando: 'fecha', fecha: '' }, HOY).fecha, 'Elige la fecha del viaje.');
    // Cambio 12: la fecha es opcional (sin fecha, los próximos viajes desde hoy).
    assert.equal(e.fecha, undefined);
    assert.equal(revisarBusqueda({ ...valido, fecha: '' }, HOY).fecha, undefined);
    assert.equal(revisarBusqueda({ ...valido, fecha: '30/11/2026' }, HOY).fecha, 'Elige una fecha válida o déjala vacía.');
    assert.equal(e.asientos, 'Indica cuántos asientos necesitas.');

    assert.equal(revisarBusqueda({ ...valido, destino: valido.origen }, HOY).destino, 'El origen y el destino deben ser diferentes.');
    assert.equal(revisarBusqueda({ ...valido, fecha: '2026-11-21' }, HOY).fecha, 'La fecha de viaje no puede ser anterior a hoy.');
    for (const asientos of ['0', '11', '1.5', 'dos', '-1']) {
        assert.equal(revisarBusqueda({ ...valido, asientos }, HOY).asientos, 'Elige de 1 a 10 asientos.', asientos);
    }
});

test('criteriosBusqueda convierte a números para buscar_viajes', async () => {
    const { criteriosBusqueda } = await cargar();
    assert.deepEqual(criteriosBusqueda(valido), { origenCantonId: 1801, destinoCantonId: 1701, fecha: HOY, asientos: 2 });
});

test('cambio 12: «Cuándo» para una ruta (Hoy, Mañana, Elegir fecha; Todos y Esta semana sin fecha)', async () => {
    const { criteriosBusqueda, rangoBusqueda } = await cargar();
    const ruta = { origen: '1801', destino: '1701', asientos: '2' };
    assert.equal(criteriosBusqueda({ ...ruta, cuando: 'hoy', fecha: '' }, '2026-11-26').fecha, '2026-11-26');
    assert.equal(criteriosBusqueda({ ...ruta, cuando: 'manana', fecha: '' }, '2026-11-26').fecha, '2026-11-27');
    assert.equal(criteriosBusqueda({ ...ruta, cuando: 'fecha', fecha: '2026-12-03' }, '2026-11-26').fecha, '2026-12-03');
    assert.deepEqual(criteriosBusqueda({ ...ruta, cuando: 'todos', fecha: '' }, '2026-11-26'),
        { origenCantonId: 1801, destinoCantonId: 1701, fecha: null, asientos: 2 });
    // Jueves 26/11: esta semana llega hasta el domingo 29/11.
    assert.deepEqual(criteriosBusqueda({ ...ruta, cuando: 'semana', fecha: '' }, '2026-11-26'),
        { origenCantonId: 1801, destinoCantonId: 1701, fecha: null, asientos: 2, hasta: '2026-11-29' });
    assert.deepEqual(rangoBusqueda('otro', '', '2026-11-26'), { fecha: null, hasta: null });
});

test('cambio 12: ciudades agrupadas por provincia, en orden alfabético, solo las que tienen viajes', async () => {
    const { gruposCiudades } = await cargar();
    const cantones = [
        { id: 1701, provincia_id: 17, nombre: 'Quito' }, { id: 1702, provincia_id: 17, nombre: 'Cayambe' },
        { id: 1801, provincia_id: 18, nombre: 'Ambato' }, { id: 1601, provincia_id: 16, nombre: 'Pastaza', ciudad: 'Puyo' }
    ];
    const provincias = [{ id: 18, nombre: 'Tungurahua' }, { id: 17, nombre: 'Pichincha' }, { id: 16, nombre: 'Pastaza' }];
    assert.deepEqual(gruposCiudades(cantones, provincias), [
        { provincia: 'Pastaza', ciudades: [{ id: '1601', texto: 'Pastaza (Puyo)' }] },
        { provincia: 'Pichincha', ciudades: [{ id: '1702', texto: 'Cayambe' }, { id: '1701', texto: 'Quito' }] },
        { provincia: 'Tungurahua', ciudades: [{ id: '1801', texto: 'Ambato' }] }
    ]);
    // Solo las de ciudades_con_viajes (y la de la dirección, aunque ya no tenga viajes).
    assert.deepEqual(gruposCiudades(cantones, provincias, new Set(['1701']), ['1801']).map(g => g.provincia), ['Pichincha', 'Tungurahua']);
    assert.deepEqual(gruposCiudades(cantones, provincias, new Set()), []);
});

test('cambio 12: «Más filtros · N» y la dirección con todos los filtros', async () => {
    const { cantidadMasFiltros, textoMasFiltros, consultaConFiltros } = await cargar();
    assert.equal(textoMasFiltros(cantidadMasFiltros({})), 'Más filtros');
    assert.equal(textoMasFiltros(cantidadMasFiltros({ tipo: 'directo' })), 'Más filtros · 1');
    assert.equal(textoMasFiltros(cantidadMasFiltros({ tipo: 'paradas', cooperativa: 'c1' })), 'Más filtros · 2');
    assert.equal(textoMasFiltros(cantidadMasFiltros({ tipo: 'raro' })), 'Más filtros');

    const base = { origen: '1801', destino: '1701', cuando: 'todos', fecha: '', asientos: '1', tipo: '', cooperativa: '' };
    assert.equal(consultaConFiltros('', base), '?origen=1801&destino=1701');
    assert.equal(consultaConFiltros('?x=1', { ...base, cuando: 'fecha', fecha: '2026-12-03', asientos: '3', tipo: 'directo', cooperativa: 'c1' }),
        '?x=1&origen=1801&destino=1701&fecha=2026-12-03&asientos=3&tipo=directo&cooperativa=c1');
    // Una sola ciudad no va en la dirección (se ven los próximos viajes); «Esta semana» como cuando=.
    assert.equal(consultaConFiltros('?origen=9&destino=8', { ...base, destino: '', cuando: 'semana' }), '?cuando=semana');
});

const fila = {
    viaje_id: 'v1', fecha: HOY, hora: '08:30:00', origen: 'Ambato', destino: 'Quito', tipo: 'directa', precio: '8.5',
    cooperativa_id: 'c1', cooperativa: 'Flota Imbabura', logo_url: null, color_primario: '#198754', color_secundario: null,
    grupo_id: 'g1', grupo: 'Grupo A', tipo_bus: 'Interprovincial', asientos_total: 40, asientos_libres: 3, tiene_foto: true
};

test('viajeDesdeFila: datos para la tarjeta y precio válido', async () => {
    const { viajeDesdeFila } = await cargar();
    const v = viajeDesdeFila(fila);
    assert.equal(v.id, 'v1');
    assert.equal(v.precio, 8.5);
    assert.equal(v.salidaEn, `${HOY}T08:30:00-05:00`);
    assert.equal(v.cooperativaNombre, 'Flota Imbabura');
    assert.equal(v.colorPrimario, '#198754');
    assert.equal(v.logoUrl, '');
    assert.equal(v.grupoId, 'g1');
    assert.equal(v.asientosLibres, 3);
    assert.equal(v.tieneFoto, true);
    assert.throws(() => viajeDesdeFila({ ...fila, precio: null }), /precio inválido/);
    assert.throws(() => viajeDesdeFila({ ...fila, precio: 'abc' }), /precio inválido/);
});

test('filtros por cooperativa y grupo de bus, solos y combinados', async () => {
    const { viajeDesdeFila, filtrarViajes, opcionesFiltro } = await cargar();
    const viajes = [
        viajeDesdeFila(fila),
        viajeDesdeFila({ ...fila, viaje_id: 'v2', grupo_id: 'g2', grupo: 'Grupo B' }),
        viajeDesdeFila({ ...fila, viaje_id: 'v3', cooperativa_id: 'c2', cooperativa: 'Amazonas', grupo_id: 'g3', grupo: 'Norte' }),
        viajeDesdeFila({ ...fila, viaje_id: 'v4', grupo_id: null, grupo: null })
    ];

    assert.deepEqual(opcionesFiltro(viajes, 'cooperativa'), [['c2', 'Amazonas'], ['c1', 'Flota Imbabura']]);
    assert.deepEqual(opcionesFiltro(viajes, 'grupo').map(o => o[1]),
        ['Grupo A · Flota Imbabura', 'Grupo B · Flota Imbabura', 'Norte · Amazonas']);

    assert.equal(filtrarViajes(viajes).length, 4);
    assert.deepEqual(filtrarViajes(viajes, { cooperativa: 'c1' }).map(v => v.id), ['v1', 'v2', 'v4']);
    assert.deepEqual(filtrarViajes(viajes, { grupo: 'g2' }).map(v => v.id), ['v2']);
    assert.deepEqual(filtrarViajes(viajes, { cooperativa: 'c2', grupo: 'g2' }), []);
    assert.equal(viajes.length, 4, 'no cambia la lista original');
});

test('textos de asientos libres y del estado', async () => {
    const { textoAsientosLibres, textoEstado } = await cargar();
    assert.equal(textoAsientosLibres(0), 'Sin asientos libres');
    assert.equal(textoAsientosLibres(1), '¡Último asiento libre!');
    assert.equal(textoAsientosLibres(4), '¡Últimos 4 asientos libres!');
    assert.equal(textoAsientosLibres(20), '20 asientos libres');
    assert.match(textoEstado(0, 0), /No se encontraron viajes/);
    assert.match(textoEstado(3, 0), /filtros seleccionados/);
    assert.equal(textoEstado(3, 1), '1 viaje encontrado.');
    assert.equal(textoEstado(3, 3), '3 viajes encontrados.');
});

test('fechas: día siguiente y formato corto', async () => {
    const { diaSiguiente, fechaCorta } = await cargar();
    assert.equal(diaSiguiente('2026-11-30'), '2026-12-01');
    assert.equal(diaSiguiente('2026-12-31'), '2027-01-01');
    assert.equal(fechaCorta('2026-11-05'), '05/11/2026');
});

test('urlSeleccion y búsqueda repetida desde la dirección', async () => {
    const { urlSeleccion, busquedaDesdeUrl } = await cargar();
    assert.equal(urlSeleccion('seleccion-asientos.html', 'a b'), 'seleccion-asientos.html?viaje_id=a%20b');
    assert.deepEqual(busquedaDesdeUrl('?origen=1801&destino=1701&fecha=2026-11-25&asientos=3', HOY),
        { origen: '1801', destino: '1701', fecha: '2026-11-25', asientos: '3', tipo: '', cuando: 'fecha', cooperativa: '', horario: '' });
    // Valores raros o fechas pasadas no se usan (cambio 12: sin fecha = vacía, los próximos viajes).
    assert.deepEqual(busquedaDesdeUrl('?origen=<x>&fecha=2020-01-01&asientos=dos&cuando=ayer&cooperativa=<y>', HOY),
        { origen: '', destino: '', fecha: '', asientos: '1', tipo: '', cuando: 'todos', cooperativa: '', horario: '' });
    // Cambio 12: «Cuándo» y la cooperativa.
    const coop = '8a9f2969-3d1f-45c4-bf5c-8ec3a627ff7a';
    assert.deepEqual(busquedaDesdeUrl(`?cuando=semana&cooperativa=${coop}`, HOY),
        { origen: '', destino: '', fecha: '', asientos: '1', tipo: '', cuando: 'semana', cooperativa: coop, horario: '' });
});

/* ---------- Próximos viajes (cambio 12) ---------- */

test('rangoProximos: Hoy, Mañana, Esta semana y todos con la fecha de Ecuador', async () => {
    const { rangoProximos } = await cargar();
    // 2026-11-24 es martes.
    assert.deepEqual(rangoProximos('todos', '2026-11-24'), { desde: '2026-11-24', hasta: '2026-12-08' });
    assert.deepEqual(rangoProximos('hoy', '2026-11-24'), { desde: '2026-11-24', hasta: '2026-11-24' });
    assert.deepEqual(rangoProximos('manana', '2026-11-30'), { desde: '2026-12-01', hasta: '2026-12-01' });
    assert.deepEqual(rangoProximos('semana', '2026-11-24'), { desde: '2026-11-24', hasta: '2026-11-29' });
    // Un valor desconocido es la lista completa.
    assert.deepEqual(rangoProximos('<x>', '2026-11-24'), rangoProximos('todos', '2026-11-24'));
});

test('rangoProximos: Esta semana en domingo y lunes, y cambio de año', async () => {
    const { rangoProximos, finDeSemana } = await cargar();
    assert.equal(finDeSemana('2026-11-29'), '2026-11-29'); // domingo: solo ese día
    assert.equal(finDeSemana('2026-11-23'), '2026-11-29'); // lunes: hasta el domingo
    assert.deepEqual(rangoProximos('semana', '2026-12-30'), { desde: '2026-12-30', hasta: '2027-01-03' });
    assert.deepEqual(rangoProximos('manana', '2026-12-31'), { desde: '2027-01-01', hasta: '2027-01-01' });
});

test('textoProximos: mensaje claro sin viajes y cantidad con viajes', async () => {
    const { textoProximos } = await cargar();
    assert.match(textoProximos(0), /Por ahora no hay viajes a la venta/);
    assert.equal(textoProximos(0, 'hoy'), 'No hay viajes a la venta para hoy. Prueba con otro filtro.');
    assert.equal(textoProximos(0, 'todos', true), 'No hay viajes a la venta en los próximos días con esta cooperativa. Prueba con otro filtro.');
    assert.equal(textoProximos(1), '1 viaje a la venta.');
    assert.equal(textoProximos(12, 'semana'), '12 viajes a la venta.');
});

test('textoEstado: sin viajes sugiere otra fecha (portada, cambio 12)', async () => {
    const { textoEstado } = await cargar();
    assert.match(textoEstado(0, 0), /Prueba con otra fecha\.$/);
});

test('textoContador: «12 viajes», «1 viaje» y «12+ viajes» si hay más páginas', async () => {
    const { textoContador } = await cargar();
    assert.equal(textoContador(12), '12 viajes');
    assert.equal(textoContador(1), '1 viaje');
    assert.equal(textoContador(0), '0 viajes');
    assert.equal(textoContador(12, true), '12+ viajes');
    assert.equal(textoContador(1, true), '1+ viajes');
});

test('resumenFiltros: lo elegido para el botón «Filtros» del teléfono', async () => {
    const { resumenFiltros } = await cargar();
    assert.equal(resumenFiltros({ origen: 'Ambato', destino: 'Loja', fecha: '2026-11-27', asientos: '1' }),
        'Ambato → Loja · 27/11 · 1 asiento');
    assert.equal(resumenFiltros({ origen: 'Ambato', destino: 'Loja', fecha: '2026-11-27', asientos: '3' }),
        'Ambato → Loja · 27/11 · 3 asientos');
    // Cambio 12: sin una ciudad, «Cualquier ciudad»; sin ninguna, todos los viajes (con lo demás).
    assert.equal(resumenFiltros({ origen: 'Ambato', destino: '', fecha: '', asientos: '' }), 'Ambato → Cualquier ciudad');
    assert.equal(resumenFiltros({ origen: '', destino: '', fecha: '2026-11-27', asientos: '1' }), 'Todos los viajes · 27/11 · 1 asiento');
    assert.equal(resumenFiltros({ origen: '', destino: '', cuando: 'semana', fecha: '', asientos: '2' }), 'Todos los viajes · Esta semana · 2 asientos');
});

test('tarjeta compacta: asientos libres cortos, fecha día/mes y tipo de viaje', async () => {
    const { textoLibresCorto, fechaDiaMes, textoTipoViaje } = await cargar();
    assert.equal(textoLibresCorto(40), '40 libres');
    assert.equal(textoLibresCorto(3), '¡Últimos 3!');
    assert.equal(textoLibresCorto(1), '¡Último!');
    assert.equal(textoLibresCorto(0), 'Sin asientos');
    assert.equal(fechaDiaMes('2026-11-28'), '28/11');
    assert.equal(textoTipoViaje('directa'), 'Directa');
    assert.equal(textoTipoViaje('compartida'), 'Con paradas');
    assert.equal(textoTipoViaje(undefined), '');
});

test('tituloDia: «Hoy, …», «Mañana, …» y el día de la semana (fecha de Ecuador)', async () => {
    const { tituloDia, diaSemana } = await cargar();
    assert.equal(diaSemana('2026-11-27'), 'viernes');
    assert.equal(diaSemana('2026-11-29'), 'domingo');
    assert.equal(tituloDia('2026-11-27', '2026-11-27'), 'Hoy, viernes 27/11');
    assert.equal(tituloDia('2026-11-28', '2026-11-27'), 'Mañana, sábado 28/11');
    assert.equal(tituloDia('2026-11-29', '2026-11-27'), 'Domingo 29/11');
    assert.equal(tituloDia('2026-12-02', '2026-11-27'), 'Miércoles 02/12');
    assert.equal(tituloDia('2027-01-01', '2026-12-31'), 'Mañana, viernes 01/01');
});

test('fechaEcuador: la fecha en Guayaquil, no la del equipo', async () => {
    const { fechaEcuador } = await cargar();
    // 03:00 UTC del 28/11 son las 22:00 del 27/11 en Ecuador (UTC-5).
    assert.equal(fechaEcuador(new Date('2026-11-28T03:00:00Z')), '2026-11-27');
    assert.equal(fechaEcuador(new Date('2026-11-28T05:00:00Z')), '2026-11-28');
});

test('agruparPorFecha: grupos seguidos por día y encabezado repetido en cada página', async () => {
    const { agruparPorFecha } = await cargar();
    const v = (id, fecha) => ({ id, fecha });
    const pagina1 = [v('a', '2026-11-27'), v('b', '2026-11-27'), v('c', '2026-11-28')];
    assert.deepEqual(agruparPorFecha(pagina1, '2026-11-27').map(g => [g.titulo, g.viajes.map(x => x.id)]), [
        ['Hoy, viernes 27/11', ['a', 'b']],
        ['Mañana, sábado 28/11', ['c']]
    ]);
    // La página 2 empieza a mitad del sábado: repite su encabezado.
    const pagina2 = [v('d', '2026-11-28'), v('e', '2026-11-29')];
    assert.deepEqual(agruparPorFecha(pagina2, '2026-11-27').map(g => g.titulo), ['Mañana, sábado 28/11', 'Domingo 29/11']);
    assert.deepEqual(agruparPorFecha([], '2026-11-27'), []);
    assert.deepEqual(agruparPorFecha(null, '2026-11-27'), []);
});
