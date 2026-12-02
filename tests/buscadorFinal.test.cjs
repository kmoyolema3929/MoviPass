// Ejecutar: node --test tests/buscadorFinal.test.cjs
// Cambio 12 (buscador final): «Todos» con origen y destino (la causa estaba en
// la base), Origen y Destino como lista con buscador (combobox accesible),
// listas que dependen una de otra y «Horario de salida».
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8').replace(/\r\n/g, '\n');
const sinModulos = codigo => codigo.replace(/^import [\s\S]*?;\r?\n/gm, '').replace(/^export /gm, '');
const filtros = () => import('../frontend/js/filtrosBusqueda.js');
const MIGRACION = 'supabase/migrations/20261215100000_buscador_final.sql';

/** HTML entre <!-- buscador:inicio --> y <!-- buscador:fin -->, sin sangría. */
function bloque(ruta) {
    const html = leer(ruta);
    return html.slice(html.indexOf('<!-- buscador:inicio'), html.indexOf('<!-- buscador:fin -->'))
        .split('\n').map(l => l.trim()).filter(Boolean).join('\n');
}

/* ---------- 1. «Todos» con origen y destino ---------- */

test('1. la causa: la base seguía con buscar_viajes de 20261210 («v.fecha = p_fecha»); la final busca de hoy a 14 días', () => {
    // La definición aplicada antes: sin fecha no encontraba nada.
    assert.match(leer('supabase/migrations/20261210090000_destacados_en_lista.sql'), /and v\.fecha = p_fecha/);
    const sql = leer(MIGRACION);
    assert.match(sql, /^begin;/m);
    assert.match(sql, /^commit;/m);
    // Se rehace desde la definición de 20261212100000 (que no se había aplicado).
    assert.match(sql, /drop function if exists public\.buscar_viajes\(smallint, smallint, date, integer, uuid\);/);
    const buscar = sql.slice(sql.indexOf('create function public.buscar_viajes('), sql.indexOf('-- 3. proximos_viajes()'));
    assert.match(buscar, /and \(case when p_fecha is null then v\.fecha between hoy\.d and hoy\.d \+ 14\s+else v\.fecha = p_fecha and p_fecha >= hoy\.d end\)/);
    assert.match(buscar, /and public\.viaje_a_la_venta\(v\.id\)/); // el de hoy «En curso» no está a la venta
    assert.match(buscar, /order by d\.fecha, d\.hora, d\.cooperativa;/);
    assert.match(sql, /grant execute on function public\.buscar_viajes\(smallint, smallint, date, integer, uuid, text\) to anon, authenticated;/);
    assert.match(sql, /notify pgrst, 'reload schema';/);
    assert.doesNotMatch(sql, /^\s*(update|insert|delete)\s/im, 'no cambia datos');
});

test('1. la pantalla envía p_fecha null con «Todos» (y p_horario solo si se eligió)', async () => {
    const llamadas = [];
    const codigo = ['duracionViaje.js', 'filtrosBusqueda.js', 'consultaBusqueda.js']
        .map(a => leer(`frontend/js/${a}`)).map(sinModulos).join('\n');
    const contexto = vm.createContext({
        supabase: { rpc: async (nombre, params) => { llamadas.push([nombre, params]); return { data: [], error: null }; } },
        URLSearchParams, Intl, console: { warn() {} }
    });
    vm.runInContext(codigo, contexto);
    await contexto.buscarViajes({ origenCantonId: 901, destinoCantonId: 1801, fecha: null, asientos: 1 });
    assert.deepEqual(JSON.parse(JSON.stringify(llamadas[0])),
        ['buscar_viajes', { p_origen_canton_id: 901, p_destino_canton_id: 1801, p_fecha: null, p_asientos: 1 }]);
    await contexto.buscarViajes({ origenCantonId: 901, destinoCantonId: 1801, fecha: null, asientos: 1, horario: 'manana' });
    assert.equal(llamadas[1][1].p_horario, 'manana');
    await contexto.proximosViajes({ desde: '2026-12-01', hasta: '2026-12-15', horario: 'noche', limite: 10, desplazamiento: 0 });
    assert.equal(llamadas[2][1].p_horario, 'noche');
    await contexto.proximosViajes({ desde: '2026-12-01', hasta: '2026-12-15', limite: 10, desplazamiento: 0 });
    assert.equal('p_horario' in llamadas[3][1], false);

    // ciudades_con_viajes(): pares (final) o la versión anterior (sin pares).
    const pares = contexto.lugaresConViajes([{ origen_canton_id: 901, destino_canton_id: 1801 }]);
    const json = x => JSON.parse(JSON.stringify(x));
    assert.deepEqual(json([[...pares.origen], [...pares.destino], pares.pares]), [['901'], ['1801'], [['901', '1801']]]);
    const antes = contexto.lugaresConViajes([{ canton_id: 901, como_origen: true, como_destino: false }]);
    assert.deepEqual(json([[...antes.origen], [...antes.destino], antes.pares]), [['901'], [], null]);
});

