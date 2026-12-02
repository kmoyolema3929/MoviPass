# Modelo de datos

Este documento define las convenciones para diseñar la base de datos del proyecto. Todos los módulos deben seguirlas para evitar conflictos entre sí.

## Diagrama general de entidades

```
perfiles (1) ──── (N) notificaciones

cooperativas (1) ──── (N) buses
cooperativas (1) ──── (N) frecuencias
cooperativas (1) ──── (N) hojas_ruta

tipos_bus (1) ──── (N) buses

buses (1) ──── (N) asientos
buses (1) ──── (N) viajes

frecuencias (1) ──── (N) viajes
frecuencias (1) ──── (N) paradas
frecuencias (1) ──── (N) hojas_ruta

paradas (1) ──── (N) hojas_ruta

viajes (1) ──── (N) boletos
viajes (1) ──── (N) pagos

boletos (1) ──── (1) pasajeros
boletos (1) ──── (N) pagos
```

## Entidades principales

| Entidad | Descripción |
|---|---|
| `perfiles` | Usuarios del sistema (vinculados a Supabase Auth) |
| `cooperativas` | Cooperativas de transporte |
| `buses` | Buses de cada cooperativa (número de unidad / disco, placa, año, estado operativo y tripulación habitual) |
| `tipos_bus` | Categorías de bus (ej. ejecutivo, normal) |
| `asientos` | Asientos de cada bus |
| `frecuencias` | Frecuencias aprobadas por la ANT (origen, destino, hora de salida y precio) |
| `paradas` | Paradas de cada frecuencia con paradas |
| `hojas_ruta` | Bus asignado a cada frecuencia, por día |
| `viajes` | Viajes concretos (fecha + frecuencia + bus), con su chofer y su controlador opcional |
| `boletos` | Boletos vendidos |
| `pasajeros` | Datos de los pasajeros |
| `pagos` | Pagos de los boletos |
| `notificaciones` | Avisos a los usuarios. **No es una tabla:** desde el cambio 1 los avisos se calculan con `mis_avisos()` (ver «Cambio 1» al final) |

## Reglas de nombres

### Tablas

- **snake_case**, en **plural**, en español
- Ejemplos: `perfiles`, `cooperativas`, `buses`, `tipos_bus`, `asientos`

### Columnas

- **snake_case**, en **singular**, en español
- Ejemplos: `cedula`, `nombres`, `apellidos`, `telefono`, `creado_en`

### Claves primarias

- Siempre se llaman `id`
- Tipo `uuid` con `default gen_random_uuid()`

### Claves foráneas

- Se llaman `<tabla_singular>_id`
- Ejemplos: `cooperativa_id`, `bus_id`, `viaje_id`

### Fechas

- Se llaman `<evento>_en`
- Tipo `timestamptz`
- Ejemplos: `creado_en`, `actualizado_en`, `salida_en`

### Estados

- Tipo `text` con `check` que limita los valores permitidos
- Ejemplo: `estado text not null default 'activo' check (estado in ('activo', 'inactivo', 'cancelado'))`

## Formato de los nombres de migraciones

Los nombres los genera la CLI con:

```bash
npx supabase migration new nombre_descriptivo
```

El archivo resultante sigue el formato:

```
YYYYMMDDHHMMSS_nombre_descriptivo.sql
```

Ejemplo: `20261015120000_crear_tabla_prueba.sql`

## Permisos por rol

Esta tabla es la base para las políticas RLS:

