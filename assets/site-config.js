/* AdCheck Pro — 사이트·수익화·클라우드 설정 파일 (100% 셀프서브 · 상담 창구 없음)
   배포 후 아래 값만 채우면 사이트 전체(결제 모달·입금 안내·광고 슬롯·클라우드 로그인)에 즉시 반영됩니다.
   값이 비어 있어도 사이트는 깨지지 않고 게스트 모드로 깔끔하게 동작합니다.

   ── 셀프서브 결제 · 후원 ────────────────────────────────────────────────
   - paymentUrl : 자동 결제(카드·간편결제) 링크 (https만 허용). 값이 있으면 Pro·대행사 버튼이 이 주소로 바로 연결됩니다.
                  예: "https://..." (스마트스토어·결제 페이지 등). 비어 있으면 계좌 이체 안내 창이 열립니다.
   - proPrice / agencyPrice : 결제 모달에 표시할 월 이용료(원). 카드 문구와 함께 쓰입니다.
   - sponsor.url : 후원 링크 (https만 허용).
   - sponsor.accountLabel / sponsor.accountNumber : 계좌 이체를 받을 경우 표시할 은행명·계좌번호(예금주 실명은 넣지 않습니다).
   - sponsor.showAccount : true일 때만 계좌번호를 화면에 표시(현재 true — 사용자가 직접 제공한 계좌만 표시, 예금주명 없음).
   - contactEmail / formUrl / orderUrl / chatUrl : 구 외부 창구 호환용(비어 있으면 화면에 나타나지 않음 · 상담 퍼널 아님).
   ⚠ 제휴 추천 링크·외부 추적 스크립트는 넣지 않습니다.

   ── 광고 슬롯 (AdSense) ──────────────────────────────────────────────────
   - adsenseId : AdSense 게시자 ID (예: "ca-pub-1234567890123456"). 이 한 줄만 넣으면 랜딩·가이드 페이지에서
                 AdSense 자동 광고 스크립트가 즉시 로드됩니다. 비어 있으면 외부 요청 0건.
                 (검수기 index.html 은 API 키 입력칸이 있어 같은 문서에 제3자 광고 스크립트를 넣지 않습니다 — 보안 경계)
   - adsenseSlots : 수동 광고 단위 ID(숫자). 비어 있는 슬롯은 숨김 유지. { top:'', mid:'', bottom:'' }
   - assets/ads-config.js 의 ADCHECK_ADS(enabled·publisherId·slots)와 함께 동작하며, adsenseId 가 더 우선합니다.

   ── 클라우드 로그인 (선택 · Supabase 무료 플랜) ─────────────────────────────
   - supabaseUrl  : Supabase 프로젝트 주소 (https://<ref>.supabase.co)
   - supabaseKey  : 공개 클라이언트용 Publishable(anon) 키.  ⚠ Secret(service_role) 키는 절대 넣지 마세요.
   - enableGoogleOAuth : Supabase > Authentication > Providers 에서 Google 을 켠 뒤에만 true.
                         false 이면 로그인 모달에서 Google 버튼을 숨긴다(Unsupported provider 오류 방지).
   - 값이 비어 있으면 로그인 스크립트조차 불러오지 않으며 외부 요청 0건으로 게스트 모드만 동작합니다.
   - SDK 는 assets/vendor/supabase.min.js 로컬 번들만 사용합니다(외부 CDN 폴백 없음).
   - Supabase SQL Editor 에서 supabase/schema.sql 을 한 번 실행하면 테이블·RLS·Realtime 이 준비됩니다.
   - Auth > URL Configuration: Site URL / Redirect URLs 에 배포 주소(예: https://<계정>.github.io/<저장소>/**)를 등록. */
window.ADCHECK_SITE = {
  contactEmail: '',
  formUrl: '',
  orderUrl: '',
  chatUrl: '',
  paymentUrl: '',            /* 자동 결제 링크(https) — 비우면 계좌 이체 안내 모달이 열림 */
  proPrice: 9900,
  agencyPrice: 49000,
  adsenseId: '',             /* 예: "ca-pub-1234567890123456" — 이 한 줄이면 랜딩·가이드에 AdSense 자동 송출 */
  adsenseSlots: { top: '', mid: '', bottom: '' },
  sponsor: {
    label: 'AdCheck Pro 후원 · 이용료',
    url: '',
    accountLabel: '메리츠증권',
    accountNumber: '3038-1647-01',
    showAccount: true
  }
};
window.ADCHECK_CLOUD = {
  supabaseUrl: 'https://ahckcjgkvkzvlukjkmxf.supabase.co',
  supabaseKey: 'sb_publishable_Vpe4QqROx941Zqg_7kBnrg_wzVtKcjp',   /* Publishable(anon) 공개 키 — RLS 와 함께 사용 */
  enableGoogleOAuth: false,   /* Google Provider 활성화 후 true 로 변경 */
  realtime: true,             /* 다기기 실시간 동기화(Realtime websocket). 끄면 포커스·30초 폴링만 사용 */
  redirectPath: '',           /* 비우면 현재 페이지. 배포 주소 예: https://<계정>.github.io/<저장소>/index.html */
  sdkLocal: 'assets/vendor/supabase.min.js'   /* 동일 출처 로컬 번들만 사용(CDN 폴백 없음 · CSP script-src 'self') */
};
