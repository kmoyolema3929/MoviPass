// Ejecutar: node --test tests/enviarBoleto.test.cjs
// Cambio 12 (revisión final, parte 5): boleto con QR al correo del cliente.
// La Edge Function (supabase/functions/enviar-boleto/index.ts) exporta sus
// partes puras; Node las importa quitando los tipos (Node 22.6+ / 24).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');

const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');
const cargar = () => import('../supabase/functions/enviar-boleto/index.ts');
const FUNCION = 'supabase/functions/enviar-boleto/index.ts';
const MIGRACION = 'supabase/migrations/20261211120000_boleto_por_correo.sql';

const ID = '0b6e4f00-1111-4222-8333-444455556666';
const COMPRADOR = 'aa6e4f00-1111-4222-8333-444455556666';

test('solo con el secreto propio (comparación en tiempo constante)', async () => {
    const { secretoValido, CABECERA_SECRETO } = await cargar();
    assert.equal(CABECERA_SECRETO, 'x-movipass-secreto');
    assert.equal(secretoValido('abc123', 'abc123'), true);
    assert.equal(secretoValido('abc124', 'abc123'), false);
    assert.equal(secretoValido('abc', 'abc123'), false);
    assert.equal(secretoValido('', ''), false, 'sin secreto configurado no pasa nadie');
    assert.equal(secretoValido(null, 'abc'), false);
});

test('envía solo cuando la compra PASA a aprobada y tiene comprador', async () => {
    const { debeEnviar } = await cargar();
    const evento = (nuevo, viejo = { estado: 'pendiente_validacion' }) =>
        ({ type: 'UPDATE', table: 'compras', record: { id: ID, comprador_id: COMPRADOR, ...nuevo }, old_record: viejo });

    assert.deepEqual(debeEnviar(evento({ estado: 'aprobada' })), { compraId: ID });
    // El webhook se repite o la propia función actualiza la compra: ya estaba aprobada.
    assert.ok('omitir' in debeEnviar(evento({ estado: 'aprobada' }, { estado: 'aprobada' })));
    assert.ok('omitir' in debeEnviar(evento({ estado: 'rechazada' })));
    assert.ok('omitir' in debeEnviar(evento({ estado: 'aprobada', comprador_id: null })), 'ventanilla o en ruta');
    assert.ok('omitir' in debeEnviar(evento({ estado: 'aprobada', boleto_enviado_en: '2026-12-01T10:00:00Z' })));
    assert.ok('omitir' in debeEnviar({ type: 'INSERT', table: 'compras', record: { id: ID, estado: 'aprobada', comprador_id: COMPRADOR } }));
    assert.ok('omitir' in debeEnviar({ type: 'UPDATE', table: 'boletos', record: {} }));
    assert.ok('omitir' in debeEnviar(null));
    // Reintento a mano: { compra_id } (la base decide si toca).
    assert.deepEqual(debeEnviar({ compra_id: ID }), { compraId: ID });
    assert.ok('omitir' in debeEnviar({ compra_id: 'x; drop table' }));
});

