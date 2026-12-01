// Ejecutar: node --test tests/reglasSuspension.test.cjs
// Suspender y activar cuentas y cooperativas (cambio 12).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const cargar = () => import('../frontend/js/reglasSuspension.js');
const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');

const admin = { id: 'a1', rol: 'administrador' };
const gerente = { id: 'g1', rol: 'cooperativa', cooperativas: [{ id: 'c1' }] };
const cuenta = (id, rol, estado = 'activo', coops = []) => ({ id, rol, estado, cooperativas: coops.map(c => ({ id: c, nombre: c })) });

/* ---------- Motivo ---------- */

test('limpiarMotivo: quita espacios de más', async () => {
    const { limpiarMotivo } = await cargar();
    assert.equal(limpiarMotivo('  Falta   de\n pago  '), 'Falta de pago');
    assert.equal(limpiarMotivo(null), '');
});

test('errorMotivo: obligatorio y de 5 a 300 caracteres (sin contar espacios de más)', async () => {
    const { errorMotivo } = await cargar();
    assert.match(errorMotivo(''), /Escribe el motivo/);
    assert.match(errorMotivo('    '), /Escribe el motivo/);
    assert.match(errorMotivo('abcd'), /de 5 a 300.*tiene 4/);
    assert.match(errorMotivo('  ab    c  '), /tiene 4/);
    assert.equal(errorMotivo('  ab   cd  '), null);
    assert.equal(errorMotivo('abcde'), null);
    assert.equal(errorMotivo('x'.repeat(300)), null);
    assert.match(errorMotivo('x'.repeat(301)), /tiene 301/);
});

/* ---------- Qué botón se muestra ---------- */

test('superadministrador: suspende a los activos y activa a los suspendidos', async () => {
    const { accionEstadoCuenta } = await cargar();
    for (const rol of ['cooperativa', 'oficinista', 'bus', 'cliente']) {
        assert.equal(accionEstadoCuenta(admin, cuenta('u1', rol)), 'suspender', rol);
        assert.equal(accionEstadoCuenta(admin, cuenta('u1', rol, 'suspendido')), 'activar', rol);
    }
});

test('superadministrador: sin botón para sí mismo ni para otro superadministrador', async () => {
    const { accionEstadoCuenta } = await cargar();
    assert.equal(accionEstadoCuenta(admin, cuenta('a1', 'administrador')), null);
    assert.equal(accionEstadoCuenta(admin, cuenta('a2', 'administrador')), null);
    assert.equal(accionEstadoCuenta(admin, cuenta('a2', 'administrador', 'suspendido')), null);
});

test('gerente: solo oficinistas y usuarios bus de su cooperativa', async () => {
    const { accionEstadoCuenta } = await cargar();
    assert.equal(accionEstadoCuenta(gerente, cuenta('o1', 'oficinista', 'activo', ['c1'])), 'suspender');
    assert.equal(accionEstadoCuenta(gerente, cuenta('b1', 'bus', 'suspendido', ['c1'])), 'activar');
    // Las cooperativas pueden venir como ids sueltos.
    assert.equal(accionEstadoCuenta({ ...gerente, cooperativas: ['c1'] }, { id: 'b2', rol: 'bus', estado: 'activo', cooperativas: ['c1'] }), 'suspender');
    assert.equal(accionEstadoCuenta(gerente, cuenta('o2', 'oficinista', 'activo', ['c2'])), null);
    assert.equal(accionEstadoCuenta(gerente, cuenta('g2', 'cooperativa', 'activo', ['c1'])), null);
    assert.equal(accionEstadoCuenta(gerente, cuenta('k1', 'cliente')), null);
    assert.equal(accionEstadoCuenta(gerente, cuenta('g1', 'cooperativa', 'activo', ['c1'])), null);
});

test('otros roles o datos incompletos: sin botón', async () => {
    const { accionEstadoCuenta } = await cargar();
    for (const rol of ['oficinista', 'bus', 'cliente']) {
        assert.equal(accionEstadoCuenta({ id: 'x', rol, cooperativas: ['c1'] }, cuenta('o1', 'oficinista', 'activo', ['c1'])), null);
    }
    assert.equal(accionEstadoCuenta(null, cuenta('o1', 'oficinista')), null);
    assert.equal(accionEstadoCuenta({ id: null, rol: 'administrador' }, cuenta('o1', 'oficinista')), null);
    assert.equal(accionEstadoCuenta(admin, null), null);
});

test('accionEstadoCooperativa: suspender si está activa, activar si está suspendida', async () => {
    const { accionEstadoCooperativa } = await cargar();
    assert.equal(accionEstadoCooperativa({ estado: 'activa' }), 'suspender');
    assert.equal(accionEstadoCooperativa({ estado: 'suspendida' }), 'activar');
});

/* ---------- Avisos ---------- */

