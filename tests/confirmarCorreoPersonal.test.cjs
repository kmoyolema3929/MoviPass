// Ejecutar: node --test tests/confirmarCorreoPersonal.test.cjs
// Cambio 12: las cuentas que crean el superadministrador y el gerente quedan
// con el correo ya confirmado (confirmar_correo_personal). Los clientes que se
// registran solos siguen confirmando su correo con el código.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');
const personal = () => import('../frontend/js/personal.js');
const MIGRACION = 'supabase/migrations/20261207090000_confirmar_correo_personal.sql';

/* ---------- cuentasPersonal.js ---------- */

test('cuentasPersonal: confirma el correo DESPUÉS de asignar y de marcar la contraseña temporal', () => {
    const js = leer('frontend/js/cuentasPersonal.js');
    const asignar = js.indexOf("rpc('asignar_usuario_a_cooperativa'");
    const temporal = js.indexOf("rpc('marcar_contrasena_temporal'");
    const confirmar = js.indexOf("rpc('confirmar_correo_personal', { p_usuario_id: data.user.id })");
    assert.ok(asignar > 0, 'asigna');
    assert.ok(temporal > asignar, 'marca la contraseña después de asignar');
    assert.ok(confirmar > temporal, 'confirma el correo después de marcar la contraseña');
    // Si asignar falla, se lanza el error antes de confirmar nada.
    assert.ok(js.indexOf('if (errorAsignar) throw errorAsignar;') < confirmar);
});

