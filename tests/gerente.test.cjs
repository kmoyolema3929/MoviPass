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

test('resumenPersonal: total, gerentes, oficinistas, choferes, controladores, dueños y suspendidos', async () => {
    const { unirPersonal, resumenPersonal } = await personal();
    assert.deepEqual(resumenPersonal(unirPersonal(oficinistas, usuariosBus)),
        { total: 5, gerentes: 0, oficinistas: 2, choferes: 1, controladores: 1, duenos: 1, suspendidos: 1 });
    // Cambio 12: los gerentes también cuentan.
    const gerentes = [{ id: 'g1', nombres: 'Ana', apellidos: 'Pérez', cedula: null, estado: 'activo' }];
    assert.deepEqual(resumenPersonal(unirPersonal(oficinistas, usuariosBus, gerentes)),
        { total: 6, gerentes: 1, oficinistas: 2, choferes: 1, controladores: 1, duenos: 1, suspendidos: 1 });
    assert.deepEqual(resumenPersonal([]), { total: 0, gerentes: 0, oficinistas: 0, choferes: 0, controladores: 0, duenos: 0, suspendidos: 0 });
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

test('asistente: saludo, los mismos 7 pasos del panel en orden y primer paso pendiente', async () => {
    const { PASOS_ASISTENTE, saludoAsistente, estadoAsistente, pasoInicial, debeMostrarAsistente, textoAvance, textoEstadoPaso } = await asistente();
    // Cambio 12: el mismo orden que «Configura tu cooperativa» (panelGerente.js).
    const { ORDEN_PASOS } = await import('../frontend/js/panelGerente.js');
    assert.deepEqual(PASOS_ASISTENTE.map(p => p.id), ['grupos', 'plantillas', 'personal', 'buses', 'frecuencias', 'cuenta', 'hoja']);
    assert.deepEqual(PASOS_ASISTENTE.map(p => p.id), ORDEN_PASOS);
    for (const paso of PASOS_ASISTENTE) {
        // href relativo a pages/cooperativa/ (sin el #formulario).
        const ruta = join(__dirname, '../frontend/pages/cooperativa', paso.href.split('#')[0]);
        assert.ok(existsSync(ruta), paso.href);
        assert.ok(paso.texto, paso.id);
    }

    const progreso = { cooperativa: 'Flota Imbabura', cerrado: false };
    // Los pasos llegan de resumen_panel_gerente().pasos.
    const pasos = { grupos: 2, plantillas: 1, oficinistas_activos: 0, usuarios_bus_activos: 0, buses: 0, buses_sin_plantilla: [], frecuencias: 0, cuenta_pago: false, hojas_desde_hoy: 0 };
    assert.equal(saludoAsistente(progreso), 'Bienvenido a Flota Imbabura');
    assert.equal(saludoAsistente({}), 'Bienvenido a MoviPass');
    assert.deepEqual(estadoAsistente(pasos).map(p => p.hecho), [true, true, false, false, false, false, false]);
    assert.equal(pasoInicial(pasos), 2);
    // Todo hecho: el último paso (índice 6 de 7).
    assert.equal(pasoInicial({ grupos: 1, plantillas: 1, oficinistas_activos: 1, usuarios_bus_activos: 1, buses: 1, frecuencias: 1, cuenta_pago: true, hojas_desde_hoy: 1 }), 6);
    assert.equal(textoAvance(pasos), '2 de 7 pasos listos');

    // Qué dice de cada paso: listo, el motivo si está bloqueado o qué hacer.
    const estado = estadoAsistente(pasos);
    assert.equal(textoEstadoPaso(estado[0]), 'Listo.');
    assert.equal(textoEstadoPaso(estado[2]), 'Crea tu primer oficinista.');
    assert.equal(textoEstadoPaso(estado[5]), 'Registra la cuenta bancaria donde tus clientes transfieren o depositan.');
    assert.equal(textoEstadoPaso(estado[6]), 'Antes necesitas buses con plantilla y al menos una frecuencia.');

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

    // Cambio 12: el código del panel pasó a frontend/js/inicioGerente.js.
    const panel = leer('frontend/pages/cooperativa/index.html');
    const panelJs = leer('frontend/js/inicioGerente.js');
    assert.match(panelJs, /rpc\('progreso_asistente'/);
    assert.match(panelJs, /rpc\('cerrar_asistente'\)/);
    // Cambio 12: sin accesos rápidos; «Mi personal» está en el menú y en el paso «Personal».
    assert.doesNotMatch(panel, /Accesos rápidos/);
    assert.match(leer('frontend/js/menus.js'), /id: 'personal', texto: 'Mi personal', icono: 'people', ruta: 'cooperativa\/personal\.html'/);
    assert.match(leer('frontend/js/panelGerente.js'), /'personal\.html#nuevo-bus' : 'personal\.html#nuevo-oficinista'/);

    assert.match(leer('frontend/js/reporteGerente.js'), /rpc\('reporte_cooperativa'/);
    assert.match(leer('frontend/pages/cooperativa/reportes.html'), /id="reporteDesde"/);
});
