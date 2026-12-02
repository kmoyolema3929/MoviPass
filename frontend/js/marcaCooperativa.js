// frontend/js/marcaCooperativa.js
// Logo y colores de la cooperativa (cambio 1). Sin DOM ni Supabase: se
// prueba con node --test (tests/marcaCooperativa.test.cjs). La base revisa lo
// mismo en actualizar_marca_cooperativa().

export const COLORES_MOVIPASS = { primario: '#0d6efd', secundario: '#6c757d' };

export const LOGO = {
    bucket: 'logos-cooperativas',
    tipos: ['image/jpeg', 'image/png', 'image/webp'],
    extensiones: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' },
    maxBytes: 2 * 1024 * 1024
};

export const FOTO_PERFIL = {
    bucket: 'fotos-perfil',
    tipos: LOGO.tipos,
    extensiones: LOGO.extensiones,
    maxBytes: 2 * 1024 * 1024,
    segundosUrl: 3600
};

/** "#0D6EFD" o "0d6efd" -> "#0d6efd"; '' si no es un color válido. */
export function normalizarColor(valor) {
    const texto = String(valor ?? '').trim().toLowerCase();
    const conNumeral = texto.startsWith('#') ? texto : `#${texto}`;
    return /^#[0-9a-f]{6}$/.test(conNumeral) ? conNumeral : '';
}

