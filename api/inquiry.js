// Vercel Serverless Function: POST /api/inquiry
// 고객 문의를 받아 Resend로 (1) 재단 담당자에게 문의 내용, (2) 고객에게 접수 안내메일을 보냅니다.
//
// 필요한 환경변수 (Vercel → Project → Settings → Environment Variables)
//   RESEND_API_KEY  : Resend API 키 (re_로 시작, "Sending access" 권한이면 충분)
//   COMPLIAINT_TO   : 문의를 받을 담당자 이메일 (여러 명이면 쉼표로 구분)
//                     ※ 철자 수정 시 COMPLAINT_TO 로 바꿔도 동작합니다
//   COMPLAINT_FROM  : 보내는 사람(응답 메일 발신 주소). Resend에서 인증한 도메인이어야 함
//                     예) 서울현대교육재단 <noreply@khrd.ai.kr>

const crypto = require("crypto");

const INQ_TYPES = [
  "수강·과정 문의",
  "국비지원(내일배움카드) 문의",
  "결제·환불 문의",
  "단체·기업 교육 문의",
  "기타",
];
const CONTACT_WAYS = ["이메일", "전화", "상관없음"];
const ORG_NAME = "서울현대교육재단";

// 같은 서버 인스턴스 안에서만 동작하는 간단한 요청 제한 (IP당 10분에 5건)
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  const list = (hits.get(ip) || []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(ip, list);
  return list.length > 5;
}

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nl2br = (s) => esc(s).replace(/\r?\n/g, "<br>");
const clean = (s, max) => String(s ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);
const oneLine = (s, max) => clean(s, max).replace(/[\r\n]+/g, " ");

function validate(body) {
  const d = {
    name: oneLine(body.name, 30),
    phone: oneLine(body.phone, 20),
    email: oneLine(body.email, 254).toLowerCase(),
    type: oneLine(body.type, 40),
    product: oneLine(body.product, 80),
    subject: oneLine(body.subject, 60),
    message: clean(body.message, 1000),
    contact: oneLine(body.contact, 10) || "이메일",
    agree: body.agree === true || body.agree === "on" || body.agree === "true",
  };
  const errors = [];
  if (!d.name) errors.push("name");
  if (!/^0\d{1,2}-?\d{3,4}-?\d{4}$/.test(d.phone)) errors.push("phone");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) errors.push("email");
  if (!INQ_TYPES.includes(d.type)) errors.push("type");
  if (!d.subject) errors.push("subject");
  if (d.message.length < 10) errors.push("message");
  if (!CONTACT_WAYS.includes(d.contact)) d.contact = "이메일";
  if (!d.agree) errors.push("agree");
  return { d, errors };
}

