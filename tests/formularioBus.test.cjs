// Ejecutar: node --test tests/formularioBus.test.cjs
// Registro de buses (cambio 6, parte 3): reglas del formulario sin base de datos.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');
const cargar = () => import('../frontend/js/formularioBus.js');

const marcasCarroceria = [{ id: 1, nombre: 'Marcopolo' }, { id: 10, nombre: 'Otro' }];
const marcasChasis = [{ id: 3, nombre: 'Hino' }, { id: 9, nombre: 'Otro' }];
const contexto = {
    buses: [{ id: 'b1', numero_interno: '15', placa: 'ABC-1234' }],
    marcasCarroceria,
    marcasChasis
};

const valido = {
    numeroInterno: ' 16 ',
    placa: 'xyz1234',
    anio: String(new Date().getFullYear()),
    estadoOperativo: 'activo',
    dueno: '  Juan   Pérez ',
    grupoId: 'g1',
    plantillaId: 'p1',
    marcaCarroceriaId: '1',
    marcaCarroceriaOtra: '',
    marcaChasisId: '',
    marcaChasisOtra: '',
    chasis: '',
    usuarioBusId: '',
    controladorBusId: ''
};

test('un bus con los campos obligatorios no tiene errores', async () => {
    const { revisarBus } = await cargar();
    assert.deepEqual(revisarBus(valido, contexto), {});
});

test('campos obligatorios vacíos', async () => {
    const { revisarBus } = await cargar();
    const errores = revisarBus({}, contexto);

    assert.deepEqual(Object.keys(errores).sort(),
        ['anio', 'dueno', 'estadoOperativo', 'grupoId', 'marcaCarroceriaId', 'numeroInterno', 'placa', 'plantillaId']);
});

test('número de unidad / disco: no se repite, máximo 10', async () => {
    const { revisarBus } = await cargar();
    assert.match(revisarBus({ ...valido, numeroInterno: ' 15' }, contexto).numeroInterno, /Ya tienes un bus/);
    assert.match(revisarBus({ ...valido, numeroInterno: '12345678901' }, contexto).numeroInterno, /Máximo 10/);
    assert.equal(revisarBus({ ...valido, numeroInterno: '15', placa: 'ABC-1234' }, { ...contexto, idActual: 'b1' }).numeroInterno, undefined);
});

test('año obligatorio entre 1990 y año actual+1 y estado operativo válido', async () => {
    const { revisarBus, anioMaximoBus } = await cargar();
    const max = anioMaximoBus();
    assert.match(revisarBus({ ...valido, anio: '1989' }, contexto).anio, new RegExp(String(max)));
    assert.match(revisarBus({ ...valido, anio: String(max + 1) }, contexto).anio, /1990/);
    assert.equal(revisarBus({ ...valido, anio: String(max) }, contexto).anio, undefined);
    assert.match(revisarBus({ ...valido, estadoOperativo: 'otro' }, contexto).estadoOperativo, /estado operativo/);
});

test('placa normalizada ABC-1234 y sin repetir', async () => {
    const { revisarBus } = await cargar();

    assert.match(revisarBus({ ...valido, placa: 'AB-12' }, contexto).placa, /Formato de placa no válido/);
    assert.match(revisarBus({ ...valido, placa: 'abc 1234' }, contexto).placa, /Ya existe un bus con esta placa/);
});

test('marca «Otro» exige escribir la marca (carrocería y chasis)', async () => {
    const { revisarBus } = await cargar();

    assert.match(revisarBus({ ...valido, marcaCarroceriaId: '10' }, contexto).marcaCarroceriaOtra, /Escribe la marca de carrocería/);
    assert.equal(revisarBus({ ...valido, marcaCarroceriaId: '10', marcaCarroceriaOtra: 'Carrocerías Pérez' }, contexto).marcaCarroceriaOtra, undefined);

    assert.match(revisarBus({ ...valido, marcaChasisId: '9' }, contexto).marcaChasisOtra, /Escribe la marca de chasis/);
    assert.equal(revisarBus({ ...valido, marcaChasisId: '3' }, contexto).marcaChasisOtra, undefined);
});

