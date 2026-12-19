/* AdCheck Pro — 사이트·수익화 설정 파일
   배포 후 아래 값만 채우면 사이트 전체(문의 모달·후원 패널·견적 문의 초안)에 즉시 반영됩니다.
   값이 비어 있어도 사이트는 깨지지 않고 "문의 내용 복사 / 안내" 모드로 깔끔하게 동작합니다.
   - contactEmail : 도입 문의 받을 이메일 (예: "help@your-domain.com"). mailto 초안이 자동 생성됩니다.
   - formUrl      : 문의 폼 주소 (https만 허용). 예: "https://forms.gle/..."
   - sponsor.url  : 후원/커피 링크 (https만 허용). 예: "https://buymeacoffee.com/..."
   - sponsor.accountNumber : 계좌 송금을 받을 경우 계좌번호. accountLabel과 함께 넣으면 복사 버튼이 생깁니다.
   ⚠ 제휴 추천 링크·외부 추적 스크립트는 넣지 않습니다.
   - orderUrl     : 유료 의뢰 페이지 (https만). 결제를 대신 받아 주는 곳(크몽·숨고 등 판매 페이지)을 권장.
   - chatUrl      : 카카오톡 오픈채팅 등 즉시 상담 링크 (https만). 예: "https://open.kakao.com/o/..."
   - sponsor.showAccount : true일 때만 계좌번호를 화면에 표시(기본 false). 예금주 없는 계좌 노출은 신뢰를 깎는다.
   값이 하나도 없으면 문의 버튼은 숨겨지고 '준비 중' 한 줄만 보인다(막다른 버튼 금지). */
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
