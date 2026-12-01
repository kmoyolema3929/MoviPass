// Ejecutar: node --test tests/destacadosEnLista.test.cjs
// Cambio 12: los viajes destacados salen DENTRO de la lista (portada y
// buscador), con la misma tarjeta de una línea y «⭐ Destacado»:
//  - cada FRECUENCIA destacada una sola vez como destacada, con su próximo
//    viaje que cumple los filtros; sus otros viajes, en la lista normal y sin
//    etiqueta;
//  - hasta 3 destacados al inicio de CADA página;
//  - intercalados por cooperativa y con un orden que rota cada día;
//  - el contador y las páginas cuentan cada viaje una vez.
// También el arreglo de la ruta cortada en la tarjeta de una línea.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');

const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');
const filtros = () => import('../frontend/js/filtrosBusqueda.js');
const paginacion = () => import('../frontend/js/paginacion.js');
const destacadas = () => import('../frontend/js/destacadas.js');
const MIGRACION = 'supabase/migrations/20261210090000_destacados_en_lista.sql';
const HOY = '2026-11-29';

/** Viaje normal; con frecuencia propia (no destacada). */
const v = (id, extra = {}) => ({ id, fecha: HOY, hora: '08:00:00', cooperativaId: 'c1', grupoId: 'g1',
    frecuenciaId: `9${id.replace(/\D/g, '') || 0}`, destacada: false, ordenDestacado: null, enBloque: false, ...extra });
/** Viaje de una frecuencia destacada. */
const d = (id, frecuenciaId, extra = {}) => v(id, { destacada: true, frecuenciaId: String(frecuenciaId), ...extra });

/** Páginas de una lista ya ordenada. */
const paginas = (lista, porPagina) => Array.from({ length: Math.ceil(lista.length / porPagina) },
    (_, i) => lista.slice(i * porPagina, (i + 1) * porPagina));

/** Comprueba lo que vale siempre: nada repetido ni perdido, bloque al inicio y ≤ 3, una vez por frecuencia. */
function revisarPaginas(original, ordenada, porPagina) {
    assert.equal(ordenada.length, original.length);
    assert.deepEqual(ordenada.map(x => x.id).sort(), original.map(x => x.id).sort());
    for (const pagina of paginas(ordenada, porPagina)) {
        const bloque = pagina.filter(x => x.enBloque);
        assert.ok(bloque.length <= 3);
        // El bloque va al inicio de la página.
        assert.deepEqual(pagina.slice(0, bloque.length).map(x => x.enBloque), bloque.map(() => true));
    }
    const frecuencias = ordenada.filter(x => x.enBloque).map(x => x.frecuenciaId);
    assert.equal(new Set(frecuencias).size, frecuencias.length);
    // Solo los viajes de frecuencias destacadas pueden salir como destacados.
    assert.ok(ordenada.filter(x => x.enBloque).every(x => x.destacada));
}

/* ---------- Datos de la base ---------- */

test('viajeDesdeFila lee frecuencia_id, destacada, orden_destacado y en_bloque', async () => {
    const { viajeDesdeFila } = await filtros();
    const fila = { viaje_id: 'x', fecha: HOY, hora: '08:00:00', precio: '5', cooperativa_id: 'c1' };
    const normal = viajeDesdeFila(fila);
    assert.equal(normal.frecuenciaId, '');
    assert.equal(normal.destacada, false);
    assert.equal(normal.ordenDestacado, null);
    assert.equal(normal.enBloque, false);

    const destacado = viajeDesdeFila({ ...fila, frecuencia_id: 42, destacada: true, orden_destacado: 0, en_bloque: true });
    assert.equal(destacado.frecuenciaId, '42');
    assert.equal(destacado.destacada, true);
    assert.equal(destacado.ordenDestacado, 0);
    assert.equal(destacado.enBloque, true);
});

/* ---------- Una frecuencia, una vez ---------- */

