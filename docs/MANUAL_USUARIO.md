# Manual de usuario - MoviPass

Bienvenido al manual de usuario de **MoviPass**, la plataforma para la gestión y venta de boletos de transporte interprovincial.

## Para todos

- Cada rol tiene su menú: a la izquierda en la computadora y, en el teléfono, abajo (accesos principales) y en el botón «Menú». Arriba a la izquierda (y en la barra del teléfono) va siempre el logo de MoviPass con «MoviPass».
- La franja azul de tu panel muestra a la izquierda el nombre de tu cooperativa tal como está registrado y la fecha; a la derecha, el logo de la cooperativa (o sus iniciales), tu nombre y tu rol (en el usuario bus, su función: Chofer, Controlador o Dueño). El superadministrador ve «MoviPass» y el logo de MoviPass. El cliente ve «Hola, {nombre}», la fecha y «Buscar viajes».
- En «Ver más» de un viaje (portada y «Buscar viajes») sale arriba la foto del bus del viaje, si la cooperativa la subió en «Buses».
- La campana muestra los avisos (por ejemplo, un comprobante por aprobar o el perfil incompleto). El número rojo cuenta solo los que no has leído. Al tocar un aviso se marca como leído y te lleva a su pantalla; cada uno tiene «Marcar como leída» y una X para descartarlo, y arriba está «Marcar todas como leídas». Si llega algo nuevo (por ejemplo, otro comprobante de la misma compra), sale como aviso nuevo.
- En **Mi perfil** se completan los datos y se sube la foto de perfil (opcional; solo la ves tú y, si trabajas en una cooperativa, tu gerente).
- Si falta algún dato del perfil, una franja amarilla lo recuerda.
- **Solo las cuentas de cliente compran boletos.** El gerente, el oficinista, el usuario bus y el superadministrador usan cuentas de trabajo y no compran; si alguien del personal quiere comprar, crea su propia cuenta de cliente con otro correo. Si una cuenta de trabajo abre una página de compra, ve un aviso y el botón «Volver a mi panel».

## Roles del sistema

