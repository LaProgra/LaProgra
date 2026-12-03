import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders as supabaseCorsHeaders } from "npm:@supabase/supabase-js@2/cors";

// Pinta un calendario público. Toda la verificación del PIN ocurre en
// `verify_public_calendar_pin` (ver la migración
// 20261205000000_public_calendar_pin.sql):
//
//   · el navegador manda los dígitos, no un hash. Antes mandaba el SHA-256 del
//     PIN, así que quien lo viera en la red entraba sin saberlo.
//   · el hash lleva sal por usuario y el pepper de la app; aquí no se compara
//     nada.
//   · el límite de intentos vive en una tabla, no en la memoria de este
//     isolate (que se reinicia en cada despliegue y no se comparte entre
//     réplicas).
//
// Aquí queda solo lo que la base no puede hacer: leer la IP de la petición.

const headers = { ...supabaseCorsHeaders, "Content-Type": "application/json" };
const genericError = (message = "No se puede mostrar este calendario.", status = 401) =>
  new Response(JSON.stringify({ error: message }), { status, headers });

function clientIp(request: Request) {
  // Cloudflare pone la IP real en cf-connecting-ip; x-forwarded-for trae la
  // cadena completa (cliente, proxies) y aquí solo interesa el primer salto.
  const direct = request.headers.get("cf-connecting-ip");
  if (direct) return direct.trim();
  const forwarded = request.headers.get("x-forwarded-for");
  return (forwarded || "unknown").split(",")[0].trim();
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "POST") return genericError();

  try {
    const { username, pin } = await request.json();
    const normalized = String(username || "").trim().toLowerCase();
    if (!/^[a-z0-9_-]{3,30}$/.test(normalized)) return genericError();

    const admin = createClient(
      Deno.env.get("SUPABASE_URL") || "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "",
      { auth: { persistSession: false } },
    );

    const { data, error } = await admin.rpc("verify_public_calendar_pin", {
      target_username: normalized,
      candidate_pin: String(pin ?? ""),
      request_ip: clientIp(request),
    });

    if (error) return genericError();

    // La función devuelve los fallos esperados como dato, no como excepción:
    // un `raise exception` deshace la transacción y con ella el registro del
    // intento fallido, así que el límite no llegaría a activarse nunca.
    const result = data as
      | { ok: true; data: { profile: Record<string, unknown>; events: Array<{ day: number;[key: string]: unknown }> } }
      | { ok: false; reason: "generic" | "demasiados_intentos" | "pin_invalido" };

    if (!result?.ok) {
      const message =
        result?.reason === "demasiados_intentos"
          ? "Demasiados intentos. Espera unos minutos."
          : result?.reason === "pin_invalido"
            ? "PIN de 8 dígitos."
            : "No se puede mostrar este calendario.";
      return genericError(message);
    }

    const payload = result.data;

    // La base devuelve la lista plana; el cliente espera el mapa por día, que
    // es la forma que ya consume la vista de calendario.
    const events: Record<string, unknown[]> = {};
    for (const event of payload.events || []) {
      (events[event.day] ||= []).push(event);
    }

    return new Response(
      JSON.stringify({
        profile: payload.profile,
        events,
        period: null,
        timeZone: payload.profile?.displayTimeZone,
        includeManualEventsInPdf: payload.profile?.includeManualEventsInPdf,
        showRestDayEvents: payload.profile?.showRestDayEvents,
      }),
      { headers },
    );
  } catch {
    return genericError();
  }
});
