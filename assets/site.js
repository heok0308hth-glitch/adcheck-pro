/* AdCheck Pro — 사이트 공통 스크립트 (정적, 외부 요청 없음)
   담당: AdSense 슬롯 로더(adsenseId 한 줄로 자동 송출), 셀프서브 결제 모달(계좌 이체·결제 링크),
        입금·후원 안내 패널, 랜딩 페이지 빠른 검사, 구 외부 창구 호환(설정 시에만 노출).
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

  /* ── 1. AdSense / 스폰서 슬롯 ───────────────────────────
     site-config.js 의 adsenseId 한 줄(예: "ca-pub-1234567890123456")만 넣으면 랜딩·가이드 페이지에서
     자동 광고 스크립트가 즉시 로드됩니다. ads-config.js(ADCHECK_ADS) 설정도 함께 지원합니다.
     ※ 검수기 화면(index.html)에는 API 키 입력칸(#aiKey)이 있어 같은 문서에서 도는 제3자 광고 스크립트가
       키 입력칸·sessionStorage를 읽을 수 있으므로 광고를 넣지 않는다(보안 경계). */
  function initAds() {
    var conf = window.ADCHECK_ADS || {};
    var site = cfg();
    var siteId = (typeof site.adsenseId === 'string') ? site.adsenseId.trim() : '';
    var pub = siteId || String(conf.publisherId || '').trim();
    var valid = /^ca-pub-\d{10,20}$/.test(pub) && (!!siteId || !!conf.enabled);
    if (document.getElementById('aiKey')) valid = false;
    /* 페이지 CSP 가 AdSense 도메인을 허용하지 않으면(가이드·법적 페이지) 스크립트를 넣지 않는다(콘솔 CSP 오류 0) */
    var cspMeta = document.querySelector('meta[http-equiv="Content-Security-Policy"]');
    if (!cspMeta || String(cspMeta.getAttribute('content') || '').indexOf('pagead2.googlesyndication.com') < 0) valid = false;
    var slots = document.querySelectorAll('.ad-slot[data-ad-slot]');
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
    var map = {};
    var cs = conf.slots || {};
    for (var k0 in cs) { if (Object.prototype.hasOwnProperty.call(cs, k0)) map[k0] = cs[k0]; }
    var ss = (site.adsenseSlots && typeof site.adsenseSlots === 'object') ? site.adsenseSlots : {};
    for (var k1 in ss) { if (Object.prototype.hasOwnProperty.call(ss, k1) && String(ss[k1] || '').trim()) map[k1] = ss[k1]; }
    var filled = 0;
    for (var k = 0; k < slots.length; k++) {
      var el = slots[k], name = el.getAttribute('data-ad-slot'), slotId = String(map[name] || '').trim();
      if (!/^\d{6,}$/.test(slotId)) { el.hidden = true; continue; }
      el.hidden = false; el.removeAttribute('aria-hidden');
      el.innerHTML = '<ins class="adsbygoogle" style="display:block" data-ad-client="' + esc(pub) + '" data-ad-slot="' + esc(slotId) + '" data-ad-format="auto" data-full-width-responsive="true"></ins>';
      filled++;
      try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch (e) {}
    }
    return true;
  }

  /* ── 2. 셀프서브 결제 모달 (계좌 이체 · 자동 결제 링크) ─────────── */
  var PAY_PLANS = {
    pro: {
      name: 'Pro 플랜', priceKey: 'proPrice', price: 9900, memo: 'ADCHECK PRO',
      desc: '대행사·홍보팀·셀러를 위한 실무 플랜 — 상담 없이 바로 이용합니다.',
      benefits: [
        '① 대량 원고 일괄 검수 — 멀티라인·CSV 파일 업로드, 위험도 순 정렬, 결과 CSV',
        '② 결재·제출용 PDF 검수 리포트 — 발급번호·브랜드 헤더·기관/심의필 기재',
        '③ 브랜드 맞춤 금칙어·허용어 + 클라우드 이력 저장·동기화(여러 기기)',
        '규칙 개정 시 우선 반영'
      ]
    },
    agency: {
      name: '대행사 · API 플랜', priceKey: 'agencyPrice', price: 49000, memo: 'ADCHECK AGENCY',
      desc: '여러 병원·브랜드를 맡은 대행사·컨설팅 팀을 위한 플랜입니다.',
      benefits: [
        '고객사(브랜드)별 프리셋·맞춤 금칙어·허용어 관리',
        '화이트라벨 PDF 리포트 (고객사명·심의필 우선 표기)',
        '월 5,000건 일괄 검수 · 결과 CSV (초과분 1건당 20원)',
        '규칙 API 연동 (준비 중 · 도입 팀 우선 제공)'
      ]
    }
  };
  function planPrice(p) {
    var c = cfg();
    var n = Number(c[p.priceKey]);
    return (isFinite(n) && n > 0) ? Math.round(n) : p.price;
  }
  function ensurePayModal() {
    if ($('payOverlay')) return $('payOverlay');
    var div = document.createElement('div');
    div.className = 'modal-overlay site-modal';
    div.id = 'payOverlay'; div.setAttribute('role', 'dialog'); div.setAttribute('aria-modal', 'true'); div.setAttribute('aria-labelledby', 'payTitle');
    div.innerHTML = '<div class="modal pay-modal"><div class="modal-bar"><strong id="payTitle">이용권 결제</strong><div class="modal-actions"><button type="button" class="btn btn-sm" id="payClose">닫기</button></div></div>' +
      '<div class="modal-body" id="payBody"></div></div>';
    document.body.appendChild(div);
    div.addEventListener('click', function (e) { if (e.target === div) closePay(); });
    return div;
  }
  function openPay(planId) {
    var p = PAY_PLANS[planId] || PAY_PLANS.pro;
    var c = cfg(), sp = c.sponsor || {};
    var price = planPrice(p);
    var payUrl = isHttps(c.paymentUrl) ? c.paymentUrl.trim() : '';
    var acct = sp.showAccount ? String(sp.accountNumber || '').trim() : '';
    var acctLabel = String(sp.accountLabel || '').trim();
    var overlay = ensurePayModal(), body = $('payBody');
    var memo = 'AdCheck Pro ' + p.name + ' ' + price.toLocaleString('ko-KR') + '원';
    var h = '';
    h += '<div class="pay-head"><div><div class="pay-plan-name">' + esc(p.name) + '</div><div class="pay-plan-desc">' + esc(p.desc) + '</div></div>' +
         '<div class="pay-price">₩' + price.toLocaleString('ko-KR') + '<small>/ 월</small></div></div>';
    h += '<ul class="pay-benefits">' + p.benefits.map(function (b) { return '<li>' + esc(b) + '</li>'; }).join('') + '</ul>';
    if (payUrl) {
      h += '<div class="pay-direct"><a class="btn btn-accent" id="payDirectLink" href="' + esc(payUrl) + '" target="_blank" rel="noopener noreferrer">결제 페이지로 이동 →</a>' +
           '<p class="pay-note">카드·간편결제로 결제하면 즉시 자동으로 처리됩니다. 새 창에서 결제 페이지가 열립니다.</p></div>';
    }
    if (acct) {
      h += '<div class="pay-box"><div class="pay-box-label">계좌 이체로 결제 · ' + esc(acctLabel || '입금 계좌') + '</div>' +
           '<div class="pay-bank">' + esc(acctLabel || '입금 계좌') + ' · 아래 계좌로 <b>₩' + price.toLocaleString('ko-KR') + '</b>을 입금해 주세요.</div>' +
           '<div class="pay-acct-row"><code class="pay-acct-num" id="payAccount">' + esc(acct) + '</code>' +
           '<button type="button" class="btn btn-primary btn-sm" id="payCopyAcct">계좌번호 복사</button>' +
           '<button type="button" class="btn btn-sm" id="payCopyMemo">금액·메모 복사</button></div>' +
           '<p class="pay-note">입금 메모(받는 분 통장 표시)에 <b>' + esc(p.memo) + '</b>를 적어 주세요. ' +
           (payUrl ? '' : '자동 결제 링크(paymentUrl)가 설정되면 카드·간편결제로 즉시 결제됩니다. ') +
           '별도 상담·승인 절차가 없습니다.</p></div>';
    }
    if (!payUrl && !acct) {
      h += '<div class="pay-box"><div class="pay-box-label">결제 수단 준비 중</div><div class="pay-bank">지금은 모든 검수 기능을 무료로 사용할 수 있습니다. 결제 링크(paymentUrl) 또는 입금 계좌가 설정되면 이 창에서 바로 결제할 수 있습니다.</div></div>';
    }
    h += '<div class="pay-toast" id="payToast" role="status" aria-live="polite"></div>';
    body.innerHTML = h;
    if ($('payCopyAcct')) $('payCopyAcct').addEventListener('click', function () { copyText(acct, '계좌번호를 복사했습니다.'); var pt = $('payToast'); if (pt) pt.textContent = '계좌번호 ' + acct + ' 복사됨'; });
    if ($('payCopyMemo')) $('payCopyMemo').addEventListener('click', function () { copyText(memo + ' — ' + (acctLabel ? acctLabel + ' ' : '') + acct, '입금 금액·메모를 복사했습니다.'); var pt = $('payToast'); if (pt) pt.textContent = '금액·메모 복사됨'; });
    overlay.classList.add('open');
    document.body.classList.add('modal-open');
    document.addEventListener('keydown', onPayKey);
    try { $('payClose').focus(); } catch (e) {}
    window.ADCHECK_PAY_LAST = { plan: planId || 'pro', price: price, hasPayUrl: !!payUrl, hasAccount: !!acct };
    return window.ADCHECK_PAY_LAST;
  }
  function closePay() {
    var o = $('payOverlay');
    if (o) o.classList.remove('open');
    document.body.classList.remove('modal-open');
    document.removeEventListener('keydown', onPayKey);
  }
  function onPayKey(e) { if (e.key === 'Escape') closePay(); }
  function initPay() {
    document.addEventListener('click', function (e) {
      if (e.target && e.target.id === 'payClose') closePay();
      var t = e.target.closest ? e.target.closest('[data-pay-plan]') : null;
      if (!t) return;
      e.preventDefault();
      openPay(t.getAttribute('data-pay-plan'));
    });
  }

  /* ── 3. 요금·견적 계산기 (구 위젯 호환 · 템플릿에 없으면 무동작) ── */
  var PLAN_PRICE = { free: 0, pro: 9900, agency: 49000 };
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
      '- 관리 고객사(브랜드) 수: ' + q.clients + '곳'
    ].join('\n');
    return q;
  }
  function updateCalculator() {
    var box = $('calcResult');
    if (!box) return null;
    var q = computeQuote();
    window.ADCHECK_QUOTE = q;
    box.innerHTML = '<div class="calc-plan">추천 플랜 <b>' + esc(q.planLabel) + '</b></div>' +
      '<div class="calc-cost">월 예상 비용 <b>' + q.cost.toLocaleString('ko-KR') + '원</b></div>' +
      '<p class="calc-note">이 계산기는 브라우저에서만 계산됩니다.</p>';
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

  /* ── 4. 구 외부 창구 모달 (설정된 경우에만 · 기본 화면에는 나타나지 않음) ── */
  function buildInquiryText() {
    if (window.ADCHECK_QUOTE && window.ADCHECK_QUOTE.text) return window.ADCHECK_QUOTE.text;
    return ['[AdCheck Pro 도입 문의]', '- 희망 플랜: ', '- 월 검수 문구 수: ', '- 사용 업종: '].join('\n');
  }
  function ensureInquiryModal() {
    if ($('inquiryOverlay')) return $('inquiryOverlay');
    var div = document.createElement('div');
    div.className = 'modal-overlay site-modal';
    div.id = 'inquiryOverlay'; div.setAttribute('role', 'dialog'); div.setAttribute('aria-modal', 'true'); div.setAttribute('aria-labelledby', 'inquiryTitle');
    div.innerHTML = '<div class="modal"><div class="modal-bar"><strong id="inquiryTitle">이용 안내</strong><div class="modal-actions"><button type="button" class="btn btn-sm" id="inquiryClose">닫기</button></div></div>' +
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
    var subject = encodeURIComponent('[AdCheck Pro] ' + (window.ADCHECK_QUOTE ? window.ADCHECK_QUOTE.planLabel : ''));
    var mailto = email ? ('mailto:' + email + '?subject=' + subject + '&body=' + encodeURIComponent(text)) : '';
    var h = '';
    if (email || form) {
      h += '<div class="inquiry-actions">';
      if (email) h += '<a class="btn btn-primary" id="inquiryMailto" href="' + esc(mailto) + '">메일로 보내기</a>';
      if (form) h += '<a class="btn" id="inquiryFormLink" href="' + esc(form) + '" target="_blank" rel="noopener noreferrer">외부 폼 열기</a>';
      h += '</div>';
    } else {
      h += '<div class="inquiry-note"><b>정적 사이트 안내</b> 이 사이트는 서버를 두지 않아 자동 접수가 되지 않습니다. 결제·후원은 [Pro 이용하기] 버튼의 계좌 이체·결제 링크를 이용해 주세요.</div>';
    }
    h += '<label class="inquiry-label" for="inquiryDraft">내용 초안</label>';
    h += '<textarea id="inquiryDraft" class="inquiry-draft" rows="9" spellcheck="false">' + esc(text) + '</textarea>';
    h += '<div class="toolbar"><button type="button" class="btn btn-accent" id="inquiryCopy">내용 복사</button></div>';
    body.innerHTML = h;
    $('inquiryCopy').addEventListener('click', function () { copyText($('inquiryDraft').value, '클립보드에 복사했습니다.'); });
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

  /* ── 5. 후원 · 입금 안내 패널 (계좌 원클릭 복사) ─────────────── */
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
      h += '<div class="sponsor-row"><a class="btn btn-accent" id="sponsorLink" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(label ? ('후원하기 · ' + label) : '후원하기') + '</a>' +
        '<span class="hint">새 창에서 후원 페이지가 열립니다. 외부 추적 없이 링크만 연결됩니다.</span></div>';
    }
    if (acct) {
      h += '<div class="pay-box"><div class="pay-box-label"><svg class="ic ic-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg>계좌 이체 · ' + esc(acctLabel || '입금 계좌') + '</div>' +
        '<div class="pay-bank">Pro 이용료·후원금을 아래 계좌로 바로 입금할 수 있습니다. 입금 메모에 플랜명을 적어 주세요.</div>' +
        '<div class="pay-acct-row"><code class="pay-acct-num" id="sponsorAccount">' + esc(acct) + '</code>' +
        '<button type="button" class="btn btn-primary btn-sm" id="sponsorCopy">계좌번호 복사</button>' +
        '<button type="button" class="btn btn-sm" id="sponsorAmountBtn">금액·메모 복사</button></div>' +
        '<div class="pay-actions"><button type="button" class="btn btn-sm btn-accent" data-pay-plan="pro" id="sponsorPayPro">Pro 이용하기</button>' +
        '<button type="button" class="btn btn-sm" data-pay-plan="agency" id="sponsorPayAgency">대행사 플랜 이용하기</button></div>' +
        '<p class="pay-note">카드·간편결제 자동 결제 링크(paymentUrl)가 설정되면 결제가 즉시 자동 처리됩니다. 예금주 실명·개인 연락처는 표시하지 않습니다.</p></div>' +
        '<p class="fine-print">후원은 선택이며 금액이 정해져 있지 않습니다. 계좌번호 복사 후 은행 앱에서 직접 송금해 주세요.</p>';
    }
    if (!url && !acct) {
      var card = box.closest ? box.closest('section') : null;
      if (card) card.hidden = true;   /* 빈 후원 상자는 보여 주지 않는다 */
      return;
    }
    box.innerHTML = h;
    if ($('sponsorCopy')) $('sponsorCopy').addEventListener('click', function () { copyText(acct, '계좌번호를 클립보드에 복사했습니다.'); });
    if ($('sponsorAmountBtn')) $('sponsorAmountBtn').addEventListener('click', function () {
      copyText('AdCheck Pro 이용료·후원 — ' + (acctLabel ? acctLabel + ' ' : '') + acct + ' — Pro 9,900원 / 대행사 49,000원 / 자유 후원, 입금 메모에 "ADCHECK PRO" 기재', '금액·메모 문구를 복사했습니다.');
    });
  }

  /* ── 6. 구 외부 창구 호환 (설정된 경우에만 노출 · 기본은 숨김) ── */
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

  /* ── 7. 랜딩 페이지 빠른 검사 → 메인 검수기로 이동 ─── */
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
    initPay();
    initCalculator();
    initInquiry();
    initSponsor();
    initOffer();
    initQuickCheck();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.ADCHECK_SITE_API = { initAds: initAds, initCalculator: initCalculator, initInquiry: initInquiry, initSponsor: initSponsor, initQuickCheck: initQuickCheck, initOffer: initOffer, openInquiry: openInquiry, closeInquiry: closeInquiry, openPay: openPay, closePay: closePay, updateCalculator: updateCalculator, computeQuote: computeQuote, buildInquiryText: buildInquiryText };
})();
