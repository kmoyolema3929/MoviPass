// supabase/functions/enviar-boleto/index.ts
// Cambio 12 (revisión final, parte 5): envía el boleto con QR al correo del
// cliente cuando su compra queda aprobada. Cómo publicarla y conectarla:
// README.md de esta carpeta.
//
// Quién la llama: un Database Webhook de Supabase (tabla compras, evento
// UPDATE) con la cabecera «x-movipass-secreto». Sin ese secreto responde 401.
// También se puede llamar a mano con { "compra_id": "..." } para reintentar.
//
// Qué hace:
//  1. Solo sigue si la compra PASÓ a 'aprobada' en esta actualización y
//     tiene comprador (compras de la aplicación).
//  2. reclamar_envio_boleto() la toma de forma atómica: si ya se envió, si
//     otra llamada la está enviando o ya no está aprobada, no hace nada (así
//     el mismo boleto nunca sale dos veces). Devuelve el correo del
//     comprador, la cooperativa, el viaje y los boletos con su código.
//  3. Genera el QR de cada boleto como imagen PNG aquí mismo (librería
//     qrcode; ningún servicio externo) y lo adjunta.
//  4. Envía con la API de Brevo y guarda la fecha (marcar_boleto_enviado).
//     Si Brevo falla, guarda el error (registrar_error_envio_boleto) y la
//     compra sigue aprobada: el cliente ve y descarga su boleto en «Mis compras».
//
// Secretos (Edge Functions → Secrets; nunca en el código ni en el frontend):
//   BREVO_API_KEY, BREVO_REMITENTE_CORREO, BREVO_REMITENTE_NOMBRE,
//   ENVIAR_BOLETO_SECRETO (el mismo valor va en la cabecera del webhook) y,
//   opcional, MOVIPASS_URL (para el enlace a «Mis compras» y el logo de
//   MoviPass en PNG, MOVIPASS_URL/img/movipass.png).
//   SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los pone Supabase solo.
//
// Las funciones exportadas no usan Deno ni la red: se prueban con Node
// (tests/enviarBoleto.test.cjs).

export const CABECERA_SECRETO = 'x-movipass-secreto';

const NOMBRES_TARIFA: Record<string, string> = { normal: 'Adulto', nino: 'Niño', tercera_edad: 'Tercera edad' };

type Payload = {
    type?: string;
    table?: string;
    record?: Record<string, unknown> | null;
    old_record?: Record<string, unknown> | null;
    compra_id?: string;
};

/** Compara el secreto sin cortar en el primer carácter distinto (tiempo constante). */
export function secretoValido(recibido: string | null | undefined, esperado: string | null | undefined): boolean {
    const a = String(recibido ?? '');
    const b = String(esperado ?? '');
    if (!a || !b) return false;
    let diferencia = a.length ^ b.length;
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        diferencia |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
    }
    return diferencia === 0;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * ¿Hay que enviar? Solo cuando la compra PASA a aprobada (antes no lo
 * estaba) y tiene comprador. Las demás actualizaciones de compras (incluidas
 * las que hace esta misma función al registrar el envío) se ignoran.
 * Con { compra_id } (reintento a mano) se intenta; la base decide.
 */
export function debeEnviar(payload: Payload | null | undefined): { compraId: string } | { omitir: string } {
    if (!payload || typeof payload !== 'object') return { omitir: 'Cuerpo vacío o no válido.' };

    if (typeof payload.compra_id === 'string') {
        return UUID.test(payload.compra_id) ? { compraId: payload.compra_id } : { omitir: 'compra_id no válido.' };
    }

    if (payload.table !== 'compras' || payload.type !== 'UPDATE') return { omitir: 'No es una actualización de compras.' };
    const nuevo = payload.record ?? {};
    const viejo = payload.old_record ?? {};
    if (nuevo.estado !== 'aprobada') return { omitir: 'La compra no está aprobada.' };
    if (viejo.estado === 'aprobada') return { omitir: 'La compra ya estaba aprobada.' };
    if (!nuevo.comprador_id) return { omitir: 'La compra no tiene comprador (venta en ventanilla o en ruta).' };
    if (nuevo.boleto_enviado_en) return { omitir: 'El boleto ya se envió.' };
    const id = String(nuevo.id ?? '');
    return UUID.test(id) ? { compraId: id } : { omitir: 'La compra no tiene id.' };
}

