// Ejecutar: node --test tests/ayudasCuenta.test.cjs
// Creación de cuenta (cambio 12): fuerza y requisitos de la contraseña,
// código por casillas y error de código vencido. El registro es mínimo:
// sin «Confirmar contraseña».
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const cargar = () => import('../frontend/js/ayudasCuenta.js');
const leer = archivo => readFileSync(join(__dirname, '..', archivo), 'utf8');

test('requisitos de la contraseña: los de la regla, en orden, y cuáles se cumplen', async () => {
    const { requisitosPassword } = await cargar();
    assert.deepEqual(requisitosPassword('').map(r => r.clave), ['largo', 'mayuscula', 'minuscula', 'numero', 'simbolo']);
    assert.ok(requisitosPassword('').every(r => !r.cumple));
    const cumple = Object.fromEntries(requisitosPassword('abcDEF12').map(r => [r.clave, r.cumple]));
    assert.deepEqual(cumple, { largo: true, mayuscula: true, minuscula: true, numero: true, simbolo: false });
    assert.ok(requisitosPassword('Clave#2026').every(r => r.cumple));
    // Las letras se cuentan como Supabase: «Ñ» no es mayúscula.
    assert.equal(requisitosPassword('ñandúÑ').find(r => r.clave === 'mayuscula').cumple, false);
});

test('los requisitos coinciden con faltantesPassword() de reglasCuenta.js', async () => {
    const { requisitosPassword } = await cargar();
    const { faltantesPassword } = await import('../frontend/js/reglasCuenta.js');
    for (const pw of ['', 'abc', 'abcdefgh', 'ABCdef12', 'Abc!', 'Clave#2026', 'ÁÉÍ1234!']) {
        const pendientes = requisitosPassword(pw).filter(r => !r.cumple).length;
        assert.equal(pendientes, faltantesPassword(pw).length, pw);
    }
});

test('fuerza de la contraseña: de Muy débil a Muy fuerte', async () => {
    const { fuerzaPassword } = await cargar();
    assert.deepEqual(fuerzaPassword(''), { nivel: -1, texto: '' });
    assert.deepEqual(fuerzaPassword('abc'), { nivel: 0, texto: 'Muy débil' });          // 1 requisito
    assert.deepEqual(fuerzaPassword('abcdefgh'), { nivel: 0, texto: 'Muy débil' });     // 2
    assert.deepEqual(fuerzaPassword('abcdefg1'), { nivel: 1, texto: 'Débil' });         // 3
    assert.deepEqual(fuerzaPassword('Abcdefg1'), { nivel: 2, texto: 'Aceptable' });     // 4
    assert.deepEqual(fuerzaPassword('Abcdef1!'), { nivel: 3, texto: 'Fuerte' });        // 5, 8 caracteres
    assert.deepEqual(fuerzaPassword('Abcdefgh123!'), { nivel: 4, texto: 'Muy fuerte' }); // 5, 12 caracteres
});

test('código: largo de config.toml, armar desde las casillas y saber si está completo', async () => {
    const { LARGO_CODIGO, VIGENCIA_CODIGO_SEGUNDOS, codigoDesdeCasillas, codigoCompleto } = await cargar();
    const config = leer('supabase/config.toml');
    assert.match(config, new RegExp(`otp_length = ${LARGO_CODIGO}`));
    assert.match(config, new RegExp(`otp_expiry = ${VIGENCIA_CODIGO_SEGUNDOS}`));
    assert.equal(LARGO_CODIGO, 6);

    assert.equal(codigoDesdeCasillas(['1', '2', '3', '4', '5', '6']), '123456');
    assert.equal(codigoDesdeCasillas(['1', '', '3', 'x', '5', '6']), '1356');
    assert.equal(codigoDesdeCasillas(null), '');
    assert.equal(codigoCompleto('123456'), true);
    assert.equal(codigoCompleto('12345'), false);
    assert.equal(codigoCompleto('12345a'), false);
});

