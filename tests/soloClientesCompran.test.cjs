// Ejecutar: node --test tests/soloClientesCompran.test.cjs
// Cambio 12: solo las cuentas de CLIENTE compran boletos. El gerente, el
// oficinista, el usuario bus y el superadministrador no compran.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');
const menus = () => import('../frontend/js/menus.js');
const MIGRACION = 'supabase/migrations/20261208100000_solo_clientes_compran.sql';
const TRABAJO = ['administrador', 'cooperativa', 'oficinista', 'bus'];

/* ---------- Frontend ---------- */

test('solo el cliente entra al flujo de compra: cada página exige ROLES_COMPRADORES = [cliente]', async () => {
    const { ROLES_COMPRADORES, PAGINAS_COMPRA } = await menus();
    assert.deepEqual(ROLES_COMPRADORES, ['cliente']);

    // Las 6 páginas de compra y el archivo que las protege.
    const guardas = {
        'cliente/buscar.html': 'frontend/pages/cliente/buscar.html',
        'seleccion-asientos.html': 'frontend/js/seleccionAsientos.js',
        'compra/resumen-compra.html': 'frontend/js/resumen-compra.js',
        'compra/pago.html': 'frontend/js/pago.js',
        'compra/historial.html': 'frontend/js/historial.js',
        'compra/boleto.html': 'frontend/js/boleto.js'
    };
    assert.deepEqual([...PAGINAS_COMPRA].sort(), Object.keys(guardas).sort());
    for (const [pagina, archivo] of Object.entries(guardas)) {
        const codigo = leer(archivo);
        assert.match(codigo, /exigirRoles\(ROLES_COMPRADORES\)/, pagina);
        assert.doesNotMatch(codigo, /exigirRoles\(\[[^\]]*'(cooperativa|oficinista|bus|administrador)'/, pagina);
    }
});

test('las cuentas de trabajo no tienen «Comprar boletos» ni «Mis compras» en menús ni paneles', async () => {
    const { menuDe, PAGINAS_COMPRA } = await menus();
    for (const rol of TRABAJO) {
        for (const item of menuDe(rol)) {
            for (const ruta of [item.ruta, ...(item.tambien ?? [])]) {
                assert.ok(!PAGINAS_COMPRA.includes(ruta.split('#')[0]), `${rol}: ${ruta}`);
            }
            assert.doesNotMatch(item.texto, /Comprar|Mis compras|Buscar viajes/, `${rol}: ${item.texto}`);
        }
    }
    // El cliente sí los tiene.
    const cliente = menuDe('cliente').map(i => i.ruta);
    assert.ok(cliente.includes('cliente/buscar.html'));
    assert.ok(cliente.includes('compra/historial.html'));

    for (const panel of ['frontend/pages/cooperativa/index.html', 'frontend/pages/oficinista/index.html',
        'frontend/pages/usuario-bus/index.html', 'frontend/pages/administrador/index.html']) {
        const html = leer(panel);
        assert.doesNotMatch(html, /Comprar boletos|Mis compras/, panel);
        assert.doesNotMatch(html, /cliente\/buscar\.html|compra\/(historial|pago|boleto|resumen-compra)\.html/, panel);
    }
});

test('enlace directo a una compra con cuenta de trabajo: el aviso y «Volver a mi panel»', async () => {
    const guardas = leer('frontend/js/guardas.js');
    assert.match(guardas, /rol && esPaginaDeCompra\(window\.location\.pathname\)\s+\? rutaSinAccesoCompra\(rutaSinAcceso, rol\)/);
    assert.match(guardas, /url\.searchParams\.set\('rol', rol\)/);

    const html = leer('frontend/pages/sin-acceso.html');
    assert.match(html, /Esta es una cuenta de trabajo y no puede comprar boletos\./);
    assert.match(html, /id="btnMiPanel"[^>]*hidden>[\s\S]*?Volver a mi panel/);
    assert.match(html, /import \{ panelDe \} from '\.\.\/js\/menus\.js'/);
    assert.match(html, /const panel = panelDe\(parametros\.get\('rol'\)\);/);

    // panelDe() solo conoce los roles de MoviPass: un rol inventado no lleva a otro sitio.
    const { panelDe } = await menus();
    assert.equal(panelDe('cooperativa'), 'cooperativa/index.html');
    assert.equal(panelDe('oficinista'), 'oficinista/index.html');
    for (const malo of ['https://otro.sitio', '__proto__', 'constructor', '', null]) {
        assert.equal(panelDe(malo), null, String(malo));
    }
});

test('login: una cuenta de trabajo no vuelve a una página de compra después de entrar', () => {
    const login = leer('frontend/js/login.js');
    assert.match(login, /!ROLES_COMPRADORES\.includes\(perfil\.rol\) && esPaginaDeCompra\(new URL\(retorno\)\.pathname\)/);
});

/* ---------- Base de datos ---------- */

test('migración: puede_comprar_en_app() solo acepta el rol cliente', () => {
    const sql = leer(MIGRACION);
    assert.match(sql, /^begin;/m);
    assert.match(sql, /^commit;/m);
    assert.match(sql, /notify pgrst, 'reload schema';/);

    const funcion = sql.slice(sql.indexOf('create or replace function public.puede_comprar_en_app()'), sql.indexOf('$$;', sql.indexOf('as $$')) + 3);
    assert.match(funcion, /security definer/);
    assert.match(funcion, /select auth\.uid\(\) is not null\s+and public\.rol_actual\(\) = 'cliente';/);
    // Ningún otro rol.
    assert.doesNotMatch(funcion, /'(cooperativa|oficinista|bus|administrador)'/);
    assert.doesNotMatch(funcion, /\bin \(/);

    // Mismos permisos; no se borran mis_compras() ni el trigger.
    assert.match(sql, /revoke all on function public\.puede_comprar_en_app\(\) from public, anon, authenticated;/);
    assert.match(sql, /grant execute on function public\.puede_comprar_en_app\(\) to authenticated;/);
    const sinComentarios = sql.replace(/^\s*--.*$/gm, '');
    assert.doesNotMatch(sinComentarios, /drop (function|trigger)/i);
});

test('la compra en la app y el autocompletado de pasajeros usan puede_comprar_en_app()', () => {
    // crear_compra_cliente (versión más reciente) y pasajero_de_mis_compras la exigen.
    assert.match(leer('supabase/migrations/20261206090000_gerente_datos_minimos.sql'),
        /function public\.crear_compra_cliente[\s\S]*?if v_usuario is null or not public\.puede_comprar_en_app\(\) then/);
    assert.match(leer('supabase/migrations/20261130090200_personal_que_compra.sql'),
        /function public\.pasajero_de_mis_compras[\s\S]*?if not public\.puede_comprar_en_app\(\) then/);
});

/* ---------- Documentación ---------- */

test('la documentación ya no dice que el personal compra para sí mismo', () => {
    const modelo = leer('docs/MODELO_DATOS.md');
    assert.doesNotMatch(modelo, /el usuario bus y el gerente compran \*\*para sí mismos\*\*/);
    assert.match(modelo, /\*\*Solo las cuentas de cliente compran\*\*/);
    const manual = leer('docs/MANUAL_USUARIO.md');
    assert.match(manual, /\*\*Solo las cuentas de cliente compran boletos\.\*\*/);
});
