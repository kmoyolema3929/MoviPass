// Ejecutar: node --test tests/camposNumericos.test.cjs
// Cambio 12: teléfonos y RUC solo con números, con su máximo y validación en
// vivo, con las mismas reglas que la base (validar_perfil,
// telefono_contacto_valido y ruc_ecuatoriano_valido).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync, statSync } = require('node:fs');
const { join } = require('node:path');

const validaciones = () => import('../frontend/js/validaciones.js');
const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');
const PAGINAS = join(__dirname, '../frontend/pages');

/* ---------- Lógica pura ---------- */

test('limpiarDigitos: quita letras, espacios y símbolos y recorta al máximo', async () => {
    const { limpiarDigitos, MAXIMO_DIGITOS } = await validaciones();
    assert.equal(limpiarDigitos('(02) 234-5678'), '022345678');
    assert.equal(limpiarDigitos('09a8 66.74-84'), '098667484');
    assert.equal(limpiarDigitos('098667484565555', MAXIMO_DIGITOS.telefonoContacto), '0986674845');
    assert.equal(limpiarDigitos('17900123450019999', MAXIMO_DIGITOS.ruc), '1790012345001');
    assert.equal(limpiarDigitos(null), '');
    assert.deepEqual(MAXIMO_DIGITOS, { cedula: 10, celular: 10, telefonoContacto: 10, ruc: 13 });
});

test('celularValido (teléfono personal): 09 y 8 dígitos, como validar_perfil()', async () => {
    const { celularValido } = await validaciones();
    assert.equal(celularValido('0991234567'), true);
    for (const malo of ['099123456', '09912345678', '0891234567', '022345678', '099 123 4567', '', null]) {
        assert.equal(celularValido(malo), false, String(malo));
    }
});

test('telefonoContactoValido (cooperativa): celular de 10 o fijo de 9 con provincia 2-7', async () => {
    const { telefonoContactoValido } = await validaciones();
    assert.equal(telefonoContactoValido('0991234567'), true);   // celular
    for (const provincia of [2, 3, 4, 5, 6, 7]) {
        assert.equal(telefonoContactoValido(`0${provincia}2345678`), true, `fijo ${provincia}`);
    }
    assert.equal(telefonoContactoValido('02 234-5678'), true);  // limpia como limpiar_telefono()
    assert.equal(telefonoContactoValido('098667484565555'), false); // 15 dígitos (el caso reportado)
    assert.equal(telefonoContactoValido('099123456'), false);   // celular corto
    assert.equal(telefonoContactoValido('0223456789'), false);  // fijo largo
    assert.equal(telefonoContactoValido('012345678'), false);   // provincia 1
    assert.equal(telefonoContactoValido('082345678'), false);   // provincia 8
    assert.equal(telefonoContactoValido('22345678'), false);    // sin el 0
});

test('rucValido: 13 dígitos, provincia válida y terminación 001 o mayor', async () => {
    const { rucValido } = await validaciones();
    assert.equal(rucValido('1790012345001'), true);
    assert.equal(rucValido('3090012345002'), true);
    assert.equal(rucValido('1790012345'), false);       // 10 dígitos (el caso reportado)
    assert.equal(rucValido('17900123450011'), false);   // 14 dígitos
    assert.equal(rucValido('1790012345000'), false);    // termina en 000
    assert.equal(rucValido('2590012345001'), false);    // provincia 25
    assert.equal(rucValido('17900A2345001'), false);
});