| Entidad | administrador | cooperativa | oficinista | cliente | bus |
|---|---|---|---|---|---|
| `perfiles` | CRUD todos | Ver y editar el suyo | Ver y editar el suyo | Ver y editar el suyo | Ver y editar el suyo |
| `cooperativas` | CRUD todos | Ver y editar la suya | Ver la suya | — (solo por funciones) | — (solo por funciones) |
| `buses` | CRUD todos | CRUD los suyos | Ver los de su cooperativa | — (solo por funciones) | — (solo por funciones) |
| `tipos_bus` | CRUD todos | Ver | Ver | Ver | — |
| `asientos` | CRUD todos | CRUD los suyos | Ver | Ver | Ver |
| `frecuencias` | CRUD todos | CRUD las suyas | Ver | Ver | Ver |
| `paradas` | CRUD todos | CRUD las suyas | Ver | Ver | Ver |
| `hojas_ruta` | CRUD todos | CRUD las suyas | Ver | Ver | Ver |
| `viajes` | CRUD todos | CRUD los suyos | Ver y editar | Ver | Ver |
| `boletos` | CRUD todos | Ver los suyos | CRUD | CRUD los suyos | Ver |
| `pasajeros` | CRUD todos | Ver los suyos | CRUD | Ver el suyo | — |
| `pagos` | CRUD todos | Ver los suyos | CRUD | CRUD los suyos | — |
| `notificaciones` | CRUD todos | Ver las suyas | Ver las suyas | Ver las suyas | Ver las suyas |

**CRUD** = Crear, Leer, Actualizar, Eliminar.

## RLS

**Toda tabla nueva lleva RLS activado.** Esto es obligatorio:

```sql
alter table public.nombre_tabla enable row level security;
```

Las políticas se definen en la misma migración que crea la tabla.

## Cambio 1: interfaz, compras y contraseña temporal

> Cambio 12: en el cambio 1 el personal podía comprar para sí mismo. Ya no: solo las cuentas de cliente compran (ver «Búsqueda y compra»).

Migraciones `20261130090000` a `20261130090300`. Lo que agregan al modelo:

| Dónde | Qué | Quién lo cambia |
|---|---|---|
| `cooperativas.logo_url`, `color_primario`, `color_secundario` | Logo y colores (`#rrggbb`) de la cooperativa | El gerente, solo de su cooperativa, con `actualizar_marca_cooperativa()`; el nombre no |
| `perfiles.foto_ruta` | Foto de perfil (bucket privado, URL firmada) | Cada uno la suya, con `actualizar_mi_foto()` |
| `perfiles.debe_cambiar_contrasena` | La cuenta se creó con contraseña temporal | `marcar_contrasena_temporal()` (gerente o superadministrador) y `confirmar_contrasena_cambiada()` (el empleado, solo si la cambió) |
| `perfiles.asistente_cerrado_en` | El gerente cerró o saltó el asistente de primera vez | `cerrar_asistente()` |
| `contrasenas_temporales` | sha256 de la contraseña temporal para saber si ya se cambió | Nadie desde la API (sin permisos) |
| Bucket `logos-cooperativas` (público, 2 MB) | Logos | Gerente (carpeta de su cooperativa) y superadministrador |
| Bucket `fotos-perfil` (privado, 2 MB) | Fotos de perfil | Cada uno la suya; el gerente ve las de su personal |

**Avisos:** no hay tabla `notificaciones`. `mis_avisos()` los calcula al momento (perfil incompleto, contraseña temporal, compras esperando comprobante, comprobantes por aprobar y cupo de destacadas por vencer). Desde `20261213090000` lo que se guarda es, por usuario, cuáles leyó y cuáles descartó (`avisos_leidos`; ver la última sección).

**Búsqueda y compra:**
- `buscar_viajes()` y `detalle_viaje_publico()` funcionan sin sesión, solo devuelven viajes a la venta y solo campos seguros (sin pasajeros, compras ni dueño del bus).
- **Solo las cuentas de cliente compran** (`comprador_id = auth.uid()`) con `crear_compra_cliente()`. El gerente, el oficinista, el usuario bus y el superadministrador son cuentas de trabajo y no compran: `puede_comprar_en_app()` solo acepta el rol `cliente` (migraciones `20261202090000` y `20261208100000`), y la usan `crear_compra_cliente()` y `pasajero_de_mis_compras()`. Quien trabaja en una cooperativa y quiere comprar crea su propia cuenta de cliente con otro correo. La venta en oficina y en ruta no usa esta función.
- Cada cliente ve solo sus compras con `mis_compras()` (para las cuentas de trabajo queda vacía).
- Nadie aprueba ni rechaza su propia compra (trigger `compras_no_validar_propia`; no afecta a pg_cron ni al SQL Editor). Como el personal ya no compra, no se da en la práctica; se mantiene por seguridad.