### 1. Cliente
**Flujo de compra:**
1. **Búsqueda sin cuenta:** Al entrar a la página principal ves los próximos viajes a la venta. Para buscar una ruta, elige **Origen** y **Destino**: al tocarlos se abre la lista de ciudades con viajes, agrupadas por provincia, y puedes escribir para filtrarla (sin importar tildes ni mayúsculas) o elegir tocando. Al elegir un origen, Destino muestra solo las ciudades a las que hay viajes desde ahí (y al revés); si el destino elegido ya no es posible, vuelve a «Cualquier ciudad» con una nota. ⇄ las intercambia. Después elige **Cuándo** (Todos, Hoy, Mañana, Esta semana o «Elegir fecha»), si quieres el **Horario de salida** (Madrugada, Por la mañana, Por la tarde o Por la noche) y los **Asientos** con − y +, y pulsa «Buscar». Con «Todos» ves los viajes de esa ruta desde hoy hasta 14 días. Nada es obligatorio: sin origen o sin destino ves los próximos viajes con los demás filtros. En «Más filtros» eliges el «Tipo de viaje» (Todos, Directo o Con paradas) y la cooperativa; el botón dice cuántos tienes activos. En el teléfono, los filtros están en el botón «Filtros». Cada tarjeta muestra las horas juntas («20:00 → 02:00», con «+1» si llega al día siguiente; sin duración, solo la salida) y dice «Directo» o cuántas paradas tiene. Los filtros quedan en la dirección de la página: al volver o recargar se repite la búsqueda, y «Limpiar» los quita. «Ver más» enseña la foto del bus, el recorrido (origen, paradas en orden con su hora estimada y destino; si es directo, lo dice) y su plantilla de asientos. El cliente con sesión ve la misma búsqueda en «Buscar viajes» de su panel. Al inicio de cada página salen hasta 3 viajes destacados por las cooperativas, en el bloque «Destacados» y con la etiqueta «⭐ Destacado»: cada frecuencia destacada una sola vez, con su próximo viaje, y solo si cumple tu búsqueda y tus filtros. Los demás viajes salen por fecha y hora, sin etiqueta, y ninguno se repite.
2. **Elegir asientos:** Al pulsar «Elegir asientos» se pide iniciar sesión o crear la cuenta; después vuelves al mismo viaje. La selección abre con la cantidad de asientos que buscaste: solo eliges cuáles. Si esa cantidad no es válida o es mayor a los asientos libres (o a 10 por compra), se usa el máximo posible y te lo avisa.
3. **Datos de los pasajeros:** en el resumen escribe la cédula, los nombres y la tarifa de cada pasajero y elige transferencia o depósito. La primera vez, «Completa tus datos para tu boleto» pide tu cédula y tu fecha de nacimiento (se guardan en tu perfil).
4. **Pago:** tus asientos quedan reservados 3 horas; la página muestra cuánto tiempo te queda. En «1. Transfiere o deposita» ves el valor y la cuenta de la cooperativa (banco, tipo y número de cuenta, titular y su cédula o RUC), con «Copiar datos». Si la cooperativa todavía no registró su cuenta, el aviso dice que pagues en su ventanilla.
5. **Comprobante:** en «2. Sube tu comprobante de pago» usa «Tomar foto» (en el teléfono abre la cámara) o «Elegir archivo»: imagen JPG, PNG o WEBP, o PDF, de hasta 5 MB. Ves la vista previa antes de enviar; una foto más grande se reduce sola. Al enviarlo: «Recibimos tu comprobante. El oficinista revisará tu pago».
6. **Boleto:** cuando el oficinista aprueba el pago, el boleto aparece en «Mis compras» con su código QR grande, el logo y los colores de la cooperativa, y los botones «Descargar PDF» (un boleto por hoja) e «Imprimir». También te llega por correo, con el QR de cada pasajero adjunto. Si te rechazan el pago, ves el motivo.

**Tu panel:** «Hola, {nombre}», tu próximo viaje arriba (fecha, hora, ruta, asientos y «Ver boleto»), tus cifras y, solo si hay, las compras que esperan tu comprobante (con la cuenta regresiva y «Subir comprobante»), las que el oficinista está revisando y las rechazadas con su motivo. Se actualiza solo cuando aprueban o rechazan un pago.

**Mis compras:** una tarjeta por compra con el estado, la cuenta regresiva de las que esperan comprobante y el botón que toca: «Subir comprobante», «Ver boleto» o «Ver detalle».

### 2. Oficinista
1. **Panel:** «Hola, {nombre}» con tu cooperativa, el botón grande «Vender en ventanilla», «Validar pagos» con cuántos esperan, las cifras de hoy (ventas en ventanilla, con las tuyas aparte; ventas en la aplicación, es decir, los boletos de pagos aprobados hoy; comprobantes por aprobar; viajes de hoy; recaudado en ruta) y los viajes de hoy. Las cifras se actualizan solas.
2. **Validar pagos:** llegan en tiempo real («● En vivo»). Cada asiento muestra el pasajero y su tipo con la tarifa; si tiene descuento, la tarifa normal tachada, el porcentaje y lo cobrado (por ejemplo, «Tercera edad · $9.50 → $4.75 (50 %)»). «Ver comprobante» abre la imagen o el PDF con el viaje, el método, los asientos con su tarifa y el monto a verificar; con un clic en la imagen (o «Ampliar») la ves a tamaño real. Desde ahí mismo apruebas («Aprobar y emitir boletos») o rechazas con el motivo, que el cliente ve. Al aprobar, «Imprimir boletos» imprime un boleto por hoja (QR, pasajero, asiento, tipo de pasajero y tarifa), sin el menú; la venta pasa al «Historial de ventas» como «Aplicación».
3. **Historial de ventas:** todas las ventas de tu cooperativa, con filtros por canal (Ventanilla, Aplicación, En ruta), estado y fechas (o «Hoy»). La fecha es la de la venta: cuando se aprobó el pago, se vendió en ventanilla o se cobró en ruta. Cada venta dice quién la aprobó, vendió o cobró; arriba ves lo aprobado por canal. «Ver boletos» muestra cada asiento con su tarifa e «Imprimir boletos» los vuelve a imprimir.
4. **Vender en ventanilla:** boletos en efectivo para quienes llegan a la ventanilla.
5. **Despacho del día, frecuencias, hoja de ruta y recaudación en ruta.** En Despacho no aparecen los dueños: solo un chofer o un controlador puede hacer el viaje.
6. **Sin compras:** es una cuenta de trabajo. Para comprar boletos crea tu propia cuenta de cliente con otro correo.

