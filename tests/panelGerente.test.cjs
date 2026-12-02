// Ejecutar: node --test tests/panelGerente.test.cjs
// Panel del gerente rediseñado (cambio 12): configuración, cifras de hoy,
// viajes de hoy, avisos y la migración resumen_panel_gerente.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const cargar = () => import('../frontend/js/panelGerente.js');
const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');
const MIGRACION = 'supabase/migrations/20261208090000_resumen_panel_gerente.sql';

const nada = {
    grupos: 0, plantillas: 0, oficinistas_activos: 0, usuarios_bus_activos: 0,
    buses: 0, buses_sin_plantilla: [], frecuencias: 0, cuenta_pago: false, hojas_desde_hoy: 0
};
const todo = {
    grupos: 2, plantillas: 1, oficinistas_activos: 1, usuarios_bus_activos: 2,
    buses: 3, buses_sin_plantilla: [], frecuencias: 4, cuenta_pago: true, hojas_desde_hoy: 12
};

/* ---------- Encabezado ---------- */

test('saludo con el nombre del gerente (no el de la cooperativa) y la fecha larga', async () => {
    const { saludoGerente, fechaLarga } = await cargar();
    assert.equal(saludoGerente({ nombres: 'María José', apellidos: 'Loor' }), 'Hola, María');
    assert.equal(saludoGerente({ nombres: '' }, 'gerente@flota.ec'), 'Hola, gerente');
    assert.equal(fechaLarga('2026-11-29'), 'domingo, 29 de noviembre');
    assert.equal(fechaLarga(''), '');
});

/* ---------- Configuración (cambio 12: 6 pasos) ---------- */

test('pasosConfiguracion: 7 pasos en orden (grupos → plantillas → personal → buses → frecuencias → cuenta → hoja) y cuáles están hechos', async () => {
    const { pasosConfiguracion, ORDEN_PASOS } = await cargar();
    const pasos = pasosConfiguracion({ ...nada, grupos: 1, plantillas: 2 });
    assert.deepEqual(pasos.map(p => p.id), ['grupos', 'plantillas', 'personal', 'buses', 'frecuencias', 'cuenta', 'hoja']);
    assert.deepEqual(ORDEN_PASOS, pasos.map(p => p.id));
    assert.deepEqual(pasos.map(p => p.hecho), [true, true, false, false, false, false, false]);
    for (const p of pasos) {
        assert.ok(p.titulo && p.icono && p.href && p.boton && p.siguiente && p.texto, p.id);
    }
});

test('pasoActual: el primero sin hacer (no repite un paso ya hecho)', async () => {
    const { pasosConfiguracion, pasoActual } = await cargar();
    assert.equal(pasoActual(pasosConfiguracion(nada)).id, 'grupos');
    assert.equal(pasoActual(pasosConfiguracion({ ...nada, grupos: 1 })).id, 'plantillas');
    assert.equal(pasoActual(pasosConfiguracion({ ...nada, grupos: 1, plantillas: 1 })).id, 'personal');
    assert.equal(pasoActual(pasosConfiguracion({ ...todo, hojas_desde_hoy: 0 })).id, 'hoja');
    assert.equal(pasoActual(pasosConfiguracion(todo)), null);
});

test('paso «Personal»: 1 oficinista activo y 1 usuario bus activo; dice qué falta y abre ese formulario', async () => {
    const { pasosConfiguracion, faltaPersonal } = await cargar();
    const personal = datos => pasosConfiguracion(datos).find(p => p.id === 'personal');

    const sinNadie = personal({ ...todo, oficinistas_activos: 0, usuarios_bus_activos: 0 });
    assert.equal(sinNadie.hecho, false);
    assert.equal(sinNadie.siguiente, 'Crea tu primer oficinista.');
    assert.equal(sinNadie.boton, 'Crear oficinista');
    assert.equal(sinNadie.href, 'personal.html#nuevo-oficinista');

    const sinBus = personal({ ...todo, oficinistas_activos: 1, usuarios_bus_activos: 0 });
    assert.equal(sinBus.hecho, false);
    assert.equal(sinBus.siguiente, 'Crea tu primer usuario bus.');
    assert.equal(sinBus.boton, 'Crear usuario bus');
    assert.equal(sinBus.href, 'personal.html#nuevo-bus');

    const sinOficinista = personal({ ...todo, oficinistas_activos: 0, usuarios_bus_activos: 3 });
    assert.equal(sinOficinista.href, 'personal.html#nuevo-oficinista');

    assert.equal(personal(todo).hecho, true);
    assert.equal(faltaPersonal(todo), null);
    assert.equal(faltaPersonal({ oficinistas_activos: 2, usuarios_bus_activos: 0 }), 'bus');

    // Sin los datos nuevos (migración 20261208110000 sin aplicar) no se exige.
    const { oficinistas_activos, usuarios_bus_activos, ...antiguo } = todo;
    assert.equal(faltaPersonal(antiguo), null);
    assert.equal(personal(antiguo).hecho, true);
});

