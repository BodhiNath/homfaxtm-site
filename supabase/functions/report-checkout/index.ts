// Creates a fresh Square checkout for one $20 All-in-One Property Report.
// The price is fixed here, never taken from the browser. The Square token is a Supabase
// secret (SQUARE_ACCESS_TOKEN) and must never be committed to this repository.
const LOCATION_ID = "LH3BB1DQBZVSZ";
const PRICE_CENTS = 2000;
const SITE = "https://www.homfaxtm.com";
const ALLOWED = [SITE, "https://homfaxtm.com"];

const clean = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) : "";

export async function handler(req: Request): Promise<Response> {
  const origin = req.headers.get("origin") ?? "";
  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": ALLOWED.includes(origin) ? origin : SITE,
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return reply(405, { error: "method" });
  if (!ALLOWED.includes(origin)) return reply(403, { error: "origin" });

  let input: Record<string, unknown>;
  try {
    input = await req.json();
  } catch {
    return reply(400, { error: "invalid" });
  }
  const address = clean(input?.address, 200);
  const name = clean(input?.name, 80);
  const email = clean(input?.email, 254);
  if (address.length < 8 || !name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return reply(400, { error: "invalid" });
  }

  const token = Deno.env.get("SQUARE_ACCESS_TOKEN");
  if (!token) {
    console.error("SQUARE_ACCESS_TOKEN is not set");
    return reply(503, { error: "unavailable" });
  }

  try {
    const res = await fetch("https://connect.squareup.com/v2/online-checkout/payment-links", {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        idempotency_key: crypto.randomUUID(),
        order: {
          location_id: LOCATION_ID,
          line_items: [{
            name: "All-in-One Property Report",
            quantity: "1",
            note: `Property: ${address}`,
            base_price_money: { amount: PRICE_CENTS, currency: "USD" },
          }],
        },
        checkout_options: {
          redirect_url: `${SITE}/property-report.html?order=received`,
          merchant_support_email: "homfaxtm@homfaxtm.com",
          ask_for_shipping_address: false,
        },
        pre_populated_data: { buyer_email: email },
        payment_note: `Property report for: ${address}. Ordered by: ${name}`,
      }),
    });
    const data = await res.json().catch(() => null);
    const url = data?.payment_link?.url;
    if (!res.ok || typeof url !== "string") {
      // Log Square's error codes only, never the buyer's details.
      console.error("square", res.status, JSON.stringify((data?.errors ?? []).map((e: { code?: string; field?: string }) => [e.code, e.field])));
      return reply(502, { error: "checkout" });
    }
    return reply(200, { url });
  } catch (e) {
    console.error("square request failed", e instanceof Error ? e.name : "unknown");
    return reply(502, { error: "checkout" });
  }
}

Deno.serve(handler);
