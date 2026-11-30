// Ejecutar: node --test tests/menus.test.cjs
// Menús de cada rol y diseño común (cambio 1, parte A).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, readFileSync, readdirSync, statSync } = require('node:fs');
const { join } = require('node:path');

const cargar = () => import('../frontend/js/menus.js');
const PAGINAS = join(__dirname, '../frontend/pages');

test('cada rol tiene menú, empieza por su panel y termina en «Mi perfil»', async () => {
    const { ROLES, menuDe, panelDe } = await cargar();
    for (const rol of ROLES) {
        const menu = menuDe(rol);
        assert.ok(menu.length >= 3, rol);
        assert.equal(menu[0].principal, true, rol);
        assert.equal(panelDe(rol), menu[0].ruta);
        assert.equal(menu.at(-1).ruta, 'perfil.html', rol);
    }
    assert.deepEqual(menuDe('otro'), []);
    assert.equal(panelDe('otro'), null);
});

test('ningún enlace del menú lleva a una página que no existe', async () => {
    const { MENUS, enlaceAviso, ROLES } = await cargar();
    for (const [rol, items] of Object.entries(MENUS)) {
        for (const item of items) {
            for (const ruta of [item.ruta, ...(item.tambien ?? [])]) {
                assert.ok(existsSync(join(PAGINAS, ruta)), `${rol}: ${ruta}`);
            }
        }
    }
    const codigos = ['perfil_incompleto', 'contrasena_temporal', 'compra_sin_comprobante',
        'comprobantes_por_aprobar', 'destacadas_por_vencer', 'destacadas_vencidas'];
    for (const rol of ROLES) {
        for (const codigo of codigos) {
            const ruta = enlaceAviso(codigo, rol).split('?')[0];
            assert.ok(existsSync(join(PAGINAS, ruta)), `${codigo}: ${ruta}`);
        }
    }
});

test('los ids del menú no se repiten y cada elemento tiene icono y texto', async () => {
    const { MENUS } = await cargar();
    for (const [rol, items] of Object.entries(MENUS)) {
        const ids = items.map(i => i.id);
        assert.equal(new Set(ids).size, ids.length, rol);
        for (const item of items) {
            assert.match(item.icono, /^[a-z0-9-]+$/, `${rol}.${item.id}`);
            assert.ok(item.texto.length > 2);
        }
    }
});

test('el gerente tiene «Frecuencias» como categoría principal', async () => {
    const { menuDe } = await cargar();
    const menu = menuDe('cooperativa');
    assert.equal(menu[1].id, 'frecuencias');
    assert.equal(menu[1].grupo, 'Frecuencias');
    assert.equal(menu[1].principal, true);
});

test('itemActivo reconoce la página actual y las relacionadas', async () => {
    const { menuDe, itemActivo, rutaRelativa } = await cargar();
    assert.equal(rutaRelativa('/MoviPass/frontend/pages/compra/pago.html'), 'compra/pago.html');
    assert.equal(rutaRelativa('/index.html'), '');

    const cliente = menuDe('cliente');
    assert.equal(itemActivo(cliente, '/pages/compra/historial.html').id, 'compras');
    assert.equal(itemActivo(cliente, '/pages/compra/boleto.html').id, 'compras');
    assert.equal(itemActivo(cliente, '/pages/seleccion-asientos.html').id, 'comprar');
    // El personal también tiene «Comprar boletos» y «Mis compras» (cambio 1, parte G).
    for (const rol of ['cooperativa', 'oficinista', 'bus']) {
        assert.equal(itemActivo(menuDe(rol), '/pages/compra/pago.html').id, 'compras', rol);
        assert.equal(itemActivo(menuDe(rol), '/pages/cliente/buscar.html').id, 'comprar', rol);
    }
    assert.equal(itemActivo(menuDe('bus'), '/pages/usuario-bus/viaje.html').id, 'inicio');
    assert.equal(itemActivo(cliente, '/index.html'), null);
    assert.equal(itemActivo(cliente, '/pages/otra.html'), null);
});

