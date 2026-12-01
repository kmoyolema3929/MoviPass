// Ejecutar: node --test tests/panelAdmin.test.cjs
// Panel del superadministrador (cambio 1, parte C).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const cargar = () => import('../frontend/js/panelAdmin.js');
const leer = ruta => readFileSync(join(__dirname, '..', ruta), 'utf8');

const filas = [
    { id: 'u1', cedula: '1712345678', nombres: 'Ana', apellidos: 'Pérez', correo: 'ana@x.com', rol: 'cooperativa', estado: 'activo',
      cooperativa_id: 'c1', cooperativa: 'Flota Imbabura', correo_confirmado: true },
    { id: 'u2', cedula: '1798765432', nombres: 'Luis', apellidos: 'Álvarez', correo: 'luis@x.com', rol: 'bus', estado: 'activo',
      cooperativa_id: 'c1', cooperativa: 'Flota Imbabura', funcion_bus: 'chofer', correo_confirmado: true },
    { id: 'u2', cedula: '1798765432', nombres: 'Luis', apellidos: 'Álvarez', correo: 'luis@x.com', rol: 'bus', estado: 'activo',
      cooperativa_id: 'c2', cooperativa: 'Amazonas', funcion_bus: 'dueno', correo_confirmado: true },
    { id: 'u3', cedula: '0102030405', nombres: 'Sofía', apellidos: 'Mora', correo: 'sofia@x.com', rol: 'oficinista', estado: 'suspendido',
      cooperativa_id: 'c2', cooperativa: 'Amazonas', ubicacion_oficina: 'Terminal Quitumbe', correo_confirmado: false },
    { id: 'u4', cedula: '0912345678', nombres: 'Carla', apellidos: 'Ruiz', correo: 'carla@x.com', rol: 'cliente', estado: 'activo',
      cooperativa_id: null, correo_confirmado: true }
];

test('unirUsuarios: una fila por persona con todas sus cooperativas, ordenadas por apellido', async () => {
    const { unirUsuarios } = await cargar();
    const usuarios = unirUsuarios(filas);
    assert.deepEqual(usuarios.map(u => u.id), ['u2', 'u3', 'u1', 'u4']);
    assert.deepEqual(usuarios[0].cooperativas.map(c => c.nombre), ['Flota Imbabura', 'Amazonas']);
    assert.deepEqual(usuarios.find(u => u.id === 'u4').cooperativas, []);
});

test('resumenUsuarios: total, por rol, suspendidos y sin correo confirmado', async () => {
    const { unirUsuarios, resumenUsuarios } = await cargar();
    const r = resumenUsuarios(unirUsuarios(filas));
    assert.equal(r.total, 4);
    assert.deepEqual(r.porRol, { administrador: 0, cooperativa: 1, oficinista: 1, bus: 1, cliente: 1 });
    assert.equal(r.suspendidos, 1);
    assert.equal(r.sinConfirmar, 1);
});

test('filtrarUsuarios por rol, cooperativa, estado y texto (sin tildes)', async () => {
    const { unirUsuarios, filtrarUsuarios } = await cargar();
    const u = unirUsuarios(filas);
    assert.deepEqual(filtrarUsuarios(u, { rol: 'bus' }).map(x => x.id), ['u2']);
    assert.deepEqual(filtrarUsuarios(u, { cooperativa: 'c2' }).map(x => x.id), ['u2', 'u3']);
    assert.deepEqual(filtrarUsuarios(u, { cooperativa: 'ninguna' }).map(x => x.id), ['u4']);
    assert.deepEqual(filtrarUsuarios(u, { estado: 'suspendido' }).map(x => x.id), ['u3']);
    assert.deepEqual(filtrarUsuarios(u, { texto: 'alvarez' }).map(x => x.id), ['u2']);
    assert.deepEqual(filtrarUsuarios(u, { texto: '0102' }).map(x => x.id), ['u3']);
    assert.deepEqual(filtrarUsuarios(u, { texto: 'SOFIA@' }).map(x => x.id), ['u3']);
    assert.deepEqual(filtrarUsuarios(u, { rol: 'bus', cooperativa: 'c2', texto: 'luis' }).map(x => x.id), ['u2']);
    assert.equal(filtrarUsuarios(u).length, 4);
});

