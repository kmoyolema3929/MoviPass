// Ejecutar: node --test tests/panelCliente.test.cjs
// Panel del cliente (cambio 12, revisión final, parte 1): próximo viaje,
// cuenta regresiva de la reserva, listas y cifras. Todo sale de mis_compras().
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const cargar = () => import('../frontend/js/panelCliente.js');
const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');

const HOY = '2026-11-29';
const coop = { nombre: 'Flota Andina', logo_url: null, color_primario: '#0b5', color_secundario: null };

function compra(id, estado, fecha, hora, extra = {}) {
    return {
        id, estado, total: 12.5, creado_en: `2026-11-2${id.length}T10:00:00Z`,
        viaje: { fecha, frecuencia: { origen: 'Quito', destino: 'Ambato', hora }, bus: { cooperativa: coop } },
        boletos: [{ numero_asiento: 5, estado: 'emitido' }, { numero_asiento: 4, estado: 'emitido' }],
        ...extra
    };
}

/* ---------- Próximo viaje ---------- */

test('el próximo viaje es la compra aprobada con la salida más cercana que no pasó', async () => {
    const { proximoViaje } = await cargar();
    const compras = [
        compra('a', 'aprobada', '2026-11-30', '08:00:00'),
        compra('b', 'aprobada', HOY, '07:00:00'), // ya salió (son las 09:15)
        compra('c', 'aprobada', HOY, '18:30:00'),
        compra('d', 'pendiente_validacion', HOY, '10:00:00'),
        compra('e', 'aprobada', '2026-11-28', '20:00:00')
    ];
    assert.equal(proximoViaje(compras, { hoy: HOY, hora: '09:15' }).id, 'c');
    assert.equal(proximoViaje(compras, { hoy: HOY, hora: '19:00' }).id, 'a');
    assert.equal(proximoViaje([], { hoy: HOY, hora: '09:15' }), null);
});

test('un viaje aprobado sin boletos vigentes (todos anulados) no es el próximo', async () => {
    const { proximoViaje } = await cargar();
    const anulada = compra('a', 'aprobada', HOY, '18:00:00', { boletos: [{ numero_asiento: 3, estado: 'anulado' }] });
    assert.equal(proximoViaje([anulada], { hoy: HOY, hora: '09:00' }), null);
});

test('fecha del viaje: «Hoy», «Mañana» o la fecha larga, con la hora', async () => {
    const { cuandoDeCompra, diaDelViaje, asientosDeCompra, rutaDeCompra } = await cargar();
    assert.equal(diaDelViaje(HOY, HOY), 'Hoy');
    assert.equal(diaDelViaje('2026-11-30', HOY), 'Mañana');
    assert.equal(diaDelViaje('2026-12-31', '2026-12-30'), 'Mañana');
    assert.equal(diaDelViaje('2026-12-02', HOY), 'miércoles, 2 de diciembre');
    assert.equal(cuandoDeCompra(compra('a', 'aprobada', HOY, '07:30:00'), HOY), 'Hoy · 07:30');
    assert.equal(asientosDeCompra(compra('a', 'aprobada', HOY, '07:30:00')), '4, 5');
    assert.equal(rutaDeCompra({}), 'Viaje');
});

/* ---------- Cuenta regresiva ---------- */

test('cuenta regresiva de las 3 horas: h:mm:ss, urgente bajo 30 min y vencida en 0', async () => {
    const { cuentaRegresiva, textoCuentaRegresiva } = await cargar();
    const ahora = Date.parse('2026-11-29T12:00:00Z');
    const tres = cuentaRegresiva('2026-11-29T15:00:00Z', ahora);
    assert.equal(tres.texto, '3:00:00');
    assert.equal(tres.urgente, false);
    assert.equal(textoCuentaRegresiva(tres), 'Te quedan 3:00:00 para subir tu comprobante');

    const poco = cuentaRegresiva('2026-11-29T12:29:05Z', ahora);
    assert.equal(poco.texto, '0:29:05');
    assert.equal(poco.urgente, true);

    const fin = cuentaRegresiva('2026-11-29T11:00:00Z', ahora);
    assert.equal(fin.vencida, true);
    assert.equal(fin.texto, '0:00:00');
    assert.match(textoCuentaRegresiva(fin), /venció/);

    assert.equal(cuentaRegresiva(null, ahora), null);
    assert.equal(textoCuentaRegresiva(null), '');
});

/* ---------- Listas y cifras ---------- */

