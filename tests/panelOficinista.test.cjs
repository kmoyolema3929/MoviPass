// Ejecutar: node --test tests/panelOficinista.test.cjs
// Cambio 12 (revisión final, parte 3): panel del oficinista con las cifras de
// hoy, «Vender en ventanilla», viajes de hoy y validar pagos con la imagen
// ampliable.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');
const MIGRACION = 'supabase/migrations/20261211100000_resumen_panel_oficinista.sql';

test('cifras de hoy: ventanilla (con las propias), comprobantes, viajes y recaudado en ruta', async () => {
    const { cifrasOficinista } = await import('../frontend/js/panelOficinista.js');
    const c = cifrasOficinista({
        viajes: 12, ventanilla_boletos: 9, ventanilla_total: 81.5, mis_boletos: 1, mis_total: 8.5,
        comprobantes_por_aprobar: 3, en_ruta_boletos: 1, en_ruta_total: 2.25
    });
    assert.deepEqual(c.ventanilla, { valor: '$81.50', detalle: '9 boletos · 1 tuyo' });
    assert.deepEqual(c.comprobantes, { valor: '3', detalle: 'Esperan tu revisión', alerta: true });
    assert.equal(c.viajes.valor, '12');
    assert.deepEqual(c.enRuta, { valor: '$2.25', detalle: '1 boleto cobrado' });

    // Sin datos: ceros, no vacíos.
    const vacio = cifrasOficinista(undefined);
    assert.equal(vacio.ventanilla.valor, '$0.00');
    assert.equal(vacio.ventanilla.detalle, '0 boletos · 0 tuyos');
    assert.deepEqual(vacio.comprobantes, { valor: '0', detalle: 'Todo al día', alerta: false });
    assert.equal(vacio.enRuta.detalle, '0 boletos cobrados');
});

test('insignia de «Validar pagos»', async () => {
    const { textoInsigniaPendientes } = await import('../frontend/js/panelOficinista.js');
    assert.equal(textoInsigniaPendientes(0), '');
    assert.equal(textoInsigniaPendientes(4), '4');
    assert.equal(textoInsigniaPendientes(150), '99+');
    assert.equal(textoInsigniaPendientes(null), '');
});

test('migración: solo el oficinista de esa cooperativa, solo lectura y «hoy» de Ecuador', () => {
    const sql = leer(MIGRACION);
    assert.match(sql, /^begin;/m);
    assert.match(sql, /^commit;/m);
    assert.match(sql, /create or replace function public\.resumen_panel_oficinista\(p_cooperativa_id uuid\)/);
    assert.match(sql, /stable\s+security definer\s+set search_path = ''/);
    assert.match(sql, /rol_actual\(\) is distinct from 'oficinista' or not public\.es_de_mi_cooperativa\(p_cooperativa_id\)/);
    assert.match(sql, /co\.origen = 'OFICINA'/);
    assert.match(sql, /co\.origen = 'EN_RUTA'/);
    assert.match(sql, /filter \(where co\.vendedor_id = v_usuario\)/);
    assert.match(sql, /\(co\.creado_en at time zone 'America\/Guayaquil'\)::date = v_hoy/);
    assert.doesNotMatch(sql, /\b(insert into|update public|delete from)\b/i);
    assert.match(sql, /revoke all on function public\.resumen_panel_oficinista\(uuid\) from public, anon, authenticated;/);
    assert.match(sql, /grant execute on function public\.resumen_panel_oficinista\(uuid\) to authenticated;/);
});

test('página: franja (cooperativa, fecha, oficinista y rol), «Vender en ventanilla», 5 cifras con esqueleto y viajes de hoy; sin avisos propios', () => {
    const html = leer('frontend/pages/oficinista/index.html');
    const js = leer('frontend/js/inicioOficinista.js');
    for (const id of ['franjaTitulo', 'fechaHoy', 'franjaLogo', 'franjaUsuario', 'franjaRol']) assert.match(html, new RegExp(`id="${id}"`), id);
    assert.match(js, /pintarFranja\(datosFranja\(\{ rol: 'oficinista', perfil, cooperativa: coop \}\)\)/);
    assert.match(html, /href="vender\.html" class="btn btn-primary btn-lg[^"]*">[\s\S]*?Vender en ventanilla/);
    // Cambio 12 (corrección 4): «Ventas en la aplicación»; ventanilla y aplicación abren el historial de hoy de ese canal.
    for (const [id, href] of [['Ventanilla', 'historial.html?canal=OFICINA&amp;hoy=1'], ['Aplicacion', 'historial.html?canal=APP&amp;hoy=1'],
        ['Comprobantes', 'validar-pagos.html'], ['Viajes', 'despacho.html'], ['EnRuta', 'recaudacion-ruta.html']]) {
        assert.match(html, new RegExp(`id="cifra${id}" class="mp-cifra mp-gerente__cifra" href="${href.replace(/[.?]/g, '\\$&')}"`), id);
    }
    assert.match(html, />Ventas en la aplicación</);
    assert.match(html, /mp-gerente__esqueleto-cifra|mp-esqueleto/);
    assert.match(html, /id="listaViajesHoy"/);
    assert.doesNotMatch(html, /<script type="module">/, 'el código está en inicioOficinista.js');
    assert.doesNotMatch(html + js, /mis_avisos|listaAvisosOficinista/);
    assert.match(js, /exigirRoles\(\['oficinista'\]\)/);
    assert.match(js, /rpc\('resumen_panel_oficinista'/);
    assert.match(js, /rpc\('despacho_del_dia'/);
    assert.match(js, /filter: `cooperativa_id=eq\.\$\{cooperativaId\}`/);
});

test('«Vender en ventanilla» en el menú (corto en la barra del teléfono) y en el boleto', async () => {
    const { menuDe } = await import('../frontend/js/menus.js');
    const vender = menuDe('oficinista').find(i => i.id === 'vender');
    assert.equal(vender.texto, 'Vender en ventanilla');
    assert.equal(vender.corto, 'Vender');
    assert.match(leer('frontend/js/diseno.js'), /item\.corto \?\? item\.texto/);
    const { ORIGENES_VENTA } = await import('../frontend/js/boletoImpreso.js');
    assert.equal(ORIGENES_VENTA.OFICINA, 'Venta en ventanilla');
    assert.match(leer('frontend/pages/oficinista/vender.html'), /<h1[^>]*>Vender en ventanilla<\/h1>/);
});

test('validar pagos: imagen ampliable, monto y datos, y aprobar o rechazar desde la ventana', () => {
    const html = leer('frontend/pages/oficinista/validar-pagos.html');
    const js = leer('frontend/pages/oficinista/validar-pagos.js');
    assert.match(html, /id="btnAmpliar"[^>]*aria-pressed="false"/);
    assert.match(html, /id="montoComprobante"/);
    assert.match(html, /id="detalleComprobante"/);
    assert.match(html, /id="btnAprobarModal"/);
    assert.match(html, /id="btnRechazarModal"/);
    assert.match(js, /imagen\.addEventListener\('click', alternarAmpliado\)/);
    assert.match(js, /\$\('btnAprobarModal'\)\.hidden = propia;/);
    assert.match(js, /await aprobar\(compra, \$\('btnAprobarModal'\)\)/);
    assert.match(js, /abrirRechazo\(compra\)/);
    assert.match(leer('frontend/css/movipass.css'), /\.mp-comprobante--ampliado \.mp-comprobante__imagen \{ max-width: none;/);
});
