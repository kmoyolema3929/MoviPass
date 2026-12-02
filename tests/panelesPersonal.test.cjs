// Ejecutar: node --test tests/panelesPersonal.test.cjs
// Paneles del oficinista y del usuario bus (cambio 1, parte H) y personal que
// también compra (parte G).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const operacion = () => import('../frontend/js/reglasOperacion.js');
const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');

test('accesos del usuario bus: validar, vender y reporte solo con un viaje en curso', async () => {
    const { accesosRapidosBus } = await operacion();

    const enCurso = accesosRapidosBus([
        { id: 'v1', estado_operativo: 'finalizado' },
        { id: 'v2', estado_operativo: 'en_curso' },
        { id: 'v3', estado_operativo: 'pendiente_inicio' }
    ]);
    assert.equal(enCurso.validar, 'viaje.html?viaje=v2#validar');
    assert.equal(enCurso.vender, 'viaje.html?viaje=v2#vender');
    assert.equal(enCurso.reporte, 'recaudacion.html?viaje=v2');
    assert.equal(enCurso.aviso, '');

    const porIniciar = accesosRapidosBus([{ id: 'v3', estado_operativo: 'pendiente_inicio' }]);
    assert.equal(porIniciar.validar, null);
    assert.equal(porIniciar.vender, null);
    assert.equal(porIniciar.reporte, null);
    assert.match(porIniciar.aviso, /Inicia tu viaje/);

    // Sin viaje en curso: el reporte es del último finalizado.
    const terminados = accesosRapidosBus([
        { id: 'v1', estado_operativo: 'finalizado' },
        { id: 'v4', estado_operativo: 'finalizado' }
    ]);
    assert.equal(terminados.reporte, 'recaudacion.html?viaje=v4');
    assert.equal(terminados.validar, null);
    assert.match(terminados.aviso, /no tienes un viaje en curso/);

    // Un viaje cancelado en la hoja de ruta no se ofrece para iniciar.
    assert.match(accesosRapidosBus([{ id: 'v5', estado_operativo: 'pendiente_inicio', estado_hoja: 'Cancelado' }]).aviso,
        /no tienes un viaje en curso/);
    assert.equal(accesosRapidosBus(null).validar, null);
});

test('panel del usuario bus: accesos grandes y sin compras', () => {
    const html = leer('frontend/pages/usuario-bus/index.html');
    for (const id of ['accesoValidar', 'accesoVender', 'accesoReporte']) assert.match(html, new RegExp(`id="${id}"`));
    // Cambio 12: los botones del tema, como en los demás paneles, y el motivo debajo de cada uno.
    assert.match(html, /id="accesoValidar" class="btn btn-primary btn-lg w-100 mp-bus__acceso disabled"/);
    for (const id of ['motivoValidar', 'motivoVender', 'motivoReporte']) assert.match(html, new RegExp(`id="${id}" class="mp-bus__motivo"`));
    assert.doesNotMatch(html, /cliente\/buscar\.html/);
    assert.doesNotMatch(html, /compra\/historial\.html/);
    assert.match(leer('frontend/pages/usuario-bus/index.js'), /accesosRapidosBus\(viajes\)/);
});

test('panel del oficinista: comprobantes pendientes y sin compras', () => {
    const html = leer('frontend/pages/oficinista/index.html');
    // Cambio 12 (revisión final): los comprobantes por aprobar (sin los propios)
    // llegan de resumen_panel_oficinista() y llenan la insignia.
    assert.match(leer('supabase/migrations/20261211100000_resumen_panel_oficinista.sql'),
        /co\.estado = 'pendiente_validacion'\s+and co\.comprador_id is distinct from v_usuario/);
    assert.match(leer('frontend/js/inicioOficinista.js'), /textoInsigniaPendientes\(hoy\?\.comprobantes_por_aprobar\)/);
    assert.match(html, /id="badgePendientes"/);
    assert.doesNotMatch(html, /cliente\/buscar\.html/);
    assert.doesNotMatch(html, /compra\/historial\.html/);
});

test('validar pagos: nadie valida su propia compra (sin textos: el personal ya no compra)', () => {
    const js = leer('frontend/pages/oficinista/validar-pagos.js');
    assert.match(js, /comprador_id/);
    // Cambio 12: el código queda por seguridad, pero ya no se explica en pantalla.
    assert.match(js, /compra\.comprador_id === miId\) \{\s*acciones\.append\(btnVer\);/);
    assert.doesNotMatch(js, /'Tu compra'/);
    assert.doesNotMatch(js, /La valida otro oficinista de tu cooperativa/);
    // La regla también está en la base (trigger compras_no_validar_propia).
    const sql = leer('supabase/migrations/20261130090200_personal_que_compra.sql');
    assert.match(sql, /create trigger compras_no_validar_propia/);
    assert.match(sql, /auth\.uid\(\) is not null\s+and new\.comprador_id = auth\.uid\(\)/);
});
