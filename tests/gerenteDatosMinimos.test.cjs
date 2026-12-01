// Ejecutar: node --test tests/gerenteDatosMinimos.test.cjs
// Cambio 12: el gerente se crea con lo mínimo y completa sus datos en su
// primer ingreso; «+ Nuevo gerente» en «Mi personal».
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const cuenta = () => import('../frontend/js/reglasCuenta.js');
const personal = () => import('../frontend/js/personal.js');
const reglasPersonal = () => import('../frontend/js/reglasPersonal.js');
const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');

const HOY = '2026-11-29';
const CEDULA_VALIDA = '1710034065';
const gerenteNuevo = { nombres: 'Ana', apellidos: 'Pérez', email: 'ana@flota.ec', password: 'Clave#2026x' };

/* ---------- Gerente nuevo con lo mínimo ---------- */

test('revisarGerenteNuevo: solo nombre, apellido, correo y contraseña', async () => {
    const { revisarGerenteNuevo, CAMPOS_GERENTE_NUEVO } = await personal();
    assert.deepEqual(CAMPOS_GERENTE_NUEVO, ['nombres', 'apellidos', 'email', 'password']);
    // Sin cédula, fecha ni teléfono: está bien.
    assert.deepEqual(revisarGerenteNuevo(gerenteNuevo), {});
    assert.deepEqual(Object.keys(revisarGerenteNuevo({})).sort(), ['apellidos', 'email', 'nombres', 'password']);
    assert.ok(revisarGerenteNuevo({ ...gerenteNuevo, email: 'no-es-correo' }).email);
    assert.ok(revisarGerenteNuevo({ ...gerenteNuevo, password: 'corta' }).password);
    // Aunque lleguen, la cédula y la fecha no se revisan aquí.
    assert.deepEqual(revisarGerenteNuevo({ ...gerenteNuevo, cedula: '123', fecha_nacimiento: '2020-01-01' }), {});
});

test('datosDeSignUp con origen gerente: sin términos y sin cédula ni fecha', async () => {
    const { datosDeSignUp } = await cuenta();
    const datos = datosDeSignUp(gerenteNuevo, 'gerente');
    assert.equal(datos.origen, 'gerente');
    assert.equal(datos.acepta_terminos, false);
    assert.equal(datos.cedula, null);
    assert.equal(datos.fecha_nacimiento, null);
    assert.equal(datos.telefono, null);
});