test('repartir lo escrito o pegado en las casillas', async () => {
    const { repartirCodigo } = await cargar();
    const vacias = ['', '', '', '', '', ''];
    // Un dígito: queda en su casilla y el foco pasa a la siguiente.
    assert.deepEqual(repartirCodigo(vacias, '7', 0), { valores: ['7', '', '', '', '', ''], siguiente: 1 });
    // Pegar el código completo (con espacios o guiones) desde cualquier casilla: llena todo.
    assert.deepEqual(repartirCodigo(vacias, '123 456', 3), { valores: ['1', '2', '3', '4', '5', '6'], siguiente: 5 });
    assert.deepEqual(repartirCodigo(vacias, '12-34-56-78', 0).valores, ['1', '2', '3', '4', '5', '6']);
    // Pegar una parte: desde la casilla actual, sin pasarse del final.
    assert.deepEqual(repartirCodigo(['1', '2', '', '', '', ''], '345', 2), { valores: ['1', '2', '3', '4', '5', ''], siguiente: 5 });
    assert.deepEqual(repartirCodigo(vacias, '99', 5), { valores: ['', '', '', '', '', '9'], siguiente: 5 });
    // Sin dígitos: no cambia nada.
    assert.deepEqual(repartirCodigo(['1', '', '', '', '', ''], 'abc', 1), { valores: ['1', '', '', '', '', ''], siguiente: 1 });
});

test('código rechazado: incorrecto, vencido, dudoso u otro error', async () => {
    const { tipoErrorCodigo, MENSAJES_CODIGO } = await cargar();
    const rechazo = { code: 'otp_expired', message: 'Token has expired or is invalid' };
    const ahora = Date.UTC(2026, 10, 28, 12);
    const hace = minutos => ahora - minutos * 60 * 1000;
    assert.equal(tipoErrorCodigo(rechazo, { enviadoEn: hace(5), ahora }), 'incorrecto');
    assert.equal(tipoErrorCodigo(rechazo, { enviadoEn: hace(61), ahora }), 'vencido');
    assert.equal(tipoErrorCodigo(rechazo, { enviadoEn: null, ahora }), 'dudoso');
    assert.equal(tipoErrorCodigo({ message: 'Failed to fetch' }, { enviadoEn: hace(5), ahora }), 'otro');
    assert.equal(tipoErrorCodigo({ code: 'over_email_send_rate_limit' }, { enviadoEn: hace(5), ahora }), 'otro');
    assert.equal(MENSAJES_CODIGO.vencido, 'El código venció. Pide uno nuevo.');
});

