// Ejecutar: node --test tests/aceptarTerminos.test.cjs
// Cambio 12: toda cuenta sin los Términos de uso aceptados los acepta en su
// primer ingreso (personal o gerente creado por otro, o cualquier cuenta que
// se los haya saltado). Las que ya los aceptaron no ven nada nuevo.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const cuenta = () => import('../frontend/js/reglasCuenta.js');
const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');

const CEDULA = '1710034065';
const ACEPTO = '2026-11-20T10:00:00Z';
const completo = { rol: 'cliente', cedula: CEDULA, fecha_nacimiento: '1990-05-01', debe_cambiar_contrasena: false, terminos_aceptados_en: ACEPTO };

/* ---------- Reglas ---------- */

test('faltaAceptarTerminos: solo si la columna está y viene vacía', async () => {
    const { faltaAceptarTerminos } = await cuenta();
    assert.equal(faltaAceptarTerminos({ ...completo, terminos_aceptados_en: null }), true);
    assert.equal(faltaAceptarTerminos(completo), false);
    // Base sin la columna (migración sin aplicar): no se exige.
    const { terminos_aceptados_en, ...sinColumna } = completo;
    assert.equal(faltaAceptarTerminos(sinColumna), false);
    assert.equal(faltaAceptarTerminos(null), false);
});

test('pasoPrimerIngreso: contraseña → datos del gerente → términos', async () => {
    const { pasoPrimerIngreso } = await cuenta();
    // Las cuentas que ya aceptaron y están completas: nada nuevo.
    for (const rol of ['cliente', 'cooperativa', 'oficinista', 'bus', 'administrador']) {
        assert.equal(pasoPrimerIngreso({ ...completo, rol }), null, rol);
    }

    const gerenteNuevo = { rol: 'cooperativa', cedula: null, fecha_nacimiento: null, debe_cambiar_contrasena: true, terminos_aceptados_en: null };
    assert.equal(pasoPrimerIngreso(gerenteNuevo), 'contrasena');
    assert.equal(pasoPrimerIngreso({ ...gerenteNuevo, debe_cambiar_contrasena: false }), 'datos');
    // Gerente con sus datos pero sin aceptar (por ejemplo, creado antes): solo la casilla.
    assert.equal(pasoPrimerIngreso({ ...completo, rol: 'cooperativa', terminos_aceptados_en: null }), 'terminos');

    // Oficinista o usuario bus creado por el gerente: después de la contraseña, la casilla.
    const oficinista = { ...completo, rol: 'oficinista', debe_cambiar_contrasena: true, terminos_aceptados_en: null };
    assert.equal(pasoPrimerIngreso(oficinista), 'contrasena');
    assert.equal(pasoPrimerIngreso({ ...oficinista, debe_cambiar_contrasena: false }), 'terminos');

    // Cliente que se saltó la aceptación: la casilla antes de cualquier página.
    assert.equal(pasoPrimerIngreso({ ...completo, terminos_aceptados_en: null }), 'terminos');
    // El cliente sin cédula ni fecha no se detiene: las da al comprar.
    assert.equal(pasoPrimerIngreso({ ...completo, cedula: null, fecha_nacimiento: null }), null);
    assert.equal(pasoPrimerIngreso(null), null);
});

test('revisarAceptacion: la casilla es obligatoria', async () => {
    const { revisarAceptacion, MENSAJE_TERMINOS } = await cuenta();
    assert.equal(revisarAceptacion(true), '');
    assert.equal(revisarAceptacion(false), MENSAJE_TERMINOS);
    assert.match(MENSAJE_TERMINOS, /Términos de uso y la Política de privacidad/);
});

/* ---------- Pantallas ---------- */

test('guardas: lleva a aceptar los términos (con vuelta a la página pedida)', () => {
    const js = leer('frontend/js/guardas.js');
    const datos = js.indexOf("paso === 'datos'");
    const terminos = js.indexOf("paso === 'terminos'");
    assert.ok(datos > 0 && terminos > datos, 'el orden: datos → términos');
    assert.match(js, /paso === 'terminos' && !esPaginaAceptarTerminos\(\)/);
    assert.match(js, /rutaLoginConRetorno\(RUTA_ACEPTAR_TERMINOS\)/);
    assert.match(js, /pages\/aceptar-terminos\.html/);
    // El perfil trae la fecha de aceptación.
    assert.match(leer('frontend/js/auth.js'), /COLUMNAS_PERFIL = '[^']*terminos_aceptados_en'/);
});

