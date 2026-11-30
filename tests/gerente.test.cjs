// Ejecutar: node --test tests/gerente.test.cjs
// Gerente (cambio 1, partes D y E): «Mi personal», asistente de primera vez,
// reportes, logo y colores.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');

const personal = () => import('../frontend/js/reglasPersonal.js');
const asistente = () => import('../frontend/js/asistente.js');
const reporte = () => import('../frontend/js/reglasReporte.js');
const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');

/* ---------- Mi personal ---------- */

const oficinistas = [
    { id: 'o1', nombres: 'Sofía', apellidos: 'Mora', cedula: '0102030405', estado: 'activo', ubicacion_oficina: 'Terminal Quitumbe' },
    { id: 'o2', nombres: 'Pedro', apellidos: 'Lema', cedula: '1712345678', estado: 'suspendido', ubicacion_oficina: null }
];
const usuariosBus = [
    { id: 'b1', nombres: 'Luis', apellidos: 'Álvarez', cedula: '1798765432', estado: 'activo', funcion_bus: 'chofer', buses_asignados: '12 (PBA-1234)' },
    { id: 'b2', nombres: 'Rosa', apellidos: 'Cando', cedula: '0912345678', estado: 'activo', funcion_bus: 'controlador' },
    { id: 'b3', nombres: 'Juan', apellidos: 'Zapata', cedula: '1802345678', estado: 'activo', funcion_bus: 'dueno' }
];

test('unirPersonal: una sola lista ordenada por apellidos, con tipo, ubicación o función y bus', async () => {
    const { unirPersonal } = await personal();
    const lista = unirPersonal(oficinistas, usuariosBus);
    assert.deepEqual(lista.map(p => p.id), ['b1', 'b2', 'o2', 'o1', 'b3']);
    assert.equal(lista[0].tipo, 'bus');
    assert.equal(lista[0].buses, '12 (PBA-1234)');
    assert.equal(lista.find(p => p.id === 'o1').ubicacion, 'Terminal Quitumbe');
});

test('resumenPersonal: total, oficinistas, choferes, controladores, dueños y suspendidos', async () => {
    const { unirPersonal, resumenPersonal } = await personal();
    assert.deepEqual(resumenPersonal(unirPersonal(oficinistas, usuariosBus)),
        { total: 5, oficinistas: 2, choferes: 1, controladores: 1, duenos: 1, suspendidos: 1 });
    assert.deepEqual(resumenPersonal([]), { total: 0, oficinistas: 0, choferes: 0, controladores: 0, duenos: 0, suspendidos: 0 });
});

test('filtrarPersonal por nombre o cédula (sin tildes), tipo, función y estado', async () => {
    const { unirPersonal, filtrarPersonal } = await personal();
    const lista = unirPersonal(oficinistas, usuariosBus);
    assert.deepEqual(filtrarPersonal(lista, { texto: 'alvarez' }).map(p => p.id), ['b1']);
    assert.deepEqual(filtrarPersonal(lista, { texto: '0102' }).map(p => p.id), ['o1']);
    assert.deepEqual(filtrarPersonal(lista, { tipo: 'oficinista' }).map(p => p.id), ['o2', 'o1']);
    assert.deepEqual(filtrarPersonal(lista, { funcion: 'dueno' }).map(p => p.id), ['b3']);
    assert.deepEqual(filtrarPersonal(lista, { estado: 'suspendido' }).map(p => p.id), ['o2']);
    assert.deepEqual(filtrarPersonal(lista, { tipo: 'oficinista', funcion: 'chofer' }), []);
    assert.equal(filtrarPersonal(lista).length, 5);
});

test('detalle, pendiente, campos del formulario y tipo desde la dirección', async () => {
    const { unirPersonal, detallePersonal, pendientePersonal, camposDelFormulario, tituloFormulario, tipoDesdeUrl } = await personal();
    const lista = unirPersonal(oficinistas, usuariosBus);
    assert.equal(detallePersonal(lista.find(p => p.id === 'o1')), 'Terminal Quitumbe');
    assert.equal(detallePersonal(lista.find(p => p.id === 'o2')), 'Sin ubicación');
    assert.equal(detallePersonal(lista.find(p => p.id === 'b3')), 'Dueño');
    assert.match(pendientePersonal(lista.find(p => p.id === 'o2')), /ubicación/);
    assert.equal(pendientePersonal(lista.find(p => p.id === 'b1')), '');

    // El formulario cambia según el tipo.
    assert.ok(camposDelFormulario('nuevo-oficinista').includes('ubicacion'));
    assert.ok(!camposDelFormulario('nuevo-oficinista').includes('funcion'));
    assert.ok(camposDelFormulario('nuevo-bus').includes('funcion'));
    assert.ok(camposDelFormulario('nuevo-bus').includes('password'));
    assert.deepEqual(camposDelFormulario('existente', 'bus'), ['tipo', 'cedula', 'email', 'funcion']);
    assert.deepEqual(camposDelFormulario('editar-oficinista'), ['ubicacion']);
    assert.ok(!camposDelFormulario('editar-bus').includes('password'));
    assert.equal(tituloFormulario('editar-bus', { nombres: 'Luis', apellidos: 'Álvarez' }), 'Editar a Luis Álvarez');

    assert.equal(tipoDesdeUrl('?tipo=bus'), 'bus');
    assert.equal(tipoDesdeUrl('?tipo=otro'), '');
});

/* ---------- Asistente ---------- */