test('«Buses»: hecho con al menos un bus con plantilla; si ninguno la tiene, dice cuáles', async () => {
    const { pasosConfiguracion, pasoActual } = await cargar();
    const ninguno = pasosConfiguracion({ ...todo, buses: 2, buses_sin_plantilla: ['PBA-1234', 'PBB-5678'], hojas_desde_hoy: 0 });
    const buses = ninguno.find(p => p.id === 'buses');
    assert.equal(buses.hecho, false);
    assert.equal(pasoActual(ninguno).id, 'buses');
    assert.match(buses.siguiente, /PBA-1234, PBB-5678/);
    assert.equal(buses.boton, 'Revisar buses');

    // Uno con plantilla basta (aunque otro no la tenga).
    const uno = pasosConfiguracion({ ...todo, buses: 2, buses_sin_plantilla: ['PBB-5678'] });
    assert.equal(uno.find(p => p.id === 'buses').hecho, true);
});

test('pasos bloqueados muestran su motivo (y dejan de estarlo al hacerse)', async () => {
    const { pasosConfiguracion } = await cargar();
    const motivoBuses = datos => pasosConfiguracion(datos).find(p => p.id === 'buses').motivo;
    assert.equal(motivoBuses(nada), 'Primero crea un grupo y una plantilla.');
    assert.equal(motivoBuses({ ...nada, plantillas: 1 }), 'Primero crea un grupo de bus.');
    assert.equal(motivoBuses({ ...nada, grupos: 1 }), 'Primero crea una plantilla de asientos.');

    const pasos = pasosConfiguracion(nada);
    assert.equal(pasos.find(p => p.id === 'buses').bloqueado, true);
    const hoja = pasos.find(p => p.id === 'hoja');
    assert.equal(hoja.bloqueado, true);
    assert.match(hoja.motivo, /buses con plantilla y al menos una frecuencia/);
    for (const id of ['grupos', 'plantillas', 'personal', 'frecuencias']) {
        assert.equal(pasos.find(p => p.id === id).bloqueado, false, id);
    }

    const listos = pasosConfiguracion(todo);
    assert.ok(listos.every(p => !p.bloqueado && !p.motivo));
});

test('mostrarConfiguracion: se oculta cuando los 7 pasos están hechos', async () => {
    const { pasosConfiguracion, mostrarConfiguracion, avanceConfiguracion } = await cargar();
    assert.equal(mostrarConfiguracion(pasosConfiguracion(nada)), true);
    assert.equal(mostrarConfiguracion(pasosConfiguracion({ ...todo, frecuencias: 0 })), true);
    assert.equal(mostrarConfiguracion(pasosConfiguracion({ ...todo, usuarios_bus_activos: 0 })), true);
    assert.equal(mostrarConfiguracion(pasosConfiguracion(todo)), false);

    assert.deepEqual(avanceConfiguracion(pasosConfiguracion({ ...nada, grupos: 1, plantillas: 1 })),
        { hechos: 2, total: 7, texto: '2 de 7', porcentaje: 29 });
});

test('paso «Cuenta para transferencias» (cambio 12): obligatorio, antes de la hoja de ruta y lleva al formulario', async () => {
    const { pasosConfiguracion, pasoActual, mostrarConfiguracion, tieneCuentaPago } = await cargar();
    const cuenta = datos => pasosConfiguracion(datos).find(p => p.id === 'cuenta');

    // Mientras falte, el panel lo muestra como pendiente aunque lo demás esté hecho.
    const sinCuenta = { ...todo, cuenta_pago: false };
    assert.equal(cuenta(sinCuenta).hecho, false);
    assert.equal(pasoActual(pasosConfiguracion(sinCuenta)).id, 'cuenta');
    assert.equal(mostrarConfiguracion(pasosConfiguracion(sinCuenta)), true);
    assert.equal(cuenta(sinCuenta).titulo, 'Cuenta para transferencias');
    assert.equal(cuenta(sinCuenta).href, 'mi-cooperativa.html#formCuenta');
    assert.equal(cuenta(sinCuenta).boton, 'Registrar cuenta');
    assert.equal(cuenta(todo).hecho, true);

    // Antes de la hoja de ruta: con la hoja se empieza a vender.
    const ids = pasosConfiguracion(todo).map(p => p.id);
    assert.equal(ids.indexOf('cuenta'), ids.indexOf('hoja') - 1);
    assert.equal(ids.indexOf('cuenta'), ids.indexOf('frecuencias') + 1);

    // Sin el dato (migración sin aplicar) no se exige.
    assert.equal(tieneCuentaPago({}), true);
    assert.equal(tieneCuentaPago({ cuenta_pago: false }), false);
    assert.equal(tieneCuentaPago({ cuenta_pago: null }), false);
});

test('estadoChip: ✓ hecho, ● actual, ○ pendiente', async () => {
    const { pasosConfiguracion, pasoActual, estadoChip } = await cargar();
    const pasos = pasosConfiguracion({ ...nada, grupos: 1 });
    const actual = pasoActual(pasos);
    assert.deepEqual(pasos.map(p => estadoChip(p, actual)), ['hecho', 'actual', 'pendiente', 'pendiente', 'pendiente', 'pendiente', 'pendiente']);
});

/* ---------- Cifras de hoy ---------- */

test('formato de las cifras: enteros con miles, dinero y fecha corta', async () => {
    const { formatoEntero, fechaCorta } = await cargar();
    assert.equal(formatoEntero(0), '0');
    assert.equal(formatoEntero(null), '0');
    assert.equal(formatoEntero(1234), '1,234');
    assert.equal(formatoEntero(-3), '0');
    assert.equal(fechaCorta('2026-12-06'), '06/12');
    assert.equal(fechaCorta(null), '');
});

