// Ejecutar: node --test tests/contrasenaTemporal.test.cjs
// Contraseña temporal del personal (cambio 1, parte F).
const { test } = require('node:test');
const assert = require('node:assert/strict');

const cargar = () => import('../frontend/js/contrasenaTemporal.js');

test('genera 12 caracteres con mayúscula, minúscula, número y símbolo', async () => {
    const { generarContrasenaTemporal, esContrasenaTemporalValida, GRUPOS } = await cargar();
    for (let i = 0; i < 500; i++) {
        const clave = generarContrasenaTemporal();
        assert.equal(clave.length, 12);
        assert.ok(esContrasenaTemporalValida(clave), clave);
        for (const grupo of Object.values(GRUPOS)) {
            assert.ok([...clave].some(c => grupo.includes(c)), `${clave} sin ${grupo}`);
        }
    }
});

test('no usa caracteres que se confunden ni espacios o comillas', async () => {
    const { generarContrasenaTemporal } = await cargar();
    for (let i = 0; i < 300; i++) {
        assert.doesNotMatch(generarContrasenaTemporal(), /[0O1lI\s'"`\\]/);
    }
});

test('usa la fuente de azar que recibe (crypto.getRandomValues)', async () => {
    const { generarContrasenaTemporal } = await cargar();
    let llamadas = 0;
    const fija = arreglo => { llamadas++; arreglo[0] = 7; return arreglo; };
    const a = generarContrasenaTemporal(fija);
    const b = generarContrasenaTemporal(fija);
    assert.equal(a, b, 'con la misma fuente sale la misma contraseña');
    assert.ok(llamadas > 12);
});

test('las contraseñas generadas no se repiten', async () => {
    const { generarContrasenaTemporal } = await cargar();
    const vistas = new Set(Array.from({ length: 1000 }, () => generarContrasenaTemporal()));
    assert.equal(vistas.size, 1000);
});

test('enteroAleatorio queda en el rango y descarta el sesgo', async () => {
    const { enteroAleatorio } = await cargar();
    for (let i = 0; i < 200; i++) {
        const n = enteroAleatorio(7);
        assert.ok(Number.isInteger(n) && n >= 0 && n < 7);
    }
    // Un valor del tramo final incompleto se descarta y se pide otro.
    const valores = [2 ** 32 - 1, 9];
    const fuente = arreglo => { arreglo[0] = valores.shift(); return arreglo; };
    assert.equal(enteroAleatorio(10, fuente), 9);
    assert.throws(() => enteroAleatorio(0), RangeError);
});

test('esContrasenaTemporalValida rechaza las que no cumplen', async () => {
    const { esContrasenaTemporalValida } = await cargar();
    assert.equal(esContrasenaTemporalValida('Abcdefgh234!'), true);
    assert.equal(esContrasenaTemporalValida('abcdefgh234!'), false); // sin mayúscula
    assert.equal(esContrasenaTemporalValida('Abcdefgh234'), false);  // 11 caracteres
    assert.equal(esContrasenaTemporalValida('Abcdefgh2340'), false); // sin símbolo y con 0
    assert.equal(esContrasenaTemporalValida(null), false);
});