test('textoCooperativas muestra la función o la oficina en cada cooperativa', async () => {
    const { unirUsuarios, textoCooperativas } = await cargar();
    const u = unirUsuarios(filas);
    assert.equal(textoCooperativas(u.find(x => x.id === 'u2')), 'Chofer · Flota Imbabura, Dueño · Amazonas');
    assert.equal(textoCooperativas(u.find(x => x.id === 'u3')), 'Terminal Quitumbe · Amazonas');
    assert.equal(textoCooperativas(u.find(x => x.id === 'u1')), 'Flota Imbabura');
});

test('resumenCooperativas cuenta su personal y avisa si no tiene gerente', async () => {
    const { unirUsuarios, resumenCooperativas, filtrarCooperativas } = await cargar();
    const coops = [
        { id: 'c1', nombre: 'Flota Imbabura', ruc: '1790012345001', estado: 'activa' },
        { id: 'c2', nombre: 'Amazonas', ruc: '1890012345001', estado: 'suspendida' },
        { id: 'c3', nombre: 'Nueva', ruc: '0190012345001', estado: 'activa' }
    ];
    const r = resumenCooperativas(coops, unirUsuarios(filas));
    assert.deepEqual(r.map(c => [c.gerentes, c.oficinistas, c.usuariosBus, c.sinGerente]),
        [[1, 0, 1, false], [0, 1, 1, true], [0, 0, 0, true]]);
    // Cambio 12: «Asignar usuario» cuando no hay gerente ACTIVO (uno suspendido no cuenta).
    assert.deepEqual(r.map(c => [c.gerentesActivos, c.sinGerenteActivo]), [[1, false], [0, true], [0, true]]);
    const conSuspendido = unirUsuarios(filas.map(f => (f.id === 'u1' ? { ...f, estado: 'suspendido' } : f)));
    const r2 = resumenCooperativas(coops, conSuspendido);
    assert.deepEqual([r2[0].gerentes, r2[0].sinGerente, r2[0].sinGerenteActivo], [1, false, true]);
    assert.deepEqual(filtrarCooperativas(r, { estado: 'activa' }).map(c => c.id), ['c1', 'c3']);
    assert.deepEqual(filtrarCooperativas(r, { texto: '1890' }).map(c => c.id), ['c2']);
    assert.deepEqual(filtrarCooperativas(r, { texto: 'imbabura' }).map(c => c.id), ['c1']);
});

