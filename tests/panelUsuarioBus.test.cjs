// Ejecutar: node --test tests/panelUsuarioBus.test.cjs
// Cambio 12 (revisión final, parte 4): panel del usuario bus según su función
// (chofer, controlador o dueño), cooperativa suspendida, sin viajes, venta en
// ruta con el QR grande y la migración 20261211110000.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');
const cargar = () => import('../frontend/js/panelUsuarioBus.js');
const MIGRACION = 'supabase/migrations/20261211110000_usuario_bus_por_funcion.sql';

const coop = (estado = 'activa') => ({ id: 'c1', nombre: 'Flota', estado });

test('modo del panel: dueño, chofer o controlador, sin cooperativa y cooperativa suspendida', async () => {
    const { modoPanelBus, MENSAJES_BUS } = await cargar();
    assert.deepEqual(modoPanelBus({ funcion: 'chofer', cooperativa: coop() }), { modo: 'operador', suspendida: false, aviso: '' });
    assert.equal(modoPanelBus({ funcion: 'controlador', cooperativa: coop() }).modo, 'operador');
    assert.equal(modoPanelBus({ funcion: 'dueno', cooperativa: coop() }).modo, 'dueno');
    assert.deepEqual(modoPanelBus({ funcion: 'chofer', cooperativa: coop('suspendida') }),
        { modo: 'operador', suspendida: true, aviso: MENSAJES_BUS.suspendida });
    assert.equal(modoPanelBus({ funcion: 'dueno', cooperativa: coop('suspendida') }).aviso, MENSAJES_BUS.suspendidaDueno);
    assert.equal(modoPanelBus({ funcion: null, cooperativa: null }).modo, 'sin_cooperativa');
    assert.equal(modoPanelBus(null).aviso, MENSAJES_BUS.sinCooperativa);
});

test('el viaje que va arriba: en curso, luego el próximo por iniciar, luego el último finalizado', async () => {
    const { viajePrincipal } = await cargar();
    const v = (id, estado, extra = {}) => ({ id, estado_operativo: estado, ...extra });
    assert.equal(viajePrincipal([v('a', 'finalizado'), v('b', 'pendiente_inicio'), v('c', 'en_curso')]).id, 'c');
    assert.equal(viajePrincipal([v('a', 'finalizado'), v('b', 'pendiente_inicio', { estado_hoja: 'Cancelado' }), v('c', 'pendiente_inicio')]).id, 'c');
    assert.equal(viajePrincipal([v('a', 'finalizado'), v('b', 'finalizado')]).id, 'b');
    assert.equal(viajePrincipal([v('b', 'pendiente_inicio', { estado_hoja: 'Cancelado' })]).id, 'b'); // se ve, sin botón
    assert.equal(viajePrincipal([]), null);
});

test('botón grande según el estado: Iniciar viaje / Validar boletos (+ Finalizar) / Ver reporte', async () => {
    const { botonDelViaje } = await cargar();
    assert.deepEqual(botonDelViaje({ id: 'x', estado_operativo: 'pendiente_inicio' }).principal.texto, 'Iniciar viaje');
    const enCurso = botonDelViaje({ id: 'x', estado_operativo: 'en_curso' });
    assert.equal(enCurso.principal.texto, 'Validar boletos');
    assert.equal(enCurso.principal.href, 'viaje.html?viaje=x#validar');
    assert.equal(enCurso.finalizar, true);
    assert.equal(botonDelViaje({ id: 'x', estado_operativo: 'finalizado' }).principal.href, 'recaudacion.html?viaje=x');
    assert.equal(botonDelViaje({ id: 'x', estado_operativo: 'pendiente_inicio', estado_hoja: 'Cancelado' }).principal, null);
});

test('accesos: validar y vender bloqueados con el motivo; con la cooperativa suspendida no se vende', async () => {
    const { accesosConMotivo } = await cargar();
    const { accesosRapidosBus } = await import('../frontend/js/reglasOperacion.js');
    const pendiente = accesosConMotivo(accesosRapidosBus([{ id: 'v1', estado_operativo: 'pendiente_inicio' }]));
    assert.equal(pendiente.validar.href, null);
    // Cambio 12: el motivo corto va debajo de cada botón.
    assert.equal(pendiente.validar.motivo, 'Disponible cuando inicies un viaje');
    assert.equal(pendiente.vender.href, null);
    assert.equal(pendiente.vender.motivo, 'Disponible cuando inicies un viaje');
    assert.equal(pendiente.reporte.motivo, 'Disponible cuando inicies un viaje');

    const enCurso = accesosRapidosBus([{ id: 'v1', estado_operativo: 'en_curso' }]);
    assert.ok(accesosConMotivo(enCurso).vender.href);
    const suspendida = accesosConMotivo(enCurso, { suspendida: true });
    assert.equal(suspendida.vender.href, null);
    assert.match(suspendida.vender.motivo, /suspendida/);
    assert.ok(suspendida.validar.href, 'se sigue validando a los que ya compraron');
});

test('dueño: rangos, totales y detalle por canal', async () => {
    const { rangoDueno, totalesDueno, detalleCanales } = await cargar();
    assert.deepEqual(rangoDueno('hoy', '2026-12-03'), { desde: '2026-12-03', hasta: '2026-12-03', texto: 'Hoy' });
    assert.equal(rangoDueno('semana', '2026-12-03').desde, '2026-11-27');
    assert.equal(rangoDueno('mes', '2026-12-03').desde, '2026-12-01');
    assert.deepEqual(totalesDueno([{ viajes: 1, boletos: 3, total: 21 }, { viajes: 2, boletos: 1, total: 0.1 }, { total: 0.2 }]),
        { buses: 3, viajes: 3, boletos: 4, total: 21.3 });
    assert.equal(detalleCanales({ app: 9.25, ventanilla: 9.25, en_ruta: 2.5 }), 'App $9.25 · Ventanilla $9.25 · En ruta $2.50');
});

