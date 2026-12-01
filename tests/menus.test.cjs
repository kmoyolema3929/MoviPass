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
            // Cambio 12: un enlace puede llevar a una pestaña (#usuarios); se revisa la página.
            for (const ruta of [item.ruta, ...(item.tambien ?? [])]) {
                assert.ok(existsSync(join(PAGINAS, ruta.split('#')[0])), `${rol}: ${ruta}`);
            }
        }
    }
    const codigos = ['perfil_incompleto', 'contrasena_temporal', 'compra_sin_comprobante',
        'comprobantes_por_aprobar', 'destacadas_por_vencer', 'destacadas_vencidas', 'cuenta_pago_faltante'];
    for (const rol of ROLES) {
        for (const codigo of codigos) {
            // Un aviso puede llevar a una sección de la página (#formCuenta): se revisa la página.
            const ruta = enlaceAviso(codigo, rol).split(/[?#]/)[0];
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

test('menú del superadministrador (cambio 12): inicio, publicidad y usuarios', async () => {
    const { menuDe, itemActivo, itemsInferiores } = await cargar();
    const menu = menuDe('administrador');
    assert.deepEqual(menu.map(i => [i.grupo ?? '', i.texto]), [
        ['', 'Inicio'],
        ['Portada', 'Publicidad'],
        ['Cuentas', 'Usuarios'],
        ['Cuenta', 'Mi perfil']
    ]);
    // Sin «Cooperativas» (es la pestaña de «Inicio»), «Gerentes» ni «Vista general».
    assert.equal(menu.find(i => i.id === 'cooperativas'), undefined);
    for (const item of menu) assert.doesNotMatch(item.ruta, /gestor-gerentes|vista-general|#cooperativas|cooperativas\.html/);
    // «Usuarios» es la otra pestaña del panel.
    assert.equal(menu.find(i => i.id === 'usuarios').ruta, 'administrador/index.html#usuarios');
    assert.equal(itemActivo(menu, '/pages/administrador/index.html').id, 'inicio');
    // Teléfono: Inicio, Publicidad y Usuarios (más el botón «Menú» que dibuja diseno.js).
    assert.deepEqual(itemsInferiores(menu).map(i => i.id), ['inicio', 'publicidad', 'usuarios']);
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
    // Las cuentas de trabajo no tienen «Comprar boletos» ni «Mis compras».
    for (const rol of ['administrador', 'cooperativa', 'oficinista', 'bus']) {
        assert.equal(itemActivo(menuDe(rol), '/pages/compra/pago.html'), null, rol);
        assert.equal(itemActivo(menuDe(rol), '/pages/cliente/buscar.html'), null, rol);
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
    // Solo al cliente se le menciona la compra de boletos.
    assert.match(textoFranjaPerfil(['cedula'], nombres, 'cliente'), /comprar boletos/);
    for (const rol of ['administrador', 'cooperativa', 'oficinista', 'bus']) {
        const texto = textoFranjaPerfil(['cedula'], nombres, rol);
        assert.doesNotMatch(texto, /comprar/);
        assert.match(texto, /primer paso/);
    }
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
        if (/sin-acceso/.test(pagina)) continue;
        assert.match(html, /css\/movipass\.css/, pagina);
        assert.doesNotMatch(html, /css\/(styles|boleto|plantilla-asientos|usuario-bus)\.css/, pagina);
    }
});

test('movipass.css: variables, modo claro, impresión del boleto y app del usuario bus', () => {
    const css = readFileSync(join(__dirname, '../frontend/css/movipass.css'), 'utf8');
    assert.match(css, /--mp-marca:/);
    assert.match(css, /color-scheme: light/);
    // El boleto se imprime igual, pero solo en las páginas que tienen zona de impresión
    // visible (cambio 12: lo demás se quita con display: none; ver notificacionesYVentas.test.cjs).
    assert.match(css, /@media print[\s\S]*body:has\(\.zona-impresion:not\(\.d-none\)\) \*:not\([\s\S]*?display: none !important/);
    assert.match(css, /\.boleto-qr__codigo/);
    // Los estilos de la app del usuario bus no cambian las otras pantallas.
    assert.match(css, /\.app-bus \.asiento \{/);
    assert.doesNotMatch(css, /^\.asiento \{/m);
    assert.match(css, /\.editor-celda\[data-tipo="normal"\]/);
});

test('solo el cliente compra: las cuentas de trabajo no tienen páginas de compra', async () => {
    const { ROLES_COMPRADORES, PAGINAS_COMPRA, esPaginaDeCompra, menuDe } = await cargar();
    assert.deepEqual(ROLES_COMPRADORES, ['cliente']);
    assert.equal(esPaginaDeCompra('/MoviPass/frontend/pages/seleccion-asientos.html'), true);
    assert.equal(esPaginaDeCompra('/pages/compra/pago.html'), true);
    assert.equal(esPaginaDeCompra('/pages/oficinista/vender.html'), false);
    assert.equal(esPaginaDeCompra('/index.html'), false);
    for (const rol of ['administrador', 'cooperativa', 'oficinista', 'bus']) {
        for (const item of menuDe(rol)) assert.ok(!PAGINAS_COMPRA.includes(item.ruta), `${rol}: ${item.ruta}`);
    }
    const sql = readFileSync(join(__dirname, '../supabase/migrations/20261202090000_solo_cliente_compra.sql'), 'utf8');
    assert.match(sql, /public\.rol_actual\(\) = 'cliente'/);
});

test('la portada no tiene las secciones informativas', () => {
    const html = readFileSync(join(__dirname, '../frontend/index.html'), 'utf8');
    assert.doesNotMatch(html, /como-funciona/);
    assert.doesNotMatch(html, /Una plataforma para cada rol/);
    assert.match(html, /id="form-busqueda"/);
});

test('las páginas protegidas se ocultan antes de dibujarse y la sesión no queda guardada', () => {
    const js = join(__dirname, '../frontend/js');
    const conGuarda = (html, dir) => /exigirRoles/.test(html)
        || [...html.matchAll(/<script[^>]+src="([^"]+\.js)"/g)]
            .map(m => join(dir, m[1]))
            .some(f => !/^https?:/.test(f) && existsSync(f) && /exigirRoles/.test(readFileSync(f, 'utf8')));
    const revisar = dir => {
        for (const nombre of readdirSync(dir)) {
            const ruta = join(dir, nombre);
            if (statSync(ruta).isDirectory()) { revisar(ruta); continue; }
            if (!nombre.endsWith('.html')) continue;
            const html = readFileSync(ruta, 'utf8');
            if (!conGuarda(html, dir)) continue;
            const cabeza = html.slice(0, html.indexOf('</head>'));
            assert.match(cabeza, /<script src="[^"]*js\/ocultarPagina\.js"><\/script>/, ruta);
        }
    };
    revisar(PAGINAS);
    assert.match(readFileSync(join(js, 'ocultarPagina.js'), 'utf8'), /visibility = 'hidden'/);
    assert.match(readFileSync(join(js, 'supabaseClient.js'), 'utf8'), /storage: window\.sessionStorage/);
});

test('portada (cambio 12): filtros a la izquierda y «Viajes disponibles» a la derecha', () => {
    const html = readFileSync(join(__dirname, '../frontend/index.html'), 'utf8');
    // Sin el enlace «Buscar viajes» en la barra (llevaba a la misma página).
    assert.doesNotMatch(html, /class="nav-link"[^>]*>Buscar viajes</);
    // Filtros: panel lateral en el teléfono, con Buscar y Limpiar.
    assert.match(html, /id="panelFiltros" class="offcanvas-lg/);
    assert.match(html, /id="limpiar-busqueda"/);
    // Cambio 12 (filtro simple): sin campos obligatorios.
    assert.doesNotMatch(html, /\* Campo obligatorio/);
    // Cuándo, Tipo de viaje y Cooperativa quedan dentro del panel de filtros.
    const filtros = html.slice(html.indexOf('id="panelFiltros"'), html.indexOf('id="proximos-viajes"'));
    for (const id of ['form-busqueda', 'filtros-cuando', 'tipo-viaje', 'filtro-cooperativa', 'buscar-viajes']) {
        assert.match(filtros, new RegExp(`id="${id}"`), id);
    }
    // Contadores. Cambio 12: sin la sección aparte de destacados (salen dentro de la lista).
    assert.match(html, /id="contador-proximos"/);
    assert.match(html, /id="contador-resultados"/);
    assert.doesNotMatch(html, /seccionDestacadas|tarjetasDestacadas|mp-carril|js\/portada\.js/);
});