test('una frecuencia destacada sale UNA sola vez como destacada: su próximo viaje; los otros, sin etiqueta', async () => {
    const { ordenarConDestacados } = await filtros();
    const lista = [
        v('a', { hora: '06:00:00' }),
        d('f7-1', 7, { hora: '08:00:00' }),
        v('b', { hora: '09:00:00' }),
        d('f7-2', 7, { hora: '12:00:00' }),
        d('f7-3', 7, { fecha: '2026-11-30', hora: '08:00:00' })
    ];
    const resultado = ordenarConDestacados(lista, { hoy: HOY, porPagina: 10 });
    assert.deepEqual(resultado.map(x => [x.id, x.enBloque]),
        [['f7-1', true], ['a', false], ['b', false], ['f7-2', false], ['f7-3', false]]);
    assert.equal(resultado[0].ordenDestacado, 0);
    // Fuera del bloque no hay orden (ni etiqueta).
    assert.ok(resultado.slice(1).every(x => x.ordenDestacado === null));
    // No cambia la lista original.
    assert.equal(lista[1].enBloque, false);
    assert.deepEqual(lista.map(x => x.id), ['a', 'f7-1', 'b', 'f7-2', 'f7-3']);
});

test('sin destacados no hay bloque; destacado sin frecuencia no entra; lista vacía', async () => {
    const { ordenarConDestacados } = await filtros();
    assert.deepEqual(ordenarConDestacados([v('a'), v('b')], { hoy: HOY }).map(x => x.enBloque), [false, false]);
    assert.deepEqual(ordenarConDestacados([v('a'), d('b', '')], { hoy: HOY }).map(x => [x.id, x.enBloque]), [['a', false], ['b', false]]);
    assert.deepEqual(ordenarConDestacados([], { hoy: HOY }), []);
    assert.deepEqual(ordenarConDestacados(null, { hoy: HOY }), []);
    // Con max 0 no hay bloque.
    assert.deepEqual(ordenarConDestacados([d('a', 1)], { hoy: HOY, max: 0 }).map(x => x.enBloque), [false]);
});

/* ---------- 3 por página ---------- */

test('8 frecuencias destacadas: 3 en la página 1, 3 en la 2 y 2 en la 3, siempre al inicio', async () => {
    const { ordenarConDestacados, MAX_DESTACADOS } = await filtros();
    assert.equal(MAX_DESTACADOS, 3);
    const lista = [
        ...Array.from({ length: 8 }, (_, i) => d(`d${i}`, i + 1, { cooperativaId: `c${i % 3}`, hora: `0${i + 1}:00:00` })),
        ...Array.from({ length: 30 }, (_, i) => v(`n${i}`, { hora: `${10 + Math.floor(i / 3)}:${String(i % 3).padStart(2, '0')}:00` }))
    ];
    const ordenada = ordenarConDestacados(lista, { hoy: HOY, porPagina: 10 });
    const porPagina = paginas(ordenada, 10).map(p => p.filter(x => x.enBloque).length);
    assert.deepEqual(porPagina, [3, 3, 2, 0]);
    revisarPaginas(lista, ordenada, 10);
    // Los normales siguen por fecha y hora.
    const normales = ordenada.filter(x => !x.enBloque).map(x => x.id);
    assert.deepEqual(normales, lista.filter(x => !x.destacada).map(x => x.id));
});

