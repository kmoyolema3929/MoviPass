// Ejecutar: node --test tests/retorno.test.cjs
// Vuelta al viaje después del login o del registro (cambio 1).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const cargar = () => import('../frontend/js/retorno.js');
const BASE = 'https://movipass.ec/pages/login.html?redirect=x';
const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');

test('rutaDeRetorno acepta solo rutas del mismo sitio dentro de /pages/', async () => {
    const { rutaDeRetorno } = await cargar();
    assert.equal(rutaDeRetorno('/pages/seleccion-asientos.html?viaje_id=v1', BASE),
        'https://movipass.ec/pages/seleccion-asientos.html?viaje_id=v1');
    assert.equal(rutaDeRetorno('https://otro.com/pages/x.html', BASE), null);
    assert.equal(rutaDeRetorno('//otro.com/pages/x.html', BASE), null);
    assert.equal(rutaDeRetorno('/index.html', BASE), null);
    assert.equal(rutaDeRetorno('javascript:alert(1)//pages/', BASE), null);
    assert.equal(rutaDeRetorno('', BASE), null);
    assert.equal(rutaDeRetorno(null, BASE), null);
});

test('conRetorno pasa la vuelta al registro y a la verificación del correo', async () => {
    const { conRetorno, rutaDeRetorno } = await cargar();
    const vuelta = rutaDeRetorno('/pages/seleccion-asientos.html?viaje_id=v1', BASE);
    assert.equal(conRetorno('registro.html', vuelta),
        'registro.html?redirect=%2Fpages%2Fseleccion-asientos.html%3Fviaje_id%3Dv1');
    assert.equal(conRetorno('verificar-correo.html?correo=a%40b.com&nuevo=1', vuelta),
        'verificar-correo.html?correo=a%40b.com&nuevo=1&redirect=%2Fpages%2Fseleccion-asientos.html%3Fviaje_id%3Dv1');
    assert.equal(conRetorno('registro.html', null), 'registro.html');
});

test('destinoFinal: con contraseña temporal primero se cambia; si no, vuelve al viaje', async () => {
    const { destinoFinal } = await cargar();
    assert.equal(destinoFinal({ destino: 'panel', debeCambiarContrasena: false, retorno: 'viaje' }), 'viaje');
    assert.equal(destinoFinal({ destino: 'panel', debeCambiarContrasena: false, retorno: null }), 'panel');
    assert.equal(destinoFinal({ destino: 'cambiar', debeCambiarContrasena: true, retorno: 'viaje' }), 'cambiar');
});

test('login, registro y verificación usan la misma vuelta', () => {
    for (const archivo of ['frontend/js/login.js', 'frontend/js/registro.js', 'frontend/js/verificarCorreo.js']) {
        const codigo = leer(archivo);
        assert.match(codigo, /from '\.\/retorno\.js'/, archivo);
        assert.match(codigo, /rutaDeRetorno\(/, archivo);
    }
    assert.match(leer('frontend/js/registro.js'), /conRetorno\(`verificar-correo\.html/);
    assert.match(leer('frontend/js/verificarCorreo.js'), /destinoFinal\(/);
});