/** Texto seguro para HTML. */
export function esc(valor: unknown): string {
    return String(valor ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

/** 2026-12-01 -> 01/12/2026 */
export function fechaCorta(fecha: unknown): string {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(fecha ?? ''));
    return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

export function dinero(valor: unknown): string {
    return `$${(Number(valor) || 0).toFixed(2)}`;
}

/** Color de la cooperativa (#rrggbb) o el de MoviPass, y el texto que se lee encima. */
export function coloresCabecera(color: unknown): { fondo: string; texto: string } {
    const fondo = /^#[0-9a-f]{6}$/i.test(String(color ?? '')) ? String(color).toLowerCase() : '#0d6efd';
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(fondo.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    const luminancia = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    // Contraste con blanco (1.05/(L+0.05)) contra negro ((L+0.05)/0.05).
    return { fondo, texto: 1.05 / (luminancia + 0.05) >= (luminancia + 0.05) / 0.05 ? '#ffffff' : '#111111' };
}

/** «Flota Imbabura» -> «FI» (cuando la cooperativa no tiene logo). */
export function iniciales(nombre: unknown): string {
    const palabras = String(nombre ?? '').trim().split(/\s+/).filter(Boolean);
    return (palabras.length > 1 ? palabras[0][0] + palabras[1][0] : (palabras[0] ?? 'MP').slice(0, 2)).toUpperCase();
}

/** Nombre del archivo adjunto del QR de un boleto. */
export function nombreAdjunto(codigo: unknown): string {
    return `boleto-${String(codigo ?? '').replace(/[^\w-]+/g, '') || 'qr'}.png`;
}

type DatosCorreo = {
    compra_id: string;
    total: number;
    correo: string;
    nombre: string;
    cooperativa: { nombre: string; logo_url?: string | null; color_primario?: string | null };
    viaje: { fecha: string; hora: string; origen: string; destino: string; bus?: { numero_interno?: string; placa?: string } };
    boletos: { numero_asiento: number; pasajero: string; cedula: string; tipo_pasajero: string; precio: number; codigo: string }[];
};

/**
 * Asunto, HTML y texto del correo. Los QR van como adjuntos (boleto-CODIGO.png);
 * el código de cada boleto también va en texto, por si no se abren los adjuntos.
 */
export function armarCorreo(
    d: DatosCorreo,
    { urlMisCompras = '', urlLogoMoviPass = '' }: { urlMisCompras?: string; urlLogoMoviPass?: string } = {}
) {
    const ruta = `${d.viaje.origen} → ${d.viaje.destino}`;
    const cuando = `${fechaCorta(d.viaje.fecha)} · ${String(d.viaje.hora ?? '').slice(0, 5)}`;
    const bus = d.viaje.bus?.placa ? `${d.viaje.bus.numero_interno ?? ''} (${d.viaje.bus.placa})`.trim() : '';
    const { fondo, texto } = coloresCabecera(d.cooperativa.color_primario);
    const logo = /^https:\/\/\S+$/.test(String(d.cooperativa.logo_url ?? ''))
        ? `<img src="${esc(d.cooperativa.logo_url)}" alt="" width="48" height="48" style="display:block;width:48px;height:48px;border-radius:8px;background:#fff;object-fit:contain;">`
        : `<div style="width:48px;height:48px;line-height:48px;border-radius:8px;background:#fff;color:#212529;text-align:center;font-weight:800;">${esc(iniciales(d.cooperativa.nombre))}</div>`;

    // Cambio 12: logo de MoviPass en el encabezado. Muchos programas de correo
    // no muestran SVG: se usa la versión PNG publicada con la aplicación
    // (MOVIPASS_URL/img/movipass.png), solo si es https. Sin ella, el texto.
    const marcaMoviPass = /^https:\/\/\S+\.png$/.test(urlLogoMoviPass)
        ? `<img src="${esc(urlLogoMoviPass)}" alt="" width="28" height="28" style="display:inline-block;width:28px;height:28px;border:0;border-radius:6px;vertical-align:middle;margin-right:6px;">MoviPass`
        : 'MoviPass';

    const asunto =`Tu boleto MoviPass: ${ruta}, ${cuando}`;

    const filasBoletos = d.boletos.map((b) => `
        <tr>
          <td style="padding:12px;border:1px solid #dee2e6;">
            <div style="font-size:13px;color:#6c757d;">Asiento</div>
            <div style="font-size:28px;font-weight:800;line-height:1;">${esc(b.numero_asiento)}</div>
          </td>
          <td style="padding:12px;border:1px solid #dee2e6;">
            <div style="font-weight:700;">${esc(b.pasajero)}</div>
            <div style="font-size:13px;color:#6c757d;">Cédula ${esc(b.cedula)} · ${esc(NOMBRES_TARIFA[b.tipo_pasajero] ?? b.tipo_pasajero)} · ${esc(dinero(b.precio))}</div>
            <div style="margin-top:6px;font-family:Consolas,monospace;font-size:18px;font-weight:700;letter-spacing:2px;">${esc(b.codigo)}</div>
            <div style="font-size:12px;color:#6c757d;">Código QR adjunto: ${esc(nombreAdjunto(b.codigo))}</div>
          </td>
        </tr>`).join('');

    const enlace = urlMisCompras
        ? `<p style="margin:20px 0;"><a href="${esc(urlMisCompras)}" style="background:${fondo};color:${texto};padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:700;display:inline-block;">Ver mis compras</a></p>`
        : '';

    const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(asunto)}</title></head>
<body style="margin:0;background:#f1f3f5;font-family:Arial,Helvetica,sans-serif;color:#212529;">
  <div style="max-width:600px;margin:0 auto;padding:16px;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${fondo};color:${texto};border-radius:12px 12px 0 0;">
      <tr>
        <td style="padding:16px;width:56px;">${logo}</td>
        <td style="padding:16px 8px;font-size:18px;font-weight:700;">${esc(d.cooperativa.nombre)}</td>
        <td style="padding:16px;text-align:right;font-weight:800;white-space:nowrap;">${marcaMoviPass}</td>
      </tr>
    </table>
    <div style="background:#fff;padding:20px;border-radius:0 0 12px 12px;">
      <p style="margin-top:0;">Hola, ${esc(d.nombre)}:</p>
      <p>Tu pago fue aprobado. Estos son tus boletos:</p>
      <h1 style="font-size:22px;margin:16px 0 4px;">${esc(ruta)}</h1>
      <p style="margin:0 0 12px;color:#495057;">${esc(cuando)}${bus ? ` · Bus ${esc(bus)}` : ''} · Total ${esc(dinero(d.total))}</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">${filasBoletos}</table>
      <p style="margin-top:16px;">Presenta el código QR de cada boleto al subir al bus (en el teléfono o impreso). Si no puedes abrir el adjunto, dile el código al usuario bus.</p>
      ${enlace}
      <p style="font-size:12px;color:#6c757d;margin-bottom:0;">También puedes ver y descargar tus boletos en «Mis compras» de MoviPass. Este correo se envió porque compraste en MoviPass; no respondas a este mensaje.</p>
    </div>
  </div>
</body></html>`;

    const textoPlano = [
        `Hola, ${d.nombre}:`,
        '',
        'Tu pago fue aprobado. Estos son tus boletos:',
        `${ruta} · ${cuando}${bus ? ` · Bus ${bus}` : ''} · ${d.cooperativa.nombre}`,
        '',
        ...d.boletos.map((b) => `Asiento ${b.numero_asiento} · ${b.pasajero} (cédula ${b.cedula}) · código ${b.codigo} · QR adjunto: ${nombreAdjunto(b.codigo)}`),
        '',
        'Presenta el código QR de cada boleto al subir al bus.',
        urlMisCompras ? `Mis compras: ${urlMisCompras}` : 'También puedes verlos en «Mis compras» de MoviPass.'
    ].join('\n');

    return { asunto, html, texto: textoPlano };
}

/** Error corto y sin datos sensibles, para guardar en la compra. */
export function textoError(error: unknown): string {
    const mensaje = error instanceof Error ? error.message : String(error ?? 'Error desconocido');
    return mensaje.replace(/api-key[^\s,]*/gi, '[oculto]').slice(0, 500);
}

/* ---------------------------------------------------------------------
   Servidor (solo en Supabase Edge Functions / Deno)
   --------------------------------------------------------------------- */

function respuesta(estado: number, cuerpo: Record<string, unknown>): Response {
    return new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json' } });
}

// deno-lint-ignore no-explicit-any
const entorno = (nombre: string): string => ((globalThis as any).Deno?.env.get(nombre) ?? '').trim();

async function enviarConBrevo(d: DatosCorreo, adjuntos: { name: string; content: string }[]) {
    const urlBase = entorno('MOVIPASS_URL').replace(/\/+$/, '');
    const correo = armarCorreo(d, {
        urlMisCompras: urlBase ? `${urlBase}/pages/compra/historial.html` : '',
        urlLogoMoviPass: urlBase ? `${urlBase}/img/movipass.png` : ''
    });

    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': entorno('BREVO_API_KEY'), 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
            sender: { email: entorno('BREVO_REMITENTE_CORREO'), name: entorno('BREVO_REMITENTE_NOMBRE') || 'MoviPass' },
            to: [{ email: d.correo, name: d.nombre }],
            subject: correo.asunto,
            htmlContent: correo.html,
            textContent: correo.texto,
            attachment: adjuntos
        })
    });

    if (!res.ok) {
        let detalle = '';
        try {
            const cuerpo = await res.json();
            detalle = cuerpo?.message ?? cuerpo?.code ?? '';
        } catch { /* sin cuerpo */ }
        throw new Error(`Brevo respondió ${res.status}${detalle ? `: ${detalle}` : ''}`);
    }
}

async function manejar(req: Request): Promise<Response> {
    if (req.method !== 'POST') return respuesta(405, { error: 'Usa POST.' });

    // 1. Solo con el secreto propio (el webhook lo manda en la cabecera).
    const esperado = entorno('ENVIAR_BOLETO_SECRETO');
    if (!esperado) return respuesta(500, { error: 'Falta el secreto ENVIAR_BOLETO_SECRETO.' });
    if (!secretoValido(req.headers.get(CABECERA_SECRETO), esperado)) return respuesta(401, { error: 'No autorizado.' });

    for (const nombre of ['BREVO_API_KEY', 'BREVO_REMITENTE_CORREO', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) {
        if (!entorno(nombre)) return respuesta(500, { error: `Falta el secreto ${nombre}.` });
    }

    let payload: Payload;
    try {
        payload = await req.json();
    } catch {
        return respuesta(400, { error: 'El cuerpo no es JSON.' });
    }

    // 2. ¿La compra pasó a aprobada?
    const decision = debeEnviar(payload);
    if ('omitir' in decision) return respuesta(200, { enviado: false, motivo: decision.omitir });

    const { createClient } = await import('jsr:@supabase/supabase-js@2');
    const supabase = createClient(entorno('SUPABASE_URL'), entorno('SUPABASE_SERVICE_ROLE_KEY'), {
        auth: { persistSession: false, autoRefreshToken: false }
    });

    // 3. La base la toma (una sola vez) y da los datos del correo.
    const { data, error } = await supabase.rpc('reclamar_envio_boleto', { p_compra_id: decision.compraId });
    if (error) {
        console.error('reclamar_envio_boleto falló:', error);
        return respuesta(500, { error: 'No se pudo leer la compra.' });
    }
    if (!data) {
        return respuesta(200, { enviado: false, motivo: 'Ya se envió, se está enviando o la compra no está aprobada.' });
    }

    const datos = data as DatosCorreo;
    try {
        if (!datos.correo) throw new Error('La compra no tiene correo del comprador.');
        if (!datos.boletos?.length) throw new Error('La compra no tiene boletos emitidos con código.');

        // 4. QR de cada boleto como PNG, generado aquí (sin servicios externos).
        const { default: QRCode } = await import('npm:qrcode@1.5.4');
        const adjuntos = await Promise.all(datos.boletos.map(async (b) => {
            const url: string = await QRCode.toDataURL(String(b.codigo), { errorCorrectionLevel: 'H', margin: 2, width: 360 });
            return { name: nombreAdjunto(b.codigo), content: url.slice(url.indexOf(',') + 1) };
        }));

        // 5. Enviar y guardar la fecha.
        await enviarConBrevo(datos, adjuntos);
        const marcado = await supabase.rpc('marcar_boleto_enviado', { p_compra_id: datos.compra_id });
        if (marcado.error) console.error('El correo salió, pero no se guardó la fecha:', marcado.error);
        return respuesta(200, { enviado: true, compra_id: datos.compra_id, boletos: datos.boletos.length });
    } catch (falla) {
        // La compra sigue aprobada; el error queda guardado para reintentar.
        const motivo = textoError(falla);
        console.error(`No se envió el boleto de la compra ${datos.compra_id}:`, motivo);
        const registro = await supabase.rpc('registrar_error_envio_boleto', { p_compra_id: datos.compra_id, p_error: motivo });
        if (registro.error) console.error('No se pudo guardar el error del envío:', registro.error);
        return respuesta(502, { enviado: false, error: motivo });
    }
}

// deno-lint-ignore no-explicit-any
const deno = (globalThis as any).Deno;
if (deno?.serve) deno.serve(manejar);
