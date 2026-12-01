// Ejecutar: node --test tests/cuentaPago.test.cjs
// Cambio 12 (revisión final, parte 2): cuenta para transferencias de la
// cooperativa, página de pago (cámara, vista previa, lo que sigue), «Mis
// compras» en tarjetas y boleto con QR grande y «Descargar PDF».
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');
const reglas = () => import('../frontend/js/reglasCuentaPago.js');
const MIGRACION = 'supabase/migrations/20261211090000_cuenta_pago_cooperativa.sql';

const buena = {
    banco: '  Banco   Pichincha ', tipo_cuenta: 'Ahorros', numero_cuenta: '2200-123 456',
    titular: 'Flota Andina S.A.', identificacion_titular: '1790012345001'
};

/* ---------- Reglas ---------- */

test('cuenta válida: se limpia como en la base (espacios, guiones, minúsculas)', async () => {
    const { normalizarCuentaPago, revisarCuentaPago } = await reglas();
    assert.deepEqual(normalizarCuentaPago(buena), {
        banco: 'Banco Pichincha', tipo_cuenta: 'ahorros', numero_cuenta: '2200123456',
        titular: 'Flota Andina S.A.', identificacion_titular: '1790012345001'
    });
    assert.deepEqual(revisarCuentaPago(buena), {});
    // También con la cédula del titular.
    assert.deepEqual(revisarCuentaPago({ ...buena, identificacion_titular: '1710034065' }), {});
});

test('cada error sale junto a su campo', async () => {
    const { revisarCuentaPago } = await reglas();
    const errores = revisarCuentaPago({ banco: 'B', tipo_cuenta: 'plazo', numero_cuenta: '12345', titular: '12', identificacion_titular: '1234567890' });
    assert.deepEqual(Object.keys(errores).sort(), ['banco', 'identificacion_titular', 'numero_cuenta', 'tipo_cuenta', 'titular']);
    assert.match(errores.numero_cuenta, /de 6 a 20/);
    assert.equal(errores.identificacion_titular, 'La cédula o el RUC del titular no es válido.');
    assert.equal(revisarCuentaPago({}).identificacion_titular, 'Escribe la cédula o el RUC del titular.');
    assert.ok(revisarCuentaPago({ ...buena, numero_cuenta: '1'.repeat(21) }).numero_cuenta);
    assert.ok(revisarCuentaPago({ ...buena, numero_cuenta: '22001A3456' }).numero_cuenta);
    assert.ok(revisarCuentaPago({ ...buena, titular: '1234567' }).titular, 'el titular lleva letras');
});

test('lo que ve el cliente: filas, «Cédula» o «RUC» y el texto para copiar', async () => {
    const { filasCuentaPago, textoParaCopiar, nombreIdentificacion, MENSAJE_SIN_CUENTA } = await reglas();
    const datos = { registrada: true, banco: 'Banco Pichincha', tipo_cuenta: 'corriente', numero_cuenta: '2200123456', titular: 'Ana Loor', identificacion_titular: '1710034065' };
    assert.deepEqual(filasCuentaPago(datos).map(f => f[0]), ['Banco', 'Tipo de cuenta', 'Número de cuenta', 'Titular', 'Cédula']);
    assert.equal(filasCuentaPago(datos)[1][1], 'Corriente');
    assert.equal(nombreIdentificacion('1790012345001'), 'RUC');
    assert.match(textoParaCopiar(datos), /^Banco: Banco Pichincha\nTipo de cuenta: Corriente\nNúmero de cuenta: 2200123456/);
    assert.deepEqual(filasCuentaPago({ registrada: false }), []);
    assert.equal(MENSAJE_SIN_CUENTA, 'La cooperativa todavía no registró su cuenta para transferencias. Paga en su ventanilla.');
});

/* ---------- Migración ---------- */