test('menos destacados que páginas: se muestran los que hay; más de los que caben: el resto en la lista normal', async () => {
    const { ordenarConDestacados, destacadosQueCaben } = await filtros();
    // 2 destacados y 3 páginas: solo la página 1 tiene bloque (con 2).
    const pocos = [d('a', 1), d('b', 2, { cooperativaId: 'c2' }), ...Array.from({ length: 25 }, (_, i) => v(`n${i}`))];
    const ordenada = ordenarConDestacados(pocos, { hoy: HOY, porPagina: 10 });
    assert.deepEqual(paginas(ordenada, 10).map(p => p.filter(x => x.enBloque).length), [2, 0, 0]);
    revisarPaginas(pocos, ordenada, 10);

    // 8 destacados y solo 10 viajes (1 página): 3 como destacados; los otros 5, sin etiqueta.
    const muchos = [...Array.from({ length: 8 }, (_, i) => d(`d${i}`, i + 1, { cooperativaId: `c${i % 2}` })), v('x'), v('y')];
    const una = ordenarConDestacados(muchos, { hoy: HOY, porPagina: 10 });
    assert.equal(una.filter(x => x.enBloque).length, 3);
    revisarPaginas(muchos, una, 10);

    assert.equal(destacadosQueCaben(0, 5, 10, 3), 0);
    assert.equal(destacadosQueCaben(10, 8, 10, 3), 3);
    assert.equal(destacadosQueCaben(38, 8, 10, 3), 8);
    assert.equal(destacadosQueCaben(21, 9, 10, 3), 7);  // 3 + 3 + 1 (la página 3 tiene 1 viaje)
    assert.equal(destacadosQueCaben(5, 4, 2, 2), 4);   // páginas de 2: 2 + 2 + 1, pero solo hay 4
});

test('paginación: ninguna página repite ni pierde viajes (muchos casos)', async () => {
    const { ordenarConDestacados } = await filtros();
    let semilla = 7;
    const azar = n => {
        semilla = (semilla * 1103515245 + 12345) % 2147483648;
        return semilla % n;
    };
    for (let caso = 0; caso < 200; caso++) {
        const total = azar(40);
        const porPagina = [1, 2, 3, 4, 10, 12][azar(6)];
        const lista = Array.from({ length: total }, (_, i) => (azar(3) === 0
            ? d(`v${i}`, 1 + azar(8), { cooperativaId: `c${azar(3)}`, hora: `${String(6 + Math.floor(i / 4)).padStart(2, '0')}:00:00` })
            : v(`v${i}`)));
        const ordenada = ordenarConDestacados(lista, { hoy: '2026-12-0' + (1 + azar(9)), porPagina });
        revisarPaginas(lista, ordenada, porPagina);
        // Cada frecuencia destacada sale como destacada con su PRIMER viaje de la lista.
        for (const x of ordenada.filter(y => y.enBloque)) {
            assert.equal(lista.find(y => y.destacada && y.frecuenciaId === x.frecuenciaId).id, x.id);
        }
    }
});

test('el contador cuenta cada viaje una vez', async () => {
    const { ordenarConDestacados } = await filtros();
    const { textoMostrando } = await paginacion();
    const lista = [d('a', 1), d('a2', 1, { hora: '09:00:00' }), d('b', 2), ...Array.from({ length: 20 }, (_, i) => v(`n${i}`))];
    const ordenada = ordenarConDestacados(lista, { hoy: HOY, porPagina: 10 });
    assert.equal(textoMostrando(1, ordenada.length), 'Mostrando 1–10 de 23 viajes');
});

/* ---------- Intercalado por cooperativa y rotación diaria ---------- */

// Cooperativa A con 3 frecuencias, B con 2 y C con 1.
const candidatos = () => [
    d('A1', 11, { cooperativaId: 'a' }), d('A2', 12, { cooperativaId: 'a' }), d('A3', 13, { cooperativaId: 'a' }),
    d('B1', 21, { cooperativaId: 'b' }), d('B2', 22, { cooperativaId: 'b' }),
    d('C1', 31, { cooperativaId: 'c' })
];

test('intercalado por cooperativa: primero una de cada cooperativa, luego la segunda de cada una', async () => {
    const { ordenDestacados } = await filtros();
    // Día 0 (2026-01-01).
    assert.deepEqual(ordenDestacados(candidatos(), '2026-01-01').map(x => x.id), ['A1', 'B1', 'C1', 'A2', 'B2', 'A3']);
    // Cualquier día: las primeras 3 son de 3 cooperativas distintas, y las 2 siguientes de A y B.
    for (let i = 0; i < 30; i++) {
        const hoy = new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10);
        const orden = ordenDestacados(candidatos(), hoy);
        assert.equal(new Set(orden.slice(0, 3).map(x => x.cooperativaId)).size, 3, hoy);
        assert.deepEqual(new Set(orden.slice(3, 5).map(x => x.cooperativaId)), new Set(['a', 'b']), hoy);
        assert.equal(orden[5].cooperativaId, 'a', hoy);
    }
    // Los ids de frecuencia se ordenan como número (como bigint en la base).
    const numeros = [d('x10', 10), d('x9', 9)];
    assert.deepEqual(ordenDestacados(numeros, '2026-01-01').map(x => x.id), ['x9', 'x10']);
});

