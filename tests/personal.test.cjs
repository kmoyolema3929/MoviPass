// Ejecutar: node --test tests/personal.test.cjs
// Personal de la cooperativa (cambio 6, parte 4): oficinistas y usuarios bus.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const cargar = () => import('../frontend/js/personal.js');
const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');

const persona = {
    cedula: '1712345675',
    nombres: ' Pedro  ',
    apellidos: 'Chofer',
    email: 'Pedro@Correo.com ',
    telefono: '',
    password: 'Clave#1234',
    fecha_nacimiento: '1990-05-10',
    funcion: 'chofer'
};
const HOY = '2026-11-15';

test('una persona válida no tiene errores (teléfono opcional)', async () => {
    const { revisarPersona } = await cargar();

    assert.deepEqual(revisarPersona(persona, { funcion: true, hoy: HOY }), {});
    assert.deepEqual(revisarPersona({ ...persona, telefono: '0991234567' }, { funcion: true, hoy: HOY }), {});
    assert.deepEqual(revisarPersona({ ...persona, cedula: '3012345678' }, { hoy: HOY }), {});
});

test('mismas validaciones del registro: cédula, nombres, correo, teléfono, contraseña y fecha', async () => {
    const { revisarPersona } = await cargar();
    const errores = revisarPersona({
        cedula: '1712345678', nombres: 'P', apellidos: '', email: 'pedro@', telefono: '0812345678',
        password: '1234567', fecha_nacimiento: ''
    }, { hoy: HOY });

    assert.deepEqual(Object.keys(errores).sort(),
        ['apellidos', 'cedula', 'email', 'fecha_nacimiento', 'nombres', 'password', 'telefono']);
    assert.match(errores.cedula, /cédula ingresada no es válida/);
    assert.match(errores.telefono, /empezar con 09/);
    assert.match(errores.password, /al menos 8/);
    assert.match(errores.fecha_nacimiento, /fecha de nacimiento/);
});

test('cambio 3: contraseña como en Supabase y personal mayor de 18 años', async () => {
    const { revisarPersona } = await cargar();

    assert.equal(revisarPersona({ ...persona, password: '12345678' }, { hoy: HOY }).password,
        'A la contraseña le falta: una minúscula, una mayúscula y un símbolo (por ejemplo ! @ # $).');
    assert.equal(revisarPersona({ ...persona, password: 'Clave1234' }, { hoy: HOY }).password,
        'A la contraseña le falta: un símbolo (por ejemplo ! @ # $).');
    assert.match(revisarPersona({ ...persona, fecha_nacimiento: '2010-01-01' }, { hoy: HOY }).fecha_nacimiento,
        /mayor de 18 años/);
    // Cumple 18 justo hoy: sí puede.
    assert.deepEqual(revisarPersona({ ...persona, fecha_nacimiento: '2008-11-15' }, { hoy: HOY }), {});
});

test('cambio 3: asignar una cuenta existente pide cédula, correo y (según el rol) función o ubicación', async () => {
    const { revisarCuentaExistente } = await cargar();

    assert.deepEqual(revisarCuentaExistente({ cedula: '1712345675', email: 'a@b.com', funcion: 'chofer' }, { funcion: true }), {});
    assert.deepEqual(Object.keys(revisarCuentaExistente({ cedula: '1', email: 'x', ubicacion: '' }, { ubicacion: true })).sort(),
        ['cedula', 'email', 'ubicacion']);
    assert.match(revisarCuentaExistente({ cedula: '1712345675', email: 'a@b.com' }, { funcion: true }).funcion, /función/);
});

test('función del usuario bus: chofer, controlador o dueño', async () => {
    const { revisarPersona, textoFuncion, FUNCIONES_BUS } = await cargar();

    assert.match(revisarPersona({ ...persona, funcion: '' }, { funcion: true }).funcion, /chofer, controlador o dueño/);
    assert.match(revisarPersona({ ...persona, funcion: 'mecanico' }, { funcion: true }).funcion, /Elige la función/);
    assert.deepEqual(Object.keys(FUNCIONES_BUS), ['chofer', 'controlador', 'dueno']);
    assert.equal(textoFuncion('dueno'), 'Dueño');
    assert.equal(textoFuncion(null), '');
});