test('migración: tabla privada aparte, solo el gerente la guarda y el cliente la ve solo en SU compra pendiente', () => {
    const sql = leer(MIGRACION);
    assert.match(sql, /^begin;/m);
    assert.match(sql, /^commit;/m);
    // No en columnas de cooperativas (anon lee todas sus columnas en la búsqueda).
    assert.doesNotMatch(sql, /alter table public\.cooperativas\s+add column/i);
    assert.match(sql, /create table if not exists public\.cooperativas_cuenta_pago/);
    assert.match(sql, /alter table public\.cooperativas_cuenta_pago enable row level security;/);
    assert.match(sql, /revoke all on table public\.cooperativas_cuenta_pago from public, anon, authenticated;/);
    assert.doesNotMatch(sql, /create policy/i);
    assert.match(sql, /check \(tipo_cuenta in \('ahorros', 'corriente'\)\)/);
    assert.match(sql, /check \(numero_cuenta ~ '\^\[0-9\]\{6,20\}\$'\)/);
    assert.match(sql, /cedula_ecuatoriana_valida\(identificacion_titular\) or public\.ruc_ecuatoriano_valido\(identificacion_titular\)/);

    // Guardar: solo el gerente de esa cooperativa (no el superadministrador, no el oficinista).
    const guardar = sql.slice(sql.indexOf('function public.actualizar_cuenta_pago'), sql.indexOf('function public.mi_cuenta_pago'));
    assert.match(guardar, /security definer/);
    assert.match(guardar, /rol_actual\(\) is distinct from 'cooperativa' or not public\.es_de_mi_cooperativa\(p_cooperativa_id\)/);
    assert.doesNotMatch(guardar, /update public\.cooperativas\b/);

    // El cliente: su compra, pendiente y sin vencer.
    const pago = sql.slice(sql.indexOf('function public.datos_pago_de_compra'), sql.indexOf('function public.mis_avisos'));
    assert.match(pago, /co\.comprador_id = v_usuario/);
    assert.match(pago, /v_compra\.estado <> 'pendiente_comprobante'/);
    assert.match(pago, /vence_en <= now\(\)/);
    assert.match(pago, /'registrada', false/);

    // Permisos: solo authenticated ejecuta.
    for (const firma of ['actualizar_cuenta_pago(uuid, text, text, text, text, text)', 'mi_cuenta_pago(uuid)', 'datos_pago_de_compra(uuid)']) {
        assert.match(sql, new RegExp(`revoke all on function public\\.${firma.replace(/[()]/g, '\\$&')} from public, anon, authenticated;`));
        assert.match(sql, new RegExp(`grant execute on function public\\.${firma.replace(/[()]/g, '\\$&')} to authenticated;`));
    }
});

test('migración: aviso del gerente sin cuenta y textos con el glosario', () => {
    const sql = leer(MIGRACION);
    assert.match(sql, /'cuenta_pago_faltante'::text, 'warning'::text,\s+'Registra tu cuenta bancaria en Mi cooperativa para que tus clientes puedan transferir\.'/);
    assert.match(sql, /Solicita la renovación al superadministrador\./);
    assert.doesNotMatch(sql, /renovación al administrador/);
    assert.match(sql, /case when v_rol = 'cliente'\s+then 'Completa tu perfil[^']*para poder comprar boletos\.'/);
});