test('correo: cooperativa, viaje, cada pasajero con su asiento, su código y su QR adjunto, y el enlace a Mis compras', async () => {
    const { armarCorreo, nombreAdjunto } = await cargar();
    const datos = {
        compra_id: ID, total: 18.5, correo: 'ana@correo.ec', nombre: 'Ana',
        cooperativa: { nombre: 'Flota <Imbabura>', logo_url: 'https://x.supabase.co/storage/v1/object/public/logos/a.png', color_primario: '#0b6e4f' },
        viaje: { fecha: '2026-12-01', hora: '07:30:00', origen: 'Quito', destino: 'Ibarra', bus: { numero_interno: '27', placa: 'PBA-1234' } },
        boletos: [
            { numero_asiento: 11, pasajero: 'Ana Loor', cedula: '1710034065', tipo_pasajero: 'normal', precio: 9.25, codigo: 'MP-1A2B3C' },
            { numero_asiento: 12, pasajero: 'Luis Loor', cedula: '1710034065', tipo_pasajero: 'nino', precio: 4.63, codigo: 'MP-4D5E6F' }
        ]
    };
    const c = armarCorreo(datos, { urlMisCompras: 'https://movipass.ec/pages/compra/historial.html' });
    assert.equal(c.asunto, 'Tu boleto MoviPass: Quito → Ibarra, 01/12/2026 · 07:30');
    assert.match(c.html, /Flota &lt;Imbabura&gt;/, 'el nombre se escapa');
    assert.doesNotMatch(c.html, /<Imbabura>/);
    assert.match(c.html, /MoviPass/);
    assert.match(c.html, /<img src="https:\/\/x\.supabase\.co/);
    for (const b of datos.boletos) {
        assert.match(c.html, new RegExp(b.codigo));
        assert.match(c.html, new RegExp(nombreAdjunto(b.codigo).replace('.', '\\.')));
        assert.match(c.texto, new RegExp(`Asiento ${b.numero_asiento} · ${b.pasajero}`));
    }
    assert.match(c.html, /Niño/);
    assert.match(c.html, /href="https:\/\/movipass\.ec\/pages\/compra\/historial\.html"/);
    assert.match(c.texto, /Mis compras: https:\/\/movipass\.ec/);
    // Sin URL configurada, no hay enlace roto.
    assert.doesNotMatch(armarCorreo(datos).html, /href=/);
    assert.equal(nombreAdjunto('MP-1A/2B'), 'boleto-MP-1A2B.png');
});

test('colores de la cabecera legibles y errores sin la clave', async () => {
    const { coloresCabecera, textoError } = await cargar();
    assert.deepEqual(coloresCabecera('#0b6e4f'), { fondo: '#0b6e4f', texto: '#ffffff' });
    assert.deepEqual(coloresCabecera('#f4c430'), { fondo: '#f4c430', texto: '#111111' });
    assert.equal(coloresCabecera('rojo').fondo, '#0d6efd');
    assert.equal(textoError(new Error('fallo api-key=xkeysib-123 rechazada')), 'fallo [oculto] rechazada');
    assert.equal(textoError('x'.repeat(900)).length, 500);
});

test('la función: secreto antes que nada, sin claves en el código, QR generado ahí, sin servicios externos de QR', () => {
    const ts = leer(FUNCION);
    const manejar = ts.slice(ts.indexOf('async function manejar'));
    assert.ok(manejar.indexOf('secretoValido(') < manejar.indexOf('req.json()'), 'el secreto se revisa antes de leer el cuerpo');
    assert.match(manejar, /respuesta\(401/);
    assert.match(ts, /entorno\('BREVO_API_KEY'\)/);
    assert.match(ts, /entorno\('SUPABASE_SERVICE_ROLE_KEY'\)/);
    assert.doesNotMatch(ts, /xkeysib-|eyJhbGciOi/, 'ninguna clave escrita en el código');
    assert.match(ts, /import\('npm:qrcode@1\.5\.4'\)/);
    assert.doesNotMatch(ts, /api\.qrserver|chart\.googleapis|quickchart/i);
    assert.match(ts, /https:\/\/api\.brevo\.com\/v3\/smtp\/email/);
    assert.match(ts, /rpc\('reclamar_envio_boleto'/);
    assert.match(ts, /rpc\('marcar_boleto_enviado'/);
    assert.match(ts, /rpc\('registrar_error_envio_boleto'/);
});

test('ninguna clave de Brevo ni la service_role en el frontend', () => {
    const recorrer = dir => readdirSync(join(__dirname, '..', dir), { withFileTypes: true })
        .flatMap(e => e.isDirectory() ? recorrer(`${dir}/${e.name}`) : [`${dir}/${e.name}`]);
    for (const archivo of recorrer('frontend').filter(f => /\.(js|html)$/.test(f))) {
        const codigo = leer(archivo);
        // Claves de Brevo, los nombres de los secretos o un JWT con rol service_role
        // («service_role» en base64 dentro del token). Un comentario que advierte no cuenta.
        assert.doesNotMatch(codigo, /BREVO_|xkeysib-|SERVICE_ROLE_KEY|c2VydmljZV9yb2xl/, archivo);
    }
});

test('migración: una sola vez (atómico), solo compras de la app aprobadas y solo la service_role', () => {
    const sql = leer(MIGRACION);
    assert.match(sql, /^begin;/m);
    assert.match(sql, /^commit;/m);
    assert.match(sql, /add column if not exists boleto_enviado_en timestamptz/);
    const reclamar = sql.slice(sql.indexOf('function public.reclamar_envio_boleto'), sql.indexOf('function public.marcar_boleto_enviado'));
    assert.match(reclamar, /update public\.compras as co[\s\S]*?where co\.id = p_compra_id\s+and co\.estado = 'aprobada'\s+and co\.origen = 'APP'\s+and co\.comprador_id is not null\s+and co\.boleto_enviado_en is null/);
    assert.match(reclamar, /boleto_envio_intento_en < now\(\) - interval '10 minutes'/);
    assert.match(reclamar, /from auth\.users as u/);
    assert.match(reclamar, /where u\.id = v_compra\.comprador_id/);
    // Si falla, la compra sigue aprobada: solo se guarda el error.
    const error = sql.slice(sql.indexOf('function public.registrar_error_envio_boleto'));
    assert.doesNotMatch(error.slice(0, error.indexOf('$$;')), /estado =/);
    for (const firma of ['reclamar_envio_boleto\\(uuid\\)', 'marcar_boleto_enviado\\(uuid\\)', 'registrar_error_envio_boleto\\(uuid, text\\)']) {
        assert.match(sql, new RegExp(`revoke all on function public\\.${firma} from public, anon, authenticated;`));
        assert.match(sql, new RegExp(`grant execute on function public\\.${firma} to service_role;`));
    }
});

test('README: secretos, despliegue desde el panel, webhook con el secreto en la cabecera y cómo probar', () => {
    const md = leer('supabase/functions/enviar-boleto/README.md');
    for (const texto of ['BREVO_API_KEY', 'BREVO_REMITENTE_CORREO', 'BREVO_REMITENTE_NOMBRE', 'ENVIAR_BOLETO_SECRETO',
        'x-movipass-secreto', 'Deploy a new function', 'Via Editor', 'Database Webhooks', 'compras', 'Update',
        '20261211120000_boleto_por_correo.sql', 'compras_boleto_sin_enviar']) {
        assert.ok(md.includes(texto), texto);
    }
    assert.doesNotMatch(md, /xkeysib-[A-Za-z0-9]{10,}/);
});