test('cifrasDeHoy: 5 tarjetas en orden, los ceros se muestran y cada una lleva a su página', async () => {
    const { cifrasDeHoy } = await cargar();
    const ceros = cifrasDeHoy({ viajes: 0, boletos_vendidos: 0, ingresos: 0, comprobantes_por_aprobar: 0, hoja_ruta_hasta: null });
    assert.deepEqual(ceros.map(c => c.id), ['viajes', 'boletos', 'ingresos', 'comprobantes', 'hoja']);
    assert.deepEqual(ceros.map(c => c.valor), ['0', '0', '$0.00', '0', 'Sin días']);
    assert.ok(ceros.every(c => c.href && c.icono && c.etiqueta));

    const llenas = cifrasDeHoy({ viajes: 8, boletos_vendidos: 1250, ingresos: 3125.5, comprobantes_por_aprobar: 3, hoja_ruta_hasta: '2026-12-06' });
    assert.deepEqual(llenas.map(c => c.valor), ['8', '1,250', '$3,125.50', '3', '06/12']);
    assert.equal(llenas.find(c => c.id === 'hoja').etiqueta, 'Hoja de ruta hasta');
    assert.equal(llenas.find(c => c.id === 'viajes').href, '#viajesHoy');
    assert.equal(llenas.find(c => c.id === 'hoja').href, '../frecuencias/hoja-ruta.html');
    // Sin datos (falló la consulta o no llegaron): todo en 0.
    assert.deepEqual(cifrasDeHoy(undefined).map(c => c.valor), ['0', '0', '$0.00', '0', 'Sin días']);
});

/* ---------- Viajes de hoy ---------- */

test('viajesDeHoy: hora, ruta, bus, usuario bus (o «Sin asignar») y estado; máximo 6', async () => {
    const { viajesDeHoy } = await cargar();
    const viaje = (i, extra = {}) => ({
        id: `v${i}`, hora: `0${i}:30:00`, origen: 'Ambato', destino: 'Quito', estado_operativo: 'programado',
        bus: { numero_interno: String(10 + i), placa: `PBA-12${i}0` }, usuario_bus: null, ...extra
    });
    const lista = [
        viaje(1, { usuario_bus: { nombres: 'Luis Alberto', apellidos: 'Álvarez Mora' }, estado_operativo: 'en_curso' }),
        ...[2, 3, 4, 5, 6, 7, 8].map(i => viaje(i))
    ];
    const r = viajesDeHoy(lista);
    assert.equal(r.filas.length, 6);
    assert.equal(r.total, 8);
    assert.equal(r.resto, 2);
    assert.deepEqual(r.filas[0], {
        id: 'v1', hora: '01:30', ruta: 'Ambato → Quito', bus: '11 (PBA-1210)', usuario: 'Luis Álvarez',
        sinUsuario: false, estado: { texto: 'En curso', clase: 'text-bg-primary' }
    });
    assert.equal(r.filas[1].usuario, 'Sin asignar');
    assert.equal(r.filas[1].sinUsuario, true);
    assert.equal(r.filas[1].estado.texto, 'Programado');
    assert.deepEqual(viajesDeHoy([]), { filas: [], total: 0, resto: 0 });
    assert.deepEqual(viajesDeHoy(null), { filas: [], total: 0, resto: 0 });
});

/* ---------- Avisos ---------- */

test('armarAvisos: une mis_avisos y la hoja de ruta, del más grave al más leve', async () => {
    const { armarAvisos } = await cargar();
    const avisos = armarAvisos(
        [
            { codigo: 'comprobantes_por_aprobar', nivel: 'info', mensaje: 'Hay 3 comprobantes de pago por aprobar.', cantidad: 3 },
            { codigo: 'destacadas_vencidas', nivel: 'warning', mensaje: 'Tu periodo de destacadas venció.', cantidad: 1 }
        ],
        [
            { nombre: 'Cómodos', aviso_hoja_ruta: 'Faltan buses para cubrir las frecuencias.', aviso_hoja_ruta_en: '2026-11-29T07:00:00Z' },
            { nombre: 'Sin aviso', aviso_hoja_ruta: '  ' }
        ]
    );
    assert.deepEqual(avisos.map(a => a.nivel), ['danger', 'warning', 'info']);

    const hoja = avisos[0];
    // Cambio 12 (campana): título corto y detalle sin repetir la frase.
    assert.equal(hoja.titulo, 'Hoja de ruta sin generar');
    assert.equal(hoja.detalle, 'Grupo Cómodos: Faltan buses para cubrir las frecuencias.');
    assert.equal(hoja.momento, '2026-11-29T07:00:00Z');
    assert.equal((hoja.texto.match(/hoja de ruta/gi) ?? []).length, 1);
    assert.equal(avisos.find(a => a.id === 'comprobantes_por_aprobar').titulo, 'Comprobante por aprobar');
    assert.equal(hoja.href, '../frecuencias/hoja-ruta.html');
    // Cambio 12: para la campana del marco (diseno.js), la ruta relativa a pages/ y el color del icono.
    assert.equal(hoja.ruta, 'frecuencias/hoja-ruta.html');
    assert.equal(hoja.color, 'text-danger');
    assert.equal(hoja.enlace, 'Ir a la hoja de ruta');
    assert.equal(hoja.icono, 'exclamation-octagon');
    assert.equal(hoja.clase, 'mp-aviso--peligro');

    const pagos = avisos.find(a => a.id === 'comprobantes_por_aprobar');
    assert.equal(pagos.href, '../cooperativa/reportes.html');
    assert.equal(pagos.enlace, 'Ver pagos');
    assert.equal(pagos.icono, 'info-circle');
    assert.equal(avisos.find(a => a.id === 'destacadas_vencidas').href, '../cooperativa/publicidad.html');
    assert.equal(avisos.find(a => a.id === 'destacadas_vencidas').enlace, 'Ver publicidad');
    assert.equal(pagos.ruta, 'cooperativa/reportes.html');

    // El oficinista: el enlace de su rol (validar pagos).
    const oficinista = armarAvisos([{ codigo: 'comprobantes_por_aprobar', nivel: 'info', mensaje: 'x' }], [], 'oficinista');
    assert.equal(oficinista[0].ruta, 'oficinista/validar-pagos.html');
});

