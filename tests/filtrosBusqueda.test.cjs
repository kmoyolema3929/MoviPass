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
    assert.equal(e.origen, 'Elige la provincia y el cantón de origen.');
    assert.equal(e.destino, 'Elige la provincia y el cantón de destino.');
    assert.equal(e.fecha, 'Elige la fecha de viaje.');
    assert.equal(e.asientos, 'Indica cuántos asientos necesitas.');

    assert.equal(revisarBusqueda({ ...valido, origen: '' }, HOY).origen, 'Elige el cantón de origen.');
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
        { origen: '1801', destino: '1701', fecha: '2026-11-25', asientos: '3' });
    // Valores raros o fechas pasadas no se usan.
    assert.deepEqual(busquedaDesdeUrl('?origen=<x>&fecha=2020-01-01&asientos=dos', HOY),
        { origen: '', destino: '', fecha: HOY, asientos: '1' });
});
