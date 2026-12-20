/* AdCheck Pro — 사이트 공통 스크립트 (정적, 외부 요청 없음)
   담당: AdSense 슬롯 로더, 도입 문의 모달(메일 초안/복사), 후원 패널, 요금·견적 계산기, 랜딩 페이지 빠른 검사.
   실제 결제·서버 전송은 하지 않는다. 설정은 assets/site-config.js, assets/ads-config.js 에서 읽는다. */
(function () {
  'use strict';

  /* 클릭재킹 보완: GitHub Pages 정적 호스팅은 응답 헤더(X-Frame-Options/CSP frame-ancestors)를 못 넣고
     meta CSP 의 frame-ancestors 는 무시되므로, 프레임 안에서 렌더된 경우 화면을 숨기고 최상위로 이동을 시도한다. */
  try {
    if (window.top !== window.self) {
      document.documentElement.style.visibility = 'hidden';
      try { window.top.location = window.self.location.href; } catch (e) {}
    }
  } catch (e2) { try { document.documentElement.style.visibility = 'hidden'; } catch (e3) {} }

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function isHttps(u) { return typeof u === 'string' && /^https:\/\/[^\s<>"]+$/i.test(u.trim()); }
  function isEmail(e) { return typeof e === 'string' && /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/.test(e.trim()); }
  function cfg() {
    var c = window.ADCHECK_SITE;
    return (c && typeof c === 'object' && !c.nodeType) ? c : {};   /* DOM 클로버링 요소 방어 */
  }
  function copyText(text, msg) {
    text = String(text || '');
    if (!text) return;
    function ok() { toast(msg || '복사했습니다.'); }
    function fallback() {
      try {
        var ta = document.createElement('textarea');
        ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.left = '-9999px';
        document.body.appendChild(ta); ta.select();
        var done = document.execCommand && document.execCommand('copy');
        ta.remove();
        if (done) ok(); else toast('복사에 실패했습니다. 직접 선택해 복사해 주세요.');
      } catch (e) { toast('복사에 실패했습니다. 직접 선택해 복사해 주세요.'); }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok).catch(fallback);
    else fallback();
  }
  function toast(msg) {
    var t = document.getElementById('siteToast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'siteToast'; t.setAttribute('role', 'status'); t.setAttribute('aria-live', 'polite');
      t.className = 'site-toast'; document.body.appendChild(t);
    }
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('show'); }, 2400);
  }
  window.ADCHECK_TOAST = toast;

  /* ── 1. AdSense / 스폰서 슬롯 ─────────────────────────── */
  function initAds() {
    var conf = window.ADCHECK_ADS || {};
    var pub = String(conf.publisherId || '').trim();
    var valid = !!conf.enabled && /^ca-pub-\d{10,20}$/.test(pub);
    /* API 키 입력칸이 있는 검수기 화면(index.html)에는 제3자 광고 스크립트를 넣지 않는다.
       같은 문서에서 도는 광고 스크립트는 키 입력칸·sessionStorage를 읽을 수 있다. 광고는 랜딩·가이드 페이지에만. */
    if (document.getElementById('aiKey')) valid = false;
    var slots = document.querySelectorAll('.ad-slot[data-ad-slot]');
    /* 광고 슬롯이 없는 페이지(이용약관·개인정보처리방침 등)와 검수기에서는 스크립트를 넣지 않는다 */
    if (!valid || !slots.length) {
      for (var i = 0; i < slots.length; i++) { slots[i].hidden = true; slots[i].innerHTML = ''; }
      return false;
    }
    if (!document.querySelector('script[data-adcheck-adsense]')) {
      var s = document.createElement('script');
      s.async = true; s.setAttribute('data-adcheck-adsense', '1'); s.crossOrigin = 'anonymous';
      s.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(pub);
      document.head.appendChild(s);
    }
    var map = conf.slots || {};
    for (var k = 0; k < slots.length; k++) {
      var el = slots[k], name = el.getAttribute('data-ad-slot'), slotId = String(map[name] || '').trim();
      if (!/^\d{6,}$/.test(slotId)) { el.hidden = true; continue; }
      el.hidden = false; el.removeAttribute('aria-hidden');
      el.innerHTML = '<ins class="adsbygoogle" style="display:block" data-ad-client="' + esc(pub) + '" data-ad-slot="' + esc(slotId) + '" data-ad-format="auto" data-full-width-responsive="true"></ins>';
      try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch (e) {}
    }
    return true;
  }

  /* ── 2. 요금·견적 계산기 ─────────────────────────────── */
  var PLAN_PRICE = { free: 0, pro: 49000, agency: 199000 };
  var AGENCY_INCLUDED = 5000, AGENCY_OVER = 20;
  function computeQuote() {
    var itemsEl = $('calcItems'), packsEl = $('calcPacks'), clientsEl = $('calcClients');
    var items = itemsEl ? Math.max(1, Math.min(1000000, parseInt(itemsEl.value, 10) || 0)) : 100;
    var packs = packsEl ? Math.max(1, parseInt(packsEl.value, 10) || 1) : 1;
    var clients = clientsEl ? Math.max(1, Math.min(500, parseInt(clientsEl.value, 10) || 1)) : 1;
    var plan, cost;
    if (clients >= 4 || items > AGENCY_INCLUDED || (packs >= 3 && items > 1000 && clients >= 2)) {
      plan = 'agency'; cost = PLAN_PRICE.agency + Math.max(0, items - AGENCY_INCLUDED) * AGENCY_OVER;
    } else if (items > 200 || clients >= 2) {
      plan = 'pro'; cost = PLAN_PRICE.pro;
    } else { plan = 'free'; cost = 0; }
    var perItem = items ? cost / items : 0;
    var q = {
      items: items, packs: packs, clients: clients, plan: plan, cost: cost,
      perItem: Math.round(perItem * 10) / 10,
      annualHint: plan === 'pro' ? Math.round(cost * 12 * 0.8) : null,
      at: new Date().toISOString().slice(0, 16).replace('T', ' ')
    };
    q.planLabel = { free: 'Free', pro: 'Pro (월 정액)', agency: 'Agency / API (대량·맞춤 견적)' }[plan];
    q.text = [
      '[AdCheck Pro 도입 문의 초안]',
      '- 희망 플랜: ' + q.planLabel + ' (월 예상 ' + q.cost.toLocaleString('ko-KR') + '원)',
      '- 월 검수 문구 수: ' + q.items.toLocaleString('ko-KR') + '건',
      '- 사용 업종 수: ' + q.packs + '개 (병·의원 / 화장품 / 건강기능식품)',
      '- 관리 고객사(브랜드) 수: ' + q.clients + '곳',
      '- 필요 기능: 일괄 검수(CSV) · 화이트라벨 리포트 · 커스텀 금칙어 · 규칙 API(해당 시)',
      '- 소속/병원·브랜드명: ',
      '- 담당자 성함: ',
      '- 연락처(이메일/전화): ',
      '- 희망 도입 일정: '
    ].join('\n');
    return q;
  }
  function updateCalculator() {
    var box = $('calcResult');
    if (!box) return null;
    var q = computeQuote();
    window.ADCHECK_QUOTE = q;
    var annual = q.annualHint ? (' · 연 결제 시 월 ' + Math.round(PLAN_PRICE.pro * 0.8).toLocaleString('ko-KR') + '원(연 ' + q.annualHint.toLocaleString('ko-KR') + '원)') : '';
    var note = q.plan === 'free'
      ? '현재 사용량은 무료(Free) 범위(월 200건 이하)입니다. 로컬 엔진은 무제한 무료이며, 일괄 검수는 20건까지 지원합니다.'
      : (q.plan === 'pro'
        ? '월 200건 초과 또는 여러 브랜드를 관리하는 사용량입니다. Pro는 일괄 500건·CSV·브랜드 리포트를 제공합니다.'
        : '월 ' + AGENCY_INCLUDED.toLocaleString('ko-KR') + '건 초과 또는 다수 고객사 관리 사용량입니다. 초과분은 1건당 ' + AGENCY_OVER + '원으로 계산했습니다.');
    box.innerHTML = '<div class="calc-plan">추천 플랜 <b>' + esc(q.planLabel) + '</b></div>' +
      '<div class="calc-cost">월 예상 비용 <b>' + q.cost.toLocaleString('ko-KR') + '원</b>' + (q.cost ? '<span>건당 약 ' + q.perItem.toLocaleString('ko-KR') + '원' + annual + '</span>' : '<span>무제한 무료</span>') + '</div>' +
      '<p class="calc-note">' + esc(note) + ' 실제 결제는 문의 후 진행되며, 이 계산기는 브라우저에서만 계산됩니다.</p>';
    return q;
  }
  function initCalculator() {
    if (!$('calcResult')) return;
    ['calcItems', 'calcPacks', 'calcClients'].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener('input', updateCalculator);
      if (el) el.addEventListener('change', updateCalculator);
    });
    updateCalculator();
  }

  /* ── 3. 도입 문의 모달 ─────────────────────────────── */
  function buildInquiryText() {
    if (window.ADCHECK_QUOTE && window.ADCHECK_QUOTE.text) return window.ADCHECK_QUOTE.text;
    return ['[AdCheck Pro 도입 문의]', '- 희망 플랜: ', '- 월 검수 문구 수: ', '- 사용 업종: ', '- 소속/병원·브랜드명: ', '- 담당자 성함: ', '- 연락처: ', '- 문의 내용: '].join('\n');
  }
  function ensureInquiryModal() {
    if ($('inquiryOverlay')) return $('inquiryOverlay');
    var div = document.createElement('div');
    div.className = 'modal-overlay site-modal';
    div.id = 'inquiryOverlay'; div.setAttribute('role', 'dialog'); div.setAttribute('aria-modal', 'true'); div.setAttribute('aria-labelledby', 'inquiryTitle');
    div.innerHTML = '<div class="modal"><div class="modal-bar"><strong id="inquiryTitle">프로·대행사 도입 문의</strong><div class="modal-actions"><button type="button" class="btn btn-sm" id="inquiryClose">닫기</button></div></div>' +
      '<div class="modal-body" id="inquiryBody"></div></div>';
    document.body.appendChild(div);
    div.addEventListener('click', function (e) { if (e.target === div) closeInquiry(); });
    return div;
  }
  function openInquiry() {
    var overlay = ensureInquiryModal(), body = $('inquiryBody'), c = cfg();
    var text = buildInquiryText();
    window.ADCHECK_QUOTE && (window.ADCHECK_QUOTE.text = text);
    var email = isEmail(c.contactEmail) ? c.contactEmail.trim() : '';
    var form = isHttps(c.formUrl) ? c.formUrl.trim() : '';
    var subject = encodeURIComponent('[AdCheck Pro 도입 문의] ' + (window.ADCHECK_QUOTE ? window.ADCHECK_QUOTE.planLabel : ''));
    var mailto = email ? ('mailto:' + email + '?subject=' + subject + '&body=' + encodeURIComponent(text)) : '';
    var h = '';
    if (email || form) {
      h += '<div class="inquiry-actions">';
      if (email) h += '<a class="btn btn-primary" id="inquiryMailto" href="' + esc(mailto) + '">메일로 문의 보내기</a>';
      if (form) h += '<a class="btn" id="inquiryFormLink" href="' + esc(form) + '" target="_blank" rel="noopener noreferrer">문의 폼 열기</a>';
      h += '</div>';
    } else {
      h += '<div class="inquiry-note"><b>정적 사이트 안내</b> 이 사이트는 서버를 두지 않아 자동 접수가 되지 않습니다. 아래 문의 내용을 복사해 운영자에게 보내 주세요. 운영자 이메일·폼이 설정되면 이 창에 ‘메일로 문의 보내기’ 버튼이 자동으로 나타납니다.</div>';
    }
    h += '<label class="inquiry-label" for="inquiryDraft">문의 초안 (견적 내역이 자동으로 담겼습니다 · 자유롭게 수정하세요)</label>';
    h += '<textarea id="inquiryDraft" class="inquiry-draft" rows="11" spellcheck="false">' + esc(text) + '</textarea>';
    h += '<div class="toolbar"><button type="button" class="btn btn-accent" id="inquiryCopy">문의 내용 복사</button>' +
      (email ? '<span class="hint">메일 주소: ' + esc(email) + '</span>' : '') + '</div>';
    body.innerHTML = h;
    $('inquiryCopy').addEventListener('click', function () { copyText($('inquiryDraft').value, '문의 내용을 클립보드에 복사했습니다.'); });
    $('inquiryOverlay').classList.add('open');
    document.body.classList.add('modal-open');
  }
  function closeInquiry() {
    var o = $('inquiryOverlay');
    if (o) o.classList.remove('open');
    document.body.classList.remove('modal-open');
    document.removeEventListener('keydown', onInquiryKey);
  }
  function onInquiryKey(e) { if (e.key === 'Escape') closeInquiry(); }
  function initInquiry() {
    document.addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('[data-open-inquiry]') : null;
      if (!t) return;
      e.preventDefault();
      openInquiry();
      document.addEventListener('keydown', onInquiryKey);
    });
    document.addEventListener('click', function (e) {
      if (e.target && e.target.id === 'inquiryClose') closeInquiry();
    });
  }

  /* ── 4. 후원 패널 ───────────────────────────────────── */
  function initSponsor() {
    var box = $('sponsorBody');
    if (!box) return;
    var c = cfg(), sp = c.sponsor || {};
    var url = isHttps(sp.url) ? sp.url.trim() : '';
    var acct = sp.showAccount ? String(sp.accountNumber || '').trim() : '';
    var acctLabel = String(sp.accountLabel || '').trim();
    var label = String(sp.label || '').trim();
    var h = '';
    if (url) {
      h += '<div class="sponsor-row"><a class="btn btn-primary" id="sponsorLink" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(label ? ('후원하기 · ' + label) : '후원하기') + '</a>' +
        '<span class="hint">새 창에서 후원 페이지가 열립니다. 외부 추적 없이 링크만 연결됩니다.</span></div>';
    }
    if (acct) {
      h += '<div class="sponsor-row sponsor-acct"><span class="sponsor-acct-label">' + esc(acctLabel || '입금 계좌') + '</span><code id="sponsorAccount">' + esc(acct) + '</code>' +
        '<button type="button" class="btn" id="sponsorCopy">계좌번호 복사</button>' +
        '<button type="button" class="btn" id="sponsorAmountBtn">1,000원·3,000원·5,000원 문구 복사</button></div>' +
        '<p class="fine-print">후원은 선택이며 금액이 정해져 있지 않습니다. 계좌번호 복사 후 은행 앱에서 직접 송금해 주세요.</p>';
    }
    if (!url && !acct) {
      var card = box.closest ? box.closest('section') : null;
      if (card) card.hidden = true;   /* 빈 후원 상자는 보여 주지 않는다 */
      return;
    }
    box.innerHTML = h;
    if ($('sponsorCopy')) $('sponsorCopy').addEventListener('click', function () { copyText(acct, '계좌번호를 클립보드에 복사했습니다.'); });
    if ($('sponsorAmountBtn')) $('sponsorAmountBtn').addEventListener('click', function () { copyText('AdCheck Pro 후원 ' + (label ? ('(' + label + ') ') : '') + '— 입금 계좌: ' + (acctLabel ? acctLabel + ' ' : '') + acct + ' — 금액: 1,000원 / 3,000원 / 5,000원 중 선택, 입금자명에 "후원" 기재', '후원 문구를 복사했습니다.'); });
  }

  /* ── 4-2. 의뢰 창구 (v3x) ───────────────────────────────
     막다른 버튼을 만들지 않는다: 설정된 창구(orderUrl·chatUrl·contactEmail·formUrl)만 버튼으로 보이고,
     하나도 없으면 문의 버튼을 숨긴다. 리포트 창(가장 의도가 높은 순간)에도 의뢰 진입점을 둔다. */
  function initOffer() {
    var c = cfg();
    var order = isHttps(c.orderUrl) ? c.orderUrl.trim() : '';
    var chat = isHttps(c.chatUrl) ? c.chatUrl.trim() : '';
    var mailOrForm = isEmail(c.contactEmail) || isHttps(c.formUrl);
    function show(id, href) { var el = $(id); if (!el) return; if (href) el.setAttribute('href', href); el.hidden = false; }
    if (order) { show('ctaOrder', order); show('ctaReportOrder', order); }
    else if (chat) { show('ctaReportOrder', chat); }
    if (chat) show('ctaChat', chat);
    var inq = document.querySelectorAll('[data-open-inquiry]');
    for (var i = 0; i < inq.length; i++) inq[i].hidden = !mailOrForm;
    if ($('ctaNone')) $('ctaNone').hidden = !!(order || chat || mailOrForm);
  }

  /* ── 5. 랜딩 페이지 빠른 검사 → 메인 검수기로 이동 ─── */
  function initQuickCheck() {
    var btn = $('btnQuickCheck');
    if (!btn) return;
    var ta = $('quickText');
    btn.addEventListener('click', function () {
      var text = ta ? ta.value : '';
      if (!text.trim()) { toast('검수할 문구를 입력하세요.'); if (ta) ta.focus(); return; }
      var pack = btn.getAttribute('data-pack') || 'hospital';
      try { sessionStorage.setItem('adcheck_prefill', text.slice(0, 20000)); } catch (e) {}
      window.location.href = 'index.html?pack=' + encodeURIComponent(pack) + '#editor';
    });
  }

  function init() {
    initAds();
    initCalculator();
    initInquiry();
    initSponsor();
    initOffer();
    initQuickCheck();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.ADCHECK_SITE_API = { initAds: initAds, initCalculator: initCalculator, initInquiry: initInquiry, initSponsor: initSponsor, initQuickCheck: initQuickCheck, initOffer: initOffer, openInquiry: openInquiry, closeInquiry: closeInquiry, updateCalculator: updateCalculator, computeQuote: computeQuote, buildInquiryText: buildInquiryText };
})();
