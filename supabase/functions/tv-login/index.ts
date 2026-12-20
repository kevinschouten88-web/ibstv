// IBStv: inloggen op een tv met een code.
// De tv vraagt met zijn geheim of de code op de telefoon/website is bevestigd. Zo ja, dan krijgt hij een eigen sessie
// voor dat account en de datasleutel, ingepakt met de publieke sleutel van de tv (alleen die tv kan hem openen).
// Geheime sleutels komen uit de omgeving van Supabase zelf; er staat niets geheims in deze code.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

async function sha256hex(s: string) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json(405, { error: "Alleen POST" });
  let body: { code?: string; secret?: string };
  try { body = await req.json(); } catch { return json(400, { error: "Ongeldig verzoek" }); }
  const code = String(body.code || "").toUpperCase().trim(), secret = String(body.secret || "");
  if (!/^[A-Z0-9]{3}-[A-Z0-9]{3}$/.test(code) || secret.length < 24) return json(400, { error: "Ongeldig verzoek" });

  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: p } = await admin.from("tv_pairings").select("*")
    .eq("code", code).eq("poll_secret_hash", await sha256hex(secret)).maybeSingle();
  if (!p) return json(404, { error: "Code niet gevonden" });
  if (Date.now() - Date.parse(p.created_at) > 30 * 60 * 1000) return json(410, { error: "Code verlopen" });
  if (!p.confirmed_at || !p.user_id) return json(202, { waiting: true });

  const { data: u, error: ue } = await admin.auth.admin.getUserById(p.user_id);
  if (ue || !u?.user?.email) return json(404, { error: "Account niet gevonden" });
  const { data: prof } = await admin.from("profiles").select("blocked").eq("id", p.user_id).maybeSingle();
  if (prof?.blocked) return json(403, { error: "Dit account is geblokkeerd" });

  // Eenmalige inloglink maken (er wordt niets gemaild) en die meteen inwisselen voor een sessie
  const { data: link, error: le } = await admin.auth.admin.generateLink({ type: "magiclink", email: u.user.email });
  if (le || !link?.properties?.hashed_token) return json(500, { error: "Inloggen lukte niet" });
  const pub = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false } });
  const { data: s, error: se } = await pub.auth.verifyOtp({ type: "email", token_hash: link.properties.hashed_token });
  if (se || !s?.session) return json(500, { error: "Inloggen lukte niet" });

  await admin.from("tv_pairings").delete().eq("code", code);   // code kan maar één keer gebruikt worden
  return json(200, {
    access_token: s.session.access_token, refresh_token: s.session.refresh_token,
    email: u.user.email, wrapped_key: p.wrapped_key, device_name: p.device_name,
  });
});
