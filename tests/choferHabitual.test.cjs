// Ejecutar: node --test tests/choferHabitual.test.cjs
// Cambio 12/13: buses.usuario_bus_id es el CHOFER HABITUAL del bus: un usuario
// bus con función «chofer» de la cooperativa del bus. En pantalla se llama
// «Chofer habitual». Despacho lo propone y deja elegir cualquier chofer activo.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');
const MIGRACION = 'supabase/migrations/20261209110000_chofer_habitual.sql';

test('migración: una transacción, comprueba antes y se detiene diciendo cuáles', () => {
    const sql = leer(MIGRACION);
    assert.match(sql, /^begin;$/m);
    assert.match(sql, /^commit;$/m);
    assert.match(sql, /notify pgrst, 'reload schema';/);

    // ¿Es chofer de esa cooperativa? rol 'bus' + funcion_bus 'chofer' en cooperativas_usuarios.
    assert.match(sql, /create or replace function public\._es_chofer_de_cooperativa\(p_perfil_id uuid, p_cooperativa_id uuid\)/);
    assert.match(sql, /and p\.rol = 'bus'\s+and cu\.funcion_bus = 'chofer'/);
    assert.match(sql, /cu\.cooperativa_id = p_cooperativa_id/);

    // Los datos que no cumplen: se detiene (no los cambia) y dice bus, usuario y por qué.
    const comprobacion = sql.indexOf('not public._es_chofer_de_cooperativa(b.usuario_bus_id, b.cooperativa_id)');
    assert.ok(comprobacion > 0);
    assert.match(sql, /raise exception E'Hay buses cuyo chofer habitual no es un usuario bus con función chofer de su cooperativa\./);
    assert.match(sql, /format\('función %s'/);
    assert.ok(comprobacion < sql.indexOf('create trigger buses_validar_chofer'));
    assert.doesNotMatch(sql, /^\s*update public\.buses/im);

    // Se puede ejecutar dos veces.
    assert.match(sql, /drop trigger if exists buses_validar_chofer on public\.buses;/);
    assert.match(sql, /drop trigger if exists cooperativas_usuarios_chofer_habitual on public\.cooperativas_usuarios;/);
});

test('migración: al guardar un bus y al cambiar la función de un chofer habitual', () => {
    const sql = leer(MIGRACION);
    assert.match(sql, /create trigger buses_validar_chofer\s+before insert or update of usuario_bus_id, cooperativa_id\s+on public\.buses/);
    assert.match(sql, /raise exception 'El chofer habitual debe ser un usuario bus con función chofer de la cooperativa del bus\.'\s+using errcode = '23503';/);

    // No deja dejar de ser chofer mientras sea habitual de un bus.
    assert.match(sql, /create trigger cooperativas_usuarios_chofer_habitual\s+before update of funcion_bus, cooperativa_id, perfil_id/);
    assert.match(sql, /old\.funcion_bus = 'chofer'\s+and \(new\.funcion_bus is distinct from 'chofer'/);
    assert.match(sql, /Es el chofer habitual del bus %\. Primero quítalo de ese bus/);

    // Las funciones internas no se llaman desde la API.
    for (const f of ['_es_chofer_de_cooperativa(uuid, uuid)', 'validar_chofer_habitual_bus()', 'validar_cambio_chofer_habitual()']) {
        assert.ok(sql.includes(`revoke all on function public.${f} from public, anon, authenticated;`), f);
    }
    // Despacho no cambia: viajes.usuario_bus_id no se toca.
    assert.doesNotMatch(sql, /public\.viajes/);
});

test('pantalla: «Chofer habitual» en el formulario, el lote, la tabla y el despacho', () => {
    const html = leer('frontend/pages/bus/buses.html');
    assert.match(html, />Chofer habitual \(opcional\)</);
    assert.match(html, />Chofer habitual</);
    assert.match(html, /función «chofer»/);
    assert.doesNotMatch(html, /Usuario bus asignado/);

    const lote = leer('frontend/js/buses-lote.js');
    assert.match(lote, /agregarSelectUsuario\("usuarioBusId", "Chofer habitual \(opcional\)"/);
    assert.doesNotMatch(lote, /"Usuario bus \(opcional\)"/);

    // Si la base dice que no es chofer de la cooperativa, se marca el campo.
    const buses = leer('frontend/js/buses.js');
    assert.match(buses, /error\?\.code === "23503" && \/chofer habitual\/i\.test\(mensaje\)/);
    assert.match(buses, /aún no hay choferes activos/);

    // Despacho: propone el chofer habitual y el campo es «Chofer *» (solo choferes activos).
    const despacho = leer('frontend/pages/oficinista/despacho.js');
    assert.match(despacho, /'Por defecto, el chofer habitual de este bus\. \* Campo obligatorio'/);
    assert.match(despacho, /'Este bus no tiene chofer habitual: elige un chofer\. \* Campo obligatorio'/);
    assert.match(despacho, /'Chofer \*'/);
});

test('el mensaje de la base sobre el chofer se muestra tal cual', async () => {
    const { mensajeErrorBus } = await import('../frontend/js/formularioBus.js');
    const texto = 'El chofer habitual debe ser un usuario bus con función chofer de la cooperativa del bus.';
    assert.equal(mensajeErrorBus({ code: '23503', message: texto }), texto);
});

test('migración: el controlador del viaje también lo puede operar', () => {
    const sql = leer('supabase/migrations/20261216090000_buses_tripulacion_despacho.sql');

    // Iniciar, validar, vender, manifiesto y reporte: chofer O controlador.
    assert.match(sql, /v_viaje\.usuario_bus_id is distinct from auth\.uid\(\)\s+and v_viaje\.controlador_bus_id is distinct from auth\.uid\(\)/);
    assert.match(sql, /v\.usuario_bus_id = auth\.uid\(\) or v\.controlador_bus_id = auth\.uid\(\)/);
    assert.match(sql, /create or replace function public\._exigir_lector_del_viaje[\s\S]*?perform public\.exigir_lector_despacho\(v_cooperativa\)/);
    assert.match(sql, /create or replace function public\.mis_viajes_de_hoy[\s\S]*?controlador_bus_id = auth\.uid\(\)/);
    assert.match(sql, /create or replace function public\._datos_viaje_operacion[\s\S]*?'controlador_bus'/);
});