**Panel del gerente (cambio 12):** `resumen_panel_gerente(p_cooperativa_id)` solo lee (gerente de esa cooperativa). En `pasos` devuelve los datos de los 7 pasos de «Configura tu cooperativa» (grupos de bus → plantillas → personal → buses → frecuencias → cuenta para transferencias → hoja de ruta): `grupos`, `plantillas`, `oficinistas_activos`, `usuarios_bus_activos`, `buses`, `buses_sin_plantilla`, `frecuencias`, `cuenta_pago` (true/false, migración `20261212090000`) y `hojas_desde_hoy`. El paso «Personal» está hecho con al menos 1 oficinista y 1 usuario bus activos (migración `20261208110000`, que agrega esos dos conteos). También trae `avisos_hoja_ruta`; la campana junta `mis_avisos()` con los avisos de hoja de ruta de cada grupo.

**Tripulación habitual del bus:** `buses.usuario_bus_id` (chofer, desde la migración `20261117090000`) y `buses.controlador_bus_id` (controlador, desde `20261216090000`) son opcionales; en pantalla «Chofer habitual» y «Controlador habitual». Cada uno debe ser un usuario con rol `bus`, de la misma cooperativa del bus y con la función correspondiente (`chofer` o `controlador` en `cooperativas_usuarios.funcion_bus`), y se elige en el registro individual, por lote o con «Asignar chofer» / «Asignar controlador» en «Acciones». La base lo exige:
- triggers `buses_validar_chofer` y `buses_validar_controlador` al guardar un bus (23503 «El chofer habitual debe ser un usuario bus con función chofer de la cooperativa del bus.» y su equivalente para controlador);
- triggers `cooperativas_usuarios_chofer_habitual` y `cooperativas_usuarios_controlador_habitual`: no dejan cambiar la función (ni mover de cooperativa) mientras sea habitual de un bus;
- la definición de `validar_bus()` los comprueba antes y, si hay buses que no cumplen, se detiene y dice cuáles.

**Un chofer y un controlador habituales, cada uno en un solo bus:** lo impiden los índices únicos parciales `buses_usuario_bus_unico` sobre `buses (usuario_bus_id)` (migración `20261209100000`) y `buses_controlador_bus_unico` sobre `buses (controlador_bus_id)` (migración `20261216090000`), ambos `where ... is not null`. Si se intenta repetir, la base responde 23505 y el formulario muestra «Ese chofer ya es el chofer habitual de otro bus» o «Ese controlador ya es el controlador habitual de otro bus». En Despacho se proponen por defecto para los viajes de ese bus; el chofer y el controlador que hacen cada viaje (`viajes.usuario_bus_id` y `viajes.controlador_bus_id`) se guardan al habilitarlo y pueden ser cualquier usuario bus activo de la cooperativa con esa función (el controlador puede quedar vacío).

**Publicidad (cambio 12):** son solo las frecuencias destacadas (`frecuencias.destacada`, `cooperativas.cupo_destacadas` y `destacadas_hasta`, `marcar_frecuencia_destacada()`). Desde la migración `20261210090000` no hay sección aparte en la portada: los destacados salen dentro de la lista. `proximos_viajes()` y `buscar_viajes()` devuelven `frecuencia_id` y `destacada` (la frecuencia es destacada y activa, de cooperativa activa y con vigencia sin vencer). Cada frecuencia destacada sale una sola vez como destacada, con su próximo viaje que cumple la búsqueda y los filtros; hasta 3 destacados al inicio de cada página; intercalados por cooperativa (por id) y rotando cada día (día 0 = 2026-01-01: cada día va primera otra cooperativa y cada C días, con C cooperativas, otra frecuencia de cada una). Sus otros viajes van en la lista normal, sin etiqueta. `proximos_viajes()` además devuelve `en_bloque` (sale como destacado al inicio de su página) y `orden_destacado` (0, 1, 2… solo en esos): arma la posición de cada viaje antes de paginar, así ninguna página repite ni pierde viajes y `total_viajes` cuenta cada viaje una vez. En el buscador la pantalla arma las páginas con la misma regla después de sus filtros (`filtrosBusqueda.ordenarConDestacados`). `destacadas_inicio()` se borró. No hay banners: la migración `20261209090000` borra `banners_inicio()`, las 4 políticas de `storage.objects` del bucket `publicidad` y la tabla `publicidad_banners`. El bucket `publicidad` se borra a mano en el panel de Supabase (Storage). El gerente destaca sus frecuencias en su página «Publicidad» y el superadministrador edita el cupo y la vigencia en la suya.