test('pantalla corta «Antes de continuar»: solo la casilla, para todos los roles', () => {
    const html = leer('frontend/pages/aceptar-terminos.html');
    assert.match(html, /type="checkbox" id="terminosInput"[^>]*required/);
    assert.match(html, /Acepto los <a href="terminos\.html" target="_blank" rel="noopener">Términos de uso<\/a>/);
    assert.match(html, /la <a href="privacidad\.html" target="_blank" rel="noopener">Política de privacidad<\/a> \*/);
    assert.match(html, /ocultarPagina\.js/);
    assert.doesNotMatch(html, /id="cedula"|id="fecha_nacimiento"/);

    const js = leer('frontend/js/aceptarTerminos.js');
    assert.match(js, /exigirRoles\(\['administrador', 'cooperativa', 'oficinista', 'bus', 'cliente'\]\)/);
    assert.match(js, /rpc\('aceptar_terminos'\)/);
    assert.match(js, /revisarAceptacion\(casilla\.checked\)/);
    // Vuelve solo a una ruta segura (retorno.js).
    assert.match(js, /rutaDeRetorno\(/);
});

test('«Completa tus datos» del gerente trae la casilla si le falta', () => {
    const html = leer('frontend/pages/cooperativa/completar-datos.html');
    assert.match(html, /data-grupo="terminos" hidden/);
    assert.match(html, /id="terminosInput"/);
    assert.match(html, /href="\.\.\/terminos\.html"/);
    assert.match(html, /href="\.\.\/privacidad\.html"/);

    const js = leer('frontend/js/completarDatos.js');
    assert.match(js, /pideTerminos = faltaAceptarTerminos\(perfil\)/);
    assert.match(js, /revisarAceptacion\(casillaTerminos\.checked\)/);
    assert.match(js, /if \(pideTerminos\) \{\s*const \{ error: errorTerminos \} = await supabase\.rpc\('aceptar_terminos'\)/);
});

/* ---------- Base de datos ---------- */

test('migración: aceptar_terminos solo el perfil propio y conserva la fecha', () => {
    const sql = leer('supabase/migrations/20261206090000_gerente_datos_minimos.sql');
    const f = sql.slice(sql.indexOf('function public.aceptar_terminos()'), sql.indexOf('function public.crear_compra_cliente'));
    assert.match(f, /security definer/);
    assert.match(f, /where id = auth\.uid\(\)/);
    assert.match(f, /terminos_aceptados_en = coalesce\(terminos_aceptados_en, now\(\)\)/);
    assert.match(f, /Tu cuenta está suspendida/);
    assert.doesNotMatch(f, /p_usuario_id|p_perfil_id/, 'sin parámetros: solo el propio');
    assert.match(sql, /grant execute on function public\.aceptar_terminos\(\) to authenticated/);
});

test('migración: crear_compra_cliente rechaza sin términos (versión de registro_minimo + la revisión)', () => {
    const sql = leer('supabase/migrations/20261206090000_gerente_datos_minimos.sql');
    const nueva = sql.slice(sql.indexOf('create or replace function public.crear_compra_cliente'));
    const nuevaCuerpo = nueva.slice(0, nueva.indexOf('$$;') + 3);
    assert.match(nuevaCuerpo, /p\.terminos_aceptados_en is null/);
    assert.match(nuevaCuerpo, /Acepta los Términos de uso y la Política de privacidad para comprar\./);

    // Lo demás es idéntico a la versión de 20261204090000_registro_minimo.sql.
    const base = leer('supabase/migrations/20261204090000_registro_minimo.sql');
    const anterior = base.slice(base.indexOf('create or replace function public.crear_compra_cliente'));
    const anteriorCuerpo = anterior.slice(0, anterior.indexOf('$$;') + 3);
    const sinRevision = nuevaCuerpo.replace(/\n  -- Cambio 12: el comprador debe haber aceptado[\s\S]*?para comprar\.'\n      using errcode = '22023';\n  end if;\n/, '');
    assert.equal(sinRevision, anteriorCuerpo);
});