/* ---------- 2. Lista con buscador (combobox) ---------- */

function elemento(etiqueta = 'div') {
    return {
        tagName: etiqueta.toUpperCase(), id: '', value: '', label: '', textContent: '', className: '', hidden: false,
        children: [], dataset: {}, atributos: {}, escuchas: {},
        classList: {
            clases: new Set(),
            add(c) { this.clases.add(c); }, remove(c) { this.clases.delete(c); },
            toggle(c, si) { (si === undefined ? !this.clases.has(c) : si) ? this.clases.add(c) : this.clases.delete(c); },
            contains(c) { return this.clases.has(c); }
        },
        appendChild(h) { this.children.push(h); return h; },
        append(...h) { this.children.push(...h); },
        replaceChildren(...h) { this.children = h; },
        setAttribute(n, v) { this.atributos[n] = String(v); },
        getAttribute(n) { return this.atributos[n]; },
        removeAttribute(n) { delete this.atributos[n]; },
        addEventListener(t, f) { (this.escuchas[t] ??= []).push(f); },
        dispatchEvent(e) { (this.escuchas[e.type] ?? []).forEach(f => f(e)); return true; },
        contains(n) { return n === this; },
        focus() { foco.actual = this; },
        get selectedOptions() {
            return this.children.flatMap(c => c.children.length ? c.children : [c]).filter(o => o.tagName === 'OPTION' && o.value === this.value);
        }
    };
}
const foco = { actual: null };

function iniciarCombo() {
    const ids = {};
    for (const sufijo of ['', '-boton', '-panel', '-buscar', '-lista', '-vacio']) {
        ids[`destino${sufijo}`] = Object.assign(elemento(sufijo === '' ? 'select' : 'div'), { id: `destino${sufijo}` });
    }
    const select = ids.destino;
    ids['destino-panel'].hidden = true;
    ids['destino-vacio'].hidden = true;
    const opcion = (valor, texto) => Object.assign(elemento('option'), { value: valor, textContent: texto });
    const grupo = (label, ...ops) => Object.assign(elemento('optgroup'), { label, children: ops });
    select.children = [opcion('', 'Cualquier ciudad'),
        grupo('Guayas', opcion('901', 'Guayaquil')),
        grupo('Santo Domingo de los Tsáchilas', opcion('2301', 'Santo Domingo')),
        grupo('Tungurahua', opcion('1801', 'Ambato'), opcion('1802', 'Baños de Agua Santa'))];
    const cambios = [];
    select.addEventListener('change', () => cambios.push(select.value));
    const documento = { getElementById: id => ids[id], createElement: elemento, addEventListener() {}, removeEventListener() {} };
    const codigo = [leer('frontend/js/filtrosBusqueda.js'), leer('frontend/js/comboCiudad.js')].map(sinModulos).join('\n');
    const contexto = vm.createContext({ document: documento, Event: class { constructor(t) { this.type = t; } }, Intl, URLSearchParams });
    vm.runInContext(codigo, contexto);
    const combo = contexto.crearComboCiudad('destino');
    const tecla = (id, key) => ids[id].dispatchEvent({ type: 'keydown', key, preventDefault() {}, stopPropagation() {} });
    const escribir = texto => { ids['destino-buscar'].value = texto; ids['destino-buscar'].dispatchEvent({ type: 'input' }); };
    /** Opciones visibles (la ciudad), en orden. */
    const visibles = () => ids['destino-lista'].children.map(o => o.children[0].textContent);
    const activa = () => ids['destino-buscar'].atributos['aria-activedescendant'];
    return { ids, select, combo, cambios, tecla, escribir, visibles, activa };
}

