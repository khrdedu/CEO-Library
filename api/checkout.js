// POST /api/checkout — 장바구니로 Stripe 결제 페이지(Checkout Session)를 만듭니다.
// 요청: { items: [{ id: 3, qty: 1 }, ...] }   응답: { url: "https://checkout.stripe.com/..." }
// 필요한 환경변수: STRIPE_SECRET_KEY (테스트 키 sk_test_...)
const crypto = require("crypto");
const CATALOG = require("./_catalog");
const { stripe } = require("./_stripe");

async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

function siteOrigin(req) {
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  const proto = req.headers["x-forwarded-proto"] || "https";
  return `${proto}://${host}`;
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, message: "허용되지 않은 요청입니다." });
  }

  let body;
  try { body = await readBody(req); } catch { return res.status(400).json({ ok: false, message: "요청 형식이 올바르지 않습니다." }); }

  // 가격은 서버 목록에서만 가져옵니다 (브라우저가 보낸 금액은 쓰지 않음)
  const lines = [];
  for (const it of Array.isArray(body.items) ? body.items.slice(0, 20) : []) {
    const p = CATALOG[Number(it.id)];
    const qty = Math.min(Math.max(parseInt(it.qty, 10) || 0, 0), 10);
    if (!p || p.price <= 0 || qty <= 0) continue;
    lines.push({ id: Number(it.id), ...p, qty });
  }
  if (!lines.length) {
    return res.status(400).json({ ok: false, message: "결제할 수 있는 상품이 없습니다. (상담 후 안내 상품은 결제 대상이 아닙니다)" });
  }

  const origin = siteOrigin(req);
  const orderId = `O${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(2).toString("hex").toUpperCase()}`;

  try {
    const session = await stripe("POST", "/checkout/sessions", {
      mode: "payment",
      managed_payments: { enabled: false },
      locale: "ko",
      client_reference_id: orderId,
      success_url: `${origin}/success.html?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/?checkout=canceled`,
      line_items: lines.map((l) => ({
        quantity: l.qty,
        price_data: { currency: "krw", unit_amount: l.price, product_data: { name: l.name } },
      })),
      metadata: { order_id: orderId, items: lines.map((l) => `${l.id}x${l.qty}`).join(",") },
    }, `checkout/${orderId}`);
    return res.status(200).json({ ok: true, url: session.url });
  } catch (e) {
    console.error("[checkout] 결제 세션 생성 실패:", e.status, e.message);
    const msg = e.status === 503 ? "결제 기능을 준비 중입니다." : "결제 페이지를 여는 중 문제가 생겼습니다. 잠시 후 다시 시도해 주세요.";
    return res.status(e.status === 503 ? 503 : 502).json({ ok: false, message: msg });
  }
};
