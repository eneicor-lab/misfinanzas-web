const webOrigin = "https://eneicor-lab.github.io";
const redirectTo = webOrigin + "/misfinanzas-web/web/index.html";
const headers = {
  "Access-Control-Allow-Origin": webOrigin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
  "Content-Type": "application/json",
};

const reply = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers });

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return reply(405, { message: "Método no permitido" });
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return reply(401, { message: "Inicia sesión" });

  const body = await request.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return reply(400, { message: "Revisa el correo de la invitación" });
  }
  const url = Deno.env.get("SUPABASE_URL");
  const publicKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !publicKey || !serviceKey) return reply(503, { message: "Invitaciones no disponibles" });

  try {
    const reservation = await fetch(url + "/rest/v1/rpc/reserve_invitation", {
      method: "POST",
      headers: { authorization, apikey: publicKey, "Content-Type": "application/json", "Content-Profile": "mf_next" },
      body: JSON.stringify({ p_email: email }),
    });
    if (!reservation.ok) return reply(403, { message: "No se pudo reservar la invitación. Comprueba el segundo factor, la capacidad y las invitaciones pendientes." });

    const sent = await fetch(url + "/auth/v1/invite?redirect_to=" + encodeURIComponent(redirectTo), {
      method: "POST",
      headers: { authorization: "Bearer " + serviceKey, apikey: serviceKey, "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    if (!sent.ok) return reply(502, { message: "El envío no se confirmó. La reserva permanece hasta su vencimiento." });
    return reply(200, { sent: true });
  } catch {
    return reply(503, { message: "No se pudo confirmar el estado del envío" });
  }
});
