// Ejecutar: node --test tests/marcoMoviPass.test.cjs
// Cambio 12: logo de MoviPass en el marco y las páginas públicas, franja del
// panel de cada rol, foto del bus en «Ver más» y las tres imágenes separadas.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync, statSync, existsSync } = require('node:fs');
const { join, relative, sep, dirname } = require('node:path');

const RAIZ = join(__dirname, '..');
const leer = ruta => readFileSync(join(RAIZ, ruta), 'utf8');
const franja = () => import('../frontend/js/franjaPanel.js');

function paginas(dir = join(RAIZ, 'frontend')) {
    return readdirSync(dir).flatMap(n => {
        const p = join(dir, n);
        return statSync(p).isDirectory() ? paginas(p) : n.endsWith('.html') ? [p] : [];
    });
}

/* ---------- Logo ---------- */

test('logo de MoviPass: SVG (bus con «MP» en el azul de MoviPass) y su PNG', () => {
    const svg = leer('frontend/img/movipass.svg');
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 64 64"/);
    assert.match(svg, /<title id="titulo">MoviPass<\/title>/);
    assert.match(svg, /fill="#0d6efd"/);
    assert.match(svg, />MP<\/text>/);
    assert.doesNotMatch(svg, /<script|href=/, 'sin scripts ni enlaces');
    const png = readFileSync(join(RAIZ, 'frontend/img/movipass.png'));
    assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'es un PNG');
    assert.equal(png.readUInt32BE(16), 256);
    assert.equal(png.readUInt32BE(20), 256);
});

test('favicon en todas las páginas (SVG y PNG de respaldo), con la ruta correcta', () => {
    for (const archivo of paginas()) {
        const html = readFileSync(archivo, 'utf8');
        const prof = relative(join(RAIZ, 'frontend'), dirname(archivo)).split(sep).filter(Boolean).length;
        const rel = '../'.repeat(prof);
        assert.ok(html.includes(`<link rel="icon" href="${rel}img/movipass.svg" type="image/svg+xml">`), archivo);
        assert.ok(html.includes(`<link rel="icon" href="${rel}img/movipass.png" type="image/png" sizes="256x256">`), archivo);
        assert.ok(existsSync(join(dirname(archivo), `${rel}img/movipass.svg`)), archivo);
    }
});

test('páginas públicas: logo y «MoviPass» en la barra', () => {
    const publicas = ['frontend/index.html', ...['login', 'registro', 'recuperar-contrasena', 'nueva-contrasena', 'privacidad', 'terminos', 'verificar-correo']
        .map(p => `frontend/pages/${p}.html`)];
    for (const archivo of publicas) {
        assert.match(leer(archivo), /<a class="navbar-brand fw-bold d-flex align-items-center" href="[^"]+"><img src="(\.\.\/)?img\/movipass\.svg" alt="" class="mp-logo-movipass" width="32" height="32">MoviPass<\/a>/, archivo);
    }
});