**Reportes y administración:** `reporte_cooperativa()` (gerente de esa cooperativa o superadministrador) y `usuarios_para_admin()` (solo superadministrador).

Cambios en la tabla de permisos de arriba:

| Entidad | administrador | cooperativa | oficinista | cliente | bus |
|---|---|---|---|---|---|
| Compras propias (`compras`, `boletos`) | Todas | Las de su cooperativa y las suyas como comprador | Las de su cooperativa y las suyas como comprador | Las suyas | Las suyas como comprador |
| `cooperativas` (logo y colores) | CRUD todos | Editar logo y colores de la suya | Ver la suya | — | Ver la suya (marca) |

## Cambio 12, revisión final: cuenta para transferencias, paneles, usuario bus, boleto por correo y lectura cerrada

Migraciones `20261211090000` a `20261211130000`:

| Dónde | Qué | Quién lo usa |
|---|---|---|
| `cooperativas_cuenta_pago` (una fila por cooperativa) | Banco, `tipo_cuenta` (`ahorros` o `corriente`), `numero_cuenta` (6 a 20 dígitos), `titular` e `identificacion_titular` (cédula o RUC válidos) | Tabla **privada**: RLS sin políticas y sin permisos para anon ni authenticated. El gerente la guarda con `actualizar_cuenta_pago()` y la lee con `mi_cuenta_pago()` (solo su cooperativa); el cliente la ve con `datos_pago_de_compra(p_compra_id)`: solo su compra (`comprador_id = auth.uid()`) en `pendiente_comprobante` y sin vencer (si no hay cuenta: `registrada = false`). No va en `cooperativas` porque esa tabla se leía abierta |
| `mis_avisos()` | Nuevo aviso `cuenta_pago_faltante` para el gerente sin cuenta registrada (desde `20261212090000` también es un paso obligatorio de «Configura tu cooperativa»). Textos: «al superadministrador»; «para poder comprar boletos» solo al cliente | Campana |
| `resumen_panel_oficinista(p_cooperativa_id)` | Cifras de hoy del oficinista: `viajes`, `ventanilla_boletos`/`ventanilla_total` (origen `OFICINA`) y `mis_boletos`/`mis_total` (las suyas, `vendedor_id`), `comprobantes_por_aprobar`, `en_ruta_boletos`/`en_ruta_total` (origen `EN_RUTA`). «Hoy» = fecha de Ecuador; la venta cuenta el día de `creado_en` | Solo el oficinista de esa cooperativa; solo lee |
| `buses.dueno_usuario_id` | Cuenta MoviPass del dueño del bus (opcional; `buses.dueno` sigue siendo el nombre que se muestra) | El gerente en «Buses». Trigger `buses_validar_dueno`: usuario bus con función `dueno` de la misma cooperativa. Trigger `cooperativas_usuarios_dueno_con_buses`: no deja cambiar la función de un dueño con buses |
| Trigger `viajes_no_a_dueno` | Ningún viaje se habilita a un dueño (no conduce ni vende) | Despacho (la pantalla tampoco ofrece dueños) |
| `mi_panel_bus()` | Función del usuario bus, su cooperativa con su `estado` (aviso si está suspendida), bus habitual y cuántos buses tiene a su nombre | Panel del usuario bus y menú (el dueño tiene el suyo: «Mis buses») |
| `recaudacion_dueno(p_desde, p_hasta)` | Por cada bus del dueño: viajes hechos, boletos y lo recaudado (aplicación, ventanilla y en ruta) por fecha de viaje, y sus viajes de hoy | Solo el usuario bus con función `dueno`; solo lee |
| `compras.boleto_enviado_en`, `boleto_envio_intentos`, `boleto_envio_intento_en`, `boleto_envio_error` | Envío del boleto con QR al correo (Edge Function `enviar-boleto`, ver su README). Con fecha en `boleto_enviado_en` no se reenvía; si falla, la compra sigue aprobada y queda el error | `reclamar_envio_boleto()` (toma la compra de forma atómica: solo aprobadas de la aplicación, con comprador, sin enviar y sin envío en curso), `marcar_boleto_enviado()` y `registrar_error_envio_boleto()`: **solo la service_role**. Vista `compras_boleto_sin_enviar` para revisar y reintentar desde el SQL Editor |
| Políticas de `cooperativas` y `buses` | Se quitan «busqueda consulta cooperativas con viajes» y «busqueda consulta buses con viajes» (dejaban leer todas las columnas a cualquier cuenta con sesión que no fuera gerente). Nueva: «oficinista consulta los buses de su cooperativa» | La búsqueda y la compra van por funciones security definer que devuelven solo nombre, logo y colores |

