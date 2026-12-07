// GET /api/checkout-session?session_id=cs_test_... — 결제 완료 페이지에 보여 줄 주문 요약
const { stripe } = require("./_stripe");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).json({ ok: false });
  const id = String((req.query && req.query.session_id) || "");
  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(id)) return res.status(400).json({ ok: false, message: "잘못된 주문 번호입니다." });

  try {
    const s = await stripe("GET", `/checkout/sessions/${id}`, { "expand[0]": "line_items" });
    // 화면에 필요한 최소 정보만 돌려줍니다
    return res.status(200).json({
      ok: true,
      orderId: s.client_reference_id,
      status: s.status,               // complete / open / expired
      paymentStatus: s.payment_status, // paid / unpaid
      amountTotal: s.amount_total,
      currency: s.currency,
      email: s.customer_details ? s.customer_details.email : null,
      items: ((s.line_items && s.line_items.data) || []).map((li) => ({ name: li.description, qty: li.quantity, amount: li.amount_total })),
      testMode: s.livemode === false,
    });
  } catch (e) {
    console.error("[checkout-session] 조회 실패:", e.status, e.message);
    return res.status(502).json({ ok: false, message: "주문 정보를 불러오지 못했습니다." });
  }
};
