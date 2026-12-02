// Ejecutar: node --test tests/revisionGeneral.test.cjs
// Cambio 12 (revisión final, parte 6): una sola versión de Bootstrap, pie
// común, sin páginas de demostración, glosario, cámara permitida y la lectura
// cerrada de cooperativas y buses.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync, existsSync } = require('node:fs');
const { join } = require('node:path');

const RAIZ = join(__dirname, '..');
const leer = ruta => readFileSync(join(RAIZ, ruta), 'utf8');
const recorrer = dir => readdirSync(join(RAIZ, dir), { withFileTypes: true })
    .flatMap(e => e.isDirectory() ? recorrer(`${dir}/${e.name}`) : [`${dir}/${e.name}`]);
const paginas = recorrer('frontend').filter(f => f.endsWith('.html'));
const conMarco = f => leer(f).includes('ocultarPagina.js');

test('una sola versión de Bootstrap (5.3.3) en todas las páginas', () => {
    for (const f of paginas) {
        const versiones = [...leer(f).matchAll(/bootstrap@([\d.]+)\//g)].map(m => m[1]);
        for (const v of versiones) assert.equal(v, '5.3.3', f);
    }
});

test('pie común: las páginas públicas usan js/pie.js; los paneles con marco no llevan pie', () => {
    const publicas = ['frontend/index.html', 'frontend/pages/login.html', 'frontend/pages/registro.html',
        'frontend/pages/recuperar-contrasena.html', 'frontend/pages/nueva-contrasena.html', 'frontend/pages/verificar-correo.html',
        'frontend/pages/terminos.html', 'frontend/pages/privacidad.html'];
    for (const f of publicas) {
        const html = leer(f);
        assert.match(html, /<footer class="mp-pie mt-auto" data-mp-pie>/, f);
        assert.match(html, /<script type="module" src="(\.\.\/)?js\/pie\.js"><\/script>/, f);
        assert.equal((html.match(/<footer/g) ?? []).length, 1, f);
    }
    for (const f of paginas.filter(conMarco)) assert.doesNotMatch(leer(f), /<footer/, f);
});

test('pie.js: derechos y enlaces a términos y privacidad', async () => {
    globalThis.document = { querySelectorAll: () => [] };
    const { ENLACES_PIE, textoDerechos } = await import('../frontend/js/pie.js');
    assert.equal(textoDerechos(2026), '© 2026 MoviPass. Todos los derechos reservados.');
    assert.deepEqual(ENLACES_PIE.map(e => e.ruta), ['pages/terminos.html', 'pages/privacidad.html']);
    for (const e of ENLACES_PIE) assert.ok(existsSync(join(RAIZ, 'frontend', e.ruta)), e.ruta);
});

test('sin páginas de demostración', () => {
    assert.equal(existsSync(join(RAIZ, 'frontend/pages/ejemplo-guarda.html')), false);
    assert.equal(existsSync(join(RAIZ, 'frontend/pages/plantilla.html')), false);
});

test('glosario: «Buscar viajes» y «chofer»', () => {
    assert.match(leer('frontend/pages/cliente/buscar.html'), /<title>Buscar viajes - MoviPass<\/title>/);
    assert.match(leer('frontend/js/celdasEspeciales.js'), /'Cabina del chofer'/);
    for (const f of paginas) assert.doesNotMatch(leer(f), /<title>Comprar boletos/, f);
});

test('Netlify deja usar la cámara a MoviPass (escáner de QR del usuario bus)', () => {
    const toml = leer('netlify.toml');
    assert.match(toml, /Permissions-Policy = "camera=\(self\), microphone=\(\), geolocation=\(\)"/);
    assert.doesNotMatch(toml, /camera=\(\)/);
});

test('migración: fuera la lectura abierta de cooperativas y buses; el oficinista lee los buses de su cooperativa', () => {
    const sql = leer('supabase/migrations/20261211130000_cerrar_lectura_cooperativas_buses.sql');
    assert.match(sql, /^begin;/m);
    assert.match(sql, /^commit;/m);
    assert.match(sql, /drop policy if exists "busqueda consulta cooperativas con viajes" on public\.cooperativas;/);
    assert.match(sql, /drop policy if exists "busqueda consulta buses con viajes" on public\.buses;/);
    assert.match(sql, /create policy "oficinista consulta los buses de su cooperativa"\s+on public\.buses\s+for select\s+to authenticated\s+using \(\s+\(select public\.rol_actual\(\)\) = 'oficinista'\s+and public\.es_de_mi_cooperativa\(cooperativa_id\)/);
    assert.doesNotMatch(sql, /create policy[^;]*to anon/i);
});

test('ninguna pantalla del cliente, pública ni del usuario bus lee cooperativas o buses directamente', () => {
    const sinLectura = [
        'frontend/index.html', 'frontend/js/busqueda.js', 'frontend/js/resultadosBusqueda.js', 'frontend/js/proximosViajes.js',
        'frontend/js/consultaBusqueda.js', 'frontend/js/seleccionAsientos.js', 'frontend/js/resumen-compra.js', 'frontend/js/pago.js',
        'frontend/js/historial.js', 'frontend/js/boleto.js', 'frontend/js/inicioCliente.js',
        'frontend/pages/usuario-bus/index.js', 'frontend/pages/usuario-bus/viaje.js', 'frontend/pages/usuario-bus/historial.js',
        'frontend/pages/usuario-bus/recaudacion.js'
    ];
    for (const f of sinLectura) {
        assert.doesNotMatch(leer(f), /from\(\s*['"](cooperativas|buses)['"]\s*\)|\b(cooperativas|buses)\s*\(/, f);
    }
});
