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
| `buses` | Buses de cada cooperativa |
| `tipos_bus` | Categorías de bus (ej. ejecutivo, normal) |
| `asientos` | Asientos de cada bus |
| `frecuencias` | Frecuencias aprobadas por la ANT (origen, destino, hora de salida y precio) |
| `paradas` | Paradas de cada frecuencia con paradas |
| `hojas_ruta` | Bus asignado a cada frecuencia, por día |
| `viajes` | Viajes concretos (fecha + frecuencia + bus) |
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
| `cooperativas` | CRUD todos | Ver y editar la suya | Ver | Ver | — |
| `buses` | CRUD todos | CRUD los suyos | Ver | Ver | — |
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

## Cambio 1: interfaz, personal que compra y contraseña temporal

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

**Avisos:** no hay tabla `notificaciones`. `mis_avisos()` los calcula al momento (perfil incompleto, contraseña temporal, compras esperando comprobante, comprobantes por aprobar y cupo de destacadas por vencer).

**Búsqueda y compra:**
- `buscar_viajes()` y `detalle_viaje_publico()` funcionan sin sesión, solo devuelven viajes a la venta y solo campos seguros (sin pasajeros, compras ni dueño del bus).
- El cliente, el oficinista, el usuario bus y el gerente compran **para sí mismos** (`comprador_id = auth.uid()`) con `crear_compra_cliente()`; cada uno ve solo sus compras con `mis_compras()`.
- Nadie aprueba ni rechaza su propia compra (trigger `compras_no_validar_propia`; no afecta a pg_cron ni al SQL Editor).

**Reportes y administración:** `reporte_cooperativa()` (gerente de esa cooperativa o superadministrador) y `usuarios_para_admin()` (solo superadministrador).

Cambios en la tabla de permisos de arriba:

| Entidad | administrador | cooperativa | oficinista | cliente | bus |
|---|---|---|---|---|---|
| Compras propias (`compras`, `boletos`) | Todas | Las de su cooperativa y las suyas como comprador | Las de su cooperativa y las suyas como comprador | Las suyas | Las suyas como comprador |
| `cooperativas` (logo y colores) | CRUD todos | Editar logo y colores de la suya | Ver la suya | — | Ver la suya (marca) |