function canales(color) {
    const hex = normalizarColor(color).slice(1);
    return [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
}

/** Luminancia relativa WCAG (0 = negro, 1 = blanco). */
export function luminancia(color) {
    const [r, g, b] = canales(color).map(c => {
        const v = c / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contraste WCAG entre dos colores (1 a 21). */
export function contraste(a, b) {
    const [l1, l2] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
    return (l1 + 0.05) / (l2 + 0.05);
}

/**
 * Texto sobre ese fondo: blanco si se lee bien (contraste ~4.5, como hace
 * Bootstrap con su azul); si no, el que tenga más contraste.
 */
export function colorTexto(fondo) {
    const blanco = contraste(fondo, '#ffffff');
    if (blanco >= 4.4) return '#ffffff';
    return blanco >= contraste(fondo, '#000000') ? '#ffffff' : '#000000';
}

/** Mezcla con blanco (0..1) para fondos suaves. */
export function aclarar(color, cantidad) {
    const t = Math.min(1, Math.max(0, cantidad));
    return '#' + canales(color)
        .map(c => Math.round(c + (255 - c) * t).toString(16).padStart(2, '0'))
        .join('');
}

/** Mezcla con negro (0..1) para oscurecer. */
export function oscurecer(color, cantidad) {
    const t = Math.min(1, Math.max(0, cantidad));
    return '#' + canales(color)
        .map(c => Math.round(c * (1 - t)).toString(16).padStart(2, '0'))
        .join('');
}

/**
 * El color usado como texto sobre fondo blanco (títulos, enlaces, botones
 * de contorno): el mismo si se lee bien (contraste 4.5, WCAG AA); si no, se
 * oscurece hasta que se lea. Cambio 12.
 */
export function tintaSobreBlanco(color) {
    const base = normalizarColor(color) || COLORES_MOVIPASS.primario;
    for (let paso = 0; paso <= 20; paso++) {
        const tono = oscurecer(base, paso / 20);
        if (contraste(tono, '#ffffff') >= 4.5) return tono;
    }
    return '#000000';
}

/**
 * Color del nombre de la cooperativa en la tarjeta de viaje (cambio 12): su
 * color principal si se lee sobre blanco (contraste 4.5, WCAG AA); si no,
 * '' para usar el color de texto normal.
 */
export function colorNombreSobreBlanco(color) {
    const base = normalizarColor(color);
    return base && contraste(base, '#ffffff') >= 4.5 ? base : '';
}

/**
 * Marca de la cooperativa de un viaje, lista para pintar (cambio 12). Recibe
 * el objeto cooperativa de detalle_viaje_publico() o de mis_compras()
 * ({ nombre, logo_url, color_primario, color_secundario }).
 */
export function marcaDeCooperativa(cooperativa) {
    const nombre = String(cooperativa?.nombre ?? '').trim() || 'Cooperativa';
    const logo = String(cooperativa?.logo_url ?? '').trim();
    const variables = variablesMarca(cooperativa);
    return {
        nombre,
        // https (bucket público) o blob: (la imagen elegida y aún sin guardar en
        // la vista previa de «Mi cooperativa»).
        logoUrl: /^(https:\/\/|blob:)\S+$/.test(logo) ? logo : '',
        iniciales: iniciales(nombre),
        variables: { ...variables, '--mp-marca-tinta': tintaSobreBlanco(variables['--mp-marca']) }
    };
}

/**
 * Variables CSS de la cooperativa (las usa movipass.css). Sin colores
 * propios, los de MoviPass.
 */
export function variablesMarca(cooperativa) {
    const primario = normalizarColor(cooperativa?.color_primario) || COLORES_MOVIPASS.primario;
    const secundario = normalizarColor(cooperativa?.color_secundario) || COLORES_MOVIPASS.secundario;
    return {
        '--mp-marca': primario,
        '--mp-marca-texto': colorTexto(primario),
        '--mp-marca-suave': aclarar(primario, 0.88),
        '--mp-marca-2': secundario,
        '--mp-marca-2-texto': colorTexto(secundario)
    };
}

/**
 * Aviso (no bloquea) si el color principal casi no se ve sobre el fondo
 * blanco de las páginas (títulos, enlaces y bordes lo usan).
 */
export function avisoContraste(colorPrimario) {
    const color = normalizarColor(colorPrimario);
    if (!color) return '';
    return contraste(color, '#ffffff') < 3
        ? 'Este color se ve poco sobre fondo blanco. Elige un tono más oscuro para los títulos y enlaces.'
        : '';
}

/** Errores del formulario de marca ({} si está bien). */
export function revisarMarca({ colorPrimario, colorSecundario }) {
    const errores = {};
    if (colorPrimario && !normalizarColor(colorPrimario)) errores.colorPrimario = 'Elige un color válido (#rrggbb).';
    if (colorSecundario && !normalizarColor(colorSecundario)) errores.colorSecundario = 'Elige un color válido (#rrggbb).';
    return errores;
}

/** Revisa un archivo de imagen (logo o foto). Devuelve el mensaje de error o ''. */
export function validarImagen(archivo, reglas = LOGO, nombre = 'La imagen') {
    if (!archivo) return `Elige ${nombre.toLowerCase()}.`;
    if (!reglas.tipos.includes(archivo.type)) return `${nombre} debe ser JPG, PNG o WEBP.`;
    if (archivo.size > reglas.maxBytes) return `${nombre} pesa más de 2 MB. Redúcela e inténtalo de nuevo.`;
    return '';
}

/** Ruta del logo en el bucket: <cooperativa>/<id>.<ext>. */
export function rutaLogo(cooperativaId, id, tipo) {
    return `${cooperativaId}/${id}.${LOGO.extensiones[tipo] ?? 'jpg'}`;
}

/** Ruta de la foto de perfil en el bucket privado: <usuario>/<id>.<ext>. */
export function rutaFotoPerfil(usuarioId, id, tipo) {
    return `${usuarioId}/${id}.${FOTO_PERFIL.extensiones[tipo] ?? 'jpg'}`;
}

/** Ruta dentro del bucket de logos a partir de su URL pública ('' si no es del bucket). */
export function rutaDesdeUrlLogo(url) {
    const marca = `/storage/v1/object/public/${LOGO.bucket}/`;
    const i = String(url ?? '').indexOf(marca);
    return i === -1 ? '' : decodeURIComponent(String(url).slice(i + marca.length).split('?')[0]);
}

/** Iniciales para cuando no hay logo o foto ("Coop. Flota Imbabura" -> "FI"). */
export function iniciales(nombre) {
    const palabras = String(nombre ?? '')
        .replace(/\b(coop|cooperativa|cia|ltda|s\.?a)\b\.?/gi, ' ')
        .split(/\s+/)
        .filter(p => /[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(p));
    return palabras.slice(0, 2).map(p => p[0].toUpperCase()).join('') || 'MP';
}
