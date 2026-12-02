// frontend/js/ocultarPagina.js
// Script clásico (NO módulo) que se carga en el <head> de cada página
// protegida. Oculta la página ANTES de que el navegador la dibuje; guardas.js
// la vuelve a mostrar solo después de comprobar la sesión y el rol.
//
// guardas.js también la oculta, pero es un módulo: se ejecuta después de
// dibujar el HTML y de descargar Supabase, y en ese tiempo se alcanzaba a ver
// la página (por ejemplo, al pulsar «atrás» después de cerrar sesión).
document.documentElement.style.visibility = 'hidden';

// Al volver con «atrás» desde la caché del navegador (bfcache) se oculta de
// nuevo hasta que guardas.js revalide la sesión.
window.addEventListener('pageshow', function (evento) {
    if (evento.persisted) document.documentElement.style.visibility = 'hidden';
});