test('rotación diaria: cada día va primera otra cooperativa y cada frecuencia tiene su día de ir primera', async () => {
    const { ordenDestacados } = await filtros();
    assert.deepEqual(ordenDestacados(candidatos(), '2026-01-02').map(x => x.id), ['B1', 'C1', 'A1', 'B2', 'A2', 'A3']);
    assert.deepEqual(ordenDestacados(candidatos(), '2026-01-03').map(x => x.id), ['C1', 'A1', 'B1', 'A2', 'B2', 'A3']);
    // Día 3: vuelve A, pero con su 2.ª frecuencia (y B con la 2.ª).
    assert.deepEqual(ordenDestacados(candidatos(), '2026-01-04').map(x => x.id), ['A2', 'B2', 'C1', 'A3', 'B1', 'A1']);

    // En 3 días seguidos, cada cooperativa va primera una vez.
    const primerasCoop = ['2026-11-29', '2026-11-30', '2026-12-01'].map(h => ordenDestacados(candidatos(), h)[0].cooperativaId);
    assert.equal(new Set(primerasCoop).size, 3);
    // En 18 días seguidos, cada frecuencia va primera al menos una vez.
    const primeras = new Set();
    for (let i = 0; i < 18; i++) primeras.add(ordenDestacados(candidatos(), new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10))[0].id);
    assert.equal(primeras.size, 6);
    // El mismo día, el mismo orden (no depende del orden en que llegan).
    assert.deepEqual(ordenDestacados([...candidatos()].reverse(), HOY).map(x => x.id), ordenDestacados(candidatos(), HOY).map(x => x.id));
});

test('día 0 de la rotación: el mismo de destacadas.js y de la base', async () => {
    const { DIA_BASE_DESTACADOS, diasDesdeBaseDestacados } = await filtros();
    const { DIA_BASE, diasDesdeBase } = await destacadas();
    assert.equal(DIA_BASE_DESTACADOS, DIA_BASE);
    for (const fecha of ['2026-01-01', '2026-03-09', HOY, '2027-02-01']) assert.equal(diasDesdeBaseDestacados(fecha), diasDesdeBase(fecha));
    assert.match(leer(MIGRACION), /h\.d - date '2026-01-01' as dia/);
});

test('respetan los filtros: el que no cumple no aparece y la frecuencia sale con su siguiente viaje que sí cumple', async () => {
    const { filtrarViajes, ordenarConDestacados } = await filtros();
    const lista = [
        d('f1-temprano', 1, { hora: '06:00:00', grupoId: 'g2' }),
        d('f2', 2, { cooperativaId: 'c2', hora: '07:00:00' }),
        v('n', { hora: '08:00:00' }),
        d('f1-tarde', 1, { hora: '15:00:00' })
    ];
    const visibles = ordenarConDestacados(filtrarViajes(lista, { grupo: 'g1' }), { hoy: HOY });
    assert.ok(!visibles.some(x => x.id === 'f1-temprano'));
    assert.ok(visibles.find(x => x.id === 'f1-tarde').enBloque);

    const deC1 = ordenarConDestacados(filtrarViajes(lista, { cooperativa: 'c1' }), { hoy: HOY });
    assert.ok(!deC1.some(x => x.id === 'f2'));
    assert.deepEqual(deC1.filter(x => x.enBloque).map(x => x.id), ['f1-temprano']);
});

test('separarBloque: lo que trae la base (en_bloque), en cualquier página', async () => {
    const { separarBloque } = await filtros();
    const pagina = [d('a', 1, { enBloque: true }), d('b', 2, { enBloque: true }), v('c'), d('e', 5), v('f')];
    const { bloque, resto } = separarBloque(pagina);
    assert.deepEqual(bloque.map(x => x.id), ['a', 'b']);
    assert.deepEqual(resto.map(x => x.id), ['c', 'e', 'f']);
    assert.deepEqual(separarBloque(null), { bloque: [], resto: [] });
});