test('2. combobox: al tocar se abre una lista simple A-Z con «Cualquier ciudad» primero y la provincia a la derecha; se elige tocando', () => {
    const c = iniciarCombo();
    assert.equal(c.ids['destino-boton'].textContent, 'Cualquier ciudad');
    c.ids['destino-boton'].dispatchEvent({ type: 'click' });
    assert.equal(c.ids['destino-panel'].hidden, false);
    assert.equal(c.ids['destino-boton'].atributos['aria-expanded'], 'true');
    assert.equal(foco.actual, c.ids['destino-buscar']);
    // Sin títulos de provincia: una lista simple en orden alfabético por ciudad.
    assert.deepEqual(c.visibles(), ['Cualquier ciudad', 'Ambato', 'Baños de Agua Santa', 'Guayaquil', 'Santo Domingo']);
    const nodos = c.ids['destino-lista'].children;
    assert.ok(nodos.every(n => n.atributos.role === 'option'), 'sin grupos');
    // La provincia, pequeña y a la derecha (oculta al lector, que lee «Ambato, Tungurahua»).
    const ambato = nodos[1];
    assert.deepEqual(ambato.children.map(n => [n.className, n.textContent]),
        [['mp-combo__ciudad', 'Ambato'], ['mp-combo__provincia', 'Tungurahua']]);
    assert.equal(ambato.children[1].atributos['aria-hidden'], 'true');
    assert.equal(ambato.atributos['aria-label'], 'Ambato, Tungurahua');
    // «Cualquier ciudad» sin provincia ni aria-label.
    assert.equal(nodos[0].children.length, 1);
    assert.equal(nodos[0].atributos['aria-label'], undefined);
    // Tocar una opción la elige, cierra y avisa con «change»; el campo cerrado muestra solo la ciudad.
    nodos[3].dispatchEvent({ type: 'click' });
    assert.equal(c.select.value, '901');
    assert.equal(c.ids['destino-boton'].textContent, 'Guayaquil');
    assert.equal(c.ids['destino-panel'].hidden, true);
    assert.deepEqual(c.cambios, ['901']);
});

test('2. combobox: filtra mientras se escribe, sin tildes ni mayúsculas («sto» → Santo Domingo); sin coincidencias, el mensaje', () => {
    const c = iniciarCombo();
    c.ids['destino-boton'].dispatchEvent({ type: 'click' });
    c.escribir('sto');
    assert.deepEqual(c.visibles(), ['Santo Domingo']);
    c.escribir('BANOS');
    assert.deepEqual(c.visibles(), ['Baños de Agua Santa']);
    c.escribir('tungu'); // por la provincia
    assert.deepEqual(c.visibles(), ['Ambato', 'Baños de Agua Santa']);
    c.escribir('xyz');
    assert.deepEqual(c.visibles(), []);
    assert.equal(c.ids['destino-vacio'].hidden, false);
    assert.equal(c.activa(), undefined);
});

test('2. combobox: teclado (flechas, Enter, Escape, Tab) y aria-activedescendant', () => {
    const c = iniciarCombo();
    // Flecha abajo en el botón abre.
    c.tecla('destino-boton', 'ArrowDown');
    assert.equal(c.ids['destino-panel'].hidden, false);
    const buscar = c.ids['destino-buscar'];
    assert.equal(buscar.atributos.role, undefined, 'el rol va en el HTML');
    assert.equal(c.activa(), 'destino-opcion-0'); // «Cualquier ciudad» (la elegida)
    c.tecla('destino-buscar', 'ArrowDown');
    c.tecla('destino-buscar', 'ArrowDown');
    assert.equal(c.activa(), 'destino-opcion-2'); // Baños de Agua Santa
    c.tecla('destino-buscar', 'ArrowUp');
    c.tecla('destino-buscar', 'Enter');
    assert.equal(c.select.value, '1801'); // Ambato
    assert.equal(foco.actual, c.ids['destino-boton']);
    // Escape cierra sin cambiar.
    c.tecla('destino-boton', 'Enter');
    c.escribir('gua');
    c.tecla('destino-buscar', 'Escape');
    assert.equal(c.ids['destino-panel'].hidden, true);
    assert.equal(c.select.value, '1801');
    // Tab con texto elige la activa y deja seguir el foco.
    c.tecla('destino-boton', ' ');
    c.escribir('gua');
    c.tecla('destino-buscar', 'Tab');
    assert.equal(c.select.value, '901');
    assert.equal(c.ids['destino-boton'].textContent, 'Guayaquil');
    assert.deepEqual(c.cambios, ['1801', '901']);
    // Un cambio desde fuera (Limpiar) actualiza el botón.
    c.select.value = '';
    c.select.dispatchEvent({ type: 'change' });
    assert.equal(c.ids['destino-boton'].textContent, 'Cualquier ciudad');
});