### 3. Gerente
1. **Configura tu cooperativa (7 pasos):** grupos de bus → plantillas → personal (al menos 1 oficinista y 1 usuario bus activos) → buses → frecuencias → cuenta para transferencias → hoja de ruta. La cuenta es obligatoria: sin ella tus clientes no pueden pagar en la aplicación; el paso lleva directo al formulario en «Mi cooperativa». El panel muestra el avance; un paso queda bloqueado hasta que el anterior esté listo y dice por qué. Al terminar un paso aparece «¡Listo! Siguiente: …». El asistente de primera vez («Bienvenido a {cooperativa}») sigue los mismos pasos y se puede saltar.
2. **Panel:** «Viajes de hoy» a todo el ancho. Los avisos (los de tu cuenta y los de hoja de ruta de cada grupo de bus) están solo en la campana.
3. **Frecuencias y hoja de ruta:** la categoría principal de tu menú.
4. **Flota:** grupos de bus, plantillas y buses. Cada bus puede tener un **chofer habitual** (opcional), en el registro individual y por lote; la tabla lo muestra en la columna «Chofer habitual». La lista solo muestra los usuarios bus activos con función «chofer» de tu cooperativa: los controladores y los dueños no aparecen (el dueño va en «Dueño o socio»). Cada chofer es habitual de un solo bus; si eliges uno que ya lo es de otro bus, el formulario avisa «Ese chofer ya es el chofer habitual de otro bus». Para cambiar la función de un chofer habitual en «Mi personal», primero quítalo de su bus. En Despacho se propone por defecto el chofer habitual del bus de cada viaje, y se puede cambiar por otro chofer o controlador activo de la cooperativa (nunca por un dueño). **Cuenta del dueño en MoviPass** (opcional): elige al usuario bus con función «dueño»; verá ese bus y lo recaudado en su panel. Un dueño puede tener varios buses.
5. **Mi personal:** «+ Nuevo oficinista», «+ Nuevo usuario bus» o «Asignar cuenta existente», con búsqueda y filtros. Al crear una cuenta, «Generar contraseña temporal» crea una contraseña segura para copiarla y entregarla.
6. **Mi cooperativa:** **cuenta para transferencias** (banco, tipo de cuenta, número, titular y su cédula o RUC): tus clientes la ven solo al pagar su compra; no es pública. Es obligatoria: mientras no la registres, el panel la muestra como paso pendiente, la campana te lo recuerda y tus clientes no ven «Transferencia» ni «Depósito» al comprar (se les dice que compren en tu ventanilla); la base también rechaza la compra. Además, logo y colores para tus clientes: se ven en las tarjetas de tus viajes (portada, buscador y destacados), en la compra y en el boleto. La vista previa muestra la tarjeta tal como la ven los clientes. Tu panel y el de tu personal usan los colores de MoviPass, con tu logo junto al nombre de la cooperativa en el menú.
7. **Publicidad:** destaca tus frecuencias activas con la estrella ★. Cada frecuencia destacada sale una vez en la lista de la portada y del buscador, con su próximo viaje y la etiqueta «⭐ Destacado», en el bloque «Destacados» al inicio de una página (hasta 3 por página). Los destacados se intercalan entre cooperativas y el orden rota cada día, para que sea justo y cada frecuencia tenga su día de ir primera. Solo salen si cumplen la búsqueda y los filtros del pasajero; tus otros viajes salen en la lista normal, sin etiqueta. Arriba ves tu cupo («Frecuencias destacadas: X de Y» y hasta cuándo está vigente) y una vista previa de tu tarjeta tal como la ve el pasajero. El cupo y la vigencia los da el superadministrador. Si una destacada no tiene viajes a la venta en los próximos 14 días, la lista lo avisa. Solo el gerente ve esta página; la estrella de «Frecuencias» funciona igual.
8. **Reportes:** ingresos, boletos vendidos, recaudación por bus y por socio, y pasajeros en ruta, por fechas.
9. **Sin compras:** es una cuenta de trabajo. Para comprar boletos crea tu propia cuenta de cliente con otro correo.