test('armarAvisos: sin avisos queda vacío («No tienes avisos») y tolera datos raros', async () => {
    const { armarAvisos } = await cargar();
    assert.deepEqual(armarAvisos([], []), []);
    assert.deepEqual(armarAvisos(null, undefined), []);
    const raro = armarAvisos([{ codigo: 'otro', nivel: 'grave', mensaje: 'Algo' }], []);
    assert.equal(raro[0].nivel, 'info');
    assert.equal(raro[0].href, null);
});

/* ---------- Página ---------- */

test('página: encabezado, configuración (x de 6), cifras y viajes de hoy a todo el ancho; sin avisos ni accesos', () => {
    const html = leer('frontend/pages/cooperativa/index.html');
    for (const id of ['franjaTitulo', 'franjaLogo', 'franjaUsuario', 'franjaRol', 'fechaHoy', 'btnVerAsistente', 'configuracion', 'chipsPasos',
        'avanceBarra', 'siguientePaso', 'btnSiguientePaso', 'cifrasHoy', 'listaViajesHoy', 'sinViajesHoy', 'modalAsistente']) {
        assert.match(html, new RegExp(`id="${id}"`), id);
    }
    // Cambio 12: los avisos solo en la campana; sin accesos rápidos.
    for (const quitado of ['id="listaAvisos"', 'id="todoEnOrden"', 'id="tituloAvisos"', 'id="tituloAccesos"', 'Accesos rápidos',
        'id="hero"', 'id="listaPasos"', '>Gestión<', 'id="avisosHojaRuta"']) {
        assert.ok(!html.includes(quitado), quitado);
    }
    // «Viajes de hoy» a todo el ancho (sin la columna de avisos) y sin enlace a Despacho.
    assert.match(html, /<section id="viajesHoy" class="mp-tarjeta mb-4" aria-labelledby="tituloViajesHoy">/);
    assert.doesNotMatch(html, /enlaceDespacho|despacho\.html/);
    assert.doesNotMatch(html, /col-lg-7/);
    assert.match(html, /aria-valuemax="6"/);
    // Configuración oculta hasta saber si falta algo; un solo botón para el siguiente paso.
    assert.match(html, /<section id="configuracion"[^>]*hidden>/);
    assert.equal((html.match(/id="btnSiguientePaso"/g) ?? []).length, 1);
    // Esqueletos mientras carga (no «Cargando…» en cada caja).
    assert.ok((html.match(/mp-esqueleto/g) ?? []).length >= 6);
    assert.doesNotMatch(html, /Cargando/);
    // Encabezados en orden: un h1 y después h2.
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
    assert.doesNotMatch(html.slice(0, html.indexOf('id="modalAsistente"')), /<h3\b/);
    assert.doesNotMatch(html, /Comprar boletos|index\.html#buscar|cliente\/buscar\.html/);
    assert.match(html, /<script type="module" src="\.\.\/\.\.\/js\/inicioGerente\.js"><\/script>/);
});

test('inicioGerente: una consulta de resumen, despacho de hoy y colores; los avisos ya no se piden aquí', () => {
    const js = leer('frontend/js/inicioGerente.js');
    assert.match(js, /rpc\('resumen_panel_gerente', \{ p_cooperativa_id: coop\.id \}\)/);
    assert.match(js, /rpc\('despacho_del_dia', \{ p_cooperativa_id: coop\.id \}\)/);
    assert.match(js, /rpc\('mi_cooperativa_marca'\)/);
    assert.doesNotMatch(js, /mis_avisos|armarAvisos|pintarAvisos/);
    assert.match(js, /exigirRoles\(\['cooperativa'\]\)/);
    // Cambio 12: franja con la cooperativa, el gerente y «Gerente» (franjaPanel.js).
    assert.match(js, /pintarFranja\(datosFranja\(\{ rol: 'cooperativa', perfil, cooperativa: coop \}\)\)/);
    assert.match(js, /tintaSobreBlanco\(primario\)/);
    // Los pasos bloqueados dicen su motivo al pasar el mouse.
    assert.match(js, /if \(paso\.bloqueado && paso\.motivo\) li\.title = paso\.motivo;/);
    // El asistente usa los mismos pasos del resumen.
    assert.match(js, /void iniciarAsistente\(coop\.id, datosResumen\?\.pasos\)/);
    // Sin innerHTML.
    assert.doesNotMatch(js, /innerHTML/);
});

/* ---------- Campana (cambio 12): el único lugar de los avisos ---------- */

test('campana del marco: mis_avisos + avisos de la hoja de ruta, con armarAvisos (sin duplicar la lógica)', () => {
    const js = leer('frontend/js/diseno.js');
    assert.match(js, /import \{ armarAvisos, aplicarLeidos, avisosSinLeer, horaRelativa, textoContadorAvisos \} from '\.\/panelGerente\.js'/);
    assert.match(js, /supabase\.rpc\('mis_avisos'\)/);
    assert.match(js, /from\('grupos_bus'\)\.select\('id, nombre, aviso_hoja_ruta, aviso_hoja_ruta_en'\)\.not\('aviso_hoja_ruta', 'is', null\)/);
    assert.match(js, /const ROLES_HOJA_RUTA = \['cooperativa', 'oficinista'\]/);
    assert.match(js, /armarAvisos\(propios\.data \?\? \[\], grupos\.error \? \[\] : grupos\.data \?\? \[\], rol\)/);
    // Cambio 12 (corrección 1): el número cuenta solo los no leídos; lista completa con icono y color.
    assert.match(js, /const contador = textoContadorAvisos\(sinLeer\)/);
    assert.match(js, /el\('span', 'mp-contador', contador\)/);
    assert.match(js, /circulo\.appendChild\(icono\(aviso\.icono\)\)/);
    assert.match(js, /vacio\.append\(icono\('bell-slash'\), el\('p', '', 'No tienes avisos'\)\)/);
    assert.doesNotMatch(js, /const iconos = \{ danger:/, 'sin su propia tabla de iconos');
});

/* ---------- Migración ---------- */

test('migración resumen_panel_gerente: una transacción, solo el gerente de esa cooperativa', () => {
    const sql = leer(MIGRACION);
    assert.match(sql, /^begin;/m);
    assert.match(sql, /^commit;/m);
    assert.match(sql, /notify pgrst, 'reload schema';/);
    assert.match(sql, /create or replace function public\.resumen_panel_gerente\(p_cooperativa_id uuid\)/);
    assert.match(sql, /security definer\s+set search_path to ''/);
    assert.match(sql, /public\.rol_actual\(\) is distinct from 'cooperativa' or not public\.es_de_mi_cooperativa\(p_cooperativa_id\)/);
    assert.match(sql, /revoke all on function public\.resumen_panel_gerente\(uuid\) from public, anon, authenticated;/);
    assert.match(sql, /grant execute on function public\.resumen_panel_gerente\(uuid\) to authenticated;/);
    // Solo lee: no cambia tablas.
    assert.doesNotMatch(sql.replace(/^\s*--.*$/gm, ''), /\b(insert|update|delete)\s/i);
});

test('migración: devuelve los pasos, las cifras de hoy y los avisos de la hoja de ruta', () => {
    const sql = leer(MIGRACION);
    for (const clave of ['grupos', 'plantillas', 'buses', 'buses_sin_plantilla', 'frecuencias', 'hojas_desde_hoy',
        'viajes', 'boletos_vendidos', 'ingresos', 'comprobantes_por_aprobar', 'hoja_ruta_hasta', 'avisos_hoja_ruta']) {
        assert.match(sql, new RegExp(`'${clave}'`), clave);
    }
    // Vendidos hoy: compras aprobadas, boletos pagados, fecha de venta en hora de Ecuador.
    assert.match(sql, /co\.estado = 'aprobada'\s+and bo\.estado in \('emitido', 'abordado'\)\s+and \(coalesce\(co\.validado_en, co\.creado_en\) at time zone 'America\/Guayaquil'\)::date = v_hoy/);
    // Ingresos en 0 si no hay ventas.
    assert.match(sql, /'ingresos', coalesce\(\(/);
});

/* ---------- Flujo entre pasos (solo la primera vez) ---------- */

test('pasoRecienCompletado: el paso que pasó de pendiente a hecho y cuál sigue (las reglas del panel)', async () => {
    const { pasosConfiguracion, pasoRecienCompletado } = await cargar();
    const antes = pasosConfiguracion(nada);
    const despues = pasosConfiguracion({ ...nada, grupos: 1 });
    const r = pasoRecienCompletado(antes, despues);
    assert.equal(r.completado.id, 'grupos');
    assert.equal(r.siguiente.id, 'plantillas');

    // Plantillas → «Personal».
    const conPlantilla = pasoRecienCompletado(
        pasosConfiguracion({ ...nada, grupos: 1 }), pasosConfiguracion({ ...nada, grupos: 1, plantillas: 1 }));
    assert.deepEqual([conPlantilla.completado.id, conPlantilla.siguiente.id], ['plantillas', 'personal']);

    // Cambio 12: el primer usuario bus activo (ya había oficinista) completa «Personal»; sigue «Buses».
    const base = { ...nada, grupos: 1, plantillas: 1, oficinistas_activos: 1 };
    const personal = pasoRecienCompletado(pasosConfiguracion(base), pasosConfiguracion({ ...base, usuarios_bus_activos: 1 }));
    assert.deepEqual([personal.completado.id, personal.siguiente.id], ['personal', 'buses']);
    // Solo el oficinista todavía no completa «Personal».
    assert.equal(pasoRecienCompletado(
        pasosConfiguracion({ ...nada, grupos: 1, plantillas: 1 }), pasosConfiguracion(base)), null);

    // El primer bus con plantilla completa «Buses»; sigue «Frecuencias».
    const listos = { ...base, usuarios_bus_activos: 1 };
    const r2 = pasoRecienCompletado(pasosConfiguracion(listos), pasosConfiguracion({ ...listos, buses: 1 }));
    assert.deepEqual([r2.completado.id, r2.siguiente.id], ['buses', 'frecuencias']);

    // Un bus sin plantilla todavía no completa el paso.
    assert.equal(pasoRecienCompletado(
        pasosConfiguracion(listos),
        pasosConfiguracion({ ...listos, buses: 1, buses_sin_plantilla: ['PBA-1234'] })
    ), null);
});

test('pasoRecienCompletado: guardar otra vez en un paso ya hecho no avisa', async () => {
    const { pasosConfiguracion, pasoRecienCompletado } = await cargar();
    const antes = pasosConfiguracion({ ...nada, grupos: 1 });
    // Un segundo grupo: «Grupos» ya estaba hecho.
    assert.equal(pasoRecienCompletado(antes, pasosConfiguracion({ ...nada, grupos: 2 })), null);
    // Nada cambió.
    assert.equal(pasoRecienCompletado(antes, antes), null);
    // Datos raros.
    assert.equal(pasoRecienCompletado(null, antes), null);
});

test('el último paso completa la configuración; después ya no se avisa nunca más', async () => {
    const { pasosConfiguracion, pasoRecienCompletado, avisoSiguientePaso, idsAvisados, debeAvisarPaso, AVISO_COMPLETA } = await cargar();
    const casi = pasosConfiguracion({ ...todo, hojas_desde_hoy: 0 });
    const final = pasoRecienCompletado(casi, pasosConfiguracion(todo));
    assert.equal(final.completado.id, 'hoja');
    assert.equal(final.siguiente, null);
    assert.deepEqual(avisoSiguientePaso(final), {
        texto: '¡Listo! Tu cooperativa ya está configurada.', siguiente: null, inicio: { texto: 'Volver al inicio', href: 'index.html' }
    });
    assert.deepEqual(idsAvisados(final), ['hoja', AVISO_COMPLETA]);

    // Con la configuración ya completa antes de guardar: nada.
    assert.equal(pasoRecienCompletado(pasosConfiguracion(todo), pasosConfiguracion({ ...todo, grupos: 3 })), null);

    // Si un paso vuelve a pendiente (por ejemplo, se borró el único grupo) y se rehace:
    // una vez avisada la configuración completa, no se avisa nunca más.
    const otraVez = pasoRecienCompletado(pasosConfiguracion({ ...todo, grupos: 0 }), pasosConfiguracion(todo));
    assert.ok(otraVez);
    assert.equal(debeAvisarPaso(otraVez, [AVISO_COMPLETA]), false);
});

test('debeAvisarPaso: una sola vez por paso', async () => {
    const { pasosConfiguracion, pasoRecienCompletado, debeAvisarPaso, idsAvisados } = await cargar();
    const r = pasoRecienCompletado(pasosConfiguracion(nada), pasosConfiguracion({ ...nada, grupos: 1 }));
    assert.equal(debeAvisarPaso(r, []), true);
    assert.deepEqual(idsAvisados(r), ['grupos']);
    // Se borró el grupo y se creó otro: ya se avisó, no se repite.
    assert.equal(debeAvisarPaso(r, ['grupos']), false);
    assert.equal(debeAvisarPaso(null, []), false);
});

test('avisoSiguientePaso: «¡Listo! Siguiente: {paso} →» con enlace al siguiente paso y «Volver al inicio»', async () => {
    const { pasosConfiguracion, pasoRecienCompletado, avisoSiguientePaso } = await cargar();
    const r = pasoRecienCompletado(pasosConfiguracion({ ...nada, grupos: 1 }), pasosConfiguracion({ ...nada, grupos: 1, plantillas: 1 }));
    assert.deepEqual(avisoSiguientePaso(r), {
        texto: '¡Listo!',
        siguiente: { texto: 'Siguiente: Personal →', href: 'personal.html#nuevo-oficinista' },
        inicio: { texto: 'Volver al inicio', href: 'index.html' }
    });
});

test('siguientePaso.js: aviso que se cierra (no bloquea), recuerda lo avisado y solo para el gerente', () => {
    const js = leer('frontend/js/siguientePaso.js');
    assert.match(js, /if \(rol !== 'cooperativa'\) return null;/);
    assert.match(js, /rpc\('resumen_panel_gerente', \{ p_cooperativa_id: cooperativaId \}\)/);
    assert.match(js, /pasoRecienCompletado\(estado\.pasos, despues\)/);
    assert.match(js, /debeAvisarPaso\(resultado, leerAvisados\(estado\.cooperativaId\)\)/);
    assert.match(js, /window\.localStorage\.setItem\(claveAvisados\(cooperativaId\)/);
    assert.match(js, /cerrar\.addEventListener\('click', \(\) => caja\.remove\(\)\)/);
    assert.match(js, /setAttribute\('role', 'status'\)/);
    assert.doesNotMatch(js, /bootstrap\.Modal|innerHTML/);
    // Los enlaces se arman desde pages/cooperativa/ (los href de los pasos son relativos a esa carpeta).
    assert.match(js, /new URL\('\.\.\/pages\/cooperativa\/', import\.meta\.url\)/);
});

test('las 6 páginas (también «Mi personal») preparan el aviso al abrir y lo revisan después de guardar bien', () => {
    for (const archivo of ['frontend/js/grupos-bus.js', 'frontend/js/plantillas.js', 'frontend/js/miPersonal.js', 'frontend/js/buses.js',
        'frontend/pages/frecuencias/frecuencias.js', 'frontend/pages/frecuencias/hoja-ruta.js']) {
        const js = leer(archivo);
        assert.match(js, /import \{ prepararSiguientePaso, revisarSiguientePaso \} from ['"][./]+(js\/)?siguientePaso\.js['"]/, archivo);
        assert.match(js, /void prepararSiguientePaso\(rol\);/, archivo);
        assert.match(js, /void revisarSiguientePaso\(\);/, archivo);
        // Se prepara después de exigirRoles.
        assert.ok(js.indexOf('exigirRoles([') < js.indexOf('void prepararSiguientePaso(rol)'), archivo);
    }
});

test('«Mi personal» abre el formulario del enlace (personal.html#nuevo-oficinista / #nuevo-bus)', async () => {
    const { formularioDesdeHash } = await import('../frontend/js/reglasPersonal.js');
    assert.equal(formularioDesdeHash('#nuevo-oficinista'), 'nuevo-oficinista');
    assert.equal(formularioDesdeHash('#nuevo-bus'), 'nuevo-bus');
    assert.equal(formularioDesdeHash('#nuevo-gerente'), 'nuevo-gerente');
    for (const otro of ['', '#editar-bus', '#existente', '#<script>', null]) {
        assert.equal(formularioDesdeHash(otro), null, String(otro));
    }
    const js = leer('frontend/js/miPersonal.js');
    assert.match(js, /const formulario = formularioDesdeHash\(window\.location\.hash\);\s*if \(formulario\) abrirFormulario\(formulario\);/);
    // Activar a alguien también puede completar el paso.
    assert.match(js, /if \(!suspender\) void revisarSiguientePaso\(\);/);
});

test('migración resumen_panel_personal: desde la definición actual, solo agrega los activos', () => {
    const sql = leer('supabase/migrations/20261208110000_resumen_panel_personal.sql');
    assert.match(sql, /^begin;/m);
    assert.match(sql, /^commit;/m);
    assert.match(sql, /notify pgrst, 'reload schema';/);
    assert.match(sql, /'oficinistas_activos', \([\s\S]*?p\.rol = 'oficinista'\s+and p\.estado = 'activo'/);
    assert.match(sql, /'usuarios_bus_activos', \([\s\S]*?p\.rol = 'bus'\s+and p\.estado = 'activo'/);
    assert.match(sql, /grant execute on function public\.resumen_panel_gerente\(uuid\) to authenticated;/);
    assert.doesNotMatch(sql.replace(/^\s*--.*$/gm, ''), /\b(insert|update|delete)\s/i, 'solo lectura');

    // Fuera de esos dos campos, es la misma función de 20261208090000.
    const cuerpo = texto => texto.slice(texto.indexOf('create or replace function public.resumen_panel_gerente'),
        texto.indexOf('$function$;', texto.indexOf('as $function$')) + 11);
    const anterior = cuerpo(leer('supabase/migrations/20261208090000_resumen_panel_gerente.sql'));
    const nueva = cuerpo(sql).replace(/\),\n\s+-- Cambio 12: «Personal»[\s\S]*?'usuarios_bus_activos', \([\s\S]*?\n            \)\n/, ')\n');
    assert.equal(nueva, anterior);
});

/* ---------- Campana: rediseño (cambio 12) ---------- */

test('avisos: título corto por código, detalle de la hoja de ruta sin repetir y hora relativa', async () => {
    const { armarAvisos, detalleHojaRuta, horaRelativa } = await cargar();
    const titulos = armarAvisos(['perfil_incompleto', 'contrasena_temporal', 'compra_sin_comprobante', 'comprobantes_por_aprobar',
        'cuenta_pago_faltante', 'frecuencias_sin_duracion', 'destacadas_por_vencer', 'destacadas_vencidas']
        .map(codigo => ({ codigo, nivel: 'info', mensaje: 'x' }))).map(a => a.titulo);
    assert.deepEqual(titulos, ['Perfil incompleto', 'Contraseña temporal', 'Falta tu comprobante', 'Comprobante por aprobar',
        'Falta la cuenta bancaria', 'Faltan duraciones', 'Destacadas por vencer', 'Destacadas vencidas']);

    // Lo que guarda la base: la frase sale una sola vez (en el título).
    assert.equal(detalleHojaRuta({ nombre: 'Cómodos',
        aviso_hoja_ruta: 'La hoja de ruta automática no se pudo generar del 01/12/2026 al 15/12/2026: Faltan buses.' }),
        'Grupo Cómodos, del 01/12/2026 al 15/12/2026: Faltan buses.');
    assert.equal(detalleHojaRuta({ nombre: '', aviso_hoja_ruta: 'La hoja de ruta automática no se pudo generar del 01/12/2026 al 15/12/2026: x' }),
        'Del 01/12/2026 al 15/12/2026: x');

    const ahora = new Date('2026-12-01T15:00:00Z'); // 10:00 en Ecuador
    assert.equal(horaRelativa('2026-12-01T14:59:40Z', ahora), 'hace un momento');
    assert.equal(horaRelativa('2026-12-01T14:55:00Z', ahora), 'hace 5 min');
    assert.equal(horaRelativa('2026-12-01T12:00:00Z', ahora), 'hace 3 h');
    assert.equal(horaRelativa('2026-11-30T20:00:00Z', ahora), 'ayer');
    assert.equal(horaRelativa('2026-11-25T20:00:00Z', ahora), '25/11');
    assert.equal(horaRelativa(null, ahora), '');
});

test('campana: fila clickeable con icono, título, detalle, hora, punto y acciones como iconos', () => {
    const js = leer('frontend/js/diseno.js');
    // Sin el enlace «Ir a…» separado: el título cubre la fila.
    assert.doesNotMatch(js, /`\$\{aviso\.enlace\} →`/);
    assert.match(js, /el\(aviso\.ruta \? 'a' : 'button', 'mp-aviso-fila__titulo'\)/);
    assert.match(js, /el\('p', 'mp-aviso-fila__detalle', aviso\.detalle\)/);
    assert.match(js, /el\('span', 'mp-aviso-fila__punto'\)/);
    assert.match(js, /botonAccionAviso\('check2', 'Marcar como leída'/);
    assert.match(js, /botonAccionAviso\('x-lg', 'Descartar'/);
    assert.match(js, /boton\.title = texto;\s+boton\.setAttribute\('aria-label', etiqueta \|\| texto\);/);
    assert.match(js, /el\('span', 'mp-avisos__nuevos', String\(sinLeer\)\)/);

    const css = leer('frontend/css/movipass.css');
    assert.match(css, /\.mp-avisos \{\s+width: 380px;/);
    assert.match(css, /max-height: min\(70vh, 560px\);\s+overflow-y: auto;/);
    assert.match(css, /\.mp-aviso-fila__titulo::after \{ content: ""; position: absolute; inset: 0; z-index: 1; \}/);
    assert.match(css, /-webkit-line-clamp: 3;/);
    for (const nivel of ['danger', 'warning', 'info']) assert.match(css, new RegExp(`\.mp-aviso-fila--${nivel} \.mp-aviso-fila__icono \{`));
    assert.match(css, /\.mp-aviso-fila--leido \{ background: #fff; \}/);
    // Acciones: al pasar el mouse; en el teléfono, siempre.
    assert.match(css, /@media \(hover: hover\) and \(pointer: fine\) \{\s+\.mp-aviso-fila__acciones \{ opacity: 0;/);
    assert.match(css, /\.mp-aviso-fila:focus-within \.mp-aviso-fila__acciones \{ opacity: 1; \}/);
});

test('migración avisos_textos_y_momento: mis_avisos con detalles sin repetir el título y la hora de cada aviso', () => {
    const sql = leer('supabase/migrations/20261214100000_avisos_textos_y_momento.sql');
    const f = sql.slice(sql.indexOf('create function public.mis_avisos()'), sql.indexOf('-- 2. Permisos'));
    // Una transacción, se puede repetir, con permisos y recarga del esquema.
    assert.match(sql, /^begin;/m);
    assert.match(sql, /^commit;/m);
    assert.match(sql, /raise exception 'Primero aplica 20261214090000_duracion_y_regla_despacho\.sql\.'/);
    assert.match(sql, /revoke all on function public\.mis_avisos\(\) from public, anon, authenticated;\s+grant execute on function public\.mis_avisos\(\) to authenticated;/);
    assert.match(sql, /notify pgrst, 'reload schema';/);
    assert.doesNotMatch(sql, /^\s*(update|insert|delete)\s/im, 'no cambia datos');
    // La migración ya aplicada queda como se aplicó (mis_avisos sin momento).
    const aplicada = leer('supabase/migrations/20261214090000_duracion_y_regla_despacho.sql');
    assert.match(aplicada, /create or replace function public\.mis_avisos\(\)\s+returns table \(codigo text, nivel text, mensaje text, cantidad integer, clave text, ref_id uuid\)\s/);
    assert.doesNotMatch(aplicada, /drop function if exists public\.mis_avisos/);
    assert.match(sql, /drop function if exists public\.mis_avisos\(\);\s+create function public\.mis_avisos\(\)\s+returns table \(codigo text, nivel text, mensaje text, cantidad integer, clave text, ref_id uuid, momento timestamptz\)/);
    // Las claves no cambian (siguen leídos o descartados).
    for (const clave of ["'contrasena_temporal:'", "'perfil_incompleto:'", "'compra_sin_comprobante:'", "'comprobante_por_aprobar:'",
        "'cuenta_pago_faltante:'", "'frecuencias_sin_duracion:'", "'destacadas_vencidas:'", "'destacadas_por_vencer:'"]) {
        assert.ok(f.includes(clave), clave);
    }
    assert.doesNotMatch(f, /Comprobante por aprobar: |espera el comprobante de pago|Tu periodo de frecuencias destacadas/);
    assert.match(f, /c\.id, c\.creado_en/);
    assert.match(f, /c\.id, c\.comprobante_subido_en/);
});