function makeId() {
  const now = new Date(Date.now() + 9 * 60 * 60 * 1000); // KST
  const ymd = now.toISOString().slice(0, 10).replace(/-/g, "");
  return `Q${ymd}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

function kstString() {
  return new Date().toLocaleString("ko-KR", { timeZone: "Asia/Seoul", hour12: false });
}

function row(label, value) {
  return `<tr><td style="padding:8px 12px;background:#f6f7fa;color:#5f6878;width:110px;border-bottom:1px solid #e2e5ec;font-size:14px">${label}</td><td style="padding:8px 12px;border-bottom:1px solid #e2e5ec;font-size:14px">${value}</td></tr>`;
}

function layout(title, inner) {
  return `<!doctype html><html lang="ko"><body style="margin:0;background:#f6f7fa;font-family:'Apple SD Gothic Neo','Malgun Gothic',sans-serif;color:#1b1f27">
<div style="max-width:600px;margin:0 auto;padding:24px">
  <div style="background:#14325c;color:#fff;padding:18px 24px;border-radius:12px 12px 0 0;font-weight:700;font-size:16px">(재)${ORG_NAME}</div>
  <div style="background:#fff;padding:24px;border-radius:0 0 12px 12px;border:1px solid #e2e5ec;border-top:0">
    <h1 style="font-size:20px;margin:0 0 16px">${title}</h1>
    ${inner}
  </div>
  <p style="font-size:12px;color:#8a92a0;text-align:center;margin-top:16px">본 메일은 발신 전용입니다.</p>
</div></body></html>`;
}

function staffEmail(d, id, at) {
  const html = layout(
    `새 고객 문의가 접수되었습니다`,
    `<table style="width:100%;border-collapse:collapse;border-top:1px solid #e2e5ec">
      ${row("접수번호", `<b>${esc(id)}</b>`)}
      ${row("접수일시", esc(at))}
      ${row("이름", esc(d.name))}
      ${row("연락처", esc(d.phone))}
      ${row("이메일", esc(d.email))}
      ${row("문의 유형", esc(d.type))}
      ${row("관심 과정", esc(d.product || "선택 안 함"))}
      ${row("희망 연락", esc(d.contact))}
      ${row("제목", esc(d.subject))}
    </table>
    <div style="margin-top:16px;padding:16px;background:#f6f7fa;border-radius:8px;font-size:14px;line-height:1.7">${nl2br(d.message)}</div>
    <p style="font-size:13px;color:#5f6878;margin-top:16px">이 메일에 바로 '답장'하면 고객(${esc(d.email)})에게 전송됩니다.</p>`
  );
  const text = `새 고객 문의 (${id})
접수일시: ${at}
이름: ${d.name}
연락처: ${d.phone}
이메일: ${d.email}
문의 유형: ${d.type}
관심 과정: ${d.product || "선택 안 함"}
희망 연락: ${d.contact}
제목: ${d.subject}

${d.message}`;
  return { subject: `[문의 접수] ${d.type} · ${d.subject} (${id})`, html, text };
}

function confirmEmail(d, id, at) {
  const html = layout(
    `문의가 정상적으로 접수되었습니다`,
    `<p style="font-size:15px;line-height:1.7;margin:0 0 16px">${esc(d.name)}님, ${ORG_NAME}에 문의해 주셔서 감사합니다.<br>담당자가 내용을 확인한 뒤 영업일 기준 1–2일 안에 ${d.contact === "전화" ? "전화로" : "이메일로"} 답변드리겠습니다.</p>
    <table style="width:100%;border-collapse:collapse;border-top:1px solid #e2e5ec">
      ${row("접수번호", `<b>${esc(id)}</b>`)}
      ${row("접수일시", esc(at))}
      ${row("문의 유형", esc(d.type))}
      ${row("제목", esc(d.subject))}
    </table>
    <div style="margin-top:16px;padding:16px;background:#f6f7fa;border-radius:8px;font-size:14px;line-height:1.7;color:#39404d"><b>문의 내용</b><br>${nl2br(d.message)}</div>
    <p style="font-size:13px;color:#5f6878;margin-top:16px">본인이 문의하지 않았다면 이 메일은 무시하셔도 됩니다.</p>`
  );
  const text = `${d.name}님, ${ORG_NAME}에 문의해 주셔서 감사합니다.
담당자가 확인 후 영업일 기준 1–2일 안에 답변드리겠습니다.

접수번호: ${id}
접수일시: ${at}
문의 유형: ${d.type}
제목: ${d.subject}

문의 내용:
${d.message}`;
  return { subject: `[${ORG_NAME}] 문의가 접수되었습니다 (${id})`, html, text };
}

async function resendSend(payload, idempotencyKey) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(payload),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error(data.message || `Resend error ${r.status}`);
    err.status = r.status;
    throw err;
  }
  return data; // { id }
}

async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, message: "허용되지 않은 요청입니다." });
  }

  const RESEND_API_KEY = process.env.RESEND_API_KEY;
  const INQUIRY_TO = process.env.COMPLIAINT_TO || process.env.COMPLAINT_TO;
  const INQUIRY_FROM = process.env.COMPLAINT_FROM;
  if (!RESEND_API_KEY || !INQUIRY_TO || !INQUIRY_FROM) {
    console.error("[inquiry] 환경변수(RESEND_API_KEY, COMPLIAINT_TO, COMPLAINT_FROM)가 설정되지 않았습니다.");
    return res.status(503).json({ ok: false, message: "문의 접수 기능을 준비 중입니다. 잠시 후 다시 시도해 주세요." });
  }

  let body;
  try {
    body = await readBody(req);
  } catch {
    return res.status(400).json({ ok: false, message: "요청 형식이 올바르지 않습니다." });
  }

  // 스팸 방지용 숨김 칸: 사람은 비워 두고, 자동 프로그램은 채움
  if (body.website) return res.status(200).json({ ok: true, id: makeId(), confirmSent: true });

  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
  if (rateLimited(ip)) {
    return res.status(429).json({ ok: false, message: "잠시 후 다시 시도해 주세요. (짧은 시간에 너무 많은 문의가 접수되었습니다)" });
  }

  const { d, errors } = validate(body);
  if (errors.length) {
    return res.status(400).json({ ok: false, message: "입력 내용을 다시 확인해 주세요.", fields: errors });
  }

  const id = makeId();
  const at = kstString();
  const to = INQUIRY_TO.split(",").map((s) => s.trim()).filter(Boolean);

  // 1) 담당자에게 문의 내용 전달 — 이게 실패하면 접수 실패로 처리
  try {
    const m = staffEmail(d, id, at);
    await resendSend(
      { from: INQUIRY_FROM, to, reply_to: d.email, subject: m.subject, html: m.html, text: m.text, tags: [{ name: "category", value: "inquiry_staff" }] },
      `inquiry-staff/${id}`
    );
  } catch (e) {
    console.error("[inquiry] 담당자 메일 발송 실패:", e.status, e.message);
    return res.status(502).json({ ok: false, message: "문의 접수 중 문제가 발생했습니다. 잠시 후 다시 시도하시거나 고객센터로 연락해 주세요." });
  }

  // 2) 고객에게 접수 안내메일 — 실패해도 접수 자체는 성공
  let confirmSent = true;
  try {
    const m = confirmEmail(d, id, at);
    await resendSend(
      { from: INQUIRY_FROM, to: [d.email], subject: m.subject, html: m.html, text: m.text, tags: [{ name: "category", value: "inquiry_confirm" }] },
      `inquiry-confirm/${id}`
    );
  } catch (e) {
    confirmSent = false;
    console.error("[inquiry] 안내메일 발송 실패:", e.status, e.message);
  }

  return res.status(200).json({ ok: true, id, confirmSent });
};