test('listas: por pagar (la que vence primero arriba, sin las vencidas), por aprobar y rechazadas de viajes futuros', async () => {
    const { comprasDelPanel } = await cargar();
    const ahora = Date.parse('2026-11-29T12:00:00Z');
    const compras = [
        compra('p1', 'pendiente_comprobante', '2026-12-01', '08:00:00', { vence_en: '2026-11-29T14:00:00Z' }),
        compra('p2', 'pendiente_comprobante', '2026-12-01', '08:00:00', { vence_en: '2026-11-29T13:00:00Z' }),
        compra('p3', 'pendiente_comprobante', '2026-12-01', '08:00:00', { vence_en: '2026-11-29T11:00:00Z' }),
        compra('v1', 'pendiente_validacion', '2026-12-01', '08:00:00'),
        compra('r1', 'rechazada', '2026-12-01', '08:00:00', { motivo_rechazo: 'El monto no coincide' }),
        compra('r2', 'rechazada', '2026-11-20', '08:00:00', { motivo_rechazo: 'Viejo' }),
        compra('x', 'vencida', '2026-12-01', '08:00:00')
    ];
    const { porPagar, porAprobar, rechazadas } = comprasDelPanel(compras, { hoy: HOY, ahora });
    assert.deepEqual(porPagar.map(c => c.id), ['p2', 'p1']);
    assert.deepEqual(porAprobar.map(c => c.id), ['v1']);
    assert.deepEqual(rechazadas.map(c => c.id), ['r1']);
});

test('cifras en orden; «Esperan tu comprobante» se marca cuando hay alguna', async () => {
    const { cifrasCliente } = await cargar();
    const ahora = Date.parse('2026-11-29T12:00:00Z');
    const compras = [
        compra('a', 'aprobada', '2026-11-30', '08:00:00'),
        compra('b', 'aprobada', HOY, '07:00:00'),
        compra('p', 'pendiente_comprobante', '2026-12-01', '08:00:00', { vence_en: '2026-11-29T14:00:00Z' })
    ];
    const cifras = cifrasCliente(compras, { hoy: HOY, hora: '09:00', ahora });
    assert.deepEqual(cifras.map(c => c.id), ['proximos', 'por-pagar', 'por-aprobar', 'rechazadas']);
    assert.deepEqual(cifras.map(c => c.valor), ['1', '1', '0', '0']);
    assert.equal(cifras[1].alerta, true);
    assert.equal(cifrasCliente([], { hoy: HOY, hora: '09:00', ahora })[1].alerta, false);
});

test('fila de una línea: ruta, cuándo, asientos y total, con el motivo del rechazo', async () => {
    const { filaCompra, enlaceSubirComprobante, enlaceBoleto } = await cargar();
    const f = filaCompra(compra('r', 'rechazada', HOY, '07:30:00', { motivo_rechazo: '  Sin fondos ' }), HOY);
    assert.equal(f.ruta, 'Quito → Ambato');
    assert.equal(f.cuando, 'Hoy · 07:30');
    assert.equal(f.detalle, 'Asientos 4, 5 · $12.50');
    assert.equal(f.motivo, 'Sin fondos');
    assert.equal(enlaceSubirComprobante('a b'), '../compra/pago.html?compra_id=a%20b');
    assert.equal(enlaceBoleto('x'), '../compra/boleto.html?compra_id=x');
});

/* ---------- Página ---------- */

test('la página del panel: esqueletos, secciones y sin párrafos largos ni avisos propios', () => {
    const html = leer('frontend/pages/cliente/index.html');
    // Cambio 12: la franja del cliente dice «Hola, {nombre}», la fecha y «Buscar viajes»; sin bloque a la derecha.
    assert.match(html, /<h1 id="saludoCliente"/);
    assert.match(html, /id="fechaHoy"/);
    for (const id of ['franjaLogo', 'franjaUsuario', 'franjaRol']) assert.doesNotMatch(html, new RegExp(`id="${id}"`), id);
    assert.match(leer('frontend/js/inicioCliente.js'), /\$\('saludoCliente'\)\.textContent = `Hola, \$\{primerNombre\(perfil, perfil\?\.correo\)\}`/);
    assert.match(html, /id="proximoViaje"[\s\S]*mp-esqueleto/);
    assert.match(html, /id="cifrasCliente"[\s\S]*mp-gerente__esqueleto-cifra/);
    for (const id of ['seccionPorPagar', 'seccionPorAprobar', 'seccionRechazadas']) {
        assert.match(html, new RegExp(`id="${id}"[^>]*hidden`));
    }
    assert.match(html, /href="buscar\.html"[\s\S]*Buscar viajes/);
    assert.match(html, /src="\.\.\/\.\.\/js\/inicioCliente\.js"/);
    assert.doesNotMatch(html, /¿Cómo compro\?/);
    // Los avisos están solo en la campana del marco.
    assert.doesNotMatch(leer('frontend/js/inicioCliente.js'), /mis_avisos/);
    assert.match(leer('frontend/js/inicioCliente.js'), /exigirRoles\(\['cliente'\]\)/);
});