**Boleto por correo:** Database Webhook (tabla `compras`, evento `UPDATE`) → Edge Function `enviar-boleto` con la cabecera `x-movipass-secreto` (secreto `ENVIAR_BOLETO_SECRETO`; sin él responde 401). Envía solo cuando la compra **pasa** a `aprobada` y tiene comprador, al correo del comprador (`auth.users`), con el QR de cada boleto generado en la función (PNG adjunto). Claves solo en los secretos de Supabase (`BREVO_API_KEY`, `BREVO_REMITENTE_CORREO`, `BREVO_REMITENTE_NOMBRE`, opcional `MOVIPASS_URL`).

## Cambio 12: cuenta obligatoria, fecha opcional, tipo de viaje y recorrido

| Migración | Qué cambia | Quién la usa |
|---|---|---|
| `20261212090000_cuenta_pago_obligatoria.sql` | `crear_compra_cliente()` (desde su definición de `20261206090000`) rechaza la compra si la cooperativa del viaje no tiene cuenta en `cooperativas_cuenta_pago` (transferencia y depósito van a esa cuenta). Nueva `metodos_pago_de_viaje(p_viaje_id)`: `{cuenta_registrada, metodos}`, sin datos de la cuenta. `resumen_panel_gerente()` (desde `20261208110000`) agrega `pasos.cuenta_pago`. Ayuda interna `cooperativa_tiene_cuenta_pago()`, sin permisos para la aplicación. No cambia datos; al final trae, comentada, una consulta de solo lectura de las compras que ya quedaron con transferencia o depósito sin cuenta | `metodos_pago_de_viaje`: authenticated (resumen de compra). El paso «Cuenta para transferencias» lo usan el panel, el asistente y «Siguiente paso» |
| `20261212100000_busqueda_fecha_opcional_y_paradas.sql` | `buscar_viajes()`: `p_fecha` opcional (sin fecha, hoy a hoy + 14 días, por fecha y hora) y nueva columna `paradas` (paradas intermedias de la frecuencia; 0 = directo). `proximos_viajes()`: nuevo `p_tipo` (`'directo'` o `'paradas'`; vacío = todos), aplicado antes de armar destacados, total y páginas, y columna `paradas`. Desde las definiciones de `20261210090000`; se borran y se crean de nuevo | anon y authenticated (portada y «Buscar viajes» del cliente) |

«Directo» sale de la tabla `paradas` de la frecuencia, no de `frecuencias.tipo` (`directa`/`compartida`), que puede no coincidir con sus paradas. Las paradas de «Ver más» llegan en orden y con su hora estimada en `detalle_viaje_publico()` (sin cambios; security definer, sin abrir la tabla). En los resultados del buscador, la pantalla filtra por tipo, como por cooperativa y grupo.

## Cambio 12: avisos leídos, tarifas en «Validar pagos» y ventas por la aplicación

