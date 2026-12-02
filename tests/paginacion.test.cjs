// Ejecutar: node --test tests/paginacion.test.cjs
// Paginación numerada (cambio 12): números con «…», «Mostrando X–Y de Z»,
// desplazamiento de cada página y la migración que trae el total.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const cargar = () => import('../frontend/js/paginacion.js');

test('10 viajes por página y cuántas páginas hay', async () => {
    const { VIAJES_POR_PAGINA, totalPaginas } = await cargar();
    assert.equal(VIAJES_POR_PAGINA, 10);
    assert.equal(totalPaginas(0), 1);
    assert.equal(totalPaginas(10), 1);
    assert.equal(totalPaginas(11), 2);
    assert.equal(totalPaginas(87), 9);
});

test('desplazamiento (offset) de cada página y elementos de una lista', async () => {
    const { desplazamientoPagina, elementosPagina } = await cargar();
    assert.equal(desplazamientoPagina(1), 0);
    assert.equal(desplazamientoPagina(2), 10);
    assert.equal(desplazamientoPagina(9), 80);
    assert.equal(desplazamientoPagina(0), 0);
    const lista = Array.from({ length: 23 }, (_, i) => i + 1);
    assert.deepEqual(elementosPagina(lista, 1), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.deepEqual(elementosPagina(lista, 3), [21, 22, 23]);
    assert.deepEqual(elementosPagina(null, 1), []);
});

test('números visibles: primera, última, actual y una a cada lado, con «…»', async () => {
    const { paginasVisibles } = await cargar();
    assert.deepEqual(paginasVisibles(5, 12), [1, '…', 4, 5, 6, '…', 12]);
    assert.deepEqual(paginasVisibles(2, 8), [1, 2, 3, '…', 8]);
    assert.deepEqual(paginasVisibles(1, 8), [1, 2, '…', 8]);
    assert.deepEqual(paginasVisibles(8, 8), [1, '…', 7, 8]);
    // Un salto de una sola página muestra el número, no «…».
    assert.deepEqual(paginasVisibles(4, 8), [1, 2, 3, 4, 5, '…', 8]);
    assert.deepEqual(paginasVisibles(1, 3), [1, 2, 3]);
    assert.deepEqual(paginasVisibles(1, 1), [1]);
    // Página fuera de rango: se ajusta.
    assert.deepEqual(paginasVisibles(99, 5), [1, '…', 4, 5]);
});

test('«Mostrando X–Y de Z viajes»', async () => {
    const { textoMostrando } = await cargar();
    assert.equal(textoMostrando(2, 87), 'Mostrando 11–20 de 87 viajes');
    assert.equal(textoMostrando(9, 87), 'Mostrando 81–87 de 87 viajes');
    assert.equal(textoMostrando(1, 1), 'Mostrando 1 de 1 viaje');
    assert.equal(textoMostrando(3, 21), 'Mostrando 21 de 21 viajes');
    assert.equal(textoMostrando(1, 0), '');
});

test('migración: proximos_viajes() trae total_viajes antes de limit/offset y detalle_viaje_publico() la marca', () => {
    const sql = readFileSync(join(__dirname, '../supabase/migrations/20261203100000_proximos_viajes_total.sql'), 'utf8');
    assert.match(sql, /^begin;/m);
    assert.match(sql, /notify pgrst, 'reload schema';\s*commit;\s*$/);
    assert.match(sql, /drop function if exists public\.proximos_viajes\(date, date, uuid, integer, integer\);/);
    assert.match(sql, /total_viajes integer/);
    assert.match(sql, /\(count\(\*\) over \(\)\)::int[\s\S]*limit least\(greatest\(coalesce\(p_limite, 12\), 1\), 50\)/);
    assert.match(sql, /revoke all on function public\.proximos_viajes\(date, date, uuid, integer, integer\) from public, anon, authenticated;/);
    assert.match(sql, /grant execute on function public\.proximos_viajes\(date, date, uuid, integer, integer\) to anon, authenticated;/);
    assert.match(sql, /'marca', case[\s\S]*marca_carroceria_otra/);
    assert.match(sql, /left join public\.marcas_carroceria as m on m\.id = b\.marca_carroceria_id/);
    assert.match(sql, /_boleto_ocupa_asiento/);
    assert.match(sql, /'distribucion'/);
    assert.match(sql, /grant execute on function public\.detalle_viaje_publico\(uuid\) to anon, authenticated;/);
});