test('asistente: saludo, pasos en orden y primer paso pendiente', async () => {
    const { PASOS_ASISTENTE, saludoAsistente, estadoAsistente, pasoInicial, debeMostrarAsistente, textoAvance } = await asistente();
    assert.deepEqual(PASOS_ASISTENTE.map(p => p.id), ['grupos', 'plantillas', 'buses', 'frecuencias', 'personal']);
    for (const paso of PASOS_ASISTENTE) {
        assert.ok(existsSync(join(__dirname, '../frontend/pages', paso.ruta)), paso.ruta);
    }

    const progreso = { cooperativa: 'Flota Imbabura', cerrado: false, grupos: 2, plantillas: 1, buses: 0, frecuencias: 0, personal: 0 };
    assert.equal(saludoAsistente(progreso), 'Bienvenido a Flota Imbabura');
    assert.equal(saludoAsistente({}), 'Bienvenido a MoviPass');
    assert.deepEqual(estadoAsistente(progreso).map(p => p.hecho), [true, true, false, false, false]);
    assert.equal(pasoInicial(progreso), 2);
    assert.equal(pasoInicial({ grupos: 1, plantillas: 1, buses: 1, frecuencias: 1, personal: 1 }), 4);
    assert.equal(textoAvance(progreso), '2 de 5 pasos listos');

    // Se puede saltar y no vuelve a salir.
    assert.equal(debeMostrarAsistente(progreso), true);
    assert.equal(debeMostrarAsistente({ ...progreso, cerrado: true }), false);
    assert.equal(debeMostrarAsistente(null), false);
});

/* ---------- Reportes ---------- */

test('reporte: rango por defecto y revisión de fechas (máximo 92 días)', async () => {
    const { rangoPorDefecto, revisarRango } = await reporte();
    assert.deepEqual(rangoPorDefecto('2026-11-30'), { desde: '2026-11-01', hasta: '2026-11-30' });
    assert.deepEqual(revisarRango({ desde: '2026-11-01', hasta: '2026-11-30' }), {});
    assert.match(revisarRango({ desde: '', hasta: '2026-11-30' }).desde, /fecha desde/);
    assert.match(revisarRango({ desde: '2026-11-30', hasta: '2026-11-01' }).hasta, /anterior/);
    assert.match(revisarRango({ desde: '2026-01-01', hasta: '2026-11-30' }).hasta, /92 días/);
    assert.deepEqual(revisarRango({ desde: '2026-09-01', hasta: '2026-12-02' }), {});
});

test('reporte: dinero, porcentaje y CSV por bus sin fórmulas', async () => {
    const { dinero, porcentaje, filasCsvPorBus, aCsv } = await reporte();
    assert.equal(dinero(1234.5), '$1,234.50');
    assert.equal(dinero(null), '$0.00');
    assert.equal(porcentaje(25, 200), 12.5);
    assert.equal(porcentaje(5, 0), 0);

    const filas = filasCsvPorBus({ por_bus: [
        { numero_interno: '12', placa: 'PBA-1234', socio: '=HYPERLINK("x")', viajes: 3, boletos: 40, abordados: 38, en_ruta: 5, ingresos: 320 }
    ] });
    assert.equal(filas.length, 2);
    const csv = aCsv(filas);
    assert.match(csv, /^Bus;Placa;Socio;Viajes;Boletos;Abordados;En ruta;Ingresos\r\n/);
    assert.match(csv, /"'=HYPERLINK\(""x""\)"/);
    assert.match(csv, /;320\.00$/);
});

/* ---------- Pantallas ---------- */

test('pantallas del gerente: Mi personal, Mi cooperativa, asistente y reportes', () => {
    const pagina = leer('frontend/pages/cooperativa/personal.html');
    for (const boton of ['\\+ Nuevo oficinista', '\\+ Nuevo usuario bus', 'Asignar cuenta existente']) {
        assert.match(pagina, new RegExp(`>${boton}<`), boton);
    }
    for (const id of ['buscarPersonal', 'filtroTipo', 'filtroFuncion', 'filtroEstado', 'resumenPersonal', 'tablaPersonal']) {
        assert.match(pagina, new RegExp(`id="${id}"`), id);
    }

    // Las direcciones antiguas llevan a «Mi personal».
    for (const [antigua, tipo] of [['gestor-oficinistas', 'oficinista'], ['gestor-usuarios-bus', 'bus']]) {
        const html = leer(`frontend/pages/cooperativa/${antigua}.html`);
        assert.match(html, new RegExp(`personal\\.html\\?tipo=${tipo}`), antigua);
        assert.match(html, /location\.replace/);
    }

    const marca = leer('frontend/pages/cooperativa/mi-cooperativa.html');
    assert.match(marca, /id="colorPrimario"/);
    assert.match(marca, /id="logoInput"/);
    assert.doesNotMatch(marca, /id="nombre"/, 'el nombre de la cooperativa no se edita');
    assert.match(leer('frontend/js/miCooperativa.js'), /rpc\('actualizar_marca_cooperativa'/);

    const panel = leer('frontend/pages/cooperativa/index.html');
    assert.match(panel, /rpc\('progreso_asistente'/);
    assert.match(panel, /rpc\('cerrar_asistente'\)/);
    assert.match(panel, /href="personal\.html"/);

    assert.match(leer('frontend/js/reporteGerente.js'), /rpc\('reporte_cooperativa'/);
    assert.match(leer('frontend/pages/cooperativa/reportes.html'), /id="reporteDesde"/);
});