test('las reglas de cada formulario usan las de validaciones.js (sin duplicar)', async () => {
    const coop = await import('../frontend/js/reglasCooperativa.js');
    const cuenta = await import('../frontend/js/reglasCuenta.js');
    const v = await validaciones();
    assert.equal(coop.rucValido, v.rucValido);
    assert.equal(coop.telefonoContactoValido, v.telefonoContactoValido);

    const buena = { nombre: 'Flota Imbabura', ruc: '1790012345001', direccion: 'Av. Amazonas', telefono: '022345678' };
    assert.deepEqual(coop.revisarCooperativa(buena), {});
    assert.equal(coop.revisarCooperativa({ ...buena, telefono: '098667484565555' }).telefono, coop.MENSAJE_TELEFONO_CONTACTO);
    assert.equal(coop.MENSAJE_TELEFONO_CONTACTO, 'Escribe un celular (09xxxxxxxx) o un fijo con código de provincia (02xxxxxxx)');
    assert.equal(coop.revisarCooperativa({ ...buena, ruc: '1790012345' }).ruc, coop.MENSAJE_RUC);
    assert.equal(coop.MENSAJE_RUC, 'El RUC debe tener 13 dígitos y terminar en 001 o más');
    // Nombre de 3 a 120 y dirección de 5 a 200, como validar_cooperativa().
    assert.ok(coop.revisarCooperativa({ ...buena, nombre: 'AB' }).nombre);
    assert.ok(coop.revisarCooperativa({ ...buena, nombre: 'A'.repeat(121) }).nombre);
    assert.equal(coop.revisarCooperativa({ ...buena, nombre: 'A'.repeat(120) }).nombre, undefined);
    assert.ok(coop.revisarCooperativa({ ...buena, direccion: 'Av.' }).direccion);
    assert.ok(coop.revisarCooperativa({ ...buena, direccion: 'x'.repeat(201) }).direccion);

    assert.equal(cuenta.revisarTelefono(''), '');
    assert.equal(cuenta.revisarTelefono('0991234567'), '');
    assert.equal(cuenta.revisarTelefono('022345678'), cuenta.MENSAJE_CELULAR); // el personal: solo celular
});

/* ---------- Ayudas de pantalla (con un campo simulado) ---------- */

function campoSimulado({ value = '', maxLength = -1, campo = 'telefono' } = {}) {
    const oyentes = {};
    return {
        value, maxLength, readOnly: false, disabled: false,
        dataset: { campo },
        selectionStart: value.length, selectionEnd: value.length,
        classList: { estado: new Set(), toggle(c, si) { si ? this.estado.add(c) : this.estado.delete(c); }, remove(c) { this.estado.delete(c); } },
        atributos: {},
        setAttribute(n, v) { this.atributos[n] = v; },
        removeAttribute(n) { delete this.atributos[n]; },
        setSelectionRange(a) { this.selectionStart = this.selectionEnd = a; },
        addEventListener(tipo, f) { (oyentes[tipo] ??= []).push(f); },
        dispatchEvent(e) { (oyentes[e.type] ?? []).forEach(f => f(e)); },
        emitir(tipo, extra = {}) {
            const e = { type: tipo, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...extra };
            (oyentes[tipo] ?? []).forEach(f => f(e));
            return e;
        }
    };
}

test('soloDigitos: al escribir y al pegar deja solo números y respeta el máximo', async () => {
    const { soloDigitos } = await import('../frontend/js/formularios.js');
    const campo = campoSimulado({ maxLength: 10 });
    soloDigitos(campo);

    campo.value = '09a8-66';
    campo.emitir('input');
    assert.equal(campo.value, '09866');

    // Pegar con símbolos: se limpia antes de recortar (maxlength no corta dígitos).
    const telefono = campoSimulado({ maxLength: 10 });
    soloDigitos(telefono);
    const pegar = telefono.emitir('paste', { clipboardData: { getData: () => '(02) 234-5678' } });
    assert.equal(pegar.defaultPrevented, true);
    assert.equal(telefono.value, '022345678');

    const largo = campoSimulado({ maxLength: 10 });
    soloDigitos(largo);
    largo.emitir('paste', { clipboardData: { getData: () => '098667484565555' } });
    assert.equal(largo.value, '0986674845');

    const ruc = campoSimulado({ campo: 'ruc' });
    soloDigitos(ruc, 13);
    ruc.value = '1790012345001999';
    ruc.emitir('input');
    assert.equal(ruc.value, '1790012345001');
});