| Migración | Qué cambia | Quién la usa |
|---|---|---|
| `20261213090000_avisos_leidos.sql` | Tabla `avisos_leidos` (`usuario_id`, `clave`, `leido_en`, `descartado_en`; clave primaria `usuario_id, clave`) con RLS: cada usuario solo ve, crea, cambia y borra las suyas (`usuario_id = auth.uid()`). `mis_avisos()` (desde `20261211090000`; se borra y se crea de nuevo) devuelve además `clave` y `ref_id`, un aviso por caso: `compra_sin_comprobante:<compra>`, `comprobante_por_aprobar:<compra>:<segundos del comprobante>` (un comprobante nuevo es un aviso nuevo), `cuenta_pago_faltante:<cooperativa>`, `destacadas_*:<cooperativa>:<fecha>`, `perfil_incompleto:<usuario>`, `contrasena_temporal:<usuario>`. Los de la hoja de ruta (de `grupos_bus`) usan `hoja_ruta:<grupo>:<segundos>`. `marcar_avisos_leidos(p_claves text[])` y `descartar_aviso(p_clave text)`: security invoker (pasan por la RLS), con la clave revisada | La campana de todos los roles (`diseno.js`) |
| `20261213100000_historial_ventas.sql` | Nueva `historial_ventas(p_cooperativa_id, p_canal, p_estado, p_desde, p_hasta)`: ventas de la cooperativa con canal (`compras.origen`), fecha de la venta (`coalesce(validado_en, creado_en)`, días de Ecuador), quién aprobó/rechazó, vendió o cobró en ruta, el cliente y los boletos con `tipo_nombre`, `descuento` y `precio_normal` (`viajes.precio`). Las 200 más recientes, con el total de registros y lo aprobado por canal. `resumen_panel_oficinista()` (desde `20261211100000`) agrega `app_boletos`/`app_total`: boletos de la aplicación aprobados hoy. Solo lee | Oficinista o gerente de esa cooperativa («Historial de ventas» y panel del oficinista) |

Sin cambios, revisado: `resumen_panel_gerente()` ya cuenta la venta el día en que se aprobó y de todos los canales; `reporte_cooperativa()` cuenta los boletos emitidos o abordados de compras aprobadas de todos los canales; `despacho_del_dia()`, `manifiesto_del_viaje()` y `mapa_del_viaje()` cuentan todos los boletos no anulados (al aprobar, los de la aplicación quedan `emitido`: ocupan el asiento y están «por abordar»).

«Validar pagos» lee `compras` directamente (RLS de su cooperativa); ahora trae también `viajes.precio` para mostrar la tarifa normal junto a `boletos.tipo_pasajero` y `boletos.precio` (no hizo falta cambiar ninguna función).

## Cambio 12: imágenes de MoviPass, de la cooperativa, del bus y del perfil

Sin migraciones. Cada imagen tiene su campo y su lugar, y ninguna se usa como respaldo de otra:

| Imagen | Campo | Dónde se guarda | Cómo se ve | Sin imagen |
|---|---|---|---|---|
| Logo de MoviPass | — (archivo de la aplicación) | `frontend/img/movipass.svg` y `movipass.png` (correo y favicon) | Esquina del menú de todos los roles, franjas del superadministrador y del cliente, páginas públicas, favicon y correo del boleto (PNG por `MOVIPASS_URL/img/movipass.png`) | — |
| Logo de la cooperativa | `cooperativas.logo_url` | Bucket público `logos-cooperativas` | Franja del panel del personal, tarjetas de viaje, compra, boleto y correo | Iniciales de la cooperativa |
| Foto del bus | `buses.foto_ruta` | Bucket público `fotos-buses` (carpeta = cooperativa) | «Buses» y «Ver más»: `detalle_viaje_publico()` (security definer, anon y authenticated) devuelve solo `bus.foto_ruta`, sin abrir la tabla `buses` | No se muestra nada |
| Foto de perfil | `perfiles.foto_ruta` | Bucket privado `fotos-perfil` (URL firmada de 1 hora) | Avatar del marco y «Mi perfil» | Iniciales del usuario |

## Cambio 13: año y estado operativo del bus, tripulación habitual y controlador del viaje

Migración `20261216090000_buses_tripulacion_despacho.sql` (una sola, en transacción, ejecutable dos veces; no cambia asignaciones existentes y termina con `notify pgrst, 'reload schema'`):

