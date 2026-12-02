// Ejecutar: node --test tests/notificacionesYVentas.test.cjs
// Cambio 12, cuatro correcciones:
//  1. Avisos leídos y descartados (avisos_leidos) en la campana de todos los roles.
//  2. Tipo de pasajero y tarifa en «Validar pagos», el comprobante y el historial.
//  3. «Imprimir boletos» ya no sale en blanco.
//  4. Ventas por la aplicación en el historial, el panel del oficinista y los reportes.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');
const MIG_AVISOS = 'supabase/migrations/20261213090000_avisos_leidos.sql';
const MIG_VENTAS = 'supabase/migrations/20261213100000_historial_ventas.sql';

const TIPOS = [
    { codigo: 'normal', nombre: 'Adulto', descuento: 0 },
    { codigo: 'tercera_edad', nombre: 'Tercera edad', descuento: 50 },
    { codigo: 'discapacidad', nombre: 'Persona con discapacidad', descuento: 50 },
    { codigo: 'nino', nombre: 'Niño', descuento: 33 }
];

/* ---------- 2. Tipo de pasajero y tarifa ---------- */

test('tarifa: con descuento, la normal tachada, el porcentaje y lo cobrado', async () => {
    const { detalleTarifa } = await import('../frontend/js/tarifaPasajero.js');
    const d = detalleTarifa({ tipo_pasajero: 'tercera_edad', precio: 4.75 }, { tipos: TIPOS, precioNormal: 9.5 });
    assert.equal(d.texto, 'Tercera edad · $9.50 → $4.75 (50 %)');
    assert.equal(d.tarifa, '$9.50 → $4.75 (50 %)');
    assert.deepEqual([d.tipo, d.normal, d.precio, d.porcentaje, d.conDescuento], ['Tercera edad', '$9.50', '$4.75', 50, true]);

    // Persona con discapacidad y un descuento que no es redondo (33 %: 10 → 6.70).
    assert.equal(detalleTarifa({ tipo_pasajero: 'discapacidad', precio: '4.75' }, { tipos: TIPOS, precioNormal: '9.50' }).texto,
        'Persona con discapacidad · $9.50 → $4.75 (50 %)');
    assert.equal(detalleTarifa({ tipo_pasajero: 'nino', precio: 6.7 }, { tipos: TIPOS, precioNormal: 10 }).texto, 'Niño · $10.00 → $6.70 (33 %)');
});

test('tarifa: sin descuento solo el precio; datos de la base y casos raros', async () => {
    const { detalleTarifa } = await import('../frontend/js/tarifaPasajero.js');
    assert.equal(detalleTarifa({ tipo_pasajero: 'normal', precio: 9.5 }, { tipos: TIPOS, precioNormal: 9.5 }).texto, 'Adulto · $9.50');
    // historial_ventas() ya trae el nombre, el descuento y la tarifa normal.
    assert.equal(detalleTarifa({ tipo_pasajero: 'x', tipo_nombre: 'Estudiante', descuento: 25, precio: 7.5, precio_normal: 10 }).texto,
        'Estudiante · $10.00 → $7.50 (25 %)');
    // Sin el precio del viaje: se deduce del descuento del tipo.
    assert.equal(detalleTarifa({ tipo_pasajero: 'tercera_edad', precio: 4.75 }, { tipos: TIPOS }).texto, 'Tercera edad · $9.50 → $4.75 (50 %)');
    // Si el precio del viaje cambió después, el porcentaje es el que de verdad se aplicó.
    assert.equal(detalleTarifa({ tipo_pasajero: 'tercera_edad', precio: 5 }, { tipos: TIPOS, precioNormal: 12.5 }).porcentaje, 60);
    // Sin tipos cargados: nombres por defecto.
    assert.equal(detalleTarifa({ tipo_pasajero: 'normal', precio: 3 }).texto, 'Adulto · $3.00');
    assert.equal(detalleTarifa({}).texto, 'Adulto · $0.00');
});