test('cooperativasSinGerenteAlSuspender: bloquea solo si es el único gerente activo', async () => {
    const { cooperativasSinGerenteAlSuspender, mensajeSinGerente } = await cargar();
    const g1 = cuenta('g1', 'cooperativa', 'activo', ['Flota A', 'Flota B']);
    const g2 = cuenta('g2', 'cooperativa', 'activo', ['Flota B']);
    const g3 = cuenta('g3', 'cooperativa', 'suspendido', ['Flota A']);
    const o1 = cuenta('o1', 'oficinista', 'activo', ['Flota A']);
    const usuarios = [g1, g2, g3, o1];

    assert.deepEqual(cooperativasSinGerenteAlSuspender(g1, usuarios), ['Flota A']);
    assert.deepEqual(cooperativasSinGerenteAlSuspender(g2, usuarios), []);
    assert.deepEqual(cooperativasSinGerenteAlSuspender(o1, usuarios), []);
    assert.deepEqual(cooperativasSinGerenteAlSuspender(g3, usuarios), []);

    // Cambio 12: ya no es un aviso, se bloquea (la base también lo impide).
    assert.equal(mensajeSinGerente([]), null);
    assert.equal(mensajeSinGerente(['Flota A']),
        'No se puede suspender: la cooperativa Flota A quedaría sin gerente activo. Primero crea o activa otro gerente.');
    assert.match(mensajeSinGerente(['Flota A', 'Flota C']), /las cooperativas Flota A, Flota C quedarían sin gerente activo/);
});

test('avisoViajesVendidos: singular, plural y ninguno', async () => {
    const { avisoViajesVendidos } = await cargar();
    assert.match(avisoViajesVendidos(0), /No tiene viajes/);
    assert.match(avisoViajesVendidos(null), /No tiene viajes/);
    assert.match(avisoViajesVendidos(1), /^Tiene 1 viaje con boletos/);
    assert.match(avisoViajesVendidos(4), /^Tiene 4 viajes con boletos/);
});

test('textoMotivo: motivo con fecha de Ecuador, o aviso si no hay motivo', async () => {
    const { textoMotivo } = await cargar();
    assert.equal(textoMotivo('Falta de pago', '2026-12-05T15:00:00Z'), 'Motivo: Falta de pago (desde el 05/12/2026).');
    assert.equal(textoMotivo('Falta de pago', null), 'Motivo: Falta de pago');
    assert.equal(textoMotivo(null, null), 'Sin motivo registrado.');
    assert.match(textoMotivo('', '2026-12-05T15:00:00Z'), /sin motivo registrado/);
});

/* ---------- Pantallas y base ---------- */

test('panel: columna Acciones, ventana con motivo y cambiar_estado_cuenta', () => {
    const html = leer('frontend/pages/administrador/index.html');
    const js = leer('frontend/js/inicioAdmin.js');
    assert.equal((html.match(/>Acciones<\/th>/g) ?? []).length, 2);
    assert.match(js, /rpc\('cambiar_estado_cuenta'/);
    assert.match(js, /accionEstadoCuenta\(yo, u\)/);
    assert.match(js, /cambiarEstadoCooperativa/);
});

test('el panel suspende o activa la cooperativa con la función compartida', () => {
    // Cambio 12: cooperativas.html ahora redirige al panel; una sola página.
    const js = leer('frontend/js/inicioAdmin.js');
    assert.match(js, /import \{ cambiarEstadoCooperativa \} from '\.\/estadoCooperativa\.js'/);
    assert.doesNotMatch(js, /update\(\{ estado: nuevo \}\)/);
});

test('Mi personal usa cambiar_estado_cuenta (ya no las funciones propias)', () => {
    const js = leer('frontend/js/miPersonal.js');
    assert.match(js, /rpc\('cambiar_estado_cuenta'/);
    assert.doesNotMatch(js, /cambiar_estado_oficinista|cambiar_estado_usuario_bus/);
});

test('guardas: revisa la cuenta suspendida también en la siguiente acción', () => {
    const js = leer('frontend/js/guardas.js');
    assert.match(js, /vigilarSuspension\(rutaLogin\)/);
    assert.match(js, /addEventListener\('click', revisar, true\)/);
    assert.match(js, /'suspendida'/);
});

test('migración: transacción, reglas de la cuenta y cooperativas suspendidas fuera de la venta', () => {
    const sql = leer('supabase/migrations/20261205090000_suspender_cuentas.sql');
    assert.match(sql, /^begin;/m);
    assert.match(sql, /^commit;/m);
    assert.match(sql, /notify pgrst, 'reload schema';/);
    assert.match(sql, /add column if not exists motivo_suspension/);
    assert.match(sql, /create or replace function public\.cambiar_estado_cuenta\(p_usuario_id uuid, p_estado text, p_motivo text default null\)/);
    assert.match(sql, /security definer/);
    assert.match(sql, /p_usuario_id = auth\.uid\(\)/);
    assert.match(sql, /v_cuenta\.rol = 'administrador'/);
    assert.match(sql, /v_cuenta\.rol in \('oficinista', 'bus'\)/);
    assert.match(sql, /drop function if exists public\.cambiar_estado_oficinista/);
    // Los tres puntos de venta y la consulta pública exigen cooperativa activa.
    const venta = sql.slice(sql.indexOf('function public.viaje_a_la_venta'), sql.indexOf('_viaje_para_venta (2026'));
    assert.match(venta, /c\.estado = 'activa'/);
    const paraVenta = sql.slice(sql.indexOf('FUNCTION public._viaje_para_venta'), sql.indexOf('vender_en_ruta (2026'));
    assert.match(paraVenta, /v_estado_cooperativa is distinct from 'activa'/);
    const ruta = sql.slice(sql.indexOf('FUNCTION public.vender_en_ruta'), sql.indexOf('5. usuarios_para_admin (2026'));
    assert.match(ruta, /c\.estado = 'activa'/);
});