| Dónde | Qué | Quién lo usa |
|---|---|---|
| `buses.anio` | `smallint` obligatorio (por defecto 2000 para los buses que ya existían). La base acepta 1990–2100 y el trigger `validar_bus()` exige 1990 al año actual + 1 | Formulario individual y por lote de «Buses» |
| `buses.estado_operativo` | `activo` (por defecto), `en_mantenimiento` o `fuera_de_servicio`. Solo los activos entran en nuevas hojas de ruta (`_generar_hoja_ruta()` y `generar_hoja_ruta()`) y en `despacho_del_dia()`. La tabla los marca y, al desactivar uno con viajes futuros, la pantalla avisa cuántos hay sin borrarlos | Gerente en «Buses»; oficinista en Despacho |
| `buses.controlador_bus_id` | Controlador habitual (opcional, un bus por controlador con el índice único `buses_controlador_bus_unico`). Triggers `buses_validar_controlador` y `cooperativas_usuarios_controlador_habitual`, equivalentes a los del chofer | Gerente en «Buses» (registro, lote y «Asignar controlador») |
| `viajes.controlador_bus_id` | Controlador del viaje (opcional). `habilitar_viaje()` pasa a tener 3 argumentos (`p_viaje_id`, `p_usuario_bus_id`, `p_controlador_bus_id`); se borra la versión de 2 para que las llamadas antiguas no queden ambiguas. `quitar_habilitacion()` lo limpia junto con el chofer | Despacho (oficinista o administrador) |
| Reglas de asignación | `_viajes_del_usuario_bus()` y `_cruce_usuario_bus()` cuentan los viajes del chofer y del controlador; `habilitar_viaje()` rechaza cruces, falta de 30 minutos de descanso, ciudad de salida distinta y duración insuficiente para ambos, y devuelve el motivo en `no_disponibles`. El bus debe estar `activo` | Despacho |
| `impedir_viaje_a_dueno` | Sigue sin dejar asignar un dueño; ahora revisa chofer y controlador, y que el controlador sea un usuario bus con función `controlador` de la cooperativa | Despacho |
| Operación del viaje | `_mi_viaje_asignado()`, `es_viaje_asignado_a_mi()` (política de lectura de `boletos`), `_exigir_lector_del_viaje()`, `_datos_viaje_operacion()`, `mis_viajes_de_hoy()` e `iniciar_viaje()` aceptan al chofer **o** al controlador del viaje. `validar_boleto()`, `vender_en_ruta()`, `recaudacion_en_ruta()`, `manifiesto_del_viaje()` y `mapa_del_viaje()` quedan disponibles para ambos; el dueño sigue sin operar | Panel del usuario bus |
| `despacho_del_dia()` | Devuelve `controlador_bus` y `controlador_bus_id` del viaje y del bus, y `no_disponibles` para choferes y controladores. Solo lista viajes de buses activos | Panel del gerente y Despacho |
| Permisos | `exigir_despachador()` (escritura: habilitar y quitar) queda solo para oficinista y administrador. Nuevo `exigir_lector_despacho()` (lectura: `despacho_del_dia()`, manifiesto y reportes) para oficinista, gerente de la cooperativa y administrador. `habilitar_viaje()`, `quitar_habilitacion()`, `despacho_del_dia()`, `mi_panel_bus()` y `obtener_usuarios_bus_de_cooperativa()` se conceden a `authenticated`; los ayudantes internos quedan sin permisos para `public`, `anon` y `authenticated` | Menú del gerente: ya no muestra Despacho, pero su panel conserva «Viajes de hoy» y la lectura |
| `obtener_usuarios_bus_de_cooperativa()` y `mi_panel_bus()` | Incluyen el bus del que el usuario es controlador habitual (`bus_habitual_controlador`) para que las pantallas propongan a ambos | «Buses», Despacho y panel del usuario bus |

**Nombre en pantalla:** la columna `buses.numero_interno` no cambia de nombre en la base, pero en toda la interfaz se llama **«Número de unidad / disco»** (antes «N.º interno»).