test('el aviso lleva a «Mi cooperativa» y «Mi cooperativa» guarda la cuenta con la función', async () => {
    const { enlaceAviso } = await import('../frontend/js/menus.js');
    // Cambio 12: directo al formulario de la cuenta.
    assert.equal(enlaceAviso('cuenta_pago_faltante', 'cooperativa'), 'cooperativa/mi-cooperativa.html#formCuenta');

    const html = leer('frontend/pages/cooperativa/mi-cooperativa.html');
    for (const campo of ['banco', 'tipo_cuenta', 'numero_cuenta', 'titular', 'identificacion_titular']) {
        assert.match(html, new RegExp(`data-campo="${campo}"`), campo);
        assert.match(html, new RegExp(`data-error="${campo}"`), campo);
    }
    const js = leer('frontend/js/miCooperativa.js');
    assert.match(js, /rpc\('actualizar_cuenta_pago'/);
    assert.match(js, /rpc\('mi_cuenta_pago'/);
    assert.match(js, /revisarCuentaPago\(/);
    assert.doesNotMatch(js, /from\('cooperativas_cuenta_pago'\)/);
});

/* ---------- Página de pago ---------- */

test('pago: cuenta de la cooperativa, cámara del teléfono, vista previa y lo que sigue', () => {
    const html = leer('frontend/pages/compra/pago.html');
    const js = leer('frontend/js/pago.js');
    assert.match(html, /id="comprobanteCamara" accept="image\/\*" capture="environment"/);
    assert.match(html, /id="btnTomarFoto"/);
    assert.match(html, /id="btnElegirArchivo"/);
    assert.match(html, /id="vistaPrevia"/);
    assert.match(html, /id="cuentaRegresiva"[^>]*role="timer"/);
    assert.match(html, /El oficinista revisará tu pago\./);
    assert.match(html, /id="pagoEnviado"/);

    assert.match(js, /rpc\('datos_pago_de_compra', \{ p_compra_id: compra\.id \}\)/);
    assert.match(js, /MENSAJE_SIN_CUENTA/);
    assert.match(js, /revisarComprobante\(archivo\)/);
    assert.match(js, /URL\.createObjectURL\(archivoElegido\)/);
    assert.match(js, /cuentaRegresiva\(compra\.vence_en\)/);
    // Ya no redirige sola después de enviar.
    assert.doesNotMatch(js, /setTimeout\(\(\) => \{\s*window\.location/);
});

test('foto grande: se reduce sin deformarla antes de rechazarla', async () => {
    const { medidasReducidas, convieneReducir, LIMITES_COMPRA } = await import('../frontend/js/reglasCompra.js');
    assert.deepEqual(medidasReducidas(4000, 3000), { ancho: 2000, alto: 1500 });
    assert.deepEqual(medidasReducidas(3000, 4000), { ancho: 1500, alto: 2000 });
    assert.deepEqual(medidasReducidas(800, 600), { ancho: 800, alto: 600 });
    const grande = LIMITES_COMPRA.comprobanteBytes + 1;
    assert.equal(convieneReducir({ type: 'image/jpeg', size: grande }), true);
    assert.equal(convieneReducir({ type: 'image/jpeg', size: 1000 }), false);
    assert.equal(convieneReducir({ type: 'application/pdf', size: grande }), false);
});

/* ---------- Mis compras y boleto ---------- */

test('Mis compras: tarjetas de una línea con la cuenta regresiva (sin tabla)', () => {
    const html = leer('frontend/pages/compra/historial.html');
    const js = leer('frontend/js/historial.js');
    assert.doesNotMatch(html, /<table/);
    assert.match(html, /id="listaCompras"/);
    assert.match(js, /mp-cliente__fila/);
    assert.match(js, /cuentaRegresiva\(nodo\.dataset\.vence/);
    assert.match(js, /'Subir comprobante'/);
    assert.match(js, /'Ver boleto'/);
    assert.match(js, /filter: `comprador_id=eq\.\$\{user\.id\}`/);
});

test('boleto: «Descargar PDF» e «Imprimir»; el PDF no usa «→» (no está en sus letras)', async () => {
    const html = leer('frontend/pages/compra/boleto.html');
    assert.match(html, /jspdf\/2\.5\.1\/jspdf\.umd\.min\.js/);
    assert.match(html, /id="btnDescargarPdf"/);
    assert.match(html, /id="btnImprimir"/);
    assert.match(leer('frontend/js/boleto.js'), /descargarBoletosPdf\(boletosConQR\)/);

    const { textoPdf, colorRgb, nombreArchivoPdf, filasPdf } = await import('../frontend/js/boletoPdf.js');
    assert.equal(textoPdf('Quito → Ambato'), 'Quito – Ambato');
    assert.deepEqual(colorRgb('#0b6e4f'), [11, 110, 79]);
    assert.deepEqual(colorRgb('rojo', [1, 2, 3]), [1, 2, 3]);
    assert.equal(nombreArchivoPdf([{ codigo: 'AB12CD' }]), 'boleto_AB12CD.pdf');
    assert.equal(nombreArchivoPdf([{ codigo: 'AB12CD' }, { codigo: 'X' }]), 'boletos_AB12CD.pdf');
    assert.deepEqual(filasPdf({ fecha: '01/12/2026', hora: '07:30', bus: '', pasajero: 'Ana', cedula: '1710034065', tarifa: 'Adulto', precio: '$8.50' })
        .map(f => f[1]), ['01/12/2026', '07:30', '—', 'Ana', '1710034065', 'Adulto', '$8.50']);

    const { TAMANO_QR, TAMANO_QR_GRANDE } = await import('../frontend/js/boletoImpreso.js');
    assert.ok(TAMANO_QR_GRANDE > TAMANO_QR);
});