test('diaCorto: el día en las tarjetas del bloque (no hay encabezado por día)', async () => {
    const { diaCorto } = await filtros();
    assert.equal(diaCorto('2026-11-29', '2026-11-29'), 'Hoy');
    assert.equal(diaCorto('2026-11-30', '2026-11-29'), 'Mañana');
    assert.equal(diaCorto('2026-12-01', '2026-11-29'), 'Mar 01/12');
});

/* ---------- Migración ---------- */

test('migración: una transacción y las mismas firmas y permisos', () => {
    const sql = leer(MIGRACION);
    assert.match(sql, /^begin;$/m);
    assert.match(sql, /^commit;$/m);
    assert.match(sql, /notify pgrst, 'reload schema';/);

    for (const firma of ['proximos_viajes\\(date, date, uuid, integer, integer\\)', 'buscar_viajes\\(smallint, smallint, date, integer, uuid\\)']) {
        assert.match(sql, new RegExp(`drop function if exists public\\.${firma};`));
        assert.match(sql, new RegExp(`revoke all on function public\\.${firma} from public, anon, authenticated;`));
        assert.match(sql, new RegExp(`grant execute on function public\\.${firma} to anon, authenticated;`));
    }
    assert.match(sql, /total_viajes integer,\s+frecuencia_id bigint,\s+destacada boolean,\s+orden_destacado integer,\s+en_bloque boolean/);
    assert.match(sql, /tiene_foto boolean,\s+frecuencia_id bigint,\s+destacada boolean\s+\)/);

    // Frecuencia destacada: destacada y activa, vigencia sin vencer (sin la condición de hoy o mañana).
    assert.equal(sql.match(/\(f\.destacada\s+and f\.activa\s+and \(c\.destacadas_hasta is null or c\.destacadas_hasta >= hoy\.d\)\) as destacada/g).length, 2);
    assert.doesNotMatch(sql, /hoy\.d \+ 1\)/);
    assert.equal(sql.match(/c\.estado = 'activa'/g).length, 2);
    assert.equal(sql.match(/public\.viaje_a_la_venta\(v\.id\)/g).length, 2);
});

test('migración: proximos_viajes, una vez por frecuencia, intercalado, 3 por página y paginación sin repetidos', () => {
    const sql = leer(MIGRACION);
    const proximos = sql.slice(sql.indexOf('create function public.proximos_viajes'), sql.indexOf('create function public.buscar_viajes'));
    // Próximo viaje de cada frecuencia destacada.
    assert.match(proximos, /select distinct on \(x\.frecuencia_id\) x\.id, x\.frecuencia_id, x\.cooperativa_id\s+from disponibles as x\s+where x\.destacada\s+order by x\.frecuencia_id, x\.fecha, x\.hora, x\.id/);
    // Intercalado por cooperativa y rotado por día (igual que ordenDestacados).
    assert.match(proximos, /dense_rank\(\) over \(order by p\.cooperativa_id\) - 1 as cpos/);
    assert.match(proximos, /row_number\(\) over \(partition by p\.cooperativa_id order by p\.frecuencia_id\) - 1 as fpos/);
    assert.match(proximos, /\(\(\(\(po\.fpos - floor\(dd\.dia::numeric \/ nc\.n\)::bigint\) % po\.nf\) \+ po\.nf\) % po\.nf\) as vuelta/);
    assert.match(proximos, /\(\(\(\(po\.cpos - dd\.dia\) % nc\.n\) \+ nc\.n\) % nc\.n\) as turno/);
    assert.match(proximos, /row_number\(\) over \(order by t\.vuelta, t\.turno\) - 1\)::int as orden/);
    // Hasta 3 por página (como destacadosQueCaben) y posición de cada viaje.
    assert.match(proximos, /least\(3, least\(greatest\(coalesce\(p_limite, 12\), 1\), 50\)\) as k/);
    assert.match(proximos, /then \(m\.orden \/ me\.k\) \* me\.l \+ m\.orden % me\.k/);
    assert.match(proximos, /row_number\(\) over \(order by m\.fecha, m\.hora, m\.cooperativa, m\.id\) - 1\)::int as j/);
    // Todo el orden antes de paginar; el total cuenta cada viaje una vez.
    const orden = proximos.indexOf('order by o.posicion');
    assert.ok(orden > 0);
    assert.ok(orden < proximos.indexOf('limit least('));
    assert.ok(proximos.indexOf('(count(*) over ())::int') < orden);
    // Sin orden ni etiqueta fuera del bloque.
    assert.match(proximos, /case when o\.en_bloque then o\.orden end,\s+o\.en_bloque/);
    // Los filtros de siempre: hoy..hoy+14, cooperativa y con asientos libres.
    assert.match(proximos, /least\(coalesce\(p_hasta, hoy\.d \+ 14\), hoy\.d \+ 14\)/);
    assert.match(proximos, /p_cooperativa_id is null or c\.id = p_cooperativa_id/);
    assert.match(proximos, /where d\.total - d\.ocupados > 0/);

    const buscar = sql.slice(sql.indexOf('create function public.buscar_viajes'));
    assert.match(buscar, /greatest\(d\.total - d\.ocupados, 0\) >= greatest\(coalesce\(p_asientos, 1\), 1\)/);
    assert.match(buscar, /order by d\.hora, d\.cooperativa;/);
});