test('la opción «Crear nueva plantilla» no cuenta como plantilla elegida', async () => {
    const { revisarBus, CREAR_PLANTILLA } = await cargar();
    assert.match(revisarBus({ ...valido, plantillaId: CREAR_PLANTILLA }, contexto).plantillaId, /Elige la plantilla/);
});

test('datosDelBus: columnas de la base, textos limpios y opcionales en null', async () => {
    const { datosDelBus } = await cargar();

    assert.deepEqual(datosDelBus(valido, contexto), {
        numero_interno: '16',
        placa: 'XYZ-1234',
        anio: new Date().getFullYear(),
        estado_operativo: 'activo',
        dueno: 'Juan Pérez',
        grupo_id: 'g1',
        plantilla_id: 'p1',
        marca_carroceria_id: 1,
        marca_carroceria_otra: null,
        marca_chasis_id: null,
        marca_chasis_otra: null,
        chasis: null,
        usuario_bus_id: null,
        controlador_bus_id: null,
        dueno_usuario_id: null
    });

    const conOtro = datosDelBus({
        ...valido, numeroInterno: '7a', marcaCarroceriaId: '10', marcaCarroceriaOtra: ' Pérez ',
        marcaChasisId: '3', marcaChasisOtra: 'ignorado', chasis: ' 9BM123 ', usuarioBusId: 'u1'
    }, contexto);

    assert.equal(conOtro.numero_interno, '7A');
    assert.equal(conOtro.marca_carroceria_otra, 'Pérez');
    assert.equal(conOtro.marca_chasis_id, 3);
    assert.equal(conOtro.marca_chasis_otra, null);
    assert.equal(conOtro.chasis, '9BM123');
    assert.equal(conOtro.usuario_bus_id, 'u1');
});

test('foto: solo JPG, PNG o WebP de hasta 2 MB', async () => {
    const { validarFoto } = await cargar();

    assert.equal(validarFoto(null), '');
    assert.equal(validarFoto({ type: 'image/jpeg', size: 2 * 1024 * 1024 }), '');
    assert.match(validarFoto({ type: 'image/png', size: 2 * 1024 * 1024 + 1 }), /más de 2 MB/);
    assert.match(validarFoto({ type: 'application/pdf', size: 100 }), /JPG, PNG o WebP/);
    assert.match(validarFoto({ type: 'image/gif', size: 100 }), /JPG, PNG o WebP/);
});

test('ruta de la foto: carpeta de la cooperativa (la exigen la base y Storage)', async () => {
    const { rutaFoto } = await cargar();

    assert.equal(rutaFoto('coop-1', 'bus-9', { type: 'image/webp' }, 1700000000000), 'coop-1/bus-9-1700000000000.webp');
    assert.equal(rutaFoto('coop-1', 'bus-9', { type: 'image/jpeg' }, 1), 'coop-1/bus-9-1.jpg');
});

test('mensajes de error de la base', async () => {
    const { mensajeErrorBus } = await cargar();
    const boletos = 'No se puede cambiar la distribución: 1 boleto vendido... Boletos afectados: 16/11/2026 · bus ABC-1234 · asiento 7.';

    assert.equal(mensajeErrorBus({ code: '23505', message: 'duplicate key', details: 'Key (cooperativa_id, lower(numero_interno::text))=(c, 15) already exists.' }),
        'Ya tienes un bus con ese número de unidad / disco.');
    assert.equal(mensajeErrorBus({ code: '23505', message: 'buses_controlador_bus_unico' }), 'Ese controlador ya es el controlador habitual de otro bus.');
    assert.equal(mensajeErrorBus({ code: '23505', details: 'Key (placa)=(ABC-1234) already exists.' }), 'Ya existe un bus con esta placa.');
    assert.equal(mensajeErrorBus({ code: '55006', message: boletos }), boletos);
    assert.equal(mensajeErrorBus({ code: '23502', message: 'Escribe la marca de carrocería.' }), 'Escribe la marca de carrocería.');
    assert.match(mensajeErrorBus({ code: '23503' }, 'eliminar'), /registros relacionados/);
    assert.equal(mensajeErrorBus({ code: '23503', message: 'El usuario bus elegido no pertenece a la cooperativa.' }),
        'El usuario bus elegido no pertenece a la cooperativa.');
});