test('cuentasPersonal: el gerente usa el origen gerente y no revisa la cédula', () => {
    const js = leer('frontend/js/cuentasPersonal.js');
    assert.match(js, /const gerente = rol === 'cooperativa'/);
    assert.match(js, /if \(!gerente\) \{\s*const \{ data: repetida/);
    assert.match(js, /datosDeSignUp\(datosCuenta, gerente \? 'gerente' : 'personal'\)/);
});

test('«Nueva cooperativa» y «Asignar usuario» piden solo lo mínimo, con la ayuda', () => {
    // La ventana está en el panel (administrador/index.html) desde la reorganización del cambio 12.
    const coop = leer('frontend/pages/administrador/index.html');
    const pasoDos = coop.slice(coop.indexOf('data-paso-contenido="2"'), coop.indexOf('data-paso-contenido="3"'));
    for (const id of ['gNombres', 'gApellidos', 'gCorreo', 'gClave']) assert.match(pasoDos, new RegExp(`id="${id}"`), id);
    for (const id of ['gCedula', 'gFecha', 'gTelefono']) assert.doesNotMatch(coop, new RegExp(`id="${id}"`), id);
    assert.match(pasoDos, /El gerente completará su cédula y fecha de nacimiento en su primer ingreso/);
    assert.match(pasoDos, /data-accion="generar"[^>]*>Generar contraseña temporal</);
    assert.match(pasoDos, /data-accion="copiar"/);

    const js = leer('frontend/js/asistenteCooperativa.js');
    assert.match(js, /revisarGerenteNuevo\(valores\(campoGerente\)\)/);
    // El paso 3 muestra solo esos datos (sin cédula).
    assert.doesNotMatch(js, /\['Cédula', g\.cedula\]/);
});

/* ---------- Completa tus datos ---------- */

test('faltanDatosGerente: solo al gerente sin cédula o sin fecha', async () => {
    const { faltanDatosGerente } = await cuenta();
    assert.equal(faltanDatosGerente({ rol: 'cooperativa', cedula: null, fecha_nacimiento: null }), true);
    assert.equal(faltanDatosGerente({ rol: 'cooperativa', cedula: CEDULA_VALIDA, fecha_nacimiento: null }), true);
    assert.equal(faltanDatosGerente({ rol: 'cooperativa', cedula: '  ', fecha_nacimiento: '1990-05-01' }), true);
    assert.equal(faltanDatosGerente({ rol: 'cooperativa', cedula: CEDULA_VALIDA, fecha_nacimiento: '1990-05-01' }), false);
    // Base sin la columna de la fecha: no se exige.
    assert.equal(faltanDatosGerente({ rol: 'cooperativa', cedula: CEDULA_VALIDA }), false);
    // Otros roles: nunca (el cliente da sus datos al comprar).
    for (const rol of ['cliente', 'oficinista', 'bus', 'administrador']) {
        assert.equal(faltanDatosGerente({ rol, cedula: null, fecha_nacimiento: null }), false, rol);
    }
    assert.equal(faltanDatosGerente(null), false);
});

test('revisarDatosGerente: cédula y fecha obligatorias, teléfono opcional', async () => {
    const { revisarDatosGerente } = await cuenta();
    assert.deepEqual(revisarDatosGerente({ cedula: CEDULA_VALIDA, fecha_nacimiento: '1990-05-01', telefono: '' }, { hoy: HOY }), {});
    assert.deepEqual(revisarDatosGerente({ cedula: CEDULA_VALIDA, fecha_nacimiento: '1990-05-01', telefono: '0991234567' }, { hoy: HOY }), {});

    const vacio = revisarDatosGerente({}, { hoy: HOY });
    assert.deepEqual(Object.keys(vacio).sort(), ['cedula', 'fecha_nacimiento']);

    assert.match(revisarDatosGerente({ cedula: '1234567890', fecha_nacimiento: '1990-05-01' }, { hoy: HOY }).cedula, /no es válida/);
    assert.match(revisarDatosGerente({ cedula: CEDULA_VALIDA, fecha_nacimiento: '2010-01-01' }, { hoy: HOY }).fecha_nacimiento, /mayor de 18/);
    assert.match(revisarDatosGerente({ cedula: CEDULA_VALIDA, fecha_nacimiento: '1990-05-01', telefono: '0812' }, { hoy: HOY }).telefono, /09/);
});

test('revisarDatosGerente: solo revisa lo que falta (pide)', async () => {
    const { revisarDatosGerente } = await cuenta();
    assert.deepEqual(revisarDatosGerente({ fecha_nacimiento: '1990-05-01' }, { pide: ['fecha_nacimiento'], hoy: HOY }), {});
    assert.deepEqual(Object.keys(revisarDatosGerente({}, { pide: ['cedula'], hoy: HOY })), ['cedula']);
});

test('pantalla «Completa tus datos»: campos, completar_mis_datos y vuelta al panel', () => {
    const html = leer('frontend/pages/cooperativa/completar-datos.html');
    assert.match(html, /<h1>Completa tus datos<\/h1>/);
    assert.match(html, />Cédula \*</);
    assert.match(html, />Fecha de nacimiento \*</);
    assert.match(html, />Teléfono \(opcional\)</);
    assert.match(html, /\* Campo obligatorio/);
    assert.match(html, /ocultarPagina\.js/);
    assert.match(html, /completarDatos\.js/);

    const js = leer('frontend/js/completarDatos.js');
    assert.match(js, /exigirRoles\(\['cooperativa'\]\)/);
    assert.match(js, /rpc\('completar_mis_datos', \{[\s\S]*?p_telefono/);
    assert.match(js, /PANEL_POR_ROL\.cooperativa/);
    assert.match(js, /revisarDatosGerente\(datos, \{ pide \}\)/);
});

test('guardas: primero la contraseña temporal, después «Completa tus datos»', () => {
    // El orden lo decide pasoPrimerIngreso() (probado en aceptarTerminos.test.cjs).
    const js = leer('frontend/js/guardas.js');
    assert.match(js, /const paso = pasoPrimerIngreso\(perfil\)/);
    const temporal = js.indexOf("paso === 'contrasena'");
    const datos = js.indexOf("paso === 'datos'");
    assert.ok(temporal > 0 && datos > temporal, 'el orden: contraseña → datos');
    assert.match(js, /paso === 'datos' && !esPaginaCompletarDatos\(\)/);
    assert.match(js, /pages\/cooperativa\/completar-datos\.html/);
});

/* ---------- «Mi personal»: + Nuevo gerente ---------- */

test('Mi personal: gerentes en la lista, el resumen y el filtro', async () => {
    const { unirPersonal, filtrarPersonal, detallePersonal, pendientePersonal, TIPOS_PERSONAL } = await reglasPersonal();
    const lista = unirPersonal(
        [{ id: 'o1', nombres: 'Sofía', apellidos: 'Mora', cedula: '0102030405', ubicacion_oficina: 'Quitumbe' }],
        [],
        [{ id: 'g1', nombres: 'Ana', apellidos: 'Pérez', cedula: null, estado: 'activo' },
            { id: 'g2', nombres: 'Luis', apellidos: 'Álvarez', cedula: CEDULA_VALIDA, estado: 'activo' }]
    );
    assert.equal(TIPOS_PERSONAL.gerente, 'Gerente');
    assert.deepEqual(filtrarPersonal(lista, { tipo: 'gerente' }).map(p => p.id).sort(), ['g1', 'g2']);
    const ana = lista.find(p => p.id === 'g1');
    assert.equal(ana.cedula, '');
    assert.equal(detallePersonal(ana), 'Administra la cooperativa');
    assert.match(pendientePersonal(ana), /primer ingreso/);
    assert.equal(pendientePersonal(lista.find(p => p.id === 'g2')), '');
});

test('Mi personal: formulario de nuevo gerente con lo mínimo', async () => {
    const { camposDelFormulario, tituloFormulario } = await reglasPersonal();
    assert.deepEqual(camposDelFormulario('nuevo-gerente'), ['nombres', 'apellidos', 'email', 'password']);
    assert.equal(tituloFormulario('nuevo-gerente'), 'Nuevo gerente');
});

test('Mi personal: un gerente no edita, suspende ni quita a otro gerente ni a sí mismo', async () => {
    const { accionesPersonal } = await reglasPersonal();
    const nada = { editar: false, estado: false, quitar: false };
    assert.deepEqual({ ...accionesPersonal({ id: 'g2', tipo: 'gerente' }, 'g1'), nota: undefined }, { ...nada, nota: undefined });
    assert.equal(accionesPersonal({ id: 'g2', tipo: 'gerente' }, 'g1').nota, 'Lo gestiona el superadministrador');
    assert.equal(accionesPersonal({ id: 'g1', tipo: 'gerente' }, 'g1').nota, 'Eres tú');
    // Oficinistas y usuarios bus, igual que antes.
    for (const tipo of ['oficinista', 'bus']) {
        assert.deepEqual(accionesPersonal({ id: 'x', tipo }, 'g1'), { editar: true, estado: true, quitar: true, nota: '' });
    }
});

test('Mi personal: botón, cifra y filtro de gerentes; crea con rol cooperativa', () => {
    const html = leer('frontend/pages/cooperativa/personal.html');
    assert.match(html, /data-nuevo="nuevo-gerente"[^>]*>\+ Nuevo gerente</);
    // Junto a «+ Nuevo oficinista» y «+ Nuevo usuario bus».
    assert.ok(html.indexOf('+ Nuevo gerente') < html.indexOf('+ Nuevo oficinista'));
    assert.match(html, /data-cifra="gerentes"/);
    assert.match(html, /<option value="gerente">Gerentes<\/option>/);
    assert.match(html, /id="notaGerente"/);

    const js = leer('frontend/js/miPersonal.js');
    assert.match(js, /rpc\('obtener_gerentes_de_cooperativa'/);
    assert.match(js, /modo === 'nuevo-gerente'[\s\S]*?crearCuentaPersonal\(\{\s*datos, cooperativaId, rol: 'cooperativa', temporal: true/);
    assert.match(js, /case 'nuevo-gerente':\s*return revisarGerenteNuevo\(datos\)/);
    assert.match(js, /accionesPersonal\(p, miId\)/);
});

test('el rol se sigue llamando «Gerente» en pantalla', async () => {
    const { NOMBRE_ROL } = await import('../frontend/js/menus.js');
    assert.equal(NOMBRE_ROL.cooperativa, 'Gerente');
});

/* ---------- Migración ---------- */

test('migración: transacción, gerente sin cédula ni fecha y origen gerente', () => {
    const sql = leer('supabase/migrations/20261206090000_gerente_datos_minimos.sql');
    assert.match(sql, /^begin;/m);
    assert.match(sql, /^commit;/m);
    assert.match(sql, /notify pgrst, 'reload schema';/);
    assert.doesNotMatch(sql, /create (role|type)/i, 'no hay rol nuevo');

    assert.match(sql, /v_sin_datos_aun boolean := new\.rol in \('cliente', 'cooperativa'\)/);
    assert.match(sql, /v_gerente boolean := \(v_datos ->> 'origen'\) = 'gerente'/);
    assert.match(sql, /if not v_personal and not v_gerente and not v_acepta then/);
    // El personal sigue con cédula y fecha obligatorias.
    assert.match(sql, /if v_personal and v_fecha is null then/);
});

test('migración: el gerente crea gerentes solo con cuentas nuevas de su cooperativa', () => {
    const sql = leer('supabase/migrations/20261206090000_gerente_datos_minimos.sql');
    const asignar = sql.slice(sql.indexOf('function public.asignar_usuario_a_cooperativa'), sql.indexOf('function public.marcar_contrasena_temporal'));
    assert.match(asignar, /public\.es_de_mi_cooperativa\(p_cooperativa_id\)/);
    assert.match(asignar, /u\.last_sign_in_at is null/);
    assert.match(asignar, /u\.created_at > now\(\) - interval '1 hour'/);

    const marcar = sql.slice(sql.indexOf('function public.marcar_contrasena_temporal'), sql.indexOf('function public._cooperativas_sin_otro_gerente(p_perfil_id'));
    assert.match(marcar, /v_rol in \('oficinista', 'bus', 'cooperativa'\)/);
    assert.match(marcar, /es_personal_de_mi_cooperativa\(p_usuario_id\)/);
});

test('migración: nunca sin un gerente activo (suspender, cambiar rol o quitar)', () => {
    const sql = leer('supabase/migrations/20261206090000_gerente_datos_minimos.sql');
    assert.match(sql, /function public\._cooperativas_sin_otro_gerente/);
    const estado = sql.slice(sql.indexOf('function public.cambiar_estado_cuenta'), sql.indexOf('function public.proteger_ultimo_gerente_perfil'));
    // El gerente sigue sin poder cambiar a otro gerente.
    assert.match(estado, /v_cuenta\.rol in \('oficinista', 'bus'\)/);
    assert.match(estado, /_cooperativas_sin_otro_gerente\(p_usuario_id\)/);
    assert.match(sql, /before update of rol, estado on public\.perfiles/);
    assert.match(sql, /before delete on public\.cooperativas_usuarios/);
});

test('migración: completar_mis_datos con teléfono opcional y lista de gerentes', () => {
    const sql = leer('supabase/migrations/20261206090000_gerente_datos_minimos.sql');
    assert.match(sql, /drop function if exists public\.completar_mis_datos\(text, date\);/);
    assert.match(sql, /function public\.completar_mis_datos\(p_cedula text, p_fecha_nacimiento date, p_telefono text default null\)/);
    assert.match(sql, /grant execute on function public\.completar_mis_datos\(text, date, text\) to authenticated/);
    assert.match(sql, /function public\.obtener_gerentes_de_cooperativa\(p_cooperativa_id uuid\)/);
    // La compra la sigue llamando con dos datos por nombre.
    assert.match(leer('frontend/js/resumen-compra.js'), /p_cedula:[\s\S]*?p_fecha_nacimiento:/);
});