test('esquina del menú y barra del teléfono: MoviPass en todos los roles (sin cooperativa ni rol)', () => {
    const js = leer('frontend/js/diseno.js');
    assert.match(js, /import \{ FUNCION_FRANJA, LOGO_MOVIPASS \} from '\.\/franjaPanel\.js'/);
    assert.match(js, /function crearMoviPass\(etiqueta, clase\)[\s\S]*?logo\.src = LOGO_MOVIPASS;[\s\S]*?el\('strong', 'mp-nombre-movipass', 'MoviPass'\)/);
    assert.match(js, /const marca = crearMoviPass\('a', 'mp-lateral__marca'\);/);
    assert.match(js, /const marca = crearMoviPass\('a', 'mp-barra__marca mp-solo-movil'\);/);
    assert.match(js, /barra\.append\(menu, marca, titulo, avisos, perfilEnlace\)/);
    // Ya no: el cuadrito «MP», el nombre de la cooperativa ni el rol en la esquina.
    assert.doesNotMatch(js, /el\('span', 'mp-logo', 'MP'\)/);
    assert.doesNotMatch(js, /data-mp-logo|mpNombreMarca|mpLogo/);
    const crearMarca = js.slice(js.indexOf('function crearMarca(rol)'), js.indexOf('function crearMenu'));
    assert.doesNotMatch(crearMarca, /NOMBRE_ROL/);
    // La cooperativa sigue para los boletos que imprime el personal.
    assert.match(js, /function aplicarMarca\(cooperativa\) \{\s+marcaActual = cooperativa \?\? null;\s+\}/);
    const css = leer('frontend/css/movipass.css');
    assert.match(css, /@media \(max-width: 991\.98px\) \{\s+\.mp-barra__titulo \{ display: none; \}/);
});

/* ---------- Franja del panel ---------- */

test('franja: la cooperativa tal como está registrada, el usuario y su rol', async () => {
    const { datosFranja } = await franja();
    const perfil = { nombres: 'Lina Karla', apellidos: 'Pol' };
    const coop = { nombre: 'Transporte Baños', logo_url: 'https://x.supabase.co/l.png' };
    assert.deepEqual(datosFranja({ rol: 'oficinista', perfil, cooperativa: coop }), {
        titulo: 'Transporte Baños', usuario: 'Lina Karla Pol', rol: 'Oficinista',
        logo: { url: 'https://x.supabase.co/l.png', iniciales: 'TB', movipass: false, nombre: 'Transporte Baños' }
    });
    // Sin prefijos («Cooperativa …» o «Hola, …»).
    assert.equal(datosFranja({ rol: 'cooperativa', perfil, cooperativa: { nombre: '  Baños ' } }).titulo, 'Baños');
    assert.equal(datosFranja({ rol: 'cooperativa', perfil, cooperativa: coop }).rol, 'Gerente');
    // Sin logo: sus iniciales, como ya se hacía (nunca el logo de MoviPass ni otra foto).
    assert.deepEqual(datosFranja({ rol: 'cooperativa', perfil, cooperativa: { nombre: 'Baños' } }).logo,
        { url: '', iniciales: 'B', movipass: false, nombre: 'Baños' });
});

test('franja del usuario bus: el rol es su función', async () => {
    const { datosFranja } = await franja();
    const coop = { nombre: 'Baños' };
    assert.equal(datosFranja({ rol: 'bus', cooperativa: coop, funcionBus: 'chofer' }).rol, 'Chofer');
    assert.equal(datosFranja({ rol: 'bus', cooperativa: coop, funcionBus: 'controlador' }).rol, 'Controlador');
    assert.equal(datosFranja({ rol: 'bus', cooperativa: coop, funcionBus: 'dueno' }).rol, 'Dueño');
    assert.equal(datosFranja({ rol: 'bus', cooperativa: coop }).rol, 'Usuario bus');
});

test('franja sin cooperativa: superadministrador y cliente con MoviPass', async () => {
    const { datosFranja, LOGO_MOVIPASS } = await franja();
    const admin = datosFranja({ rol: 'administrador', perfil: { nombres: 'Ana', apellidos: 'Ruiz' } });
    assert.equal(admin.titulo, 'MoviPass');
    assert.equal(admin.rol, 'Superadministrador');
    assert.equal(admin.usuario, 'Ana Ruiz');
    assert.equal(admin.logo.movipass, true);
    assert.equal(admin.logo.url, LOGO_MOVIPASS);
    assert.match(LOGO_MOVIPASS, /\/frontend\/img\/movipass\.svg$/);
    const cliente = datosFranja({ rol: 'cliente', perfil: { nombres: '', apellidos: '' }, correo: 'rosa@correo.ec' });
    assert.deepEqual([cliente.titulo, cliente.rol, cliente.usuario], ['MoviPass', 'Cliente', 'rosa']);
    // Personal aún sin cooperativa: lo dice, con el logo de MoviPass.
    assert.equal(datosFranja({ rol: 'oficinista', cooperativa: null }).titulo, 'Sin cooperativa');
});

test('franja: los paneles con usuario a la derecha usan la misma, y los nombres largos no se cortan', () => {
    // El cliente tiene su propia franja («Hola, {nombre}», sin bloque a la derecha): ver panelCliente.test.cjs.
    const paneles = {
        'frontend/pages/cooperativa/index.html': "rol: 'cooperativa'",
        'frontend/pages/oficinista/index.html': "rol: 'oficinista'",
        'frontend/pages/usuario-bus/index.html': "rol: 'bus'",
        'frontend/pages/administrador/index.html': "rol: 'administrador'"
    };
    const scripts = ['frontend/js/inicioGerente.js', 'frontend/js/inicioOficinista.js', 'frontend/pages/usuario-bus/index.js',
        'frontend/js/inicioAdmin.js'].map(leer).join('\n');
    for (const [pagina, rol] of Object.entries(paneles)) {
        const html = leer(pagina);
        assert.match(html, /<header class="mp-gerente__cabecera mp-franja-panel/, pagina);
        for (const id of ['franjaTitulo', 'fechaHoy', 'franjaLogo', 'franjaUsuario', 'franjaRol']) {
            assert.match(html, new RegExp(`id="${id}"`), `${pagina} ${id}`);
        }
        assert.ok(scripts.includes(`pintarFranja(datosFranja({ ${rol}`), rol);
        assert.equal((html.match(/<h1\b/g) ?? []).length, 1, `${pagina}: un solo h1`);
        assert.doesNotMatch(html, /id="saludo(Gerente|Oficinista|Cliente)?"/, pagina);
    }
    // El gerente conserva «Ver el asistente»; el usuario bus, su función.
    assert.match(leer('frontend/pages/cooperativa/index.html'), /id="btnVerAsistente"/);
    assert.match(scripts, /datosFranja\(\{ rol: 'bus', perfil, cooperativa: panel\?\.cooperativa, funcionBus: panel\?\.funcion \}\)/);

    const css = leer('frontend/css/movipass.css');
    assert.match(css, /\.mp-franja-panel__izq \{ flex: 1 1 16rem; min-width: 0; \}/);
    assert.match(css, /\.mp-franja-panel__izq h1 \{ overflow-wrap: anywhere; \}/);
    assert.match(css, /\.mp-franja-panel \.mp-gerente__coop \{ flex: 0 1 auto; min-width: 0; max-width: 100%; \}/);
    assert.match(css, /\.mp-franja-panel \.mp-gerente__nombre \{ overflow-wrap: anywhere;/);
    assert.match(css, /@media \(max-width: 575\.98px\) \{[\s\S]{0,120}\.mp-franja-panel \.mp-gerente__coop \{ flex-basis: 100%; \}/);
});

/* ---------- Correo del boleto ---------- */

test('correo del boleto: logo de MoviPass en PNG (los correos no muestran SVG), solo con https', async () => {
    const { armarCorreo } = await import('../supabase/functions/enviar-boleto/index.ts');
    const datos = {
        compra_id: 'c1', total: 9.5, correo: 'a@b.ec', nombre: 'Ana',
        cooperativa: { nombre: 'Baños', logo_url: null, color_primario: '#198754' },
        viaje: { fecha: '2026-12-01', hora: '14:30:00', origen: 'Ambato', destino: 'Quito' },
        boletos: [{ numero_asiento: 5, pasajero: 'Ana', cedula: '1710034065', tipo_pasajero: 'normal', precio: 9.5, codigo: 'MP-1' }]
    };
    const con = armarCorreo(datos, { urlLogoMoviPass: 'https://movipass.ec/img/movipass.png' }).html;
    assert.match(con, /<img src="https:\/\/movipass\.ec\/img\/movipass\.png" alt="" width="28" height="28"[^>]*>MoviPass/);
    assert.doesNotMatch(con, /\.svg/);
    for (const mala of ['', 'http://movipass.ec/img/movipass.png', 'https://movipass.ec/img/movipass.svg']) {
        assert.doesNotMatch(armarCorreo(datos, { urlLogoMoviPass: mala }).html, /movipass\.(png|svg)/, mala);
    }
    assert.match(leer('supabase/functions/enviar-boleto/index.ts'), /urlLogoMoviPass: urlBase \? `\$\{urlBase\}\/img\/movipass\.png` : ''/);
});

/* ---------- Foto del bus en «Ver más» ---------- */

test('«Ver más»: foto del bus de detalle_viaje_publico (sin abrir buses) y nada si no hay o no carga', () => {
    const js = leer('frontend/js/tarjetaViaje.js');
    const detalle = js.slice(js.indexOf('function pintarDetalle'), js.indexOf('function mostrarMensaje'));
    assert.match(detalle, /if \(detalle\.bus\?\.foto_ruta\) \{/);
    assert.match(detalle, /foto\.addEventListener\('error', \(\) => foto\.remove\(\), \{ once: true \}\)/);
    assert.match(detalle, /foto\.src = urlFotoBus\(detalle\.bus\.foto_ruta\)/);
    // La foto va arriba: primero la foto, después los datos del bus y el recorrido.
    assert.ok(detalle.indexOf("'foto'") < detalle.indexOf("'datos-bus'"));
    assert.ok(detalle.indexOf("'datos-bus'") < detalle.indexOf("'paradas'"));
    assert.doesNotMatch(detalle, /logo_url|logoUrl/, 'nunca el logo de la cooperativa en su lugar');
    // La ruta la da la función segura; el bucket fotos-buses es público.
    const sql = leer('supabase/migrations/20261203100000_proximos_viajes_total.sql');
    const fn = sql.slice(sql.indexOf('create or replace function public.detalle_viaje_publico'));
    assert.match(fn, /security definer\s+set search_path = ''/);
    assert.match(fn, /'foto_ruta', b\.foto_ruta,/);
    assert.match(fn, /grant execute on function public\.detalle_viaje_publico\(uuid\) to anon, authenticated;/);
    assert.match(leer('supabase/migrations/20261117090000_registro_buses.sql'), /values \('fotos-buses', 'fotos-buses', true,/);
    assert.match(leer('frontend/js/consultaBusqueda.js'), /supabase\.storage\.from\('fotos-buses'\)\.getPublicUrl\(ruta\)/);
});

/* ---------- Las tres imágenes van separadas ---------- */

test('logo de la cooperativa, foto del bus y foto de perfil: cada una con su campo y su bucket', () => {
    const marca = leer('frontend/js/marcaCooperativa.js');
    assert.match(marca, /export const LOGO = \{\s+bucket: 'logos-cooperativas',/);
    assert.match(marca, /export const FOTO_PERFIL = \{\s+bucket: 'fotos-perfil',/);
    assert.match(leer('frontend/js/formularioBus.js'), /bucket: 'fotos-buses',/);
    const logos = leer('supabase/migrations/20261130090000_marca_cooperativa_y_perfil.sql');
    assert.match(logos, /values \('logos-cooperativas', 'logos-cooperativas', true,/);
    assert.match(logos, /values \('fotos-perfil', 'fotos-perfil', false,/);
    assert.match(logos, /comment on column public\.cooperativas\.logo_url/);
    assert.match(logos, /comment on column public\.perfiles\.foto_ruta/);
    // Ninguna sirve de respaldo de otra en las pantallas.
    for (const archivo of ['frontend/js/diseno.js', 'frontend/js/franjaPanel.js', 'frontend/js/tarjetaViaje.js', 'frontend/js/marcaViaje.js', 'frontend/js/boletoImpreso.js']) {
        const js = leer(archivo);
        assert.doesNotMatch(js, /logo_url\s*(\?\?|\|\|)\s*[^'"\s]*foto|foto_ruta\s*(\?\?|\|\|)\s*[^'"\s]*logo/, archivo);
    }
});