### 4. Usuario bus (chofer, controlador o dueño)
Cada uno ve lo que le toca, con el mismo diseño que los demás roles (barra blanca, la franja con tu cooperativa y tu función, y los mismos botones). En el menú, debajo de tu nombre, sale tu función.

**Chofer y controlador:**
1. **Tu viaje:** arriba, el que está en curso o el próximo, con su estado y un botón grande: «Iniciar viaje», «Validar boletos» (y «Finalizar viaje») o «Ver reporte». Si hoy no tienes viajes, el panel lo dice: la oficina te los habilita en «Despacho».
2. Botones **Validar QR**, **Vender en ruta**, **Reporte** e **Historial**. Validar, vender y reporte se activan al iniciar el viaje; mientras tanto se ven grises y debajo dicen «Disponible cuando inicies un viaje».
3. **Validar:** con la cámara («Escanear código QR») o, si la cámara no abre, escribiendo el código del boleto o buscando la cédula. En el teléfono, abajo están las pestañas Validar, Vender y Manifiesto.
4. **Vender en ruta:** elige los asientos libres en el mapa (se actualiza solo), la parada donde sube y los datos del pasajero, cobra en efectivo y muestra el boleto con el QR grande al pasajero (puede fotografiarlo) o imprímelo.
5. **Reporte:** la recaudación en ruta del viaje, por tarifa y por pasajero, en PDF o impresa.
6. Si tu cooperativa está suspendida, el panel lo avisa: no se vende, pero puedes validar a los que ya compraron.

**Dueño:** no conduce ni vende. Su panel, «Mis buses», muestra lo recaudado de sus buses (hoy, 7 días o el mes; aplicación, ventanilla y en ruta) y los viajes de hoy de cada bus con su chofer. El gerente lo elige como dueño en «Buses».

**Todos:** es una cuenta de trabajo. Para comprar boletos crea tu propia cuenta de cliente con otro correo.

### 5. Superadministrador
1. **Nueva cooperativa:** se crea la cooperativa y su gerente en un solo paso (cooperativa → gerente con contraseña temporal → confirmar).
2. **Inicio:** cooperativas con su personal y usuarios filtrables por rol, cooperativa y estado.
3. **Gerentes:** asignar un gerente a una cooperativa que ya existe.
4. **Publicidad:** la publicidad de MoviPass son las frecuencias destacadas de cada cooperativa: cada una sale una vez con «⭐ Destacado» (su próximo viaje) al inicio de una página de la lista de la portada y del buscador (no hay banners). Para cada cooperativa ves el cupo, las usadas, la vigencia y el estado, y editas el cupo y la vigencia.

## Primer ingreso del personal (contraseña temporal)
1. Abre el correo de MoviPass y escribe el código de 6 dígitos en «Verificar correo» (si venció, pulsa «Reenviar código»).
2. Entra con tu correo y la contraseña temporal que te entregaron.
3. Elige una contraseña propia. Hasta cambiarla no se puede usar la aplicación.

---
*Nota: Este manual se complementa con las capturas de pantalla detalladas en el informe final del proyecto.*