test('migración: destacadas_inicio() se borra (nada más la usa)', () => {
    const sql = leer(MIGRACION);
    assert.match(sql, /drop function if exists public\.destacadas_inicio\(\);/);
    for (const archivo of ['frontend/index.html', 'frontend/js/consultaBusqueda.js', 'frontend/js/proximosViajes.js',
        'frontend/js/resultadosBusqueda.js', 'frontend/js/publicidadGerente.js', 'frontend/js/tarjetaViaje.js']) {
        assert.doesNotMatch(leer(archivo), /rpc\('destacadas_inicio'\)/, archivo);
    }
    assert.ok(!existsSync(join(__dirname, '../frontend/js/portada.js')));
    assert.ok(!existsSync(join(__dirname, '../frontend/js/tarjetaDestacada.js')));
});

/* ---------- Pantalla ---------- */

test('portada y buscador: sin sección aparte; la etiqueta solo en los que salen como destacados', () => {
    const html = leer('frontend/index.html');
    assert.doesNotMatch(html, /seccionDestacadas|Viajes destacados|mp-carril/);
    assert.match(leer('frontend/js/resultadosBusqueda.js'),
        /ordenarConDestacados\(filtrarViajes\([\s\S]*?\), \{ hoy: fechaEcuador\(\), porPagina: VIAJES_POR_PAGINA \}\)/);
    const tarjeta = leer('frontend/js/tarjetaViaje.js');
    assert.match(tarjeta, /export const ETIQUETA_DESTACADO = '⭐ Destacado';/);
    assert.match(tarjeta, /if \(viaje\.enBloque\) \{/);
    assert.doesNotMatch(tarjeta, /viaje\.destacada \?/);
    assert.match(tarjeta, /const \{ bloque, resto \} = separarBloque\(viajes\);/);
    assert.match(tarjeta, /'Destacados'\), 'titulo-destacados'/);
    assert.doesNotMatch(tarjeta, /más vendido/i);
});