test('menú: el dueño ve «Mis buses» y su perfil; chofer y controlador, el de siempre', async () => {
    const { menuDe } = await import('../frontend/js/menus.js');
    assert.deepEqual(menuDe('bus', 'dueno').map(i => i.texto), ['Mis buses', 'Mi perfil']);
    assert.deepEqual(menuDe('bus', 'chofer').map(i => i.id), menuDe('bus').map(i => i.id));
    assert.ok(menuDe('bus', 'controlador').some(i => i.id === 'recaudacion'));
    assert.match(leer('frontend/js/guardas.js'), /rol === 'bus' \? await funcionDelUsuarioBus\(perfil\.id\) : null/);
    assert.match(leer('frontend/js/diseno.js'), /const menuActual = \(rol\) => menuDe\(rol, funcionActual\);/);
});

test('despacho: no ofrece al dueño', async () => {
    const { usuariosQueOperan } = await import('../frontend/js/reglasOperacion.js');
    assert.deepEqual(usuariosQueOperan([{ id: 'a', funcion_bus: 'chofer' }, { id: 'b', funcion_bus: 'dueno' }, { id: 'c', funcion_bus: 'controlador' }]).map(u => u.id), ['a', 'c']);
    assert.match(leer('frontend/pages/oficinista/despacho.js'), /usuariosQueOperan\(despacho\.usuarios_bus\)/);
});

test('buses: la cuenta del dueño (solo dueños activos; el del bus se conserva)', async () => {
    const { opcionesDuenoBus, datosDelBus } = await import('../frontend/js/formularioBus.js');
    const usuarios = [
        { id: 'd1', nombres: 'Rosa', apellidos: 'Vera', estado: 'activo', funcion_bus: 'dueno' },
        { id: 'd2', nombres: 'Juan', apellidos: 'Mora', estado: 'suspendido', funcion_bus: 'dueno' },
        { id: 'c1', nombres: 'Luis', apellidos: 'Paz', estado: 'activo', funcion_bus: 'chofer' }
    ];
    assert.deepEqual(opcionesDuenoBus(usuarios, [], '').map(u => u.id), ['d1']);
    assert.deepEqual(opcionesDuenoBus(usuarios, [{ id: 'b1', dueno_usuario_id: 'd2' }], 'b1').map(u => u.texto), ['Juan Mora (suspendido)', 'Rosa Vera']);
    assert.match(leer('frontend/pages/bus/buses.html'), /id="duenoUsuario"/);
    assert.equal(datosDelBus({ numeroInterno: '1', placa: 'ABC1234', dueno: 'Rosa', grupoId: 'g', plantillaId: 'p', duenoUsuarioId: 'd1' }).dueno_usuario_id, 'd1');
});

test('panel: cada función ve lo suyo; mensajes claros; sin errores técnicos', () => {
    const html = leer('frontend/pages/usuario-bus/index.html');
    const js = leer('frontend/pages/usuario-bus/index.js');
    assert.match(html, /id="vistaOperador" hidden/);
    assert.match(html, /id="vistaDueno" hidden/);
    assert.match(html, /id="avisoPanel"/);
    assert.match(html, /data-rango="semana"/);
    assert.match(js, /rpc\('mi_panel_bus'\)/);
    assert.match(js, /rpc\('recaudacion_dueno'/);
    assert.match(js, /MENSAJES_BUS\.sinViajes/);
    assert.match(js, /MENSAJES_BUS\.sinBuses/);
    assert.match(js, /rpc\('finalizar_viaje'/);
});

test('vender en ruta: QR grande en pantalla; suspendida y dueño con mensaje', () => {
    const js = leer('frontend/pages/usuario-bus/viaje.js');
    const html = leer('frontend/pages/usuario-bus/viaje.html');
    assert.match(js, /\{ descargar: true, grande: true \}/);
    assert.match(js, /\$\('ventaResultado'\)\.scrollIntoView/);
    assert.match(js, /cooperativaSuspendida \? \{ \.\.\.a, vender: false, avisoVender: MENSAJES_BUS\.suspendida \}/);
    assert.match(js, /modo\?\.modo === 'dueno'/);
    assert.match(html, /Muestra el boleto al pasajero/);
});

test('migración: dueño ligado a sus buses, nunca habilitado a un viaje, y sus funciones de lectura', () => {
    const sql = leer(MIGRACION);
    assert.match(sql, /^begin;/m);
    assert.match(sql, /^commit;/m);
    // Se detiene si ya hay viajes habilitados a un dueño (no cambia datos sola).
    assert.match(sql, /raise exception E'Hay viajes habilitados a un dueño/);
    assert.match(sql, /add column if not exists dueno_usuario_id uuid references public\.perfiles \(id\) on delete set null/);
    assert.match(sql, /create trigger buses_validar_dueno/);
    assert.match(sql, /create trigger cooperativas_usuarios_dueno_con_buses/);
    assert.match(sql, /create trigger viajes_no_a_dueno\s+before insert or update of usuario_bus_id on public\.viajes/);
    assert.match(sql, /if tg_op = 'UPDATE' and new\.usuario_bus_id is not distinct from old\.usuario_bus_id/);
    // Lectura con permisos.
    for (const firma of ['mi_panel_bus\\(\\)', 'recaudacion_dueno\\(date, date\\)']) {
        assert.match(sql, new RegExp(`grant execute on function public\\.${firma} to authenticated;`));
    }
    assert.match(sql, /co\.estado = 'aprobada'\s+and bo\.estado in \('emitido', 'abordado'\)/);
    assert.match(sql, /'estado', v_fila\.estado/);
});
