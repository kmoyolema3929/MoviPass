// Ejecutar: node --test tests/marcaCooperativa.test.cjs
// Logo y colores de la cooperativa, foto de perfil (cambio 1).
const { test } = require('node:test');
const assert = require('node:assert/strict');

const cargar = () => import('../frontend/js/marcaCooperativa.js');

test('normalizarColor acepta #rrggbb en mayúsculas o sin numeral', async () => {
    const { normalizarColor } = await cargar();
    assert.equal(normalizarColor('#0D6EFD'), '#0d6efd');
    assert.equal(normalizarColor('198754'), '#198754');
    assert.equal(normalizarColor(' #abcdef '), '#abcdef');
    assert.equal(normalizarColor('#abc'), '');
    assert.equal(normalizarColor('rojo'), '');
    assert.equal(normalizarColor(null), '');
});

test('colorTexto elige blanco sobre oscuro y negro sobre claro', async () => {
    const { colorTexto } = await cargar();
    assert.equal(colorTexto('#0d6efd'), '#ffffff');
    assert.equal(colorTexto('#003366'), '#ffffff');
    assert.equal(colorTexto('#ffc107'), '#000000');
    assert.equal(colorTexto('#ffffff'), '#000000');
});

test('contraste y avisoContraste', async () => {
    const { contraste, avisoContraste } = await cargar();
    assert.equal(Math.round(contraste('#000000', '#ffffff')), 21);
    assert.equal(contraste('#123456', '#123456'), 1);
    assert.equal(avisoContraste('#003366'), '');
    assert.match(avisoContraste('#ff8800'), /se ve poco sobre fondo blanco/);
    assert.match(avisoContraste('#ffc107'), /se ve poco/);
    assert.equal(avisoContraste(''), '');
});

test('variablesMarca usa los colores de MoviPass si no hay propios', async () => {
    const { variablesMarca, COLORES_MOVIPASS } = await cargar();
    const base = variablesMarca(null);
    assert.equal(base['--mp-marca'], COLORES_MOVIPASS.primario);
    assert.equal(base['--mp-marca-2'], COLORES_MOVIPASS.secundario);

    const propia = variablesMarca({ color_primario: '#198754', color_secundario: '#FFC107' });
    assert.equal(propia['--mp-marca'], '#198754');
    assert.equal(propia['--mp-marca-texto'], '#ffffff');
    assert.equal(propia['--mp-marca-2'], '#ffc107');
    assert.equal(propia['--mp-marca-2-texto'], '#000000');
    assert.match(propia['--mp-marca-suave'], /^#[0-9a-f]{6}$/);
});

test('aclarar mezcla con blanco', async () => {
    const { aclarar } = await cargar();
    assert.equal(aclarar('#000000', 0), '#000000');
    assert.equal(aclarar('#000000', 1), '#ffffff');
    assert.equal(aclarar('#000000', 0.5), '#808080');
});

test('revisarMarca: colores opcionales pero válidos', async () => {
    const { revisarMarca } = await cargar();
    assert.deepEqual(revisarMarca({ colorPrimario: '#198754', colorSecundario: '' }), {});
    assert.deepEqual(revisarMarca({}), {});
    assert.match(revisarMarca({ colorPrimario: 'azul' }).colorPrimario, /color válido/);
});

test('validarImagen: tipo y 2 MB, para logo y foto', async () => {
    const { validarImagen, FOTO_PERFIL } = await cargar();
    assert.equal(validarImagen({ type: 'image/png', size: 1000 }), '');
    assert.match(validarImagen({ type: 'image/gif', size: 10 }, undefined, 'El logo'), /^El logo debe ser JPG, PNG o WEBP/);
    assert.match(validarImagen({ type: 'image/webp', size: 3 * 1024 * 1024 }, FOTO_PERFIL, 'La foto'), /2 MB/);
    assert.match(validarImagen(null, undefined, 'El logo'), /Elige el logo/);
});

test('rutas del logo y de la foto', async () => {
    const { rutaLogo, rutaFotoPerfil, rutaDesdeUrlLogo } = await cargar();
    assert.equal(rutaLogo('c1', 'x', 'image/png'), 'c1/x.png');
    assert.equal(rutaFotoPerfil('u1', 'y', 'image/jpeg'), 'u1/y.jpg');
    assert.equal(rutaDesdeUrlLogo('https://a.supabase.co/storage/v1/object/public/logos-cooperativas/c1/x.png?t=1'), 'c1/x.png');
    assert.equal(rutaDesdeUrlLogo('https://otro.com/x.png'), '');
});

test('iniciales sin las palabras de razón social', async () => {
    const { iniciales } = await cargar();
    assert.equal(iniciales('Coop. Flota Imbabura'), 'FI');
    assert.equal(iniciales('Cooperativa de Transportes Ñandú'), 'DT');
    assert.equal(iniciales('Expreso Baños Cía. Ltda.'), 'EB');
    assert.equal(iniciales(''), 'MP');
});
