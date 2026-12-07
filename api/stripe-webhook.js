// POST /api/stripe-webhook — Stripe가 결제 완료를 알려 주는 주소 (선택 사항)
// 결제가 끝나면 담당자(COMPLIAINT_TO)에게 Resend로 "결제 완료" 메일을 보냅니다.
// 필요한 환경변수: STRIPE_WEBHOOK_SECRET (whsec_...), 메일용 RESEND_API_KEY · COMPLIAINT_TO · COMPLAINT_FROM
const { verifySignature } = require("./_stripe");

async function rawBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(typeof c === "string" ? Buffer.from(c) : c);
  return Buffer.concat(chunks).toString("utf8");
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const won = (n) => `${Number(n || 0).toLocaleString("ko-KR")}원`;

async function notifyStaff(s) {
  const key = process.env.RESEND_API_KEY;
  const to = process.env.COMPLIAINT_TO || process.env.COMPLAINT_TO;
  const from = process.env.COMPLAINT_FROM;
  if (!key || !to || !from) return;
  const orderId = s.client_reference_id || s.id;
  const email = (s.customer_details && s.customer_details.email) || "-";
  const html = `<div style="font-family:'Apple SD Gothic Neo','Malgun Gothic',sans-serif;max-width:560px">
    <h2 style="font-size:18px">결제가 완료되었습니다${s.livemode ? "" : " (테스트)"}</h2>
    <p>주문번호: <b>${esc(orderId)}</b><br>결제금액: <b>${esc(won(s.amount_total))}</b><br>고객 이메일: ${esc(email)}<br>상품: ${esc((s.metadata && s.metadata.items) || "-")}</p>
    <p style="font-size:13px;color:#5f6878">자세한 내용은 Stripe 대시보드에서 확인하세요.</p></div>`;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": `payment-staff/${s.id}` },
    body: JSON.stringify({
      from, to: to.split(",").map((x) => x.trim()).filter(Boolean),
      subject: `[결제 완료${s.livemode ? "" : "·테스트"}] ${won(s.amount_total)} (${orderId})`, html,
    }),
  });
  if (!r.ok) console.error("[stripe-webhook] 결제 알림 메일 실패:", r.status);
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return res.status(503).json({ ok: false, message: "STRIPE_WEBHOOK_SECRET이 설정되지 않았습니다." });

  const payload = await rawBody(req);
  if (!verifySignature(payload, req.headers["stripe-signature"], secret)) {
    console.error("[stripe-webhook] 서명 검증 실패");
    return res.status(400).json({ ok: false });
  }

  let event;
  try { event = JSON.parse(payload); } catch { return res.status(400).json({ ok: false }); }

  if (event.type === "checkout.session.completed") {
    const s = event.data.object;
    console.log("[stripe-webhook] 결제 완료:", s.client_reference_id, s.amount_total, s.payment_status);
    try { await notifyStaff(s); } catch (e) { console.error("[stripe-webhook] 알림 오류:", e.message); }
  }
  return res.status(200).json({ received: true });
};
