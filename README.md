# 서울현대교육재단 온라인 스토어 (시안)

(재)서울현대교육재단의 교육상품을 온라인으로 판매·신청받기 위한 홈페이지 시안입니다.
HTML 파일 하나(`index.html`)로 이루어져 있으며 별도 설치 없이 브라우저에서 바로 열 수 있습니다.

## 기능
- 분야별 교육상품 목록 (국비지원 / 해외취업연수 / 창업 / 학위과정)
- 장바구니 (수량 변경·삭제·합계)
- 수강 신청서 (상담형, 결제 정보 미수집, 개인정보 수집 동의)
- 재단 소개, 자주 묻는 질문, 하단 사업자 정보 영역

## 실제 운영 전 할 일
- [ ] 노란색 자리표시 항목(수강료, 주소, 대표자, 사업자·통신판매업 번호, 연락처, 환불 규정)을 실제 정보로 교체
- [ ] 수강 신청서 접수처 연결 (`submitOrder` 함수의 TODO 참고)
- [ ] 온라인 결제가 필요하면 PG사 연동
- [ ] 통신판매업 신고 정보 게시

## GitHub Pages로 공개하기
저장소 Settings → Pages → Branch를 `main` / `root`로 지정하면 `index.html`이 웹사이트로 공개됩니다.

## 문의 메일 (Resend)
`api/inquiry.js`(Vercel 서버리스 함수)가 문의를 받아 Resend로 두 통의 메일을 보냅니다.
1. 담당자에게 문의 내용 (답장하면 고객에게 바로 회신)
2. 고객에게 접수 안내메일 (접수번호 포함)

Vercel → Settings → Environment Variables에 아래 3개를 등록해야 동작합니다.

| 이름 | 예시 | 설명 |
|---|---|---|
| `RESEND_API_KEY` | `re_...` | Resend API 키 (Sending access) |
| `COMPLIAINT_TO` | `owner@khrd.ai.kr` | 문의를 받을 주소 (여러 개면 쉼표, `COMPLAINT_TO`도 인식) |
| `COMPLAINT_FROM` | `서울현대교육재단 <noreply@khrd.ai.kr>` | 응답 메일 발신 주소 (Resend에서 인증된 도메인) |

환경변수가 없으면 폼은 "준비 중" 안내를 보여 주고 메일은 보내지 않습니다.

## 카드 결제 (Stripe 테스트 모드)
장바구니의 **카드로 결제하기** → `api/checkout.js`가 Stripe 결제 페이지(Checkout)를 만들고 이동 → 결제 후 `success.html`에서 결과 표시.

- 가격은 `api/_catalog.js`가 기준입니다. 화면 가격을 바꾸면 이 파일도 같이 바꿔 주세요. (가격 0원 = 상담 상품, 결제 제외)
- 안전장치: `STRIPE_SECRET_KEY`가 테스트 키(`sk_test_`)일 때만 동작합니다. 실결제 키를 넣으면 결제가 열리지 않습니다.
- `api/stripe-webhook.js`(선택): 결제 완료 시 담당자(`COMPLIAINT_TO`)에게 Resend로 알림 메일을 보냅니다.

| 환경변수 | 예시 | 필수 |
|---|---|---|
| `STRIPE_SECRET_KEY` | `sk_test_...` | 필수 |
| `STRIPE_WEBHOOK_SECRET` | `whsec_...` | 결제 완료 알림 메일을 받을 때만 |

테스트 카드: `4242 4242 4242 4242`, 만료일은 미래 날짜, CVC는 아무 3자리.