test('«Validar pagos»: cada asiento con su tipo y tarifa, también en la ventana del comprobante', () => {
    const js = leer('frontend/pages/oficinista/validar-pagos.js');
    const html = leer('frontend/pages/oficinista/validar-pagos.html');
    // La consulta trae la tarifa normal del viaje y el tipo de cada boleto.
    assert.match(js, /viajes \( fecha, precio, frecuencias \( origen, destino, hora \)/);
    assert.match(js, /tipo_pasajero, precio, estado, codigo/);
    assert.match(js, /import \{ detalleTarifa, nodoTarifa \} from '\.\.\/\.\.\/js\/tarifaPasajero\.js'/);
    assert.match(js, /detalleTarifa\(boleto, \{ tipos, precioNormal: compra\.viajes\?\.precio \}\)/);
    assert.match(js, /\$\('pasajerosComprobante'\)\.replaceChildren\(listaPasajeros\(compra\)\)/);
    assert.match(html, /id="pasajerosComprobante"/);
    // El boleto emitido muestra el descuento (tarifa normal del viaje).
    assert.match(js, /precio: v\?\.precio, \/\/ tarifa normal/);
    // La campana lleva a la compra (#compra-<id>).
    assert.match(js, /tarjeta\.id = `compra-\$\{compra\.id\}`/);
    assert.match(js, /window\.addEventListener\('hashchange', irACompraDelEnlace\)/);
});

test('boleto impreso: con el precio del viaje, «$9.50 → $4.75 (50 %)»; sin él, como antes', async () => {
    const { datosBoleto } = await import('../frontend/js/boletoImpreso.js');
    const viaje = { origen: 'Ambato', destino: 'Quito', fecha: '2026-12-01', hora: '14:30:00', bus: '12', cooperativa: 'Flota' };
    const b = { codigo: 'MP-1', numero_asiento: 5, pasajero_nombres: 'Rosa', pasajero_apellidos: 'Mena', pasajero_cedula: '1710034065', tipo_pasajero: 'tercera_edad', precio: 4.75 };
    const con = datosBoleto(b, { ...viaje, precio: 9.5 }, { tipos: TIPOS, origen: 'APP' });
    assert.equal(con.tarifa, 'Tercera edad');
    assert.equal(con.precio, '$9.50 → $4.75 (50 %)');
    assert.equal(datosBoleto(b, viaje, { tipos: TIPOS }).precio, '$4.75');
    assert.equal(datosBoleto({ ...b, tipo_pasajero: 'normal', precio: 9.5 }, { ...viaje, precio: 9.5 }, { tipos: TIPOS }).precio, '$9.50');
    for (const pagina of ['frontend/pages/oficinista/vender.js', 'frontend/pages/usuario-bus/viaje.js', 'frontend/pages/oficinista/historial.js']) {
        assert.match(leer(pagina), /precio: (viaje|v)\.precio/, pagina);
    }
});

/* ---------- 3. Imprimir ---------- */

test('impresión: solo la zona visible, con display: none (antes visibility dejaba páginas en blanco)', () => {
    const css = leer('frontend/css/movipass.css');
    // Sin los comentarios (uno cuenta cómo era antes).
    const imprimir = css.slice(css.indexOf('@media print {'), css.indexOf('Portada (cambio 12)')).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(imprimir, /visibility: hidden/);
    assert.doesNotMatch(imprimir, /\.zona-impresion \{ position: absolute/);
    assert.match(imprimir, /body:has\(\.zona-impresion:not\(\.d-none\)\) \*:not\(\.zona-impresion, \.zona-impresion \*, :has\(\.zona-impresion:not\(\.d-none\)\)\) \{\s+display: none !important;/);
    // Los contenedores de la zona se imprimen sin márgenes, alturas ni fondos.
    assert.match(imprimir, /body:has\(\.zona-impresion:not\(\.d-none\)\) :has\(\.zona-impresion:not\(\.d-none\)\) \{\s+display: block !important;\s+position: static !important;/);
    assert.match(imprimir, /min-height: 0 !important;/);
    // Un boleto por hoja.
    assert.match(imprimir, /\.boleto-qr \{ page-break-after: always; break-after: page; break-inside: avoid;/);
    // Las páginas con boletos siguen teniendo su zona.
    assert.match(leer('frontend/pages/oficinista/validar-pagos.html'), /id="emitidos" class="d-none zona-impresion/);
    assert.match(leer('frontend/pages/oficinista/vender.html'), /id="resultado" class="d-none zona-impresion"/);
    assert.match(leer('frontend/pages/compra/boleto.html'), /id="listaBoletos" class="zona-impresion"/);
    assert.match(leer('frontend/pages/usuario-bus/viaje.html'), /id="ventaResultado" class="d-none zona-impresion"/);
});

test('historial: «Imprimir boletos» de una venta, en una zona que solo se ve al imprimir', () => {
    const html = leer('frontend/pages/oficinista/historial.html');
    const js = leer('frontend/pages/oficinista/historial.js');
    assert.match(html, /id="zonaImpresion" class="zona-impresion mp-solo-impresion d-none"/);
    assert.match(html, /qrcodejs@1\.0\.0\/qrcode\.min\.js/);
    assert.match(js, /crearBoletoImpreso\(datosBoleto\(b, datosViaje, \{ tipos, origen: venta\.origen \}\)\)/);
    assert.match(js, /setTimeout\(\(\) => window\.print\(\), 300\)/);
    assert.match(js, /window\.addEventListener\('afterprint'/);
    assert.match(leer('frontend/css/movipass.css'), /@media screen \{ \.mp-solo-impresion \{ display: none !important; \} \}/);
});

/* ---------- 1. Avisos leídos y descartados ---------- */

test('avisos: clave por caso, enlace a la compra y la hoja de ruta con su propia clave', async () => {
    const { armarAvisos, claveHojaRuta } = await import('../frontend/js/panelGerente.js');
    const avisos = armarAvisos([
        { codigo: 'comprobantes_por_aprobar', nivel: 'info', mensaje: 'Comprobante por aprobar: Ambato → Quito', cantidad: 1, clave: 'comprobante_por_aprobar:k1:1764500000', ref_id: 'k1' },
        { codigo: 'compra_sin_comprobante', nivel: 'warning', mensaje: 'Tu compra…', cantidad: 1, clave: 'compra_sin_comprobante:k3', ref_id: 'k3' }
    ], [{ id: 'g-1', nombre: 'Cómodos', aviso_hoja_ruta: 'Faltan buses.', aviso_hoja_ruta_en: '2026-11-29T07:00:00Z' }], 'oficinista');

    const comprobante = avisos.find(a => a.id === 'comprobantes_por_aprobar');
    assert.equal(comprobante.clave, 'comprobante_por_aprobar:k1:1764500000');
    assert.equal(comprobante.ruta, 'oficinista/validar-pagos.html#compra-k1');
    const compra = avisos.find(a => a.id === 'compra_sin_comprobante');
    assert.equal(compra.ruta, 'compra/pago.html?compra_id=k3');
    assert.equal(compra.enlace, 'Subir comprobante');
    assert.equal(avisos[0].clave, `hoja_ruta:g-1:${Date.parse('2026-11-29T07:00:00Z') / 1000}`);
    assert.equal(claveHojaRuta({ id: 'g-1', aviso_hoja_ruta_en: null }), 'hoja_ruta:g-1:0');
    // Sin clave (base sin la migración): el código.
    assert.equal(armarAvisos([{ codigo: 'perfil_incompleto', nivel: 'warning', mensaje: 'x' }])[0].clave, 'perfil_incompleto');
});

test('avisos: los descartados no salen y el número rojo cuenta solo los no leídos', async () => {
    const { aplicarLeidos, avisosSinLeer, textoContadorAvisos } = await import('../frontend/js/panelGerente.js');
    const avisos = [{ clave: 'a' }, { clave: 'b' }, { clave: 'c' }];
    const vistos = aplicarLeidos(avisos, [
        { clave: 'a', leido_en: '2026-11-30T10:00:00Z', descartado_en: null },
        { clave: 'b', leido_en: '2026-11-30T10:00:00Z', descartado_en: '2026-11-30T11:00:00Z' }
    ]);
    assert.deepEqual(vistos.map(a => [a.clave, a.leido]), [['a', true], ['c', false]]);
    assert.equal(avisosSinLeer(vistos), 1);
    assert.deepEqual(aplicarLeidos(avisos, null).map(a => a.leido), [false, false, false]);
    assert.equal(textoContadorAvisos(0), '');
    assert.equal(textoContadorAvisos(3), '3');
    assert.equal(textoContadorAvisos(120), '99+');
});

test('campana (todos los roles): tocar marca como leído y lleva; «Marcar como leída», X y «Marcar todas»', () => {
    const js = leer('frontend/js/diseno.js');
    assert.match(js, /campana\.setAttribute\('data-bs-auto-close', 'outside'\)/);
    assert.match(js, /from\('avisos_leidos'\)\.select\('clave, leido_en, descartado_en'\)\.in\('clave', claves\)/);
    assert.match(js, /avisosActuales = aplicarLeidos\(avisos, estados\)/);
    assert.match(js, /supabase\.rpc\('marcar_avisos_leidos', \{ p_claves: pendientes \}\)/);
    assert.match(js, /supabase\.rpc\('descartar_aviso', \{ p_clave: clave \}\)/);
    assert.match(js, /'Marcar todas como leídas'/);
    assert.match(js, /'Marcar como leída'/);
    assert.match(js, /quitar\.setAttribute\('aria-label', `Descartar el aviso: \$\{aviso\.texto\}`\)/);
    // Al tocarlo: se marca y luego se va a su pantalla (aunque la base tarde).
    assert.match(js, /const listo = marcarLeidos\(\[aviso\.clave\]\);/);
    assert.match(js, /Promise\.race\(\[listo, new Promise\(r => setTimeout\(r, 1000\)\)\]\)\.then\(ir, ir\)/);
    // Sigue armándose con createElement y textContent.
    assert.doesNotMatch(js, /\.innerHTML\s*=/);
});

test('migración avisos_leidos: tabla con RLS (cada uno los suyos), mis_avisos por caso y funciones seguras', () => {
    const sql = leer(MIG_AVISOS);
    assert.match(sql, /^begin;/m);
    assert.match(sql, /^commit;/m);
    assert.match(sql, /create table if not exists public\.avisos_leidos \(\s+usuario_id uuid not null default auth\.uid\(\)/);
    assert.match(sql, /leido_en timestamptz not null default now\(\),\s+descartado_en timestamptz,\s+primary key \(usuario_id, clave\)/);
    assert.match(sql, /alter table public\.avisos_leidos enable row level security;/);
    for (const accion of ['select', 'insert', 'update', 'delete']) {
        assert.match(sql, new RegExp(`on public\\.avisos_leidos for ${accion} to authenticated`), accion);
    }
    assert.equal((sql.match(/usuario_id = \(select auth\.uid\(\)\)/g) ?? []).length, 5);
    assert.doesNotMatch(sql, /to anon/);

    // mis_avisos(): se vuelve a crear con la clave y el caso.
    assert.match(sql, /drop function if exists public\.mis_avisos\(\);/);
    assert.match(sql, /returns table \(codigo text, nivel text, mensaje text, cantidad integer, clave text, ref_id uuid\)/);
    assert.match(sql, /'compra_sin_comprobante:' \|\| c\.id::text, c\.id/);
    // Un comprobante nuevo de la misma compra es un aviso nuevo.
    assert.match(sql, /'comprobante_por_aprobar:' \|\| c\.id::text \|\| ':'\s+\|\| coalesce\(floor\(extract\(epoch from c\.comprobante_subido_en\)\)::bigint, 0\)::text/);
    assert.match(sql, /'cuenta_pago_faltante:' \|\| c\.id::text/);
    assert.match(sql, /'destacadas_vencidas:' \|\| v_coop\.id::text \|\| ':' \|\| to_char\(v_coop\.destacadas_hasta, 'YYYY-MM-DD'\)/);

    // Marcar y descartar: con la RLS (security invoker), solo auth.uid() y la clave revisada.
    for (const funcion of ['marcar_avisos_leidos(p_claves text[])', 'descartar_aviso(p_clave text)']) {
        const inicio = sql.indexOf(`function public.${funcion}`);
        const cuerpo = sql.slice(inicio, sql.indexOf('$$;', inicio));
        assert.ok(inicio > 0, funcion);
        assert.match(cuerpo, /security invoker\s+set search_path = ''/, funcion);
        assert.match(cuerpo, /v_usuario uuid := auth\.uid\(\)/, funcion);
        assert.match(cuerpo, /'\^\[a-z_\]\+\(:\[A-Za-z0-9_\.-\]\+\)\{0,3\}\$'/, funcion);
    }
    assert.match(sql, /grant execute on function public\.marcar_avisos_leidos\(text\[\]\) to authenticated;/);
    assert.match(sql, /grant execute on function public\.descartar_aviso\(text\) to authenticated;/);
    assert.match(sql, /grant execute on function public\.mis_avisos\(\) to authenticated;/);
});

/* ---------- 4. Ventas por la aplicación ---------- */

test('historial de ventas: canal, estado y fechas; quién aprobó o vendió; tarifas', () => {
    const html = leer('frontend/pages/oficinista/historial.html');
    const js = leer('frontend/pages/oficinista/historial.js');
    assert.match(html, /<select id="filtroCanal" class="form-select">[\s\S]*?value="OFICINA">Ventanilla<[\s\S]*?value="APP">Aplicación<[\s\S]*?value="EN_RUTA">En ruta</);
    assert.match(html, />Canal \(opcional\)</);
    assert.match(js, /supabase\.rpc\('historial_ventas', \{\s+p_cooperativa_id: cooperativa\.id,\s+p_canal: \$\('filtroCanal'\)\.value \|\| null,/);
    assert.match(js, /textoResponsable\(venta\.responsable\)/);
    assert.match(js, /nodoTarifa\(detalleTarifa\(b, \{ tipos, precioNormal: v\.precio \}\), 'mp-tarifa small'\)/);
    // Desde el panel: ?canal=APP&hoy=1.
    assert.match(js, /if \(CANALES\[parametros\.get\('canal'\)\]\) \$\('filtroCanal'\)\.value = parametros\.get\('canal'\)/);
});

test('historial de ventas: textos del canal, de quién y lo aprobado por canal', async () => {
    const { textoCanal, textoResponsable, resumenPorCanal } = await import('../frontend/js/panelOficinista.js');
    assert.equal(textoCanal('APP'), 'Aplicación');
    assert.equal(textoCanal('OFICINA'), 'Ventanilla');
    assert.equal(textoCanal('EN_RUTA'), 'En ruta');
    assert.equal(textoResponsable({ accion: 'Aprobó', nombre: 'Ana Pérez' }), 'Aprobó: Ana Pérez');
    assert.equal(textoResponsable({ accion: 'Vendió', nombre: null }), 'Vendió: sin registro');
    assert.equal(textoResponsable(null), '');
    assert.deepEqual(resumenPorCanal({ APP: { ventas: 2, total: 19 } }), [
        { origen: 'OFICINA', texto: 'Ventanilla', ventas: 0, total: '$0.00' },
        { origen: 'APP', texto: 'Aplicación', ventas: 2, total: '$19.00' },
        { origen: 'EN_RUTA', texto: 'En ruta', ventas: 0, total: '$0.00' }
    ]);
});

test('panel del oficinista: «Ventas en la aplicación» de hoy (boletos aprobados hoy)', async () => {
    const { cifrasOficinista } = await import('../frontend/js/panelOficinista.js');
    assert.deepEqual(cifrasOficinista({ app_boletos: 3, app_total: 23.75 }).aplicacion, { valor: '$23.75', detalle: '3 boletos aprobados' });
    assert.deepEqual(cifrasOficinista({ app_boletos: 1, app_total: 4.75 }).aplicacion, { valor: '$4.75', detalle: '1 boleto aprobado' });
    assert.deepEqual(cifrasOficinista(undefined).aplicacion, { valor: '$0.00', detalle: '0 boletos aprobados' });
    assert.match(leer('frontend/js/inicioOficinista.js'), /ponerCifra\('Aplicacion', c\.aplicacion\)/);
});

test('migración historial_ventas: personal de la cooperativa, filtros revisados, quién y tarifas', () => {
    const sql = leer(MIG_VENTAS);
    assert.match(sql, /^begin;/m);
    assert.match(sql, /^commit;/m);
    const inicio = sql.indexOf('function public.historial_ventas(');
    const cuerpo = sql.slice(inicio, sql.indexOf('$$;', inicio));
    assert.match(cuerpo, /security definer\s+set search_path = ''/);
    assert.match(cuerpo, /coalesce\(public\.rol_actual\(\), ''\) not in \('oficinista', 'cooperativa'\)\s+or not public\.es_de_mi_cooperativa\(p_cooperativa_id\)/);
    assert.match(cuerpo, /v_canal not in \('APP', 'OFICINA', 'EN_RUTA'\)/);
    assert.match(cuerpo, /coalesce\(co\.validado_en, co\.creado_en\) as momento/);
    assert.match(cuerpo, /'accion', case when p\.estado = 'aprobada' then 'Aprobó' else 'Rechazó' end/);
    assert.match(cuerpo, /'accion', 'Vendió'/);
    assert.match(cuerpo, /'accion', 'Cobró en ruta'/);
    assert.match(cuerpo, /'tipo_nombre', tp\.nombre,\s+'descuento', tp\.descuento,\s+'precio', bo\.precio,\s+'precio_normal', v\.precio/);
    assert.match(sql, /grant execute on function public\.historial_ventas\(uuid, text, text, date, date\) to authenticated;/);
    assert.doesNotMatch(sql, /\b(insert into|update public\.|delete from)\b/i, 'solo lectura');

    // Panel del oficinista: compras de la aplicación aprobadas HOY.
    const panel = sql.slice(sql.indexOf('function public.resumen_panel_oficinista'));
    assert.match(panel, /and co\.origen = 'APP'\s+and co\.estado = 'aprobada'\s+and bo\.estado in \('emitido', 'abordado'\)\s+and \(coalesce\(co\.validado_en, co\.creado_en\) at time zone 'America\/Guayaquil'\)::date = v_hoy;/);
    assert.match(panel, /'app_boletos', v_app\.boletos,\s+'app_total', v_app\.total,/);
    // Lo de antes sigue igual.
    assert.match(panel, /'ventanilla_boletos', v_ventanilla\.boletos/);
    assert.match(panel, /'en_ruta_total', v_en_ruta\.total/);
});

test('las ventas de la aplicación ya cuentan en el gerente, los reportes, el despacho y el viaje del chofer', () => {
    // Panel del gerente: la venta cuenta el día en que se aprobó, de cualquier canal.
    const gerente = leer('supabase/migrations/20261208090000_resumen_panel_gerente.sql');
    assert.match(gerente, /\(coalesce\(co\.validado_en, co\.creado_en\) at time zone 'America\/Guayaquil'\)::date = v_hoy/);
    // Reportes: todos los boletos emitidos o abordados de compras aprobadas (agrupa por origen).
    const reporte = leer('supabase/migrations/20261201090000_redaccion_mensajes.sql');
    const r = reporte.slice(reporte.indexOf('function public.reporte_cooperativa'), reporte.indexOf('function public.usuarios_para_admin'));
    assert.match(r, /and co\.estado = 'aprobada'\s+and bo\.estado in \('emitido', 'abordado'\)/);
    assert.match(r, /from vendidos group by origen/);
    // Despacho y viaje del chofer: todos los boletos no anulados, sin filtrar por canal.
    const despacho = leer('supabase/migrations/20261123090000_operacion_oficina.sql');
    assert.match(despacho, /where bo\.viaje_id = v\.id and bo\.estado <> 'anulado'/);
    const bus = leer('supabase/migrations/20261126090000_app_usuario_bus.sql');
    const mapa = bus.slice(bus.indexOf('function public.mapa_del_viaje'));
    assert.match(mapa, /bo\.estado in \('reservado', 'emitido', 'abordado'\)/);
    // «Por abordar» = boletos emitidos (los de la aplicación quedan emitidos al aprobar).
    assert.match(leer('frontend/js/reglasOperacion.js'), /porAbordar: contar\('emitido'\)/);
    assert.match(leer('supabase/migrations/20261104000100_compras_boletos_pagos.sql'), /update public\.boletos\s+set estado = 'emitido',/);
});