test('al editar no se piden correo ni contraseña', async () => {
    const { revisarPersona } = await cargar();
    assert.deepEqual(revisarPersona({ ...persona, email: '', password: '' }, { cuenta: false, funcion: true }), {});
});

test('ubicación de la oficina: obligatoria, de 3 a 120 caracteres', async () => {
    const { revisarUbicacion } = await cargar();

    assert.equal(revisarUbicacion('Terminal de Ambato, ventanilla 12'), '');
    assert.match(revisarUbicacion('  '), /Escribe la ubicación/);
    assert.match(revisarUbicacion('ab'), /Escribe la ubicación/);
    assert.match(revisarUbicacion('x'.repeat(121)), /Máximo 120/);
});

test('mensajes de error de la cuenta y de la base', async () => {
    const { mensajeErrorCuenta, mensajeErrorPersonal } = await cargar();
    const asignado = 'No se puede quitar porque está asignado al bus 15 (PBA-1234). Primero cámbialo en Gestión de buses.';

    assert.match(mensajeErrorCuenta({ message: 'User already registered' }), /ya se encuentra registrado/);
    assert.match(mensajeErrorCuenta({ message: 'Database error saving new user' }), /cédula no esté registrada/);
    assert.equal(mensajeErrorPersonal({ code: '23503', message: asignado }), asignado);
    assert.match(mensajeErrorPersonal({ code: 'PGRST202', message: 'Could not find the function' }), /todavía no está disponible/);
});

test('pantallas: obligatorios con * y opcionales con (opcional)', () => {
    // Cambio 1: los oficinistas y los usuarios bus están en una sola página, «Mi personal».
    const personal = leer('frontend/pages/cooperativa/personal.html');

    for (const etiqueta of ['Nombres \\*', 'Apellidos \\*', 'Cédula \\*', 'Ubicación de la oficina \\*',
        'Función \\*', 'Teléfono \\(opcional\\)', 'Correo electrónico \\*', 'Contraseña temporal \\*']) {
        assert.match(personal, new RegExp(`>${etiqueta}<`));
    }

    assert.match(personal, /<th>Ubicación o función<\/th>/);
    assert.match(personal, /<th>Bus asignado<\/th>/);

    // Cambio 3: fecha de nacimiento, nota de obligatorios y asignar una cuenta existente.
    assert.match(personal, /\* Campo obligatorio/);
    assert.match(personal, />Fecha de nacimiento \*</);
    assert.match(personal, />Asignar cuenta existente</);

    // Cambio 12: «Gerentes» ya no existe; el usuario (gerente) se asigna con
    // «Asignar usuario» en el panel (tests/panelAdmin.test.cjs).
    const gerentes = leer('frontend/pages/administrador/gestor-gerentes.html');
    assert.match(gerentes, /location\.replace\('index\.html#cooperativas'\)/);
    assert.doesNotMatch(gerentes, /<form/);
});

test('el gerente llega a «Mi personal» (menú y paso «Personal») y las direcciones antiguas llevan ahí', () => {
    // Cambio 12: el panel ya no tiene accesos rápidos; «Mi personal» está en el
    // menú y el paso «Personal» de la configuración lleva ahí con el formulario abierto.
    assert.match(leer('frontend/js/menus.js'), /ruta: 'cooperativa\/personal\.html'/);
    assert.match(leer('frontend/js/panelGerente.js'), /personal\.html#nuevo-oficinista/);
    assert.match(leer('frontend/pages/cooperativa/gestor-oficinistas.html'), /personal\.html\?tipo=oficinista/);
    assert.match(leer('frontend/pages/cooperativa/gestor-usuarios-bus.html'), /personal\.html\?tipo=bus/);
});