test('el formulario marca obligatorios con * y opcionales con (opcional)', () => {
    const html = readFileSync(join(__dirname, '../frontend/pages/bus/buses.html'), 'utf8');

    for (const etiqueta of ['Número de unidad / disco \\*', 'Placa \\*', 'Año \\*', 'Estado operativo \\*', 'Grupo \\*', 'Plantilla de asientos \\*',
        'Marca de carrocería \\*', 'Dueño o socio \\*']) {
        assert.match(html, new RegExp(`>${etiqueta}<`));
    }
    for (const etiqueta of ['Marca de chasis', 'Número de chasis', 'Chofer habitual', 'Controlador habitual', 'Foto']) {
        assert.match(html, new RegExp(`>${etiqueta} \\(opcional\\)<`));
    }
});

/* ---------- Chofer habitual (cambio 12) ---------- */

const USUARIOS_BUS = [
    { id: 'u1', nombres: 'Luis Alberto', apellidos: 'Álvarez', estado: 'activo', funcion_bus: 'chofer' },
    { id: 'u2', nombres: 'Ana', apellidos: 'Pérez', estado: 'activo', funcion_bus: 'controlador' },
    { id: 'u3', nombres: 'Rosa', apellidos: 'Mora', estado: 'suspendido', funcion_bus: 'dueno' },
    { id: 'u4', nombres: 'Juan', apellidos: 'Loor', estado: 'activo', funcion_bus: null },
    { id: 'u5', nombres: 'Carlos', apellidos: 'Vera', estado: 'activo', funcion_bus: 'chofer' },
    { id: 'u6', nombres: 'Pedro', apellidos: 'Ruiz', estado: 'activo', funcion_bus: 'dueno' }
];
const BUSES = [
    { id: 'b1', numero_interno: '12', placa: 'PBA-1234', usuario_bus_id: 'u1' },
    { id: 'b2', numero_interno: '15', placa: 'PBB-5678', usuario_bus_id: 'u3' },
    { id: 'b3', numero_interno: '20', placa: 'PBC-9012', usuario_bus_id: null }
];

test('opcionesUsuarioBus (chofer habitual): solo choferes activos; el del bus se conserva aunque esté suspendido', async () => {
    const { opcionesUsuarioBus, esChofer } = await cargar();
    // Bus nuevo: solo los choferes activos, por nombre; el que ya es habitual de otro bus se marca.
    // Controladores (u2), dueños (u6) y sin función (u4) no aparecen.
    const nuevo = opcionesUsuarioBus(USUARIOS_BUS, BUSES, '');
    assert.deepEqual(nuevo.map(o => o.id), ['u5', 'u1']);
    assert.equal(nuevo.find(o => o.id === 'u5').texto, 'Carlos Vera');
    assert.equal(nuevo.find(o => o.id === 'u1').texto, 'Luis Alberto Álvarez (ya es chofer del bus 12 (PBA-1234))');
    assert.equal(nuevo.find(o => o.id === 'u1').ocupado, true);
    assert.ok(!nuevo.some(o => o.id === 'u3'), 'el suspendido no se ofrece');
    assert.equal(esChofer(USUARIOS_BUS[0]), true);
    assert.equal(esChofer(USUARIOS_BUS[1]), false);

    // Editando el bus 15: el que ya tiene (datos de antes) se conserva para no perderlo.
    const editando = opcionesUsuarioBus(USUARIOS_BUS, BUSES, 'b2');
    assert.equal(editando.find(o => o.id === 'u3').texto, 'Rosa Mora (suspendido)');
    // Editando el bus 12: su propio usuario no figura como «ya en otro bus».
    assert.equal(opcionesUsuarioBus(USUARIOS_BUS, BUSES, 'b1').find(o => o.id === 'u1').ocupado, false);
    assert.deepEqual(opcionesUsuarioBus([], BUSES, ''), []);
});

