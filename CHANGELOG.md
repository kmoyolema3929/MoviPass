# Registro de cambios

Todos los cambios importantes de este proyecto se documentan en este archivo.

El formato se basa en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y el proyecto usa [Versionado Semántico](https://semver.org/lang/es/).

## [Sin publicar]

## [1.0.0] - 2026-12-01
Versión final de MoviPass. Cierra lo que la beta dejó pendiente: el módulo del usuario bus, la corrección de errores y los cambios pedidos en la revisión del proyecto. Se publica en `main` con la rama `release/v1.0.0`.

### Agregado
- Panel propio para cada rol (cliente, oficinista, gerente, usuario bus y superadministrador), con el resumen de su actividad.
- Compra con comprobante de pago: el boleto llega por correo (función `supabase/functions/enviar-boleto`) y se descarga en PDF.
- Buscador final: permite buscar viajes sin fecha y sin sesión, por provincia y cantón, muestra las paradas y solo ofrece ciudades con viajes.
- Próximos viajes, frecuencias destacadas en la lista, avisos leídos e historial de ventas.
- Módulo de lugares para el origen, el destino y las paradas de las frecuencias.
- Frecuencias aprobadas, hoja de ruta automática y rotación de buses y conductores. En la hoja de ruta se puede elegir y cambiar el bus.
- Duración del viaje y regla de despacho.
- Grupos de bus, plantillas de asientos por cooperativa con asientos bloqueados y espacios vacíos, y registro de buses con datos de flota.
- Gestión del personal de la cooperativa («Mi personal»): oficinistas y usuarios bus, con contraseña temporal que se cambia en el primer ingreso. Cada grupo de bus se asigna a un oficinista.
- Chofer habitual por bus y un solo bus por usuario.
- Publicidad de la cooperativa y estrellas de frecuencias destacadas con carrusel en la portada.
- Asistente para el gerente, «Mi cooperativa» con logo y colores, y reportes.
- Creación de la cooperativa y su gerente en un solo paso desde el panel del superadministrador, con datos mínimos para el gerente.
- Cuenta de pago de la cooperativa (obligatoria), suspensión de cuentas y confirmación de correo del personal.
- Registro mínimo, aceptación de términos y pantallas de privacidad y términos.
- Marco común por rol con menú lateral, menú inferior y foto de perfil.
- Pruebas de menús, filtros, formularios, paneles, búsqueda, compra, boleto por correo, suspensión, rotación, publicidad y usuario bus.
- Migraciones de Supabase desde `20261114180000_grupos_bus.sql` hasta `20261219090000_grupos_oficinista_asignada.sql`.

### Cambiado
- Los estilos se unifican en `movipass.css` y el diseño de todas las pantallas se rediseña.
- Todos los textos pasan a español correcto, tratan de tú y usan un único nombre para cada cosa: frecuencia, hoja de ruta, grupo de bus, plantilla, oficinista, usuario bus, gerente, boleto y superadministrador. Las fechas, las horas y el dinero tienen un formato uniforme. La migración `20261201090000_redaccion_mensajes.sql` solo cambia el texto de los mensajes de 22 funciones, sin tocar su lógica, su firma ni sus permisos.
- Solo los clientes pueden comprar boletos.
- Se cierra la lectura pública de cooperativas y buses.
- El formulario de buses se separa en `formularioBus.js` y se adapta al registro individual y por lote.
- Las plantillas de asientos pasan a un editor y un servicio de plantillas.
- Las frecuencias pasan a un formulario con validaciones y las paradas quedan integradas en el gestor de frecuencias.
- Se actualizan el manual de usuario y el modelo de datos.

### Corregido
- La selección de asientos respeta los asientos bloqueados y los espacios vacíos.
- La venta del oficinista y la hoja de ruta se ajustan a la nueva plantilla de asientos.
- Los accesos del panel de la cooperativa y del oficinista a frecuencias y hoja de ruta.
- Mensajes de error del formulario de buses y del personal.
- Errores detectados en la revisión del proyecto.

### Eliminado
- Hojas de estilo antiguas (`styles.css` y `plantilla-asientos.css`).
- Scripts y páginas que ya no se usan: `cooperativas.js`, `gerentes.js`, `portada.js`, `plantilla-asientos.js`, `ejemplo-guarda.html`, `plantilla.html`, `gestor-paradas.html` y `paradas.js`.

## [0.1.5] - 2026-11-23

### Cambiado
- Las listas desplegables cargan sus opciones al abrir cada pantalla (búsqueda, compra, plantillas, buses, frecuencias, paradas, hoja de ruta, venta e historial del oficinista y gerentes), con «Cargando…» mientras tanto y un aviso si no hay opciones.
- Valores por defecto que se pueden cambiar: fecha de hoy y 1 asiento en la búsqueda, estado «activa» en frecuencias, y el grupo de bus y la plantilla más usados por la cooperativa.

Solicitud: SC-004 · PR #92

## [0.1.4] - 2026-11-23

### Agregado
- Catálogos de provincias y cantones del Ecuador, con su ciudad principal (por ejemplo «Pastaza (Puyo)»), para el origen, el destino y las paradas de las frecuencias y para la búsqueda de viajes.
- Catálogos de marcas de carrocería y de chasis, con la opción «Otro».
- Tipos de pasajero con su porcentaje de descuento.
- Lectura pública de los catálogos y edición solo para el superadministrador.

Solicitud: SC-003 · PR #90

## [0.1.3] - 2026-11-21

### Corregido
- Plantilla de asientos: la cooperativa indica por piso si el bus tiene baño (por defecto No) y marca su posición. Esa posición no tiene número, no cuenta en la capacidad y no se puede elegir ni vender, ni en la compra del pasajero ni en la venta del oficinista.
- La base de datos rechaza la venta de la posición del baño y no permite cambiar la plantilla si un boleto ya vendido quedaría en el baño o cambiaría de posición; en ese caso se listan esos boletos.

Solicitud: SC-002 · PR #88

## [0.1.2] - 2026-11-21

### Corregido
- Placa de bus: se valida el formato ecuatoriano ABC-1234 (3 letras, guion y
  4 números) al registrar un bus y en el registro por lote. Se pasa a
  mayúsculas, el guion se agrega solo y el campo admite máximo 8 caracteres.
- La base de datos rechaza placas con otro formato y normaliza las ya
  guardadas, para que el mismo bus no quede registrado dos veces ni se asigne
  a dos frecuencias el mismo día.

Solicitud: SC-001 · PR #86

## [0.1.1] - 2026-11-04
Corrección publicada en `main` con la rama `hotfix/ajustes-finales` (PR #84).

### Agregado
- Página de reportes de la cooperativa (`reportes.html`).
- Registro de buses por lote (`buses-lote.js`).
- Funciones de rutas de compra (`rutasCompra.js`).
- Redirección de la portada antigua `/pages/index.html` a `/` en Netlify.
- Cabeceras de seguridad en Netlify y desactivación de la caché del HTML, para que el botón «atrás» no muestre páginas con sesión después de cerrarla.

### Cambiado
- La portada pública pasa de `frontend/pages/index.html` a `frontend/index.html`.
- Ajustes en guardas de sesión, navegación, plantillas de asientos, cooperativas, oficinistas y página principal del cliente.

### Eliminado
- Migración de la tabla de prueba (`20261015120000_crear_tabla_prueba.sql`).

## [0.1.0] - 2026-11-04
Primera versión publicada en `main` (PR #82, rama `release/v0.1.0`). Contiene el mismo código que `0.1.0-beta.1`.

## [0.1.0-beta.1] - 2026-11-13
Beta del Sprint 1: la aplicación es funcional, pero falta el módulo del chofer y hay errores por corregir.

### Agregado
- Panel del administrador: vista general y gestión de gerentes.
- Gestión de oficinistas desde el panel de la cooperativa.
- Panel del oficinista: venta de boletos en ventanilla, validación de pagos e historial de ventas.
- Compra de boletos con tipos de pasajero, reserva de asientos, pago con comprobante (plazo de 3 horas) y emisión del boleto con código único para el QR.
- Plantillas de asientos por tipo de bus.
- Reglas y lógica de frecuencias y hojas de ruta, y acceso del oficinista a los datos de su cooperativa.
- Corrección de las políticas RLS de Supabase.
- Filtros combinables por cooperativa y tipo de bus sobre las tarjetas de búsqueda, con opciones obtenidas de los resultados, actualización sin recargar y reinicio al realizar otra búsqueda (#43).
- Tarjetas responsivas con Bootstrap 5 para los resultados de búsqueda, datos del viaje, estado de carga, mensaje sin coincidencias y enlace de selección de asientos con el identificador del viaje (#42).
- Estructura inicial del repositorio y carpetas del proyecto.
- Documentación base: README, CONTRIBUTING, SECURITY, SUPPORT y CODE_OF_CONDUCT.
- Licencia GPL v3 y archivo de citación (CITATION.cff).
- Plantillas de issues y pull requests, y archivo CODEOWNERS.
- Documentos del flujo de Git y del control de cambios.
- Registro de decisiones técnicas (`docs/DECISIONES.md`).
- Carpeta `supabase/migrations/` para versionar los cambios de la base de datos.
- Configuración de Netlify (`netlify.toml` y `scripts/generar-config.sh`) para publicar el frontend.
- Archivo `frontend/js/config.example.js` con la configuración de Supabase para el frontend.
- Excepción de la líder: puede subir directamente a `develop` los cambios de la documentación inicial, sin rama ni Pull Request (decisión D-005).
- Decisiones D-004 (issues de GitHub para la gestión de cambios), D-005 (rama predeterminada y aprobación por comité) y D-006 (organización de issues y Pull Requests para la auditoría) en `docs/DECISIONES.md`.
- Etiquetas de prioridad (`prioridad: baja`, `media`, `alta` y `crítica`) y de módulo (`módulo: base`, `autenticación`, `cooperativas y buses`, `frecuencias y rutas`, `búsqueda y asientos`, `compra y pago`, `oficinista y configuración` y `documentación`) para los reportes de auditoría (decisión D-006).
- Sección de títulos y etiquetas en `docs/CONTROL_DE_CAMBIOS.md`, con la fórmula `[TIPO] Módulo: verbo y qué se hace` (decisión D-006).
- Sitio publicado en `https://movipass.netlify.app` y enlace agregado al README (issue #5).
- Variables `SUPABASE_URL` y `SUPABASE_ANON_KEY` cargadas en el panel de Netlify (issue #5).
- Se documentan las opciones de seguridad elegidas al crear el proyecto de Supabase (Data API, exposición automática de tablas y RLS automático) en `docs/DECISIONES.md` (decisión D-009).
- CRUD completo de paradas intermedias sincronizado con Supabase para el módulo de Frecuencias y Rutas (Issue #35).
- Creación de migración SQL para la tabla `paradas` con restricciones de clave foránea y políticas RLS (Issue #35).
- Aplicación de migración SQL pendiente para la tabla `frecuencias` y habilitación de políticas RLS en Supabase (Issue #64).
- Conexión de la búsqueda de viajes con Supabase por origen, destino y fecha, incluyendo datos de cooperativa y tipo de bus, manejo de errores, migración de viajes y capturas de pruebas (#41).
- Pruebas de regresión de la búsqueda para comprobar la fecha local, las validaciones, los resultados y la recuperación ante errores de red (#41). Se ejecutan con `node --test tests/busqueda.test.cjs`, sin conexión a Supabase.
- Creación de la interfaz HTML y lógica de consulta en Supabase para el módulo de generación de hojas de ruta (Issue #36).
- Implementación de la interfaz HTML de gestión y lógica backend en Supabase para el CRUD de hojas de ruta con validación de boletos (Issue #37).

### Cambiado
- Se corrigen las rutas entre páginas, los paneles por rol y el flujo de compra.
- Las páginas de hojas de ruta se unifican en `hoja-ruta.html` y `hoja-ruta.js`.
- La página de selección de asientos lee `viaje_id` desde la URL y lo conserva al continuar al resumen de compra (#42).
- El backend pasa de Node.js/Express a Java con Spring Boot (Maven, Flyway y Spring Security) (PR #2, decisión D-001).
- El backend pasa de Java con Spring Boot a Supabase (PostgreSQL, Auth y Storage) (PR #14, decisión D-002).
- Se ajusta el proceso de revisión de Pull Requests: el autor fusiona tras la aprobación, se exige comentar la revisión y las ramas se conservan tras fusionar (PR #4).
- Se actualizan el README, `.env.example`, `.gitignore` y `SECURITY.md` con cada cambio de stack.
- La rama predeterminada del repositorio pasa a ser `develop`, para que los issues se cierren al fusionar los Pull Requests. `main` queda solo para versiones estables (decisión D-005).
- La aprobación de los Pull Requests la da el comité de control de cambios (Katherine Moyolema y Anahi Molina), con una aprobación requerida, revisión de code owners y descarte de aprobaciones al subir commits nuevos. Reemplaza a la revisión rotativa (decisión D-005).
- Se redefinen los roles de gestión del equipo en el README.
- Se completa en D-002 el motivo por el que se descartó Spring Boot.
- Se actualizan `docs/FLUJO_GIT.md`, `CONTRIBUTING.md` y `CODEOWNERS` con el nuevo proceso de aprobación.
- Las ramas se conservan tras fusionar solo en el trabajo de código (`feature/*`, `release/*` y `hotfix/*`); la documentación inicial no lleva rama propia.
- La gestión de cambios y de errores se hace con issues de GitHub. Se actualizan las plantillas de issues y de pull requests, `CONTRIBUTING.md` y `docs/CONTROL_DE_CAMBIOS.md` (decisión D-004).
- Se reescribe `docs/CONTROL_DE_CAMBIOS.md`: sin Jira, decide una persona del comité y el estado de las solicitudes se lleva en el tablero (decisión D-004).
- La plantilla de Pull Request agrega casillas para `Closes #n`, etiquetas, milestone y responsable iguales a los del issue, y migraciones (decisión D-006).
- Los issues #1 a #13 se reescriben con títulos y etiquetas normalizados, y los del Sprint 0 (#5 a #12) se adaptan a Supabase y se reparten entre los seis integrantes (decisión D-006).
- Las descripciones de las etiquetas existentes pasan a español.
- Netlify solo publica desde la rama `main` y se desactivan los Deploy Previews y los Branch deploys, para cuidar los créditos del plan gratuito (decisión D-008).
- La decisión D-003 pasa a estado "Reemplazada por D-008" en `docs/DECISIONES.md`.

### Eliminado
- Páginas antiguas de hojas de ruta (`hojas_ruta.html`, `hojas_ruta.js`, `hojas_ruta_crud.html` y `hojas_ruta_crud.js`).
- Carpetas vacías del backend de Node.js.
- Carpeta `database/`, reemplazada por `supabase/`.
- Revisión rotativa de Pull Requests.
- Tabla de versiones previstas de `docs/FLUJO_GIT.md`.
- Ramas ya fusionadas en `develop`: `feature/ajuste-revision-prs`, `feature/cambio-stack-spring-boot` y `feature/cambio-stack-supabase`.
- Campos y referencias a Jira (`CAM-n`) de las plantillas y de la guía de contribución.
- Carpeta `docs/capturas/jira/`.
- Etiquetas sin uso: `accessibility`, `good first issue`, `help wanted` y `question`.

[Sin publicar]: https://github.com/kmoyolema3929/MoviPass/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/kmoyolema3929/MoviPass/compare/v0.1.5...v1.0.0
[0.1.5]: https://github.com/kmoyolema3929/MoviPass/compare/v0.1.4...v0.1.5
[0.1.4]: https://github.com/kmoyolema3929/MoviPass/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/kmoyolema3929/MoviPass/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/kmoyolema3929/MoviPass/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/kmoyolema3929/MoviPass/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/kmoyolema3929/MoviPass/compare/v0.1.0-beta.1...v0.1.0
[0.1.0-beta.1]: https://github.com/kmoyolema3929/MoviPass/releases/tag/v0.1.0-beta.1