test('cuentasPersonal: si no se confirma el correo, la cuenta sirve igual (solo un aviso)', () => {
    const js = leer('frontend/js/cuentasPersonal.js');
    assert.match(js, /if \(errorCorreo\) \{[\s\S]*?avisoCorreo = AVISO_CORREO_SIN_CONFIRMAR;/);
    assert.doesNotMatch(js, /if \(errorCorreo\) throw/);
    assert.match(js, /return \{ usuarioId: data\.user\.id, correo: limpiarCorreo\(datosCuenta\.email\), avisoTemporal, avisoCorreo \}/);
});

test('el registro del cliente NO confirma el correo (sigue con el código)', () => {
    assert.doesNotMatch(leer('frontend/js/registro.js'), /confirmar_correo_personal/);
    assert.doesNotMatch(leer('frontend/js/verificarCorreo.js'), /confirmar_correo_personal/);
});

/* ---------- Mensajes ---------- */

test('mensajeCuentaCreada: correo bien visible y qué entregar', async () => {
    const { mensajeCuentaCreada, TEXTO_ENTREGA, AVISO_CORREO_SIN_CONFIRMAR } = await personal();
    assert.equal(TEXTO_ENTREGA, 'Entrégale su correo y la contraseña temporal. Si le llega un correo con un código, puede ignorarlo.');
    assert.equal(AVISO_CORREO_SIN_CONFIRMAR, 'La cuenta se creó, pero el empleado deberá confirmar su correo con el código que le llegó.');

    const bien = mensajeCuentaCreada({ inicio: '¡Oficinista creado!', correo: 'ana@flota.ec' });
    assert.equal(bien.tipo, 'success');
    assert.equal(bien.destacado, 'ana@flota.ec');
    assert.equal(bien.texto, `¡Oficinista creado! Correo: ana@flota.ec. ${TEXTO_ENTREGA}`);

    // Si el correo no se confirmó: aviso, sin decir que ignore el código.
    const sinConfirmar = mensajeCuentaCreada({ inicio: '¡Oficinista creado!', correo: 'ana@flota.ec', avisoCorreo: AVISO_CORREO_SIN_CONFIRMAR });
    assert.equal(sinConfirmar.tipo, 'warning');
    assert.match(sinConfirmar.texto, /deberá confirmar su correo con el código/);
    assert.doesNotMatch(sinConfirmar.texto, /puede ignorarlo/);
    assert.match(sinConfirmar.texto, /Correo: ana@flota\.ec\./);

    // Solo falló la contraseña temporal: aviso, pero el código igual se puede ignorar.
    const sinTemporal = mensajeCuentaCreada({ inicio: '¡Gerente creado!', correo: 'g@x.ec', avisoTemporal: 'No se pudo marcar.', extra: 'Algo más.' });
    assert.equal(sinTemporal.tipo, 'warning');
    assert.match(sinTemporal.texto, /^No se pudo marcar\. Correo: g@x\.ec\. Entrégale/);
    assert.match(sinTemporal.texto, /Algo más\.$/);
});

test('pantallas: el correo y el texto de entrega en «Confirmar» y en el mensaje de éxito', () => {
    const asistente = leer('frontend/js/asistenteCooperativa.js');
    assert.match(asistente, /n === 'Correo' \? ' fw-bold fs-6' : ''/);
    assert.match(asistente, /\$\('avisoEntrega'\)\.textContent = TEXTO_ENTREGA/);
    assert.match(asistente, /mensajeCuentaCreada\(\{/);
    assert.match(asistente, /destacado: mensaje\.destacado, duracion: 0/);
    assert.match(leer('frontend/pages/administrador/index.html'), /id="avisoEntrega"[^>]*>Entrégale su correo y la contraseña temporal\. Si le llega un correo con un código, puede ignorarlo\.</);

    const miPersonal = leer('frontend/js/miPersonal.js');
    assert.equal((miPersonal.match(/return mensajeCuentaCreada\(\{/g) ?? []).length, 2, 'gerente y oficinista/usuario bus');
    assert.match(miPersonal, /destacado: mensaje\.destacado, duracion: 0/);
    // Ya no se dice que entre con el código.
    assert.doesNotMatch(miPersonal, /entra con ese código/);
    assert.doesNotMatch(asistente, /entra con ese código/);
});

test('alertas: el texto destacado va en negrita sin usar innerHTML', () => {
    const js = leer('frontend/js/alertas.js');
    assert.match(js, /document\.createElement\('strong'\)/);
    assert.match(js, /fuerte\.textContent = destacado/);
    assert.doesNotMatch(js, /innerHTML/);
});

test('login: el personal no pasa por verificar-correo; el orden lo ponen destinoDelPerfil y guardas', async () => {
    const { pasoPrimerIngreso } = await import('../frontend/js/reglasCuenta.js');
    const gerente = { rol: 'cooperativa', cedula: null, fecha_nacimiento: null, debe_cambiar_contrasena: true, terminos_aceptados_en: null };
    assert.equal(pasoPrimerIngreso(gerente), 'contrasena');
    assert.equal(pasoPrimerIngreso({ ...gerente, debe_cambiar_contrasena: false }), 'datos');
    assert.equal(pasoPrimerIngreso({ ...gerente, debe_cambiar_contrasena: false, cedula: '1710034065', fecha_nacimiento: '1990-01-01' }), 'terminos');
    assert.match(leer('frontend/js/auth.js'), /if \(perfil\.debe_cambiar_contrasena\) return \{ destino: RUTA_PRIMERA_CONTRASENA/);
});

/* ---------- Migración ---------- */

test('migración: una transacción, ejecutable dos veces y con notify pgrst', () => {
    const sql = leer(MIGRACION);
    assert.match(sql, /^begin;/m);
    assert.match(sql, /^commit;/m);
    assert.match(sql, /notify pgrst, 'reload schema';/);
    assert.match(sql, /create or replace function public\.confirmar_correo_personal\(p_usuario_id uuid\)/);
    assert.match(sql, /security definer\s+set search_path to ''/);
});

test('migración: quién puede (superadministrador o gerente de esa cooperativa, no él mismo)', () => {
    const sql = leer(MIGRACION);
    assert.match(sql, /v_rol_llamador = 'administrador'/);
    assert.match(sql, /v_rol_llamador = 'cooperativa'\s+and p_usuario_id is distinct from auth\.uid\(\)\s+and public\.es_personal_de_mi_cooperativa\(p_usuario_id\)/);
    assert.match(sql, /No tienes permiso para confirmar el correo de esta cuenta\./);
});

test('migración: solo cuentas nuevas del personal y solo email_confirmed_at', () => {
    const sql = leer(MIGRACION);
    assert.match(sql, /v_rol not in \('cooperativa', 'oficinista', 'bus'\)/);
    assert.match(sql, /if v_ingreso is not null then/);
    assert.match(sql, /v_creado <= now\(\) - interval '1 hour'/);

    const update = sql.slice(sql.indexOf('update auth.users'), sql.indexOf(';', sql.indexOf('update auth.users')));
    assert.match(update, /set email_confirmed_at = now\(\)/);
    assert.match(update, /where id = p_usuario_id\s+and email_confirmed_at is null/);
    // No toca confirmed_at ni otra columna de auth.users.
    assert.doesNotMatch(sql.replace(/^\s*--.*$/gm, ''), /(?<!email_)confirmed_at/);
    assert.doesNotMatch(update, /,\s*\w+\s*=/, 'una sola columna');
});

test('migración: permisos (sin public ni anon; authenticated sí)', () => {
    const sql = leer(MIGRACION);
    assert.match(sql, /revoke all on function public\.confirmar_correo_personal\(uuid\) from public, anon;/);
    assert.match(sql, /grant execute on function public\.confirmar_correo_personal\(uuid\) to authenticated;/);
});
