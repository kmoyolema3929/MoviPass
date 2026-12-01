# Enviar el boleto con QR al correo (Edge Function `enviar-boleto`)

Cuando un oficinista **aprueba** el pago de una compra hecha en la aplicación, el cliente recibe en su correo sus boletos:

- el logo y el nombre de la cooperativa, y «MoviPass»;
- los datos del viaje;
- cada pasajero con su asiento;
- el código QR de cada boleto como imagen adjunta (`boleto-CODIGO.png`), con el código también escrito en el texto;
- un enlace a «Mis compras».

Así funciona, en resumen:

```
Oficinista aprueba el pago
        │  (la compra pasa a «aprobada»)
        ▼
Database Webhook de Supabase ──► Edge Function «enviar-boleto» ──► Brevo ──► correo del cliente
   (con la cabecera x-movipass-secreto)       │
                                              └─► guarda en la compra cuándo se envió (o el error)
```

- **Un solo envío por compra.** La función guarda la fecha del envío, y si el webhook llega dos veces solo una llamada lo envía.
- **Se envía solo al comprador.** El correo sale de su cuenta (`auth.users`), y solo para compras de la aplicación. Las ventas en ventanilla y en ruta no se envían.
- **Si Brevo falla, la compra sigue aprobada.** El cliente ve y descarga su boleto en «Mis compras», y el error queda guardado para reintentar (paso 7).
- **Las claves solo van en los secretos de Supabase.** Ni la clave de Brevo ni la `service_role` están en el código ni en el frontend.

> Los nombres de los menús del panel de Supabase cambian a veces un poco. Si no encuentras uno exacto, busca el más parecido.

---

## Paso 0. Lo que necesitas antes

1. **El remitente verificado en Brevo.** Es el mismo correo que ya usas en el SMTP de Supabase.
2. **Una clave de API de Brevo:**
   - En Brevo, ve a tu nombre (arriba a la derecha) → **SMTP y API** → pestaña **Claves API** → **Generar una nueva clave API**.
   - Ponle un nombre, por ejemplo `MoviPass Edge Function`, y cópiala. Empieza con `xkeysib-`.
   - Guárdala en un lugar seguro (un gestor de contraseñas). **No la pegues en el código, en un archivo del repositorio ni en un chat.**
   - Si en Brevo tienes activado **«IP autorizadas»** para la API, desactívalo para esta clave. Las Edge Functions no salen siempre desde la misma IP, y Brevo rechazaría el envío.

## Paso 1. Aplicar la migración

En Supabase, ve a **SQL Editor** → **New query**. Pega todo el contenido de `supabase/migrations/20261211120000_boleto_por_correo.sql` y pulsa **Run**. Debe terminar sin errores, y se puede ejecutar dos veces.

La migración agrega a `compras` las columnas `boleto_enviado_en`, `boleto_envio_intentos`, `boleto_envio_intento_en` y `boleto_envio_error`. También crea las funciones que usa la Edge Function (solo las puede ejecutar la `service_role`) y la vista `compras_boleto_sin_enviar`.

## Paso 2. Crear el secreto propio del webhook

Es una contraseña larga que solo conocen el webhook y la función. Sin ella, la función responde **401** y no hace nada.

En **SQL Editor**, ejecuta:

```sql
select encode(extensions.gen_random_bytes(32), 'hex') as secreto;
```

Copia el resultado: son 64 letras y números. Lo vas a usar dos veces, en el paso 3 y en el paso 5. Guárdalo junto a la clave de Brevo.

## Paso 3. Guardar los secretos en Supabase

En Supabase, ve a **Edge Functions** → **Secrets** (en algunas versiones está en **Project Settings → Edge Functions**). Agrega uno por uno, con **Add new secret**:

| Nombre | Valor |
|---|---|
| `BREVO_API_KEY` | La clave de Brevo del paso 0 (`xkeysib-…`). |
| `BREVO_REMITENTE_CORREO` | El correo remitente verificado en Brevo. |
| `BREVO_REMITENTE_NOMBRE` | El nombre que verá el cliente, por ejemplo `MoviPass`. |
| `ENVIAR_BOLETO_SECRETO` | El secreto del paso 2. |
| `MOVIPASS_URL` | La dirección pública de la aplicación, **sin barra al final**, por ejemplo `https://movipass.netlify.app`. Es opcional: sin ella, el correo no lleva el botón «Ver mis compras» ni el logo de MoviPass (solo el texto). El logo sale de `MOVIPASS_URL/img/movipass.png`: es PNG porque muchos programas de correo no muestran SVG. |

Pulsa **Save**. `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` no se crean: Supabase ya se los da a la función.

## Paso 4. Publicar la función desde el panel

1. En Supabase, ve a **Edge Functions** → **Deploy a new function** → **Via Editor**.
2. En el nombre de la función, escribe exactamente **`enviar-boleto`**.
3. Borra el código de ejemplo que trae el editor. Pega **todo** el contenido de `supabase/functions/enviar-boleto/index.ts`. Es un solo archivo; no hace falta nada más.
4. Pulsa **Deploy function** y espera a que diga que se publicó. La dirección de la función queda así:
   `https://TU-PROYECTO.supabase.co/functions/v1/enviar-boleto`
