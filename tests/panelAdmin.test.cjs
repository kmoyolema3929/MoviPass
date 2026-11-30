// Ejecutar: node --test tests/panelAdmin.test.cjs
// Panel del superadministrador (cambio 1, parte C).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const cargar = () => import('../frontend/js/panelAdmin.js');
const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');

const filas = [
    { id: 'u1', cedula: '1712345678', nombres: 'Ana', apellidos: 'Pérez', correo: 'ana@x.com', rol: 'cooperativa', estado: 'activo',
      cooperativa_id: 'c1', cooperativa: 'Flota Imbabura', correo_confirmado: true },
    { id: 'u2', cedula: '1798765432', nombres: 'Luis', apellidos: 'Álvarez', correo: 'luis@x.com', rol: 'bus', estado: 'activo',
      cooperativa_id: 'c1', cooperativa: 'Flota Imbabura', funcion_bus: 'chofer', correo_confirmado: true },
    { id: 'u2', cedula: '1798765432', nombres: 'Luis', apellidos: 'Álvarez', correo: 'luis@x.com', rol: 'bus', estado: 'activo',
      cooperativa_id: 'c2', cooperativa: 'Amazonas', funcion_bus: 'dueno', correo_confirmado: true },
    { id: 'u3', cedula: '0102030405', nombres: 'Sofía', apellidos: 'Mora', correo: 'sofia@x.com', rol: 'oficinista', estado: 'suspendido',
      cooperativa_id: 'c2', cooperativa: 'Amazonas', ubicacion_oficina: 'Terminal Quitumbe', correo_confirmado: false },
    { id: 'u4', cedula: '0912345678', nombres: 'Carla', apellidos: 'Ruiz', correo: 'carla@x.com', rol: 'cliente', estado: 'activo',
      cooperativa_id: null, correo_confirmado: true }
];

test('unirUsuarios: una fila por persona con todas sus cooperativas, ordenadas por apellido', async () => {
    const { unirUsuarios } = await cargar();
    const usuarios = unirUsuarios(filas);
    assert.deepEqual(usuarios.map(u => u.id), ['u2', 'u3', 'u1', 'u4']);
    assert.deepEqual(usuarios[0].cooperativas.map(c => c.nombre), ['Flota Imbabura', 'Amazonas']);
    assert.deepEqual(usuarios.find(u => u.id === 'u4').cooperativas, []);
});

test('resumenUsuarios: total, por rol, suspendidos y sin correo confirmado', async () => {
    const { unirUsuarios, resumenUsuarios } = await cargar();
    const r = resumenUsuarios(unirUsuarios(filas));
    assert.equal(r.total, 4);
    assert.deepEqual(r.porRol, { administrador: 0, cooperativa: 1, oficinista: 1, bus: 1, cliente: 1 });
    assert.equal(r.suspendidos, 1);
    assert.equal(r.sinConfirmar, 1);
});

test('filtrarUsuarios por rol, cooperativa, estado y texto (sin tildes)', async () => {
    const { unirUsuarios, filtrarUsuarios } = await cargar();
    const u = unirUsuarios(filas);
    assert.deepEqual(filtrarUsuarios(u, { rol: 'bus' }).map(x => x.id), ['u2']);
    assert.deepEqual(filtrarUsuarios(u, { cooperativa: 'c2' }).map(x => x.id), ['u2', 'u3']);
    assert.deepEqual(filtrarUsuarios(u, { cooperativa: 'ninguna' }).map(x => x.id), ['u4']);
    assert.deepEqual(filtrarUsuarios(u, { estado: 'suspendido' }).map(x => x.id), ['u3']);
    assert.deepEqual(filtrarUsuarios(u, { texto: 'alvarez' }).map(x => x.id), ['u2']);
    assert.deepEqual(filtrarUsuarios(u, { texto: '0102' }).map(x => x.id), ['u3']);
    assert.deepEqual(filtrarUsuarios(u, { texto: 'SOFIA@' }).map(x => x.id), ['u3']);
    assert.deepEqual(filtrarUsuarios(u, { rol: 'bus', cooperativa: 'c2', texto: 'luis' }).map(x => x.id), ['u2']);
    assert.equal(filtrarUsuarios(u).length, 4);
});

test('textoCooperativas muestra la función o la oficina en cada cooperativa', async () => {
    const { unirUsuarios, textoCooperativas } = await cargar();
    const u = unirUsuarios(filas);
    assert.equal(textoCooperativas(u.find(x => x.id === 'u2')), 'Chofer · Flota Imbabura, Dueño · Amazonas');
    assert.equal(textoCooperativas(u.find(x => x.id === 'u3')), 'Terminal Quitumbe · Amazonas');
    assert.equal(textoCooperativas(u.find(x => x.id === 'u1')), 'Flota Imbabura');
});

test('resumenCooperativas cuenta su personal y avisa si no tiene gerente', async () => {
    const { unirUsuarios, resumenCooperativas, filtrarCooperativas } = await cargar();
    const coops = [
        { id: 'c1', nombre: 'Flota Imbabura', ruc: '1790012345001', estado: 'activa' },
        { id: 'c2', nombre: 'Amazonas', ruc: '1890012345001', estado: 'suspendida' },
        { id: 'c3', nombre: 'Nueva', ruc: '0190012345001', estado: 'activa' }
    ];
    const r = resumenCooperativas(coops, unirUsuarios(filas));
    assert.deepEqual(r.map(c => [c.gerentes, c.oficinistas, c.usuariosBus, c.sinGerente]),
        [[1, 0, 1, false], [0, 1, 1, true], [0, 0, 0, true]]);
    assert.deepEqual(filtrarCooperativas(r, { estado: 'activa' }).map(c => c.id), ['c1', 'c3']);
    assert.deepEqual(filtrarCooperativas(r, { texto: '1890' }).map(c => c.id), ['c2']);
    assert.deepEqual(filtrarCooperativas(r, { texto: 'imbabura' }).map(c => c.id), ['c1']);
});

test('pantallas del superadministrador: cooperativa y gerente en un solo paso', () => {
    const html = leer('frontend/pages/cooperativa/cooperativas.html');
    const js = leer('frontend/js/cooperativas.js');
    // Asistente de 3 pasos, contraseña temporal y sin el ingreso propio de antes.
    assert.match(html, /class="mp-pasos"/);
    assert.match(html, /data-accion="generar"[^>]*>Generar contraseña temporal</);
    assert.doesNotMatch(html, /id="formAcceso"/);
    assert.match(js, /exigirRoles\(\['administrador'\]\)/);
    assert.match(js, /crearCuentaPersonal\(\{[\s\S]*?rol: 'cooperativa'[\s\S]*?temporal: true/);

    const panel = leer('frontend/pages/administrador/index.html');
    for (const id of ['filtroRol', 'filtroCooperativa', 'buscarUsuario', 'tablaUsuarios', 'tablaCooperativasPanel']) {
        assert.match(panel, new RegExp(`id="${id}"`), id);
    }
    assert.match(leer('frontend/js/inicioAdmin.js'), /rpc\('usuarios_para_admin'\)/);
});