test('2. HTML: patrón combobox de ARIA en las dos páginas (botón, cuadro combobox, listbox y mensaje)', () => {
    const html = bloque('frontend/index.html');
    assert.equal(bloque('frontend/pages/cliente/buscar.html'), html);
    for (const [lado, hacia] of [['origen', 'desde'], ['destino', 'hacia']]) {
        assert.match(html, new RegExp(`<select id="${lado}" class="visually-hidden" tabindex="-1" aria-hidden="true">`));
        assert.match(html, new RegExp(`<button id="${lado}-boton" type="button" class="form-select form-select-sm mp-combo__boton"\\naria-haspopup="listbox" aria-expanded="false" aria-controls="${lado}-panel"`));
        assert.match(html, new RegExp(`<input id="${lado}-buscar" type="text" class="form-control form-control-sm mp-combo__buscar"\\nrole="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls="${lado}-lista"`));
        assert.match(html, new RegExp(`<div id="${lado}-lista" class="mp-combo__lista" role="listbox"`));
        assert.match(html, new RegExp(`<p id="${lado}-vacio" class="mp-combo__vacio" role="status" hidden>No hay viajes ${hacia} esa ciudad</p>`));
        assert.match(html, new RegExp(`<p id="${lado}-nota" class="mp-filtros__nota mb-0" aria-live="polite" hidden></p>`));
    }
    // Sin librerías nuevas: solo los módulos del proyecto.
    assert.match(leer('frontend/js/busqueda.js'), /import \{ crearComboCiudad \} from '\.\/comboCiudad\.js';/);
    assert.doesNotMatch(leer('frontend/index.html'), /choices|select2|tom-select|awesomplete/i);
    // Teléfono: opciones altas y letra de 16 px en el cuadro.
    const css = leer('frontend/css/movipass.css');
    assert.match(css, /@media \(pointer: coarse\), \(max-width: 991\.98px\) \{\s+\.mp-combo__opcion \{ align-items: center; min-height: 2\.75rem; font-size: 1rem; \}/);
    // La provincia, pequeña y gris a la derecha; sin títulos de provincia.
    assert.match(css, /\.mp-combo__opcion \{\s+display: flex; align-items: baseline; justify-content: space-between;/);
    assert.match(css, /\.mp-combo__provincia \{ flex-shrink: 0; font-size: \.75rem; font-weight: 400; color: var\(--mp-texto-suave\); text-align: right; \}/);
    assert.doesNotMatch(css, /\.mp-combo__grupo/);
    assert.doesNotMatch(leer('frontend/js/comboCiudad.js'), /mp-combo__grupo|role', 'group'/);
});

/* ---------- 3. Listas que dependen una de otra ---------- */

test('3. ciudades posibles según la otra lista; paradas intermedias fuera (buscar_viajes no busca tramos)', async () => {
    const { ciudadesPosibles, coincideCiudad } = await filtros();
    const pares = [['901', '1801'], ['901', '1101'], ['1801', '901']];
    assert.deepEqual([...ciudadesPosibles(pares, 'destino', '901')], ['1801', '1101']);
    assert.deepEqual([...ciudadesPosibles(pares, 'origen', '901')], ['1801']);
    assert.equal(ciudadesPosibles(pares, 'destino', ''), null);  // «Cualquier ciudad»: todas
    assert.equal(ciudadesPosibles(null, 'destino', '901'), null); // sin pares: todas
    assert.equal(coincideCiudad('Santo Domingo', 'sto dom'), true);
    assert.equal(coincideCiudad('Quito', 'sto'), false);

    const sql = leer(MIGRACION);
    const ciudades = sql.slice(sql.indexOf('create function public.ciudades_con_viajes()'));
    assert.match(ciudades, /returns table \(origen_canton_id smallint, destino_canton_id smallint\)/);
    assert.match(ciudades, /select distinct f\.origen_canton_id::smallint, f\.destino_canton_id::smallint/);
    assert.doesNotMatch(ciudades.slice(0, ciudades.indexOf('$$;')), /paradas/);
    assert.match(sql, /grant execute on function public\.ciudades_con_viajes\(\) to anon, authenticated;/);
    // buscar_viajes compara el origen y el destino de la frecuencia (no tramos).
    assert.match(sql, /where f\.origen_canton_id = p_origen_canton_id\s+and f\.destino_canton_id = p_destino_canton_id/);
});

/* ---------- 4. Horario de salida ---------- */

test('4. horario: botones debajo de Cuándo, en la dirección, en el resumen y en la base (antes de contar y paginar)', async () => {
    const f = await filtros();
    assert.deepEqual(Object.values(f.HORARIOS), ['Cualquiera', 'Madrugada', 'Por la mañana', 'Por la tarde', 'Por la noche']);
    assert.equal(f.horarioValido('tarde'), 'tarde');
    assert.equal(f.horarioValido('siesta'), '');
    assert.equal(f.busquedaDesdeUrl('?horario=noche', '2026-12-01').horario, 'noche');
    assert.equal(f.consultaConFiltros('', { cuando: 'hoy', horario: 'madrugada', asientos: '1' }), '?cuando=hoy&horario=madrugada');
    assert.equal(f.resumenFiltros({ origen: '', destino: '', cuando: 'hoy', horario: 'tarde', asientos: '1' }), 'Todos los viajes · Hoy · Por la tarde · 1 asiento');
    assert.equal(f.textoProximos(0, 'todos', false, false, '', true), 'No hay viajes en ese horario a la venta en los próximos días. Prueba con otro filtro.');

    const html = bloque('frontend/index.html');
    assert.ok(html.indexOf('id="filtros-cuando"') < html.indexOf('id="filtros-horario"'));
    assert.ok(html.indexOf('id="filtros-horario"') < html.indexOf('id="asientos"'));
    assert.deepEqual([...html.matchAll(/data-horario="([a-z]*)"/g)].map(m => m[1]), ['', 'madrugada', 'manana', 'tarde', 'noche']);
    assert.match(html, /data-horario="madrugada" aria-pressed="false" title="De 00:00 a 05:59">Madrugada</);
    // «Limpiar» lo quita.
    assert.match(leer('frontend/js/portadaDistribucion.js'), /ponerHorario\(''\);/);
    // «Buscar viajes» del menú lleva el horario.
    assert.match(leer('frontend/js/menus.js'), /'horario'/);

    const sql = leer(MIGRACION);
    assert.match(sql, /when 'madrugada' then p_hora < time '06:00'/);
    assert.match(sql, /when 'manana' then p_hora >= time '06:00' and p_hora < time '12:00'/);
    assert.match(sql, /when 'tarde' then p_hora >= time '12:00' and p_hora < time '18:00'/);
    assert.match(sql, /when 'noche' then p_hora >= time '18:00'/);
    const proximos = sql.slice(sql.indexOf('create function public.proximos_viajes('), sql.indexOf('-- 4. ciudades_con_viajes()'));
    const disponibles = proximos.slice(proximos.indexOf('disponibles as ('), proximos.indexOf('primeros as ('));
    assert.match(disponibles, /and public\._en_horario\(d\.hora, p_horario\)/);
    assert.match(sql, /grant execute on function public\.proximos_viajes\(date, date, uuid, integer, integer, text, text\) to anon, authenticated;/);
    assert.match(sql, /revoke all on function public\._en_horario\(time, text\) from public, anon, authenticated;/);
});
