/* AdCheck Pro — AdSense / 스폰서 슬롯 설정 파일
   enabled:true 와 publisherId만 넣으면 위/중간/하단 슬롯에 AdSense가 자동으로 켜집니다.
   기본값은 꺼짐(비활성)이라 로드 시 외부 요청이 0건입니다.
   - publisherId 예: "ca-pub-1234567890123456"
   - slots.top / slots.mid / slots.bottom : AdSense 광고 단위 ID(숫자). 비어 있는 슬롯은 숨김 유지. */
window.ADCHECK_ADS = {
  enabled: false,
  publisherId: '',
  slots: {
    top: '',
    mid: '',
    bottom: ''
  }
};