test('pantallas: pasos, ojo, fuerza, casillas y accesibilidad', () => {
    const registro = leer('frontend/pages/registro.html');
    const verificar = leer('frontend/pages/verificar-correo.html');
    const pasos = html => [...html.matchAll(/class="mp-pasos-cuenta__texto">([^<]+)</g)].map(m => m[1]);
    // El mismo indicador de 3 pasos en las dos páginas.
    assert.deepEqual(pasos(registro), ['Tus datos', 'Verificar correo', 'Listo']);
    assert.deepEqual(pasos(verificar), ['Tus datos', 'Verificar correo', 'Listo']);
    assert.match(registro, /is-actual" aria-current="step">\s*<span class="mp-pasos-cuenta__numero" aria-hidden="true">1</);
    assert.match(verificar, /is-actual" aria-current="step">\s*<span class="mp-pasos-cuenta__numero" aria-hidden="true">2</);

    assert.match(registro, />Crear cuenta</);
    assert.match(registro, /id="verPassword"/);
    assert.match(registro, /id="fuerzaPassword"/);
    assert.match(registro, /id="requisitosPassword"/);
    // Registro mínimo: sin confirmar contraseña.
    assert.doesNotMatch(registro, /id="passConfirmacion"|id="verConfirmacion"|id="estadoConfirmacion"/);
    assert.match(registro, /Crear cuenta y verificar correo/);
    assert.match(registro, /¿Ya tienes cuenta\? <a href="login\.html">Iniciar sesión<\/a>/);

    assert.match(verificar, />Verifica tu correo</);
    assert.match(verificar, /bi-shield-check/);
    assert.match(verificar, /id="casillasCodigo"/);
    assert.match(verificar, /¿No llegó el correo\? Revisa tu carpeta de spam o correo no deseado\./);
    assert.match(verificar, /¡Tu cuenta está lista!/);

    const js = leer('frontend/js/verificarCorreo.js');
    assert.match(js, /`Dígito \$\{i \+ 1\} de \$\{LARGO_CODIGO\}`/);
    assert.match(js, /'Verificando…'/);
    assert.match(leer('frontend/js/registro.js'), /'Creando cuenta…'/);
    assert.match(leer('frontend/js/vistaCuenta.js'), /'Ocultar contraseña' : 'Mostrar contraseña'/);
    assert.match(leer('frontend/css/movipass.css'), /@media \(prefers-reduced-motion: reduce\) \{\s*\.mp-codigo\.is-error \{ animation: none; \}/);
});

test('login, recuperar y nueva contraseña: la misma tarjeta de la cuenta (cambio 12)', () => {
    const login = leer('frontend/pages/login.html');
    const recuperar = leer('frontend/pages/recuperar-contrasena.html');
    const nueva = leer('frontend/pages/nueva-contrasena.html');
    for (const [nombre, html] of [['login', login], ['recuperar', recuperar], ['nueva', nueva]]) {
        assert.match(html, /class="mp-publica mp-cuenta-fondo/, nombre);
        assert.match(html, /class="card mp-cuenta mp-cuenta--compacta"/, nombre);
        assert.match(html, /class="mp-cuenta__encabezado"/, nombre);
        assert.match(html, /id="alertContainer"[^>]*aria-live="polite"/, nombre);
    }

    assert.match(login, />Bienvenido de nuevo</);
    assert.match(login, /Inicia sesión para comprar y ver tus boletos\./);
    assert.match(login, /id="avisoCompra" hidden/);
    assert.match(login, /Inicia sesión para continuar con tu compra\./);
    assert.match(login, /autocomplete="email"/);
    assert.match(login, /autocomplete="current-password"/);
    assert.match(login, /<form id="formLogin"/);
    assert.match(login, /¿No tienes cuenta\? <a href="registro\.html">Crear cuenta<\/a>/);
    assert.match(login, /href="\.\.\/index\.html"><i class="bi bi-arrow-left" aria-hidden="true"><\/i> Volver a buscar viajes/);
    assert.doesNotMatch(login, /alert\(|localStorage/);

    const js = leer('frontend/js/login.js');
    assert.match(js, /conBotonCargando\(btnLogin, 'Ingresando…'/);
    assert.match(js, /conectarOjo\(document\.getElementById\('btnTogglePass'\), campoPassword\)/);
    assert.match(js, /conRetorno\('recuperar-contrasena\.html', obtenerRetorno\(\)\)/);
    assert.doesNotMatch(js, /localStorage|alert\(/);
    // La lógica de siempre: verificar correo, contraseña temporal, suspendida y vuelta.
    assert.match(js, /verificar-correo\.html\?correo=/);
    assert.match(js, /destinoDelPerfil\(perfil\)/);
    assert.match(js, /MENSAJES_ACCESO\[problema\]/);

    // Nueva contraseña: barra de fuerza y requisitos del registro.
    assert.match(nueva, /id="fuerzaPassword"/);
    assert.match(nueva, /id="requisitosPassword"/);
    assert.match(leer('frontend/js/nuevaContrasena.js'), /conectarFuerza\(campoPassword/);
    assert.match(leer('frontend/js/recuperarContrasena.js'), /conRetorno\('login\.html', retorno\)/);
});