test('tarjeta: se acomoda a SU ancho (igual en la portada y en el panel del cliente) y ningún texto se corta', () => {
    const css = leer('frontend/css/movipass.css');
    // Las reglas de la tarjeta de una línea (de su título hasta los encabezados por día).
    const inicio = css.indexOf('Tarjeta de viaje de una línea');
    const tarjeta = css.slice(inicio, css.indexOf('/* Encabezados por día', inicio));
    assert.ok(inicio !== -1 && tarjeta.length > 0);

    // La forma depende del ancho de la tarjeta (container query), no de la pantalla.
    assert.match(tarjeta, /\.mp-viaje-linea \{\s+container: mp-viaje \/ inline-size;/);
    // Cambio 12: desde 56 rem, una línea en columnas de ancho fijo (alineadas en
    // todas las tarjetas); más angosta, dos líneas.
    assert.match(tarjeta, /@container mp-viaje \(max-width: 55\.99rem\) \{/);
    assert.match(tarjeta, /@container mp-viaje \(min-width: 56rem\) \{\s+\.mp-viaje-linea \.mp-viaje__fila \{\s+display: grid;\s+grid-template-columns: 10rem 7\.75rem minmax\(0, 1fr\) 6\.25rem 4\.75rem auto 8\.25rem;/);
    // Lo que no cabe baja de línea.
    assert.match(tarjeta, /\.mp-viaje-linea \.mp-viaje__fila \{\s+display: flex;\s+flex-wrap: wrap;/);
    assert.match(tarjeta, /\.mp-viaje-linea \.mp-viaje__fila > \* \{ flex: 0 0 auto; \}/);
    // Nada se corta ni se oculta por falta de espacio: sin «…», sin recortes, sin límite de líneas.
    assert.doesNotMatch(tarjeta, /text-overflow: ellipsis|overflow: hidden|line-clamp|container-type: inline-size/);
    // Cambio 12: sin la etiqueta «COOPERATIVA» (logo y nombre); el nombre y la
    // ruta pasan a varias líneas si no caben.
    assert.match(tarjeta, /\.mp-viaje-linea \.mp-viaje__fila > \.mp-viaje__coop \{ flex: 0 1 11rem; min-width: min-content; \}/);
    assert.doesNotMatch(tarjeta, /mp-viaje__etiqueta|content: "Coop\./);
    // Las horas en una columna del mismo ancho («20:00 → 02:00 +1»).
    assert.match(tarjeta, /\.mp-viaje-linea \.mp-viaje__fila > \.mp-viaje__cuando \{ min-width: 7\.75rem; \}/);
    assert.match(tarjeta, /\.mp-viaje-linea \.mp-viaje__mas-uno \{/);
    assert.match(tarjeta, /\.mp-viaje-linea \.mp-viaje__nombre \{[^}]*white-space: normal;/);
    assert.match(tarjeta, /\.mp-viaje-linea \.mp-viaje__ruta \{[^}]*white-space: normal;/);
    // Cambio 12: la ruta va en .mp-viaje__trayecto con la etiqueta «Directo» o «N paradas»,
    // que baja de línea si no cabe (tampoco se corta).
    assert.match(tarjeta, /\.mp-viaje-linea \.mp-viaje__fila > \.mp-viaje__trayecto \{ flex: 1 1 8rem; min-width: min-content; \}/);
    assert.match(tarjeta, /\.mp-viaje-linea \.mp-viaje__trayecto \{ display: flex; flex-wrap: wrap;/);
    assert.match(tarjeta, /\.mp-viaje-linea \.mp-viaje__tipo \{[^}]*white-space: nowrap;/);
    // Tarjeta angosta: la ruta toma el resto de la primera línea; la cooperativa, el de la segunda.
    assert.match(tarjeta, /\.mp-viaje-linea \.mp-viaje__fila > \.mp-viaje__trayecto \{ order: 3; flex: 1 1 0; min-width: min-content; \}/);
    assert.match(tarjeta, /\.mp-viaje-linea \.mp-viaje__nombre \{ order: 6; flex: 1 1 0; min-width: min-content; \}/);
    // La tarjeta angosta no achica la letra: los tamaños compactos son solo del teléfono (como antes).
    const angosta = tarjeta.slice(tarjeta.indexOf('@container mp-viaje'), tarjeta.indexOf('/* Destacados'));
    assert.doesNotMatch(angosta, /font-size/);
    // «⭐ Destacado» es una pestaña sobre el borde: no le quita ancho a la fila.
    assert.match(css, /\.mp-viaje-linea \.mp-viaje__destacado \{\s+position: absolute;/);
});
