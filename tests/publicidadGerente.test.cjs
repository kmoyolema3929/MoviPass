// Ejecutar: node --test tests/publicidadGerente.test.cjs
// Cambio 12: «publicidad» = la cooperativa destaca sus frecuencias en la
// portada. No hay banners. Página «Publicidad» del gerente, menú, página del
// superadministrador sin pestañas, migración que quita los banners y el
// índice único de un usuario bus por bus.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');

const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');
const destacadas = () => import('../frontend/js/destacadas.js');
const menus = () => import('../frontend/js/menus.js');

const HOY = '2026-11-21';
const coop = (extra = {}) => ({ id: 'c1', estado: 'activa', cupo_destacadas: 3, destacadas_hasta: '2026-12-31', ...extra });
const frec = (id, extra = {}) => ({ id, cooperativa_id: 'c1', origen: 'Ambato', destino: 'Quito', hora: '08:00:00', activa: true, destacada: false, ...extra });

/* ---------- Estado del cupo ---------- */

test('resumenCupoGerente: «X de Y» y «Vigentes hasta», sin cupo, vencido o suspendida', async () => {
    const { resumenCupoGerente } = await destacadas();

    assert.deepEqual(resumenCupoGerente(coop(), 1, HOY),
        { titulo: 'Frecuencias destacadas: 1 de 3', detalle: 'Vigentes hasta 31/12/2026', tono: 'success' });
    assert.equal(resumenCupoGerente(coop({ destacadas_hasta: null }), 0, HOY).detalle, 'Sin fecha de fin');

    assert.deepEqual(resumenCupoGerente(coop({ cupo_destacadas: 0 }), 0, HOY),
        { titulo: 'Sin cupo: solicítalo al superadministrador', detalle: '', tono: 'secondary' });

    const vencido = resumenCupoGerente(coop({ destacadas_hasta: '2026-11-20' }), 2, HOY);
    assert.equal(vencido.titulo, 'Frecuencias destacadas: 2 de 3');
    assert.match(vencido.detalle, /^Vencido el 20\/11\/2026/);
    assert.equal(vencido.tono, 'warning');
    // El último día todavía vale.
    assert.equal(resumenCupoGerente(coop({ destacadas_hasta: HOY }), 0, HOY).detalle, 'Vigentes hasta 21/11/2026');

    const lleno = resumenCupoGerente(coop(), 3, HOY);
    assert.match(lleno.detalle, /^Vigentes hasta 31\/12\/2026\. Tu cupo está lleno/);

    const suspendida = resumenCupoGerente(coop({ estado: 'suspendida' }), 1, HOY);
    assert.equal(suspendida.tono, 'danger');
    assert.match(suspendida.detalle, /suspendida/);
});

/* ---------- Lista y aviso sin viajes ---------- */

test('frecuenciasParaPublicidad: solo las activas, por origen, destino y hora', async () => {
    const { frecuenciasParaPublicidad } = await destacadas();
    const lista = [
        frec(1, { origen: 'Quito', destino: 'Loja' }),
        frec(2, { activa: false }),
        frec(3, { hora: '14:00:00' }),
        frec(4, { hora: '06:30:00' })
    ];
    assert.deepEqual(frecuenciasParaPublicidad(lista).map(f => f.id), [4, 3, 1]);
    assert.deepEqual(frecuenciasParaPublicidad(null), []);
});

test('destacadasSinViajes: las destacadas sin viaje a la venta en los próximos 14 días', async () => {
    const { destacadasSinViajes, AVISO_SIN_VIAJES } = await destacadas();
    const lista = [frec(1, { destacada: true }), frec(2, { destacada: true }), frec(3)];
    // Los ids pueden llegar como número o texto.
    assert.deepEqual([...destacadasSinViajes(lista, ['1'])], [2]);
    assert.deepEqual([...destacadasSinViajes(lista, [1, 2])], []);
    assert.deepEqual([...destacadasSinViajes(lista, [])], [1, 2]);
    assert.equal(AVISO_SIN_VIAJES, 'No sale en la portada porque no tiene viajes a la venta en los próximos 14 días');
});

test('mensajeDestacada: el mismo aviso en «Frecuencias» y en «Publicidad»', async () => {
    const { mensajeDestacada } = await destacadas();
    assert.equal(mensajeDestacada(false, { usadas: 2, cupo: 3 }), 'Frecuencia destacada (Destacadas: 2 de 3).');
    assert.equal(mensajeDestacada(true, null), 'La frecuencia ya no está destacada.');
});

/* ---------- Página del gerente ---------- */

