// Cambio 4, parte 4.2: compra del cliente (número de asientos, ficha por
// pasajero con tarifa, acompañantes de las compras propias y boleto con QR).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const leer = (ruta) => readFileSync(join(__dirname, '..', ruta), 'utf8');
const reglas = () => import('../frontend/js/reglasCompra.js');

test('número de asientos: obligatorio, de 1 a 10 y no más que los libres', async () => {
    const { revisarCantidadAsientos } = await reglas();

    assert.equal(revisarCantidadAsientos(''), 'Indica cuántos asientos necesitas.');
    assert.equal(revisarCantidadAsientos('0'), 'Elige de 1 a 10 asientos.');
    assert.equal(revisarCantidadAsientos('2.5'), 'Elige de 1 a 10 asientos.');
    assert.equal(revisarCantidadAsientos('11'), 'Máximo 10 asientos por compra.');
    assert.equal(revisarCantidadAsientos('4', 3), 'Asientos libres en este viaje: 3. Elige esa cantidad o menos.');
    assert.equal(revisarCantidadAsientos('1', 0), 'Este viaje ya no tiene asientos libres.');
    assert.equal(revisarCantidadAsientos('3', 40), '');
    assert.equal(revisarCantidadAsientos(10), '');
});

test('mensaje bajo el mapa y ajuste al bajar la cantidad', async () => {
    const { textoSeleccionAsientos, ajustarSeleccion } = await reglas();

    assert.equal(textoSeleccionAsientos(0, 0), 'Primero indica cuántos asientos necesitas.');
    assert.equal(textoSeleccionAsientos(3, 1), 'Elige 2 asientos más en el mapa.');
    assert.equal(textoSeleccionAsientos(2, 1), 'Elige 1 asiento más en el mapa.');
    assert.equal(textoSeleccionAsientos(1, 1), 'Listo: elegiste el asiento.');
    assert.equal(textoSeleccionAsientos(3, 3), 'Listo: elegiste los 3 asientos.');
    assert.equal(textoSeleccionAsientos(1, 2), 'Elegiste más asientos de los que indicaste: quita 1.');

    assert.deepEqual(ajustarSeleccion([4, 7, 9], 2), { seleccion: [4, 7], quitados: [9] });
    assert.deepEqual(ajustarSeleccion([4], 3), { seleccion: [4], quitados: [] });
});

test('autocompletar no pisa lo que escribió el cliente', async () => {
    const { puedeAutocompletar } = await reglas();

    assert.equal(puedeAutocompletar({ nombres: '', apellidos: ' ' }), true);
    assert.equal(puedeAutocompletar({ nombres: 'Ana', apellidos: '' }), false);
    assert.equal(puedeAutocompletar({ nombres: 'Ana', apellidos: 'Paz', autocompletado: true }), true);
});

test('resumen del cliente: tarifa normal, descuentos y total como la base', async () => {
    const { resumenCobro } = await reglas();
    const tipos = [
        { codigo: 'normal', nombre: 'Adulto', descuento: 0 },
        { codigo: 'tercera_edad', nombre: 'Tercera edad', descuento: 50 },
        { codigo: 'nino', nombre: 'Niño', descuento: 50 }
    ];
    const r = resumenCobro(7.25, [
        { numero_asiento: 3, tipo: 'normal' },
        { numero_asiento: 4, tipo: 'tercera_edad' },
        { numero_asiento: 5, tipo: 'nino' }
    ], tipos);

    assert.equal(r.subtotal, 21.75);
    assert.equal(r.total, 14.51); // 7.25 + 3.63 + 3.63
    assert.equal(r.descuento, 7.24);
});

test('migración 4.2: autocompletado solo con las compras de la propia cuenta', () => {
    const sql = leer('supabase/migrations/20261124090000_compra_cliente.sql');

    assert.match(sql, /^begin;/m);
    assert.match(sql, /^commit;/m);
    assert.doesNotMatch(sql, /create table/i);
    assert.match(sql, /create or replace function public\.pasajero_de_mis_compras\(p_cedula text\)/);
    assert.match(sql, /security definer/);
    assert.match(sql, /set search_path to ''/);
    assert.match(sql, /c\.comprador_id = v_usuario/);
    assert.match(sql, /rol_actual\(\) is distinct from 'cliente'/);
    assert.match(sql, /revoke all on function public\.pasajero_de_mis_compras\(text\) from public, anon;/);
    assert.match(sql, /grant execute on function public\.pasajero_de_mis_compras\(text\) to authenticated;/);
    // No cambia funciones que ya existen.
    assert.doesNotMatch(sql, /function public\.(crear_compra_cliente|_preparar_pasajeros|nombres_de_mi_ultimo_boleto)/);
});