test('validarEnVivo: el error sale al salir del campo y se actualiza al escribir', async () => {
    const { validarEnVivo } = await import('../frontend/js/formularios.js');
    const { revisarCooperativa } = await import('../frontend/js/reglasCooperativa.js');
    const telefono = campoSimulado({ value: '0986', campo: 'telefono' });
    const aviso = { textContent: '' };
    const form = {
        querySelectorAll: () => [telefono],
        querySelector: sel => (sel === '[data-error="telefono"]' ? aviso : null)
    };
    const enVivo = validarEnVivo(form, () => revisarCooperativa({ nombre: 'Flota', ruc: '1790012345001', direccion: 'Av. Quito', telefono: telefono.value }));

    // Antes de salir del campo no se muestra nada.
    telefono.emitir('input');
    assert.equal(aviso.textContent, '');

    telefono.emitir('blur');
    assert.match(aviso.textContent, /celular \(09xxxxxxxx\) o un fijo/);
    assert.equal(telefono.classList.estado.has('is-invalid'), true);

    // Una vez mostrado, se actualiza mientras escribe.
    telefono.value = '022345678';
    telefono.emitir('input');
    assert.equal(aviso.textContent, '');
    assert.equal(telefono.classList.estado.has('is-invalid'), false);

    // reiniciar(): al abrir otra vez el formulario, vuelve a esperar el blur.
    enVivo.reiniciar();
    telefono.value = '1';
    telefono.emitir('input');
    assert.equal(aviso.textContent, '');
});

/* ---------- Campos en las pantallas ---------- */

function paginasHtml(dir) {
    return readdirSync(dir).flatMap(nombre => {
        const ruta = join(dir, nombre);
        return statSync(ruta).isDirectory() ? paginasHtml(ruta) : nombre.endsWith('.html') ? [ruta] : [];
    });
}

test('todo campo de teléfono o RUC tiene inputmode numérico y su maxlength', () => {
    let revisados = 0;
    for (const archivo of paginasHtml(PAGINAS)) {
        const html = readFileSync(archivo, 'utf8');
        for (const [etiqueta] of html.matchAll(/<input\b[^>]*>/g)) {
            const telefono = /type="tel"|data-campo="telefono[^"]*"/.test(etiqueta);
            const ruc = /data-campo="ruc"/.test(etiqueta);
            if (!telefono && !ruc) continue;
            revisados++;
            assert.match(etiqueta, /inputmode="numeric"/, `${archivo}: ${etiqueta}`);
            assert.match(etiqueta, ruc ? /maxlength="13"/ : /maxlength="10"/, `${archivo}: ${etiqueta}`);
        }
    }
    assert.ok(revisados >= 5, `se revisaron ${revisados} campos`);
});

test('las pantallas conectan soloDigitos y validarEnVivo', () => {
    const asistente = leer('frontend/js/asistenteCooperativa.js');
    assert.match(asistente, /soloDigitos\(campoCoop\.ruc, MAXIMO_DIGITOS\.ruc\)/);
    assert.match(asistente, /soloDigitos\(campoCoop\.telefono, MAXIMO_DIGITOS\.telefonoContacto\)/);
    assert.match(asistente, /validarEnVivo\(formulario, \(\) => \(\{\s*\.\.\.revisarCooperativa/);
    // «Siguiente» no avanza con errores (mostrarErrores enfoca el primero).
    assert.match(asistente, /if \(!creadaId && !marcarErrores\(formulario, revisarCooperativa\(valores\(campoCoop\)\)\)\) return;/);

    for (const archivo of ['frontend/js/perfil.js', 'frontend/js/miPersonal.js', 'frontend/js/completarDatos.js']) {
        const js = leer(archivo);
        assert.match(js, /soloDigitos\(campos\.telefono\)/, archivo);
        assert.match(js, /validarEnVivo\(form,/, archivo);
    }
});