test('página «Publicidad» del gerente: cupo, vista previa, lista con estrella y aviso', () => {
    const html = leer('frontend/pages/cooperativa/publicidad.html');
    assert.match(html, /<h1>Publicidad<\/h1>/);
    assert.match(html, /id="estadoCupo"/);
    assert.match(html, /id="vistaDestacada" class="row mp-lista-viajes" inert/);
    assert.match(html, /<th scope="col">Ruta<\/th>\s*<th scope="col">Hora<\/th>\s*<th scope="col">Grupo<\/th>/);
    assert.match(html, /src="\.\.\/\.\.\/js\/publicidadGerente\.js"/);
    assert.doesNotMatch(html, /banner|carousel/i);

    const js = leer('frontend/js/publicidadGerente.js');
    // Solo el gerente entra.
    assert.match(js, /exigirRoles\(\['cooperativa'\]\)/);
    // Lógica compartida, sin duplicar: la estrella, la tarjeta y las reglas.
    assert.match(js, /from '\.\/estrellaDestacada\.js'/);
    // Vista previa: la misma tarjeta de una línea de la lista, con «⭐ Destacado» y el día.
    assert.match(js, /from '\.\/tarjetaViaje\.js'/);
    assert.match(js, /destacada: true,\s+enBloque: true/);
    assert.match(js, /crearTarjeta\(viaje, \{ conDia: true, hoy \}\)/);
    assert.match(js, /resumenCupoGerente\(/);
    assert.match(js, /frecuenciasParaPublicidad\(/);
    assert.doesNotMatch(js, /rpc\('marcar_frecuencia_destacada'/);
    // Viajes a la venta en los próximos 14 días (los de «Viajes disponibles»).
    assert.match(js, /\.eq\('a_la_venta', true\)/);
    assert.match(js, /sumarDias\(hoy, DIAS_PROXIMOS\)/);
    assert.match(js, /AVISO_SIN_VIAJES/);
});

test('la estrella de «Frecuencias» usa la misma lógica (estrellaDestacada.js)', () => {
    const estrella = leer('frontend/js/estrellaDestacada.js');
    assert.match(estrella, /puedeDestacar\(/);
    assert.match(estrella, /rpc\('marcar_frecuencia_destacada'/);

    const frecuencias = leer('frontend/pages/frecuencias/frecuencias.js');
    assert.match(frecuencias, /from '\.\.\/\.\.\/js\/estrellaDestacada\.js'/);
    assert.match(frecuencias, /crearEstrella\(\{/);
    assert.doesNotMatch(frecuencias, /rpc\('marcar_frecuencia_destacada'/);
    assert.doesNotMatch(frecuencias, /puedeDestacar/);
});

/* ---------- Menú ---------- */

test('menú: «Publicidad» del gerente debajo de «Mi cooperativa»; el oficinista no la tiene', async () => {
    const { menuDe, itemActivo, enlaceAviso } = await menus();
    const gerente = menuDe('cooperativa');
    const ids = gerente.map(i => i.id);
    assert.equal(ids.indexOf('publicidad'), ids.indexOf('mi-cooperativa') + 1);

    const item = gerente.find(i => i.id === 'publicidad');
    assert.equal(item.texto, 'Publicidad');
    assert.equal(item.ruta, 'cooperativa/publicidad.html');
    assert.equal(item.grupo, gerente.find(i => i.id === 'mi-cooperativa').grupo);
    assert.ok(existsSync(join(__dirname, '../frontend/pages', item.ruta)));
    assert.equal(itemActivo(gerente, '/frontend/pages/cooperativa/publicidad.html')?.id, 'publicidad');

    for (const rol of ['oficinista', 'bus', 'cliente']) {
        assert.ok(!menuDe(rol).some(i => /publicidad/.test(i.ruta)), rol);
    }
    // El superadministrador sigue con su página de cupos.
    assert.equal(menuDe('administrador').find(i => i.id === 'publicidad').ruta, 'administrador/publicidad.html');

    // Los avisos de destacadas llevan al gerente a su página «Publicidad».
    assert.equal(enlaceAviso('destacadas_vencidas', 'cooperativa'), 'cooperativa/publicidad.html');
    assert.equal(enlaceAviso('destacadas_por_vencer', 'cooperativa'), 'cooperativa/publicidad.html');
});

/* ---------- Sin banners ---------- */

test('sin banners: ni en la portada ni en la página del superadministrador', async () => {
    const portada = leer('frontend/index.html');
    assert.doesNotMatch(portada, /seccionBanners|carruselBanners|carousel/);
    // Cambio 12: tampoco la sección aparte de destacados (portada.js ya no existe).
    assert.doesNotMatch(portada, /seccionDestacadas|js\/portada\.js/);
    assert.ok(!existsSync(join(__dirname, '../frontend/js/portada.js')));
    assert.doesNotMatch(leer('frontend/css/movipass.css'), /carrusel-banners/);

    const admin = leer('frontend/pages/administrador/publicidad.html');
    assert.doesNotMatch(admin, /banner|nav-tabs|tab-pane|modal/i);
    assert.match(admin, /id="tablaCupos"/);
    const adminJs = leer('frontend/js/publicidad.js');
    assert.doesNotMatch(adminJs, /publicidad_banners|storage|IMAGEN_BANNER|cargarBanners|tablaBanners/);
    assert.match(adminJs, /cupo_destacadas: Number\(ui\.cupo\.value\)/);

    const reglas = await destacadas();
    for (const nombre of ['IMAGEN_BANNER', 'bannerVigente', 'estadoBanner', 'revisarBanner', 'datosBanner', 'moverBanner']) {
        assert.equal(reglas[nombre], undefined, nombre);
    }
});

test('migración 20261209090000_quitar_banners.sql', () => {
    const sql = leer('supabase/migrations/20261209090000_quitar_banners.sql');
    assert.match(sql, /^begin;$/m);
    assert.match(sql, /^commit;$/m);
    assert.match(sql, /drop function if exists public\.banners_inicio\(\);/);
    for (const politica of ['lee', 'sube', 'cambia', 'borra']) {
        assert.match(sql, new RegExp(`drop policy if exists "publicidad administrador ${politica}" on storage\\.objects;`));
    }
    assert.match(sql, /drop table if exists public\.publicidad_banners;/);
    assert.match(sql, /notify pgrst, 'reload schema';/);
    // El bucket se borra a mano en el panel, no con SQL.
    assert.doesNotMatch(sql, /^\s*delete from storage\./im);
    // Las frecuencias destacadas no se tocan.
    assert.doesNotMatch(sql, /drop function if exists public\.(destacadas_inicio|marcar_frecuencia_destacada)/);
    assert.doesNotMatch(sql, /alter table public\.(frecuencias|cooperativas)/);
});

/* ---------- Un usuario bus en un solo bus ---------- */

test('migración 20261209100000_un_bus_por_usuario.sql: comprueba antes y crea el índice único parcial', () => {
    const sql = leer('supabase/migrations/20261209100000_un_bus_por_usuario.sql');
    assert.match(sql, /^begin;$/m);
    assert.match(sql, /having count\(\*\) > 1/);
    assert.match(sql, /raise exception E'Hay usuarios bus asignados a más de un bus/);
    // La comprobación va antes del índice.
    assert.ok(sql.indexOf('having count(*) > 1') < sql.indexOf('create unique index'));
    assert.match(sql, /create unique index if not exists buses_usuario_bus_unico\s+on public\.buses \(usuario_bus_id\)\s+where usuario_bus_id is not null;/);
    assert.doesNotMatch(sql, /^\s*update public\.buses/im);
    assert.match(sql, /notify pgrst, 'reload schema';/);
});

test('si la base rechaza el chofer repetido: «Ese chofer ya es el chofer habitual de otro bus»', async () => {
    const { mensajeErrorBus, MENSAJE_USUARIO_BUS_OCUPADO } = await import('../frontend/js/formularioBus.js');
    assert.equal(MENSAJE_USUARIO_BUS_OCUPADO, 'Ese chofer ya es el chofer habitual de otro bus.');
    const error = {
        code: '23505',
        message: 'duplicate key value violates unique constraint "buses_usuario_bus_unico"',
        details: 'Key (usuario_bus_id)=(3f1c...) already exists.'
    };
    assert.equal(mensajeErrorBus(error), MENSAJE_USUARIO_BUS_OCUPADO);
    // La placa y el número interno siguen igual.
    assert.equal(mensajeErrorBus({ code: '23505', details: 'Key (placa)=(ABC-1234) already exists.' }), 'Ya existe un bus con esta placa.');

    // El formulario marca el campo «Chofer habitual»; el lote lo muestra arriba.
    assert.match(leer('frontend/js/buses.js'), /mensaje === MENSAJE_USUARIO_BUS_OCUPADO \? "usuarioBusId"/);
    assert.match(leer('frontend/js/buses-lote.js'), /mensajeErrorBus\(error, "guardar"\)/);
});