test('un usuario bus solo en un bus a la vez (revisarBus y revisarUsuarioBusDelBus)', async () => {
    const { revisarBus, revisarUsuarioBusDelBus } = await cargar();
    const otros = BUSES.filter(b => b.id !== 'b3');
    assert.equal(revisarUsuarioBusDelBus('', otros), '');
    assert.equal(revisarUsuarioBusDelBus('u2', otros), '');
    assert.equal(revisarUsuarioBusDelBus('u1', otros), 'Ese chofer ya es el chofer habitual del bus 12 (PBA-1234). Quítalo de ese bus primero.');

    // En el formulario: elegir a u1 para un bus nuevo da error en el campo.
    const errores = revisarBus({ ...valido, usuarioBusId: 'u1' }, { ...contexto, buses: BUSES });
    assert.match(errores.usuarioBusId, /bus 12 \(PBA-1234\)/);
    // Editando el bus 12 con su mismo usuario: sin error.
    assert.equal(revisarBus({ ...valido, numeroInterno: '12', placa: 'PBA-1234', usuarioBusId: 'u1' },
        { ...contexto, buses: BUSES, idActual: 'b1' }).usuarioBusId, undefined);
    // Sin asignar: sin error.
    assert.equal(revisarBus({ ...valido, usuarioBusId: '' }, { ...contexto, buses: BUSES }).usuarioBusId, undefined);
});

test('tabla de buses: columnas de tripulación y acciones de asignación', async () => {
    const { textoChoferDelBus, textoControladorDelBus } = await cargar();
    assert.equal(textoChoferDelBus(BUSES[0], USUARIOS_BUS), 'Luis Alberto Álvarez');
    assert.equal(textoControladorDelBus({ ...BUSES[0], controlador_bus_id: 'u2' }, USUARIOS_BUS), 'Ana Pérez');
    const html = leer('frontend/pages/bus/buses.html');
    assert.match(html, /Unidad \/ disco/);
    assert.match(html, /Chofer habitual/);
    assert.match(html, /Controlador habitual/);
    assert.match(html, /Estado/);
    const js = leer('frontend/js/buses.js');
    assert.match(js, /Asignar chofer/);
    assert.match(js, /Asignar controlador/);
    assert.match(js, /"controlador_bus_id"/);
    assert.match(js, /celda\.colSpan = 9;/);
});

test('controlador habitual: un solo bus y validación', async () => {
    const { opcionesControladorBus, revisarBus } = await cargar();
    const buses = [{ id: 'b1', numero_interno: '1', placa: 'AAA-1111', controlador_bus_id: 'u2' }];
    const opciones = opcionesControladorBus(USUARIOS_BUS, buses, '');
    assert.deepEqual(opciones.map(o => o.id), ['u2']);
    assert.match(opciones[0].texto, /ya es controlador/);
    const errores = revisarBus({ ...valido, controladorBusId: 'u2' }, { ...contexto, buses });
    assert.match(errores.controladorBusId, /controlador habitual/);
});

test('lote: unidad/disco, año, chofer y controlador por fila', () => {
    const js = leer('frontend/js/buses-lote.js');
    assert.match(js, /Unidad \/ disco \*/);
    assert.match(js, /Año \*/);
    assert.match(js, /Chofer habitual \(opcional\)/);
    assert.match(js, /Controlador habitual \(opcional\)/);
    assert.match(js, /usuarioBusId/);
    assert.match(js, /controladorBusId/);
    assert.match(js, /Ese controlador ya está en otra fila del lote\./);
});