test('barra inferior: solo principales y como máximo 4', async () => {
    const { ROLES, menuDe, itemsInferiores, MAX_INFERIOR } = await cargar();
    for (const rol of ROLES) {
        const inferiores = itemsInferiores(menuDe(rol));
        assert.ok(inferiores.length >= 1 && inferiores.length <= MAX_INFERIOR, rol);
        assert.ok(inferiores.every(i => i.principal));
    }
});

test('agrupar mantiene el orden y pone primero lo que no tiene grupo', async () => {
    const { agrupar } = await cargar();
    const grupos = agrupar([
        { id: 'a', grupo: 'X' }, { id: 'b' }, { id: 'c', grupo: 'Y' }, { id: 'd', grupo: 'X' }
    ]);
    assert.deepEqual(grupos.map(g => g.grupo), ['', 'X', 'Y']);
    assert.deepEqual(grupos[1].items.map(i => i.id), ['a', 'd']);
});

test('enlaceAviso según el rol', async () => {
    const { enlaceAviso } = await cargar();
    assert.equal(enlaceAviso('comprobantes_por_aprobar', 'oficinista'), 'oficinista/validar-pagos.html');
    assert.equal(enlaceAviso('perfil_incompleto', 'bus'), 'perfil.html');
    assert.equal(enlaceAviso('desconocido', 'cliente'), null);
});

test('primerNombre y textoFranjaPerfil', async () => {
    const { primerNombre, textoFranjaPerfil } = await cargar();
    assert.equal(primerNombre({ nombres: 'María José' }), 'María');
    assert.equal(primerNombre({ nombres: '' }, 'ana@correo.com'), 'ana');
    assert.equal(primerNombre(null), 'Usuario');

    const nombres = { cedula: 'cédula', fecha_nacimiento: 'fecha de nacimiento', nombres: 'nombres' };
    assert.equal(textoFranjaPerfil([], nombres), '');
    assert.match(textoFranjaPerfil(['cedula'], nombres), /falta cédula\./);
    assert.match(textoFranjaPerfil(['cedula', 'nombres', 'fecha_nacimiento'], nombres), /cédula, nombres y fecha de nacimiento/);
});

/* --------------------------- Un solo archivo de estilos --------------------------- */

function paginasHtml(dir = join(__dirname, '../frontend')) {
    const salida = [];
    for (const nombre of readdirSync(dir)) {
        const ruta = join(dir, nombre);
        if (statSync(ruta).isDirectory()) salida.push(...paginasHtml(ruta));
        else if (nombre.endsWith('.html')) salida.push(ruta);
    }
    return salida;
}

test('todas las páginas usan movipass.css y ya no existen los estilos antiguos', () => {
    const css = join(__dirname, '../frontend/css');
    for (const viejo of ['styles.css', 'boleto.css', 'plantilla-asientos.css', 'usuario-bus.css']) {
        assert.equal(existsSync(join(css, viejo)), false, viejo);
    }
    for (const pagina of paginasHtml()) {
        const html = readFileSync(pagina, 'utf8');
        if (/ejemplo-guarda|sin-acceso/.test(pagina)) continue;
        assert.match(html, /css\/movipass\.css/, pagina);
        assert.doesNotMatch(html, /css\/(styles|boleto|plantilla-asientos|usuario-bus)\.css/, pagina);
    }
});

test('movipass.css: variables, modo claro, impresión del boleto y app del usuario bus', () => {
    const css = readFileSync(join(__dirname, '../frontend/css/movipass.css'), 'utf8');
    assert.match(css, /--mp-marca:/);
    assert.match(css, /color-scheme: light/);
    // El boleto se imprime igual, pero solo en las páginas que tienen zona de impresión.
    assert.match(css, /@media print[\s\S]*body:has\(\.zona-impresion\) \*[\s\S]*visibility: hidden/);
    assert.match(css, /\.boleto-qr__codigo/);
    // Los estilos de la app del usuario bus no cambian las otras pantallas.
    assert.match(css, /\.app-bus \.asiento \{/);
    assert.doesNotMatch(css, /^\.asiento \{/m);
    assert.match(css, /\.editor-celda\[data-tipo="normal"\]/);
});
