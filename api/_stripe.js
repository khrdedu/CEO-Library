// Stripe REST API 호출 도우미 (별도 패키지 설치 없이 fetch 사용)
const crypto = require("crypto");

// 테스트 키(sk_test_ / rk_test_)만 허용 — 실수로 실결제 키를 넣어도 결제가 일어나지 않게 막습니다.
function getTestKey() {
  const key = process.env.STRIPE_SECRET_KEY || "";
  if (!/^(sk|rk)_test_/.test(key)) return null;
  return key;
}

// { a: { b: 1 }, c: [ {d:2} ] } → "a[b]=1&c[0][d]=2"
function toForm(obj, prefix, out = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") toForm(v, key, out);
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  }
  return out.join("&");
}

async function stripe(method, path, params, idempotencyKey) {
  const key = getTestKey();
  if (!key) {
    const e = new Error("STRIPE_SECRET_KEY가 없거나 테스트 키(sk_test_)가 아닙니다.");
    e.status = 503;
    throw e;
  }
  const headers = { Authorization: `Bearer ${key}` };
  let url = `https://api.stripe.com/v1${path}`;
  let body;
  if (method === "GET") {
    if (params) url += `?${toForm(params)}`;
  } else {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    body = toForm(params || {});
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  }
  const r = await fetch(url, { method, headers, body });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error((data.error && data.error.message) || `Stripe error ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return data;
}

// Stripe-Signature 헤더 검증 (t=타임스탬프, v1=HMAC-SHA256(t + "." + 원본 본문))
function verifySignature(rawBody, header, secret, toleranceSec = 300) {
  if (!header || !secret) return false;
  const parts = header.split(",").map((s) => s.trim().split("="));
  const t = (parts.find(([k]) => k === "t") || [])[1];
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!t || !sigs.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > toleranceSec) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${t}.${rawBody}`, "utf8").digest("hex");
  const exp = Buffer.from(expected, "hex");
  return sigs.some((s) => {
    const got = Buffer.from(s, "hex");
    return got.length === exp.length && crypto.timingSafeEqual(got, exp);
  });
}

module.exports = { stripe, getTestKey, verifySignature };