test('pantallas del superadministrador: cooperativa y su usuario en un solo paso, en el panel', () => {
    // Cambio 12: la ventana está en el panel (antes en cooperativa/cooperativas.html).
    const html = leer('frontend/pages/administrador/index.html');
    const js = leer('frontend/js/asistenteCooperativa.js');
    // Asistente de 3 pasos, contraseña temporal y sin el ingreso propio de antes.
    assert.match(html, /class="mp-pasos"/);
    assert.match(html, /data-accion="generar"[^>]*>Generar contraseña temporal</);
    assert.doesNotMatch(html, /id="formAcceso"/);
    assert.match(leer('frontend/js/inicioAdmin.js'), /exigirRoles\(\['administrador'\]\)/);
    assert.match(js, /crearCuentaPersonal\(\{[\s\S]*?rol: 'cooperativa'[\s\S]*?temporal: true/);

    for (const id of ['filtroRol', 'filtroCooperativa', 'buscarUsuario', 'tablaUsuarios', 'tablaCooperativasPanel',
        'btnNuevaCooperativa', 'modalCooperativa', 'formCooperativa']) {
        assert.match(html, new RegExp(`id="${id}"`), id);
    }
    assert.match(leer('frontend/js/inicioAdmin.js'), /rpc\('usuarios_para_admin'\)/);
});

test('panel (cambio 12): accesos rápidos, textos y una sola ventana para «Asignar usuario»', () => {
    const html = leer('frontend/pages/administrador/index.html');
    const accesos = html.slice(html.indexOf('aria-label="Accesos rápidos"'), html.indexOf('<ul class="nav nav-tabs"'));
    // Sin «Cooperativas»: es esta misma página (la pestaña de «Inicio»).
    assert.deepEqual([...accesos.matchAll(/<h2 class="h6 mb-1">([^<]+)<\/h2>/g)].map(m => m[1]),
        ['Publicidad', 'Usuarios']);
    assert.doesNotMatch(accesos, /href="#cooperativas"/);
    assert.doesNotMatch(html, /gestor-gerentes|vista-general|cooperativa\/cooperativas\.html/);

    // Título del paso: «Usuario de la cooperativa (gerente)»; en las tablas, «Gerente(s)».
    assert.match(html, /<li data-paso="2">Usuario de la cooperativa \(gerente\)<\/li>/);
    assert.match(html, /<legend class="h6">Usuario de la cooperativa \(gerente\)<\/legend>/);
    assert.match(html, /<th scope="col">Gerentes<\/th>/);
    assert.equal((html.match(/id="formCooperativa"/g) ?? []).length, 1, 'un solo formulario');

    const js = leer('frontend/js/inicioAdmin.js');
    assert.match(js, /if \(c\.sinGerenteActivo\) \{\s*grupo\.appendChild\(boton\('Asignar usuario'/);
    assert.match(js, /asistente\.abrirAsignarUsuario\(c\)/);
    assert.match(js, /asistente\.abrirEditar\(c\)/);
    const asistente = leer('frontend/js/asistenteCooperativa.js');
    assert.match(asistente, /function abrirAsignarUsuario\(c\)[\s\S]*?irAlPaso\(2\)/);
    // Las pestañas se abren desde el menú.
    assert.match(js, /PESTANAS = \{ cooperativas: 'tabCooperativas', usuarios: 'tabUsuarios' \}/);
    assert.match(js, /hash === 'nueva'/);
});

test('páginas que sobran: redirección al panel y su JS borrado', () => {
    const { existsSync } = require('node:fs');
    for (const [pagina, destino] of [
        ['frontend/pages/administrador/gestor-gerentes.html', 'index.html#cooperativas'],
        ['frontend/pages/administrador/vista-general.html', 'index.html#cooperativas']
    ]) {
        const html = leer(pagina);
        assert.match(html, new RegExp(`location\\.replace\\('${destino.replace('.', '\\.')}'\\)`), pagina);
        assert.doesNotMatch(html, /exigirRoles|type="module"/, pagina);
    }
    const coop = leer('frontend/pages/cooperativa/cooperativas.html');
    assert.match(coop, /location\.replace\('\.\.\/administrador\/index\.html' \+ \(window\.location\.hash === '#nueva'/);
    assert.doesNotMatch(coop, /type="module"/);
    for (const js of ['frontend/js/gerentes.js', 'frontend/js/cooperativas.js']) {
        assert.equal(existsSync(join(__dirname, '..', js)), false, js);
    }
});

/* ---------- Paginación de las tablas (cambio 12) ---------- */

test('paginarLista: 10 filas por página y ajusta la página si la lista se achica', async () => {
    const { paginarLista } = await cargar();
    const lista = Array.from({ length: 23 }, (_, i) => i + 1);

    const primera = paginarLista(lista, 1);
    assert.deepEqual(primera.filas, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.deepEqual([primera.pagina, primera.paginas, primera.total], [1, 3, 23]);

    const ultima = paginarLista(lista, 3);
    assert.deepEqual(ultima.filas, [21, 22, 23]);

    // Se quedó en la página 3, pero ahora solo hay 12 filas: pasa a la 2.
    const achicada = paginarLista(lista.slice(0, 12), 3);
    assert.deepEqual([achicada.pagina, achicada.paginas], [2, 2]);
    assert.deepEqual(achicada.filas, [11, 12]);

    // Una sola página o ninguna fila.
    assert.deepEqual(paginarLista([1, 2], 5), { filas: [1, 2], pagina: 1, paginas: 1, total: 2 });
    assert.deepEqual(paginarLista([], 2), { filas: [], pagina: 1, paginas: 1, total: 0 });
});

test('paginación: el mismo componente de la portada, con el nombre de lo que se pagina', async () => {
    const { textoMostrando, FILAS_POR_PAGINA } = await import('../frontend/js/paginacion.js');
    assert.equal(FILAS_POR_PAGINA, 10);
    assert.equal(textoMostrando(1, 23, 10, ['cooperativa', 'cooperativas']), 'Mostrando 1–10 de 23 cooperativas');
    assert.equal(textoMostrando(3, 23, 10, ['usuario', 'usuarios']), 'Mostrando 21–23 de 23 usuarios');
    // La portada sigue igual (viajes por defecto).
    assert.equal(textoMostrando(2, 15), 'Mostrando 11–15 de 15 viajes');
});

test('panel: las dos tablas se paginan con paginacion.js y el encabezado queda fijo', () => {
    const html = leer('frontend/pages/administrador/index.html');
    for (const id of ['paginacionCooperativas', 'paginacionUsuarios']) {
        assert.match(html, new RegExp(`<div id="${id}" class="mp-paginacion" hidden></div>`), id);
    }
    assert.equal((html.match(/class="mp-tabla mp-tabla--apilada mp-tabla--fija"/g) ?? []).length, 2);
    const css = leer('frontend/css/movipass.css');
    assert.match(css, /\.mp-tabla--fija \{ overflow: auto;/);
    assert.match(css, /\.mp-tabla--fija thead th \{ position: sticky; top: 0;/);

    const js = leer('frontend/js/inicioAdmin.js');
    assert.match(js, /import \{ irAlTitulo, pintarPaginacion \} from '\.\/paginacion\.js'/);
    assert.match(js, /paginarLista\(lista, paginaCooperativas\)/);
    assert.match(js, /paginarLista\(lista, paginaUsuarios\)/);
    assert.match(js, /pintarPaginacion\(\$\('paginacionCooperativas'\), \{[\s\S]*?unidades: \['cooperativa', 'cooperativas'\]/);
    assert.match(js, /pintarPaginacion\(\$\('paginacionUsuarios'\), \{[\s\S]*?unidades: \['usuario', 'usuarios'\]/);
    // Solo se dibujan las filas de la página.
    assert.match(js, /tbody\.replaceChildren\(\.\.\.pagina\.filas\.map\(c =>/);
    assert.match(js, /tbody\.replaceChildren\(\.\.\.pagina\.filas\.map\(u =>/);
});

test('panel: buscar o filtrar vuelve a la página 1; recargar mantiene la página', () => {
    const js = leer('frontend/js/inicioAdmin.js');
    assert.match(js, /const filtrarCooperativasDesdeInicio = \(\) => \{\s*paginaCooperativas = 1;\s*dibujarCooperativas\(\);/);
    assert.match(js, /const filtrarUsuariosDesdeInicio = \(\) => \{\s*paginaUsuarios = 1;\s*dibujarUsuarios\(\);/);
    assert.match(js, /\$\('buscarCooperativa'\)\.addEventListener\('input', filtrarCooperativasDesdeInicio\)/);
    assert.match(js, /\$\('filtroEstadoCooperativa'\)\.addEventListener\('change', filtrarCooperativasDesdeInicio\)/);
    assert.match(js, /for \(const id of \['buscarUsuario', 'filtroRol', 'filtroCooperativa', 'filtroEstadoUsuario'\]\) \{\s*\$\(id\)\.addEventListener\(id === 'buscarUsuario' \? 'input' : 'change', filtrarUsuariosDesdeInicio\);/);
    // «Ver usuarios» filtra por la cooperativa: también vuelve a la página 1.
    assert.match(js, /\$\('filtroCooperativa'\)\.value = c\.id;\s*paginaUsuarios = 1;/);
    // Suspender, activar, editar o asignar usuario vuelven a dibujar sin tocar la página.
    const recargar = js.slice(js.indexOf('async function cargar()'), js.indexOf('async function recargar()'));
    assert.doesNotMatch(recargar, /pagina(Cooperativas|Usuarios) = 1/);
    const estado = js.slice(js.indexOf('async function estadoDeCooperativa'), js.indexOf('async function eliminarCooperativa'));
    assert.doesNotMatch(estado, /pagina(Cooperativas|Usuarios) = 1/);
});

test('enlaces guardados a index.html#cooperativas siguen abriendo esa pestaña', () => {
    const js = leer('frontend/js/inicioAdmin.js');
    assert.match(js, /PESTANAS = \{ cooperativas: 'tabCooperativas', usuarios: 'tabUsuarios' \}/);
    // Con la pestaña «Cooperativas», el menú marca «Inicio».
    assert.match(js, /const inicio = !url\.hash && \(!pestana \|\| pestana === 'cooperativas'\)/);
});