test('selección de asientos: número de asientos obligatorio y viaje en venta', () => {
    const html = leer('frontend/pages/seleccion-asientos.html');
    const js = leer('frontend/js/seleccionAsientos.js');

    assert.match(html, />Número de asientos \*</);
    assert.match(html, /id="cantidadAsientos-error" data-error="cantidad"/);
    assert.match(html, /\* Campo obligatorio/);
    assert.match(html, /id="estadoSeleccion"/);

    assert.match(js, /revisarCantidadAsientos/);
    assert.match(js, /viajesVendibles/);
    assert.match(js, /fechaHoyEcuador\(\), horaEcuador\(\)/);
    assert.match(js, /seleccionados\.length !== cantidad/);
    assert.match(js, /t\.activo !== false/);
});

test('ficha de pasajeros: tarifa, autocompletado y resumen con descuentos', () => {
    const html = leer('frontend/pages/compra/resumen-compra.html');
    const js = leer('frontend/js/resumen-compra.js');

    for (const id of ['tarifaNormal', 'subtotalPagar', 'descuentoPagar', 'totalPagar']) {
        assert.match(html, new RegExp(`id="${id}"`));
    }
    assert.match(js, /supabase\.rpc\('pasajero_de_mis_compras'/);
    assert.match(js, /puedeAutocompletar/);
    assert.match(js, /resumenCobro\(/);
    assert.match(js, /Pasajero \$\{indice \+ 1\}/);
});

test('boleto del cliente: QR con el código, descargable, imprimible y en vivo', () => {
    const html = leer('frontend/pages/compra/boleto.html');
    const js = leer('frontend/js/boleto.js');

    assert.match(html, /css\/movipass\.css/); // cambio 1: el boleto imprimible está en movipass.css
    assert.match(html, /qrcodejs@1\.0\.0/);
    assert.match(html, /id="listaBoletos" class="zona-impresion"/);
    assert.match(html, /id="btnImprimir"/);

    assert.match(js, /crearBoletoImpreso\(/);
    assert.match(js, /\{ descargar: true, grande: true \}/); // cambio 12: QR grande
    assert.match(js, /window\.print\(\)/);
    assert.match(js, /table: 'compras', filter: `id=eq\.\$\{compraId\}`/);
    assert.doesNotMatch(js, /new QRCode\(/); // el QR lo dibuja boletoImpreso.js
});

/* Ajuste a la 4.2: viajes que ya salieron no se muestran ni se pueden leer. */

test('migración: regla de viaje a la venta y lectura de viajes restringida', () => {
    const sql = leer('supabase/migrations/20261125090000_viajes_en_venta.sql');

    assert.match(sql, /^begin;/m);
    assert.match(sql, /^commit;/m);
    assert.doesNotMatch(sql, /create table/i);
    assert.match(sql, /create or replace function public\.viaje_a_la_venta\(p_viaje_id uuid\)/);
    assert.match(sql, /\(v\.fecha \+ f\.hora\) > \(now\(\) at time zone 'America\/Guayaquil'\)/);
    assert.match(sql, /v\.estado_operativo not in \('en_curso', 'finalizado'\)/);
    assert.match(sql, /h\.estado = 'Programado'/);
    assert.match(sql, /create or replace function public\.a_la_venta\(p_viaje public\.viajes\)/);
    assert.match(sql, /c\.comprador_id = auth\.uid\(\)/);
    assert.match(sql, /drop policy if exists "consulta publica de viajes" on public\.viajes;/);
    assert.match(sql, /when 'cooperativa' then public\.es_mi_bus\(bus_id\)/);
    assert.match(sql, /when 'cliente' then public\.viaje_a_la_venta\(id\) or public\.es_viaje_de_mis_compras\(id\)/);
    assert.match(sql, /when '' then public\.viaje_a_la_venta\(id\)/);
});

test('búsqueda del cliente y ventanilla filtran en la consulta', () => {
    // Cambio 1: el buscador usa buscar_viajes(), que en la base solo devuelve viajes a la venta.
    assert.match(leer('frontend/js/consultaBusqueda.js'), /rpc\('buscar_viajes'/);
    assert.match(leer('supabase/migrations/20261130090200_personal_que_compra.sql'),
        /function public\.buscar_viajes[\s\S]*?and public\.viaje_a_la_venta\(v\.id\)/);

    const vender = leer('frontend/pages/oficinista/vender.js');
    assert.match(vender, /\.eq\('a_la_venta', true\)/);
    assert.match(vender, /Ya no quedan viajes para hoy con esos filtros\. Prueba con la fecha de mañana\./);
});

/* Cambio 12: la marca de la cooperativa en todo el recorrido de compra. */

test('marca de la cooperativa en selección, resumen, pago, boleto y Mis compras', () => {
    for (const pagina of ['frontend/pages/seleccion-asientos.html', 'frontend/pages/compra/resumen-compra.html',
        'frontend/pages/compra/pago.html', 'frontend/pages/compra/boleto.html']) {
        assert.match(leer(pagina), /id="marcaViaje" class="mp-marca-franja" hidden/, pagina);
    }
    for (const js of ['seleccionAsientos', 'resumen-compra', 'pago', 'boleto']) {
        assert.match(leer(`frontend/js/${js}.js`), /mostrarMarcaViaje\(\$\('marcaViaje'\)/, js);
    }
    assert.match(leer('frontend/js/seleccionAsientos.js'), /cooperativa: viaje\.cooperativa/); // viaja en el borrador
    assert.match(leer('frontend/js/historial.js'), /marcaDeCooperativa\(compra\.viaje\?\.bus\?\.cooperativa\)/);
    assert.match(leer('frontend/js/boleto.js'), /marca: viaje\?\.bus\?\.cooperativa/);

    const css = leer('frontend/css/movipass.css');
    assert.match(css, /\.boleto-qr__cabecera \{[^}]*color: var\(--mp-marca-texto\)/);
    // Impreso sin fondos: la cabecera en blanco y negro.
    assert.match(css, /@media print[\s\S]*\.boleto-qr__cabecera \{[^}]*background: #fff !important;[^}]*color: #000 !important;/);
});

test('boleto impreso con marca: logo y colores de la cooperativa', async () => {
    const { datosBoleto } = await import('../frontend/js/boletoImpreso.js');
    const d = datosBoleto({ codigo: 'MP-1', numero_asiento: 3 }, {
        cooperativa: 'Flota Imbabura',
        marca: { logo_url: 'https://x.supabase.co/l.png', color_primario: '#198754', color_secundario: null }
    });
    assert.equal(d.cooperativa, 'Flota Imbabura');
    assert.equal(d.marca.logoUrl, 'https://x.supabase.co/l.png');
    assert.equal(d.marca.variables['--mp-marca'], '#198754');
    assert.equal(d.marca.variables['--mp-marca-texto'], '#ffffff');
});

/* ---------- Cambio 12: «Completa tus datos para tu boleto» ---------- */

const HOY_COMPRA = '2026-11-28';
const cliente = { cedula: null, nombres: 'Ana', apellidos: 'Loor', fecha_nacimiento: null };

test('plan del comprador: qué se completa en la compra y cuándo se va a «Mi perfil»', async () => {
    const { planDatosComprador } = await reglas();
    // Registro mínimo: faltan cédula y fecha, se piden aquí.
    assert.deepEqual(planDatosComprador(cliente), { completarAqui: ['cedula', 'fecha_nacimiento'], irAlPerfil: false });
    assert.deepEqual(planDatosComprador({ ...cliente, cedula: '1710034065' }), { completarAqui: ['fecha_nacimiento'], irAlPerfil: false });
    // Perfil completo: nada (las siguientes compras ya no lo piden).
    assert.deepEqual(planDatosComprador({ ...cliente, cedula: '1710034065', fecha_nacimiento: '1990-05-10' }),
        { completarAqui: [], irAlPerfil: false });
    // Una cédula guardada que no es válida no se arregla aquí: «Mi perfil», como antes.
    assert.deepEqual(planDatosComprador({ ...cliente, cedula: '1234567890', fecha_nacimiento: '1990-05-10' }),
        { completarAqui: [], irAlPerfil: true });
    assert.deepEqual(planDatosComprador(null), { completarAqui: [], irAlPerfil: false });
});

test('datos del comprador: cédula ecuatoriana válida y mayor de 18 años (solo lo que falta)', async () => {
    const { revisarDatosComprador } = await reglas();
    const faltan = ['cedula', 'fecha_nacimiento'];
    assert.deepEqual(revisarDatosComprador({ cedula: '1710034065', fecha_nacimiento: '1990-05-10' }, faltan, HOY_COMPRA), {});

    const errores = revisarDatosComprador({ cedula: '1234567890', fecha_nacimiento: '2015-01-01' }, faltan, HOY_COMPRA);
    assert.match(errores.cedula, /no es válida/);
    assert.match(errores.fecha_nacimiento, /mayor de 18 años/);
    assert.deepEqual(Object.keys(revisarDatosComprador({}, faltan, HOY_COMPRA)).sort(), ['cedula', 'fecha_nacimiento']);
    // Si ya tiene cédula, solo se revisa la fecha.
    assert.deepEqual(revisarDatosComprador({ fecha_nacimiento: '1990-05-10' }, ['fecha_nacimiento'], HOY_COMPRA), {});
});

test('el primer pasajero con los datos del comprador si viaja él', async () => {
    const { pasajeroDelComprador } = await reglas();
    // Sin cédula guardada: la que acaba de escribir en «Completa tus datos».
    assert.deepEqual(pasajeroDelComprador(cliente, ' 1710034065 '), { cedula: '1710034065', nombres: 'Ana', apellidos: 'Loor' });
    // Con cédula guardada: la del perfil.
    assert.deepEqual(pasajeroDelComprador({ ...cliente, cedula: '1712345675' }, '1710034065').cedula, '1712345675');
    assert.deepEqual(pasajeroDelComprador(null), { cedula: '', nombres: '', apellidos: '' });
});

test('pantalla de la compra: sección «Completa tus datos», «Viajo yo» y sin enviar a «Mi perfil»', () => {
    const html = leer('frontend/pages/compra/resumen-compra.html');
    const js = leer('frontend/js/resumen-compra.js');

    assert.match(html, /id="completarDatos"[^>]*hidden/);
    assert.match(html, /Completa tus datos para tu boleto/);
    assert.match(html, /<label for="miCedula"[^>]*>Tu cédula \*<\/label>/);
    assert.match(html, /<label for="miFechaNacimiento"[^>]*>Tu fecha de nacimiento \*<\/label>/);
    // La sección va arriba, antes de los pasajeros.
    assert.ok(html.indexOf('id="completarDatos"') < html.indexOf('id="listaPasajeros"'));

    assert.match(js, /supabase\.rpc\('completar_mis_datos', \{/);
    assert.match(js, /p_cedula: faltan\.includes\('cedula'\) \? cedula : null/);
    // Primero se guardan los datos y después se crea la compra.
    assert.ok(js.indexOf('await guardarDatosComprador()') < js.indexOf("supabase.rpc('crear_compra_cliente'"));
    assert.match(js, /viajoYo\.id = 'viajoYo'/);
    assert.match(js, /ponerComprador\(true\)/);

    // Las páginas de compra ya no mandan a «Mi perfil» por la cédula o la fecha.
    for (const archivo of ['frontend/js/resumen-compra.js', 'frontend/js/seleccionAsientos.js', 'frontend/js/pago.js', 'frontend/js/guardas.js']) {
        assert.doesNotMatch(leer(archivo), /exigirPerfilCompleto/, archivo);
    }
});

test('migración del registro mínimo: cédula opcional solo para el cliente, completar_mis_datos y compra', () => {
    const sql = leer('supabase/migrations/20261204090000_registro_minimo.sql');

    assert.match(sql, /^begin;/m);
    assert.match(sql, /notify pgrst, 'reload schema';\s*commit;\s*$/);
    assert.match(sql, /alter table public\.perfiles alter column cedula drop not null;/);
    // Si viene, se valida igual; el personal la necesita siempre.
    assert.match(sql, /if new\.cedula is not null and not public\.cedula_ecuatoriana_valida\(new\.cedula\) then/);
    assert.match(sql, /if not v_cliente\s+and \(v_nuevo or new\.cedula is distinct from old\.cedula or new\.rol is distinct from old\.rol\)\s+and new\.cedula is null then/);
    assert.match(sql, /if v_personal and nullif\(btrim\(coalesce\(v_datos ->> 'cedula', ''\)\), ''\) is null then/);
    // completar_mis_datos: perfil propio, solo lo vacío, sin cambiar una cédula guardada.
    assert.match(sql, /create or replace function public\.completar_mis_datos\(p_cedula text, p_fecha_nacimiento date\)/);
    assert.match(sql, /security definer/);
    assert.match(sql, /where p\.id = auth\.uid\(\)\s+for update;/);
    assert.match(sql, /Tu cédula ya está guardada y no se puede cambiar aquí\./);
    assert.match(sql, /set cedula = coalesce\(v_perfil\.cedula, v_cedula\),\s+fecha_nacimiento = coalesce\(v_perfil\.fecha_nacimiento, p_fecha_nacimiento\)/);
    assert.match(sql, /grant execute on function public\.completar_mis_datos\(text, date\) to authenticated;/);
    // La compra exige cédula y fecha del comprador.
    assert.match(sql, /Completa tu cédula y tu fecha de nacimiento para comprar\./);
    assert.match(sql, /grant execute on function public\.crear_compra_cliente\(uuid, text, jsonb\) to authenticated;/);
});