5. Abre la función → **Settings** (o **Details**). Busca **«Verify JWT»** («Enforce JWT verification»), **desactívalo** y guarda.
   - **¿Por qué desactivarlo?** El webhook no llama con la sesión de un usuario. A la función la protege su propio secreto (`x-movipass-secreto`), y rechaza cualquier llamada sin él.

Si algún día cambias `index.ts`, vuelve a la función → **Code**, pega el código nuevo y pulsa **Deploy**.

## Paso 5. Crear el Database Webhook

1. En Supabase, ve a **Database** → **Webhooks** (o **Integrations → Database Webhooks**). Si te pide **Enable webhooks**, actívalo.
2. Pulsa **Create a new hook** y llénalo así:
   - **Name:** `enviar_boleto`
   - **Table:** `compras` (esquema `public`)
   - **Events:** marca **solo `Update`**. No marques Insert ni Delete.
   - **Webhook configuration / Type:** **Supabase Edge Functions**
   - **Edge Function:** `enviar-boleto`
   - **Method:** `POST`
   - **Timeout:** `10000` ms
   - **HTTP Headers:** deja `Content-Type: application/json` y agrega otra cabecera:
     - Nombre: `x-movipass-secreto`
     - Valor: el secreto del paso 2, exactamente igual a `ENVIAR_BOLETO_SECRETO`.
   - **No** actives «Add auth header with service key». No hace falta, y así la `service_role` no queda en el webhook.
3. Pulsa **Create webhook**.

El webhook llama a la función en **cada** cambio de una compra. La función solo envía cuando la compra **pasa** a «aprobada» (antes no lo estaba) y tiene comprador; los demás cambios los ignora en un instante.

## Paso 6. Probarlo

**a) Que rechace llamadas sin el secreto.** En PowerShell, cambia `TU-PROYECTO` y ejecuta:

```powershell
curl.exe -i -X POST "https://TU-PROYECTO.supabase.co/functions/v1/enviar-boleto" -H "Content-Type: application/json" -d "{}"
```

Debe responder **`401`** con `{"error":"No autorizado."}`. Si responde 401 con otro texto, revisa que «Verify JWT» esté desactivado (paso 4).

**b) Una compra de verdad, de punta a punta.**
1. Con una cuenta de **cliente** que use tu correo, compra un boleto con transferencia y sube un comprobante.
2. Con una cuenta de **oficinista** de esa cooperativa, ve a **Validar pagos** y apruébalo.
3. En uno o dos minutos llega el correo «Tu boleto MoviPass: …». Si no aparece, revisa también la carpeta de spam.
4. Comprueba en **SQL Editor**:

   ```sql
   select id, estado, boleto_enviado_en, boleto_envio_intentos, boleto_envio_error
   from public.compras
   where origen = 'APP'
   order by validado_en desc nulls last
   limit 5;
   ```

   La compra aprobada debe tener fecha en `boleto_enviado_en` y nada en `boleto_envio_error`.

**c) Los registros.** En **Edge Functions → enviar-boleto → Logs** (o **Invocations**) ves cada llamada:
- `{"enviado":true,...}`: el correo salió.
- `{"enviado":false,"motivo":"..."}`: la función no tenía nada que enviar (por ejemplo, otro cambio de la compra). Es normal.
- `502`: Brevo rechazó el envío; el motivo queda en la compra.

## Paso 7. Ver qué falló y reintentar

Para ver qué compras aprobadas no tienen el correo enviado, y por qué:

```sql
select * from public.compras_boleto_sin_enviar order by validado_en desc;
```

Corrige la causa (mira «Problemas frecuentes») y reintenta una compra llamando a la función con su `id`. Desde PowerShell:

```powershell
curl.exe -i -X POST "https://TU-PROYECTO.supabase.co/functions/v1/enviar-boleto" -H "Content-Type: application/json" -H "x-movipass-secreto: TU-SECRETO" -d "{\"compra_id\":\"ID-DE-LA-COMPRA\"}"
```

Nunca se envía dos veces: si esa compra ya tiene `boleto_enviado_en`, la función responde `enviado: false` y no hace nada.

## Problemas frecuentes

| Lo que ves | Qué hacer |
|---|---|
| `401` en los registros de cada compra | La cabecera `x-movipass-secreto` del webhook no es igual a `ENVIAR_BOLETO_SECRETO`. Cópiala otra vez, sin espacios. |
| `500` «Falta el secreto …» | Falta ese secreto en el paso 3. Agrégalo y vuelve a publicar la función (paso 4). |
| `502` «Brevo respondió 401» | La clave de Brevo no es válida o tiene «IP autorizadas» activado. |
| `502` «Brevo respondió 400 … sender» | El remitente no está verificado en Brevo, o `BREVO_REMITENTE_CORREO` no es ese mismo correo. |
| No llega nada y no hay registros | El webhook no está creado, no está en `compras`, no tiene marcado `Update` o no apunta a `enviar-boleto` (paso 5). |
| El correo llega a spam | En Brevo, configura el dominio del remitente (SPF y DKIM) en **Remitentes, dominios e IP dedicadas**. |

## Lo que no hay que hacer

- No pongas la clave de Brevo, el secreto ni la `service_role` en el código, en el frontend ni en el repositorio. Van solo en **Secrets** (y el secreto, también en la cabecera del webhook).
- No marques Insert ni Delete en el webhook.
- No actives «Add auth header with service key» en el webhook.
