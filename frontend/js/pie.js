// frontend/js/pie.js
// Pie de página común (cambio 12, revisión final, parte 6) de las páginas
// públicas y de la cuenta (portada, iniciar sesión, registro, recuperar y
// cambiar la contraseña, verificar el correo, términos y privacidad).
// Las páginas con el marco de la aplicación (paneles) no llevan pie.
//
// Uso: <footer class="mp-pie" data-mp-pie></footer> y
//      <script type="module" src=".../js/pie.js"></script>
// Las rutas se calculan desde este archivo, así sirve en cualquier carpeta.

const RAIZ = new URL('../', import.meta.url);

/** Enlaces del pie (relativos a frontend/). */
export const ENLACES_PIE = [
    { texto: 'Términos de uso', ruta: 'pages/terminos.html' },
    { texto: 'Política de privacidad', ruta: 'pages/privacidad.html' }
];

/** Texto del derecho de autor con el año dado. */
export function textoDerechos(anio = new Date().getFullYear()) {
    return `© ${anio} MoviPass. Todos los derechos reservados.`;
}

export function llenarPie(pie, anio) {
    const contenedor = document.createElement('div');
    contenedor.className = 'container';

    const derechos = document.createElement('p');
    derechos.className = 'mb-1';
    derechos.textContent = textoDerechos(anio);

    const enlaces = document.createElement('p');
    enlaces.className = 'small mb-0';
    ENLACES_PIE.forEach((enlace, i) => {
        if (i > 0) enlaces.append(' · ');
        const a = document.createElement('a');
        a.href = new URL(enlace.ruta, RAIZ).href;
        a.textContent = enlace.texto;
        enlaces.append(a);
    });

    contenedor.append(derechos, enlaces);
    pie.replaceChildren(contenedor);
}

document.querySelectorAll('footer[data-mp-pie]').forEach((pie) => llenarPie(pie));
