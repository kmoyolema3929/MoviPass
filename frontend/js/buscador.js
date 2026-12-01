// frontend/js/buscador.js
// Búsqueda de viajes: una sola para la portada (index.html, sin sesión) y para
// «Buscar viajes» del cliente (pages/cliente/buscar.html, dentro de su panel).
// Las dos páginas tienen el mismo HTML del buscador (entre los comentarios
// «buscador:inicio» y «buscador:fin»; tests/buscadorCompartido.test.cjs lo
// revisa) y cargan solo este archivo, así los filtros, las tarjetas, los
// destacados y las páginas son los mismos. Lo único distinto es el marco:
// la portada tiene su barra con la sesión y el cliente, el menú de su rol.
//
// El orden importa: cada módulo escucha los eventos del formulario que
// publica busqueda.js.
import './busqueda.js';             // formulario: origen, destino, fecha y asientos
import './resultadosBusqueda.js';   // resultados: tarjetas, filtros y páginas
import './proximosViajes.js';       // «Viajes disponibles» sin buscar
import './portadaDistribucion.js';  // Limpiar, contador, título y panel de filtros en el teléfono
