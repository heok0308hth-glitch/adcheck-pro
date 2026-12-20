/* AdCheck Pro — 사이트·수익화·클라우드 설정 파일
   배포 후 아래 값만 채우면 사이트 전체(문의 모달·후원 패널·견적 문의 초안·클라우드 로그인)에 즉시 반영됩니다.
   값이 비어 있어도 사이트는 깨지지 않고 게스트 모드로 깔끔하게 동작합니다.
   - contactEmail : 도입 문의 받을 이메일 (예: "help@your-domain.com"). mailto 초안이 자동 생성됩니다.
   - formUrl      : 문의 폼 주소 (https만 허용). 예: "https://forms.gle/..."
   - sponsor.url  : 후원/커피 링크 (https만 허용). 예: "https://buymeacoffee.com/..."
   - sponsor.accountNumber : 계좌 송금을 받을 경우 계좌번호. accountLabel과 함께 넣으면 복사 버튼이 생깁니다.
   ⚠ 제휴 추천 링크·외부 추적 스크립트는 넣지 않습니다.
   - orderUrl     : 유료 의뢰 페이지 (https만). 결제를 대신 받아 주는 곳(크몽·숨고 등 판매 페이지)을 권장.
   - chatUrl      : 카카오톡 오픈채팅 등 즉시 상담 링크 (https만). 예: "https://open.kakao.com/o/..."
   - sponsor.showAccount : true일 때만 계좌번호를 화면에 표시(기본 false). 예금주 없는 계좌 노출은 신뢰를 깎는다.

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
  sponsor: {
    label: '',
    url: '',
    accountLabel: '메리츠증권',
    accountNumber: '3038-1647-01',
    showAccount: false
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
