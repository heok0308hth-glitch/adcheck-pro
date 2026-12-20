
/* AdCheck 앱 로직 — 외부 요청 없이 브라우저에서 100% 동작
   업종 팩은 window.ADCHECK_PACKS 레지스트리(assets/rules-*.js)에서 읽는다. 새 업종은 규칙 파일 하나만 추가하면 된다. */
(function () {
  'use strict';

  var REG = window.ADCHECK_PACKS || {};
  var BASE_ORDER = ['hospital', 'cosmetic', 'supplement'];
  var PACK_ORDER = BASE_ORDER.filter(function (p) { return !!REG[p]; })
    .concat(Object.keys(REG).filter(function (p) { return BASE_ORDER.indexOf(p) < 0; }));
  var RULES = [];
  var VER = { date: '2026-12-19', patch: 'v3x-site' };
  var PACKS = {};
  PACK_ORDER.forEach(function (pid) {
    var def = REG[pid];
    PACKS[pid] = { label: def.label, desc: def.desc, sanction: def.sanction, law: def.law || '' };
    VER[pid] = def.law || '';
    (def.rules || []).forEach(function (r) { RULES.push(r); });
  });
  var DEFAULT_PACK = PACK_ORDER[0] || 'hospital';

  var SEV = {
    fatal: { label: '치명', rank: 0, w: 0.32, cls: 'fatal' },
    warn: { label: '주의', rank: 1, w: 0.12, cls: 'warn' },
    info: { label: '권장수정', rank: 2, w: 0.05, cls: 'info' }
  };
  var RANK_TO_SEV = ['fatal', 'warn', 'info'];

  var SAMPLES = {
    skin: {
      pack: 'hospital',
      label: '피부과 블로그 원고',
      text: '안녕하세요, OO피부과입니다.\n여름철 피부 고민, 이제 100% 완치를 보장하는 저희 시술로 해결하세요.\n저희는 아직 임상 검증 중인 최신 줄기세포 시술을 도입했으며, 국내 최고의 명의가 직접 시술합니다.\n부작용 걱정 없이 안전하게 진행되니 마음 편히 상담받으셔도 됩니다.\n실제 환자분들의 생생한 치료 후기를 지금 바로 확인해보세요.\n타 병원보다 훨씬 뛰어난 효과를 약속드리며, 국내 최초 특허 시술로 한 번의 시술로 평생 재발 걱정이 없습니다.\n이번 달 예약하시면 시술비 50% 할인에 무료 건강검진권까지 드립니다.\n소비자가 선정한 고객 만족 1위 병원으로 인정받았습니다.\n피부 고민, 이제 전문가에게 맡기고 당당하게 자신감을 찾으세요!'
    },
    dental: {
      pack: 'hospital',
      label: '치과 이벤트 배너',
      text: '[OO치과 12월 임플란트 이벤트]\n국내 최고 수준의 임플란트, 이번 달 1+1으로 만나보세요!\n선착순 20명 한정, 오늘만 40% 할인!\n실력 없는 타 치과에서 재수술 받지 마세요.\n우리 치과는 식약처 인증 최첨단 장비와 수술 장면 영상까지 공개합니다.\n원장님이 직접 상담해 드리고, TV에도 출연한 명의가 시술합니다.\n임플란트 후기 100% 만족, 부작용은 전혀 없습니다.\n이벤트 기간 중 무료 상담과 리뷰 작성 시 상품권 증정!\n(심의필 제2026-호)'
    },
    supplement: {
      pack: 'supplement',
      label: '건강기능식품 스마트스토어 상세페이지',
      text: '[당뇨·혈당·혈압 관리 홍삼 스틱 30포]\n한 달 만에 -10kg! 다이어트 끝판왕 유산균\n혈당이 싹 내려가고, 약 대신 먹는 영양제로 소문났습니다.\n100% 효과 보장, 부작용 없음!\n기적의 만능 특효약처럼 몸이 가벼워지고, 60대 아버지도 산에 잘 오르십니다.\n면역 기능과 혈당 조절에 도움을 줄 수 있습니다.\n오늘만 선착순 1+1, 재고 소진 시까지!\n실제 구매 후기: “복용 한 달 만에 혈압 수치가 정상으로 돌아왔어요.”'
    },
    cosmetic: {
      pack: 'cosmetic',
      label: '화장품 인스타·숏폼 자막',
      text: '[여드름 흉터 7일 완치 크림] — 15초 릴스 자막\n0:00 기적의 재생 크림 하나로 여드름 치료 끝!\n0:04 100% 천연 유기농 성분으로 피부 재생을 촉진하고,\n0:08 피부과 전문의도 추천한 저자극 포뮬러, 부작용 전혀 없이 매일 사용하세요.\n0:12 4주 사용 후 피부 나이 10살 어려진 실제 사용자 후기 다수!\n오늘만 선착순 1+1, 최고의 1위 판매 제품을 지금 만나보세요.\n#여드름치료 #7일완치 #100프로완치 #부작용없음 #1위크림'
    }
  };

  /* ── 상태 ───────────────────────────────── */
  var state = {
    pack: DEFAULT_PACK,
    findings: [],
    aiFindings: [],
    aiSummary: '',
    aiError: '',
    aiBusy: false,
    dismissed: {},
    selectedKey: null,
    baselineText: '',
    applied: [],
    undoStack: [],
    filter: 'all',
    scanTimeMs: 0,
    scanned: false,
    lastScanAt: null,
    allowSuppressed: 0,
    showAllFindings: false,
    togglePair: null,
    toggleView: 'after',
    mediaPreset: ''
  };

  /* ── 매체별 권장 길이 (글자수 기준) · 업종 자동 감지 힌트 ─────────────── */
  var MEDIA_LIMITS = {
    banner: { label: '배너 카피', max: 20 },
    shorts: { label: '인스타·쇼츠 자막', max: 40 },
    blogtitle: { label: '네이버 블로그 제목', max: 40 },
    storename: { label: '스마트스토어 상품명', max: 50 },
    yttitle: { label: '유튜브 제목', max: 100 }
  };
  var MAX_FINDING_CARDS = 40;
  var MAX_HL_MARKS = 180;
  /* 업종 자동 감지용 신호 어휘 — 그 업종 글에만 특징적으로 반복되는 말만 넣는다(일반어 '피부' 등은 제외). */
  var PACK_HINTS = {
    hospital: ['병원', '의원', '원장', '진료', '수술', '시술', '임플란트', '피부과', '성형', '치과', '한의원', '환자', '내원', '처방', '의료진', '보톡스', '필러', '리프팅', '레이저', '제모', '충치', '교정', '수술비', '진료비', '비급여'],
    cosmetic: ['화장품', '크림', '세럼', '앰플', '토너', '로션', '에센스', '쿠션', '립스틱', '클렌징', '선크림', '썬크림', '자외선', '미백', '주름개선', '탄력', '보습', '각질', '모공', '여드름', '피부결', '색조', '아이섀도', '마스카라', '샴푸', '트리트먼트', '저자극', '포뮬러', '더마', '화이트닝'],
    supplement: ['건강기능식품', '유산균', '홍삼', '비타민', '영양제', '프로바이오틱스', '오메가3', '루테인', '마그네슘', '아연', '콜라겐', '단백질', '보충제', '섭취', '스틱', '정제', '캡슐', '식약처', '기능성', '혈당', '혈압', '당뇨', '면역', '장건강', '간건강', '눈건강', '체지방', '다이어트', '유산균수']
  };

  var $ = function (id) { return document.getElementById(id); };
  var editor = $('editor');
  var STORE = window.ADCHECK_STORE || null;

  /* ── 유틸 ───────────────────────────────── */
  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  /* 클립보드 복사 공용 유틸 (실패 시 execCommand 대체) */
  function copyText(text, okMsg) {
    text = String(text || '');
    if (!text) { showToast('복사할 내용이 없습니다.'); return; }
    function done() { showToast(okMsg || '복사했습니다.'); }
    function fallback() {
      try {
        var ta = document.createElement('textarea');
        ta.value = text; ta.setAttribute('readonly', '');
        ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.top = '0';
        document.body.appendChild(ta); ta.select();
        var ok = document.execCommand && document.execCommand('copy');
        ta.remove();
        if (ok) done(); else showToast('복사에 실패했습니다. 직접 선택해 복사해 주세요.');
      } catch (e) { showToast('복사에 실패했습니다. 직접 선택해 복사해 주세요.'); }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done).catch(fallback);
    else fallback();
  }
  /* 톤별 안전 대체 문구: 정보형(블로그·플레이스) = 규칙의 기본 제안, 감성형(스토어·인스타) = 문장 어미를 부드럽게 + 안전한 경험 톤 */
  function toneVariant(s, pack) {
    s = String(s || '').trim();
    if (!s) return '';
    var sentence = /(?:다|요|니다|세요)\s*\.?$/.test(s);
    if (!sentence) return s; /* 구절형 제안은 그대로(감성형 버튼은 문장형 제안에만 표시) */
    var t = s
      .replace(/있습니다/g, '있어요')
      .replace(/없습니다/g, '없어요')
      .replace(/다릅니다/g, '달라요')
      .replace(/같습니다/g, '같아요')
      .replace(/좋습니다/g, '좋아요')
      .replace(/합니다/g, '해요')
      .replace(/됩니다/g, '돼요')
      .replace(/드립니다/g, '드려요')
      .replace(/입니다/g, '이에요')
      .replace(/십시오/g, '주세요')
      .replace(/[.\s]+$/, '');
    var suffix = { hospital: ' 편안한 마음으로 상담해 보세요.', cosmetic: ' 오늘의 루틴으로 가볍게 시작해 보세요.', supplement: ' 매일의 건강 습관으로 챙겨 보세요.' }[pack] || '';
    return t + '.' + suffix;
  }
  function escapeReg(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function normalizeAppend(s) { return String(s || '').replace(/\\n/g, '\n'); }
  function nowLabel() {
    var d = new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  function showToast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }
  function packRuleCount(pack) {
    var n = 0;
    for (var i = 0; i < RULES.length; i++) if (RULES[i].pack === pack) n++;
    return n;
  }
  function parseCustomWords() {
    var raw = ($('customWords').value || '').trim().slice(0, 4000);
    if (!raw) return [];
    return raw.split(/[,，\n]/).map(function (s) { return s.trim().slice(0, 80); })
      .filter(function (s) { return s.length >= 2 && normKey(s).length >= 1; }).slice(0, 30);
  }
  /* AI 응답 등 외부 JSON 값 → 안전한 문자열(객체·배열은 '' 로, String() 크래시 방지) */
  function aiStr(v, max) {
    if (v === null || v === undefined) return '';
    var t = typeof v;
    if (t === 'object' || t === 'function' || t === 'symbol') return '';
    v = String(v).trim();
    return max ? v.slice(0, max) : v;
  }

  /* ── 스캔 ───────────────────────────────── */
  function expandSuggest(sug, m) {
    return String(sug).replace(/\$(\d+)/g, function (_, n) { return m[Number(n)] || ''; });
  }
  function makeFinding(rule, m, start, end) {
    var match = m[0];
    return {
      key: rule.id + '::' + match.slice(0, 80),
      ruleId: rule.id, cat: rule.cat, sev: rule.sev, source: 'local',
      title: rule.title, law: rule.law, guide: rule.guide,
      start: start, end: end, match: match,
      suggestions: (rule.suggest || []).map(function (s) { return expandSuggest(s, m); }),
      append: rule.append || null,
      isMissing: rule.type === 'missing'
    };
  }
  var ENGINE = window.AdCheckEngine || null;
  /* 무시(dismiss) 키: 규칙+문구+같은 문구 중 몇 번째인지. 앞쪽 문장을 고쳐도 키가 유지된다 */
  function stableKeys(list) {
    var seen = {};
    list.forEach(function (f) {
      var base = (f.ruleId || 'X') + '::' + String(f.match).slice(0, 80);
      seen[base] = (seen[base] || 0) + 1;
      f.key = base + '#' + seen[base];
    });
    return list;
  }
  /* 저장된 커스텀 규칙(금칙어·허용어) + 입력칸 금칙어를 엔진 결과 위에 적용한다.
     규칙이 비어 있으면 엔진 결과를 그대로 돌려준다(기본 331규칙 정확도·성능 불변). */
  function getSavedTerms(kind, pack) {
    if (!STORE || typeof STORE.activeTerms !== 'function') return [];
    try { return STORE.activeTerms(kind, pack) || []; } catch (e) { return []; }
  }
  function normKey(s) {
    if (s === null || s === undefined) return '';
    if (typeof s === 'object' || typeof s === 'function') return '';
    return String(s).toLowerCase().replace(/\s+/g, '');
  }
  function addCustomFindings(text, pack, out, includeInput) {
    var custom = includeInput === false ? [] : parseCustomWords().slice();
    var saved = getSavedTerms('block', pack);
    for (var si = 0; si < saved.length; si++) {
      var w = typeof saved[si] === 'string' ? saved[si].trim().slice(0, 80) : '';
      if (w && normKey(w) && custom.indexOf(w) < 0) custom.push(w);
    }
    var allow = getSavedTerms('allow', pack);
    var allowSupp = 0;
    if (custom.length || allow.length) {
      for (var ci = 0; ci < custom.length; ci++) {
        var word = custom[ci];
        if (!word || word.length < 1) continue;
        var cre = new RegExp(escapeReg(word), 'gi'), cm, cg = 0;
        while ((cm = cre.exec(text)) !== null) {
          if (++cg > 100) break;
          if (cm[0].length === 0) { cre.lastIndex++; continue; }
          var s0 = cm.index, e0 = s0 + cm[0].length, clash = false;
          /* 문서 누락형(missing) 규칙은 실제 문구 구간이 아니라 문장 앵커일 뿐이므로 커스텀 금칙어를 가리지 않는다 */
          for (var k = 0; k < out.length; k++) if (!out[k].isMissing && out[k].start >= 0 && s0 < out[k].end && out[k].start < e0) { clash = true; break; }
          if (clash) continue;
          out.push(makeFinding({
            id: 'CUSTOM-' + (ci + 1), cat: '커스텀 금칙어', sev: 'warn',
            title: '커스텀 금칙어: ' + word, law: '사내 금칙어 기준(사용자 지정)',
            guide: '사용자가 지정한 금칙어입니다. 다른 표현으로 바꾸거나 삭제하세요.', suggest: []
          }, cm, s0, e0));
        }
      }
      if (allow.length) {
        /* 허용어 최소 2자(공백 제거 기준) — 1글자 허용어('완','치','1' 등)가 광범위한 법정 규칙을
           통째로 지우는 화이트리스트 무력화를 막는다. 지적 문구도 2자 이상일 때만 비교한다. */
        var allowKeys = allow.map(normKey).filter(function (k) { return k && k.length >= 2; }).slice(0, 200);
        if (allowKeys.length) {
          var keptAllow = [];
          for (var oi = 0; oi < out.length; oi++) {
            var f = out[oi];
            if (f.isMissing) { keptAllow.push(f); continue; }
            var mk = normKey(f.match), hit = false;
            if (mk.length >= 2) {
              for (var ai = 0; ai < allowKeys.length; ai++) {
                var ak = allowKeys[ai];
                if (ak && ak.length >= 2 && (mk === ak || mk.indexOf(ak) >= 0 || ak.indexOf(mk) >= 0)) { hit = true; break; }
              }
            }
            if (hit) allowSupp++; else keptAllow.push(f);
          }
          out = keptAllow;
        }
      }
    }
    return { findings: out, allowSuppressed: allowSupp };
  }
  function scanText(text, pack) {
    if (!ENGINE) return stableKeys(legacyScanText(text, pack));
    var t0 = (window.performance && performance.now) ? performance.now() : Date.now();
    var res = ENGINE.scan(text, pack, RULES);
    var out = res.findings.map(function (f) {
      f.source = 'local';
      f.append = f.append || null;
      return f;
    });
    state.suppressed = res.suppressed;      /* 부정문·인용·예외로 걸러낸 항목(투명성 표시용) */
    state.truncated = res.truncated;        /* 400건 상한에 걸린 규칙 */
    state.reviewed = res.reviewed;          /* 심의필 번호가 있는 문구 */
    var comb = addCustomFindings(text, pack, out);
    out = comb.findings;
    state.allowSuppressed = comb.allowSuppressed;
    out.sort(function (a, b) { return (a.start < 0 ? 1e9 : a.start) - (b.start < 0 ? 1e9 : b.start); });
    state.scanTimeMs = Math.max(0.1, ((window.performance && performance.now) ? performance.now() : Date.now()) - t0);
    return stableKeys(out);
  }
  function legacyScanText(text, pack) {
    var t0 = (window.performance && performance.now) ? performance.now() : Date.now();
    var out = [];
    var missingRules = [];
    for (var ri = 0; ri < RULES.length; ri++) {
      var rule = RULES[ri];
      if (rule.pack !== pack) continue;
      if (rule.type === 'missing') { missingRules.push(rule); continue; }
      var re = new RegExp(rule.src, rule.flags || 'gi');
      var m, guard = 0;
      while ((m = re.exec(text)) !== null) {
        if (++guard > 400) break;
        if (m[0].length === 0) { re.lastIndex++; continue; }
        out.push(makeFinding(rule, m, m.index, m.index + m[0].length));
      }
    }
    // 커스텀 금칙어
    var custom = parseCustomWords();
    for (var ci = 0; ci < custom.length; ci++) {
      var word = custom[ci];
      var cre = new RegExp(escapeReg(word), 'gi'), cm, cg = 0;
      while ((cm = cre.exec(text)) !== null) {
        if (++cg > 100) break;
        if (cm[0].length === 0) { cre.lastIndex++; continue; }
        out.push(makeFinding({
          id: 'CUSTOM-' + (ci + 1), cat: '커스텀 금칙어', sev: 'warn',
          title: '커스텀 금칙어: ' + word, law: '사내 금칙어 기준(사용자 지정)',
          guide: '사용자가 지정한 금칙어입니다. 다른 표현으로 바꾸거나 삭제하세요.', suggest: []
        }, cm, cm.index, cm.index + cm[0].length));
      }
    }
    // 겹침 해소: 등급 높은 것 우선, 같은 등급이면 앞·긴 것 우선
    out.sort(function (a, b) {
      var r = SEV[a.sev].rank - SEV[b.sev].rank;
      if (r !== 0) return r;
      if (a.start !== b.start) return a.start - b.start;
      return (b.end - b.start) - (a.end - a.start);
    });
    var kept = [];
    for (var i = 0; i < out.length; i++) {
      var f = out[i], overlap = false;
      for (var k = 0; k < kept.length; k++) {
        if (f.start < kept[k].end && kept[k].start < f.end) { overlap = true; break; }
      }
      if (!overlap) kept.push(f);
    }
    kept.sort(function (a, b) { return a.start - b.start; });

    // 문서 누락형 규칙: 겹치지 않는 앵커 위치를 찾아 추가(없으면 하이라이트 없이 목록에만 표시)
    for (var mi = 0; mi < missingRules.length; mi++) {
      var mr = missingRules[mi];
      if (!new RegExp(mr.when, 'i').test(text)) continue;
      if (new RegExp(mr.absent, 'i').test(text)) continue;
      var span = null;
      var are = new RegExp(mr.anchor, 'gi'), am, ag = 0;
      while ((am = are.exec(text)) !== null) {
        if (++ag > 200) break;
        if (am[0].length === 0) { are.lastIndex++; continue; }
        var s0 = am.index, e0 = am.index + am[0].length, clash = false;
        for (var ki = 0; ki < kept.length; ki++) {
          if (s0 < kept[ki].end && kept[ki].start < e0) { clash = true; break; }
        }
        if (!clash) { span = { start: s0, end: e0, m: am }; break; }
      }
      if (!span) { span = { start: -1, end: -1, m: [mr.title] }; }
      kept.push(makeFinding(mr, span.m, span.start, span.end));
    }
    kept.sort(function (a, b) { return (a.start < 0 ? 1e9 : a.start) - (b.start < 0 ? 1e9 : b.start); });
    state.scanTimeMs = Math.max(0.1, ((window.performance && performance.now) ? performance.now() : Date.now()) - t0);
    return kept;
  }

  function locateAiFindings(text) {
    state.aiFindings.forEach(function (f) {
      if (typeof f.start === 'number' && f.start >= 0 && f.quote && text.substr(f.start, f.quote.length) === f.quote) return; // 위치 유지
      var idx = -1;
      if (f.quote) {
        var prev = typeof f.start === 'number' && f.start >= 0 ? f.start : (f.hint || 0), best = 1e12, p = text.indexOf(f.quote);
        while (p !== -1) { if (Math.abs(p - prev) < best) { best = Math.abs(p - prev); idx = p; } p = text.indexOf(f.quote, p + 1); }
      }
      if (idx >= 0) f.hint = idx;
      f.start = idx;
      f.end = idx >= 0 ? idx + f.quote.length : -1;
    });
    return stableKeys(state.aiFindings);
  }

  /* ── 점수 ───────────────────────────────── */
  function activeLocal() {
    return state.findings.filter(function (f) { return !state.dismissed[f.key]; });
  }
  function activeAi() {
    return state.aiFindings.filter(function (f) { return !state.dismissed[f.key]; });
  }
  function activeAll() { return activeLocal().concat(activeAi()); }

  function computeScore(active) {
    var prod = 1, perRule = {};
    for (var i = 0; i < active.length; i++) {
      var f = active[i], rid = f.ruleId || 'AI';
      if (f.source === 'ai' && !(f.start >= 0)) continue;
      perRule[rid] = (perRule[rid] || 0) + 1;
      if (perRule[rid] <= 2) prod *= (1 - SEV[f.sev].w);
    }
    var score = Math.round((1 - prod) * 100);
    var scored = active.filter(function (f) { return !(f.source === 'ai' && !(f.start >= 0)); }).length;
    if (scored > 0 && score < 1) score = 1;
    return Math.max(0, Math.min(100, score));
  }
  function gradeOf(score, activeCount) {
    if (activeCount === 0) return { key: 'safe', label: '양호', cls: 'g-safe', color: '#10b981', sub: '탐지된 위험 표현이 없습니다. 매체 심의와 최종 검토는 별도로 진행하세요.' };
    if (score < 10) return { key: 'safe', label: '양호', cls: 'g-safe', color: '#10b981', sub: '경미한 권장 수정 항목만 있습니다.' };
    if (score < 30) return { key: 'caution', label: '주의', cls: 'g-caution', color: '#38bdf8', sub: '수정을 권장하는 표현이 있습니다.' };
    if (score < 60) return { key: 'danger', label: '위험', cls: 'g-danger', color: '#fb923c', sub: '게시 전 수정이 필요한 위반 소지 표현이 있습니다.' };
    return { key: 'critical', label: '매우 위험', cls: 'g-critical', color: '#f43f5e', sub: '즉시 수정이 필요한 치명적 표현이 다수 있습니다.' };
  }

  /* ── 수정 적용 ──────────────────────────── */
  function pushUndo() {
    state.undoStack.push({ text: editor.value, applied: state.applied.slice() });
    if (state.undoStack.length > 40) state.undoStack.shift();
  }
  /* 입력값 교체 — 직접 대입(즉시·동기). 이전에는 focus+select+execCommand 로 넣어
     포커스 이동·스크롤 점프와 input 이벤트로 인한 중복 debounce 재검수가 있었다. */
  function setEditorValue(v) {
    if (editor.value === v) return;
    editor.value = v;
  }

  function applyReplacement(finding, replacement, idx) {
    var text = editor.value;
    if (!finding.isMissing) {
      if (finding.start < 0 || finding.end > text.length || text.slice(finding.start, finding.end) !== finding.match) {
        showToast('문구가 바뀌어 위치를 찾을 수 없습니다. 다시 검수해 주세요.'); return;
      }
    }
    if (state.reviewed && !finding.isMissing && !window.confirm('심의필 번호가 있는 문구입니다. 심의 받은 내용과 달라지면 의료법 제56조 제2항 제11호 위반이 될 수 있어 다시 심의가 필요합니다. 그래도 고칠까요?')) return;
    if (!state.baselineText) state.baselineText = text;
    pushUndo();
    var newText;
    if (finding.isMissing) {
      var add = normalizeAppend(finding.append || replacement || '').trim();
      if (!add) { state.undoStack.pop(); return; }
      newText = text.replace(/\s+$/, '') + '\n\n' + add;
      state.applied.push({ before: '(문서 누락: ' + finding.title + ')', after: add });
    } else if (ENGINE) {
      var out = ENGINE.applyOne(text, finding, replacement);
      if (!out) { state.undoStack.pop(); showToast('문구가 바뀌어 위치를 찾을 수 없습니다.'); return; }
      newText = out.text;
      state.applied.push({ before: text.slice(out.from, out.to - (newText.length - text.length)), after: newText.slice(out.from, out.to) });
    } else {
      newText = text.slice(0, finding.start) + replacement + text.slice(finding.end);
      state.applied.push({ before: finding.match, after: replacement });
    }
    var kept = preserveReviewMarks(text, newText);
    if (kept.added) newText = kept.text;
    /* 수정안 적용 직후 원문 대비 변경점을 나란히 볼 수 있게 비교 패널을 연다 */
    var dp = $('diffPanel');
    if (dp && !dp.classList.contains('open')) dp.classList.add('open');
    setEditorValue(newText);
    state.showAllFindings = false;
    state.togglePair = { before: state.baselineText || text, after: newText }; state.toggleView = 'after';
    rescan();          /* AI 결과는 지우지 않고 rescan 안에서 위치만 다시 찾는다 */
    showToast(kept.added ? '안전 문구를 적용했습니다. 내용이 바뀌어 기존 심의필 번호는 지웠습니다. 재심의 후 새 번호를 넣으세요.' : ('안전 문구를 적용했습니다' + (idx > 0 ? ' (' + (idx + 1) + '번째 제안)' : '')));
  }

  function applyAllSafe() {
    var text = editor.value;
    if (!text.trim()) { showToast('먼저 문구를 입력하세요.'); return; }
    if (!ENGINE) { showToast('엔진을 불러오지 못했습니다. 한 건씩 수정해 주세요.'); return; }
    if (state.reviewed && !window.confirm('심의필 번호가 있는 문구입니다. 일괄 수정하면 심의 받은 내용과 달라져 다시 심의가 필요합니다. 계속할까요?')) return;
    var res = ENGINE.applyAll(text, state.pack, RULES);
    if (!res.applied) { showToast('자동 치환할 치명·주의 항목이 없습니다.'); return; }
    if (!state.baselineText) state.baselineText = text;
    pushUndo();
    var keptAll = preserveReviewMarks(text, res.text);
    var outText = keptAll.added ? keptAll.text : res.text;
    state.applied.push({ before: '(일괄 치환 ' + res.applied + '건)', after: '문장 단위 교체 · 원문 ' + text.length + '자 → ' + outText.length + '자' + (keptAll.added ? ' · 기존 심의필 번호 무효 처리' : '') });
    setEditorValue(outText);
    state.showAllFindings = false;
    state.togglePair = { before: state.baselineText || text, after: outText }; state.toggleView = 'after';
    rescan();
    showToast(res.applied + '건을 고쳤습니다.' + (keptAll.added ? ' 기존 심의필 번호는 지웠습니다. 재심의 후 새 번호를 넣으세요.' : ' 문장이 통째로 바뀐 곳은 의미가 맞는지 꼭 다시 읽어 주세요.'));
  }

  function undo() {
    if (!state.undoStack.length) return;
    var prev = state.undoStack.pop();
    setEditorValue(prev.text);
    state.applied = prev.applied || [];
    state.togglePair = null; state.toggleView = 'after'; state.showAllFindings = false;
    rescan();
    showToast('이전 상태로 되돌렸습니다.');
  }

  /* 치환 전(원문) ↔ 치환 후(결과) 원클릭 토글 */
  function toggleBeforeAfter() {
    var p = state.togglePair;
    if (!p) return;
    if (state.toggleView === 'after') {
      state.toggleView = 'before';
      setEditorValue(p.before);
      rescan();
      showToast('치환 전 원문을 보여 드립니다. 다시 누르면 치환 후 결과로 돌아갑니다.');
    } else {
      state.toggleView = 'after';
      setEditorValue(p.after);
      rescan();
      showToast('치환 후 결과를 보여 드립니다.');
    }
  }

  /* 현재 문구를 클립보드로 복사 */
  function copyEditorText() {
    var text = editor.value;
    if (!text.trim()) { showToast('복사할 문구가 없습니다.'); return; }
    copyText(text, '현재 문구를 클립보드에 복사했습니다.');
  }

  /* ── 심의필 번호 무효화 ─────────────────────
     v3은 수정 후에도 심의필 번호를 끝에 다시 붙였다. 그러면 '심의 받은 내용과 다른 광고에 심의필 번호를 단'
     결과물이 만들어진다(의료법 제56조 제2항 제11호). 내용을 고친 순간 기존 번호는 쓸 수 없으므로,
     번호를 지우고 재심의 안내 표시로 바꾼다. 원문은 되돌리기로 언제든 복구된다. */
  var REVIEW_MARK = /(?:\(\s*)?(?:의료광고\s*)?심의필[^)\n]{0,40}\)?|심의\s*번호\s*[:：]?\s*제?\s*[0-9A-Za-z가-힣\-–]{1,20}호?/g;
  var REVIEW_VOID = '[재심의 필요: 고친 문구에는 기존 승인 번호를 쓸 수 없습니다]';
  function extractReviewMarks(text) {
    var out = [], m; REVIEW_MARK.lastIndex = 0;
    while ((m = REVIEW_MARK.exec(String(text || ''))) !== null) { var tok = m[0].trim(); if (tok && out.indexOf(tok) < 0) out.push(tok); }
    return out;
  }
  function preserveReviewMarks(orig, next) {
    if (next === orig) return { text: next, added: 0 };
    REVIEW_MARK.lastIndex = 0;
    if (!REVIEW_MARK.test(String(orig || ''))) return { text: next, added: 0 };
    var n = 0;
    REVIEW_MARK.lastIndex = 0;
    var out = String(next).replace(REVIEW_MARK, function () { n++; return REVIEW_VOID; });
    if (!n) out = out.replace(/\s+$/, '') + '\n' + REVIEW_VOID;
    return { text: out, added: Math.max(n, 1) };
  }

  function clearAiResult() {
    $('aiResult').innerHTML = '';
    $('aiError').style.display = 'none';
    $('aiError').textContent = '';
  }

  /* ── 렌더: 점수 ─────────────────────────── */
  var RING_C = 326.7;
  function renderScore() {
    var active = activeAll();
    var score = computeScore(active);
    var g = gradeOf(score, active.length);
    $('ringNum').textContent = String(score);
    var fg = $('ringFg');
    fg.style.stroke = g.color;
    fg.setAttribute('stroke-dashoffset', String(RING_C * (1 - score / 100)));
    var badge = $('gradeBadge');
    badge.textContent = (state.scanned && editor.value.trim()) ? g.label : '검수 대기';
    badge.className = 'grade-badge ' + ((state.scanned && editor.value.trim()) ? g.cls : 'g-safe');
    var sub = $('scoreSub');
    if (!editor.value.trim()) sub.textContent = '문구를 입력하고 검수하면 위험도와 지적사항이 표시됩니다.';
    else if (!state.scanned) sub.textContent = '검수를 실행하면 위험도와 지적사항이 표시됩니다.';
    else sub.textContent = g.sub + ' 지적 ' + active.length + '건.';
    $('scoreBarFill').style.width = score + '%';
    $('scoreBarFill').style.background = g.color;

    var cnt = { fatal: 0, warn: 0, info: 0, ai: 0 };
    active.forEach(function (f) { if (f.source === 'ai') cnt.ai++; cnt[f.sev]++; });
    var chips = '';
    if (active.length === 0) {
      chips = '<span class="count-chip zero"><i></i>지적 0건</span>';
    } else {
      if (cnt.fatal) chips += '<span class="count-chip fatal"><i></i>치명 ' + cnt.fatal + '</span>';
      if (cnt.warn) chips += '<span class="count-chip warn"><i></i>주의 ' + cnt.warn + '</span>';
      if (cnt.info) chips += '<span class="count-chip info"><i></i>권장수정 ' + cnt.info + '</span>';
      if (cnt.ai) chips += '<span class="count-chip ai"><i></i>AI 문맥 ' + cnt.ai + '</span>';
    }
    $('counts').innerHTML = chips;

    /* 제재 수준: 남은 지적 중 가장 무거운 등급의 현행 법령상 제재를 표시 */
    var rs = $('riskSanction');
    if (rs) {
      if (!state.scanned || !active.length) rs.innerHTML = '';
      else {
        var sortedPen = active.slice().sort(function (a, b) { return SEV[a.sev].rank - SEV[b.sev].rank; });
        var worst = null;
        for (var pi = 0; pi < sortedPen.length; pi++) { if (sortedPen[pi].penalty) { worst = sortedPen[pi]; break; } }
        rs.innerHTML = worst ? ('<b>최대 제재 위험</b> ' + escapeHtml(worst.penaltyShort || '') + ' <span>' + escapeHtml(worst.penalty) + '</span>') : '';
      }
    }

    $('scoreMeta').textContent = state.scanned
      ? ('로컬 규칙 ' + packRuleCount(state.pack) + '개 · ' + state.scanTimeMs.toFixed(1) + 'ms' + (state.lastScanAt ? ' · ' + state.lastScanAt : '') +
         (state.suppressed && state.suppressed.length ? ' · 문맥 제외 ' + state.suppressed.length + '건' : '') +
         (state.allowSuppressed ? ' · 허용어 제외 ' + state.allowSuppressed + '건' : '') +
         (state.truncated && state.truncated.length ? ' · 상한 도달 ' + state.truncated.length + '규칙' : ''))
      : '대기 중';
  }

  /* ── 렌더: 하이라이트 ───────────────────── */
  function renderHighlight() {
    var text = editor.value;
    var box = $('hlBody');
    if (!text.trim()) {
      box.innerHTML = '<span class="empty">문구를 입력하거나 샘플을 불러오면 위험 구문이 색으로 표시됩니다.</span>';
      return;
    }
    if (!state.scanned) {
      box.innerHTML = '<span class="empty">검수를 실행하면 위험 구문이 색으로 표시됩니다.</span>';
      return;
    }
    var active = activeAll().filter(function (f) { return f.start >= 0 && f.end > f.start && f.end <= text.length; });
    active.sort(function (a, b) { return a.start - b.start || a.end - b.end; });
    // 하이라이트 충돌 방지(앞선 것 우선)
    var usable = [], pos = 0;
    for (var i = 0; i < active.length; i++) {
      var f = active[i];
      if (f.start >= pos) { usable.push(f); pos = f.end; }
    }
    var html = '', cursor = 0;
    var markCount = Math.min(usable.length, MAX_HL_MARKS);
    for (var j = 0; j < markCount; j++) {
      var u = usable[j];
      if (u.start > cursor) html += escapeHtml(text.slice(cursor, u.start));
      var sevCls = u.source === 'ai' ? 'ai' : u.sev;
      html += '<mark class="hl sev-' + sevCls + (state.selectedKey === u.key ? ' active' : '') + '" data-key="' + escapeHtml(u.key) + '" title="' + escapeHtml(SEV[u.sev].label + ' · ' + u.title) + '">' + escapeHtml(text.slice(u.start, u.end)) + '</mark>';
      cursor = u.end;
    }
    if (cursor < text.length) html += escapeHtml(text.slice(cursor));
    if (usable.length > markCount) html += '<span class="hint"> … 지적 ' + (usable.length - markCount) + '건은 강조를 생략했습니다. 카드 목록에서 확인하세요.</span>';
    box.innerHTML = html;
  }

  /* ── 렌더: 지적 카드 ────────────────────── */
  function findingCardHtml(f, ai) {
    var sevKey = SEV[f.sev] ? f.sev : 'warn';
    var sevCls = ai ? 'ai' : sevKey;
    var badge = ai ? ('AI ' + SEV[sevKey].label) : SEV[sevKey].label;
    var quote = f.isMissing ? ('문서 누락 · <b>' + escapeHtml(f.title) + '</b>') : ('&ldquo;<b>' + escapeHtml(f.match) + '</b>&rdquo;');
    var html = '<article class="finding sev-' + sevCls + (state.selectedKey === f.key ? ' active' : '') + '" data-card-key="' + escapeHtml(f.key) + '" tabindex="0">';
    html += '<div class="finding-top"><span class="sev-badge ' + sevCls + '">' + badge + '</span>';
    html += '<div style="flex:1;min-width:0"><div class="finding-title">' + escapeHtml(f.title) + '</div><div class="finding-cat">' + escapeHtml(f.cat) + (f.source === 'ai' ? ' · AI 문맥 판단(참고)' : '') + '</div></div></div>';
    html += '<div class="quote">' + quote + '</div>';
    html += '<div class="law-line"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18M5 7h14M7 7l-3 6h6l-3-6zM17 7l-3 6h6l-3-6z"/></svg><span>' + escapeHtml(f.law) + '</span></div>';
    if (f.penalty && !ai) {
      html += '<div class="penalty-line"><b>제재 수준</b><span>' + escapeHtml(f.penalty) + '</span></div>';
    }
    html += '<div class="guide">' + escapeHtml(f.guide) + '</div>';
    if (f.suggestions && f.suggestions.length) {
      var sug0 = f.suggestions[0];
      var exp0 = toneVariant(sug0, state.pack);
      html += '<div class="suggest-row"><span class="suggest-label">안전 대체안</span>';
      html += '<button type="button" class="suggest-btn tone-info" data-key="' + escapeHtml(f.key) + '" data-idx="0" data-ai="' + (ai ? '1' : '0') + '"><span class="tone-tag">정보형</span>' + escapeHtml(sug0) + '</button>';
      if (exp0 && exp0 !== sug0) {
        html += '<button type="button" class="suggest-btn tone-exp" data-key="' + escapeHtml(f.key) + '" data-idx="0" data-tone="exp" data-ai="' + (ai ? '1' : '0') + '"><span class="tone-tag">감성형</span>' + escapeHtml(exp0) + '</button>';
      }
      for (var si = 1; si < f.suggestions.length; si++) {
        html += '<button type="button" class="suggest-btn" data-key="' + escapeHtml(f.key) + '" data-idx="' + si + '" data-ai="' + (ai ? '1' : '0') + '">' + escapeHtml(f.suggestions[si]) + '</button>';
      }
      html += '</div>';
    }
    html += '<div class="finding-actions">';
    if (!f.isMissing) {
      html += '<button type="button" class="text-btn custom-toggle" data-key="' + escapeHtml(f.key) + '">직접 수정</button>';
    }
    if (!f.isMissing && f.match && normKey(f.match).length >= 2) {
      html += '<button type="button" class="text-btn except-btn" data-key="' + escapeHtml(f.key) + '" title="허용어(화이트리스트)에 등록해 이 표현은 지적에서 제외합니다">이 표현은 예외(심의필 보유)</button>';
    }
    if (f.suggestions && f.suggestions.length) {
      html += '<button type="button" class="text-btn copy-suggest-btn" data-key="' + escapeHtml(f.key) + '">감성형 대체안 복사</button>';
    }
    html += '<button type="button" class="text-btn dismiss-btn" data-key="' + escapeHtml(f.key) + '">이 항목 무시</button>';
    html += '</div>';
    if (!f.isMissing) {
      html += '<div class="custom-edit" data-edit-for="' + escapeHtml(f.key) + '"><input type="text" class="custom-input" value="' + escapeHtml(f.match) + '" aria-label="직접 수정할 문구"><button type="button" class="btn btn-sm custom-apply" data-key="' + escapeHtml(f.key) + '" data-ai="' + (ai ? '1' : '0') + '">적용</button></div>';
    }
    html += '</article>';
    return html;
  }

  function renderFindings() {
    var text = editor.value;
    var localActive = activeLocal();
    var dismissedCount = 0;
    var all = state.findings.concat(state.aiFindings);
    for (var d = 0; d < all.length; d++) if (state.dismissed[all[d].key]) dismissedCount++;

    var filtered = localActive.filter(function (f) { return state.filter === 'all' || f.sev === state.filter; });
    filtered.sort(function (a, b) {
      var r = SEV[a.sev].rank - SEV[b.sev].rank;
      if (r !== 0) return r;
      return a.start - b.start;
    });

    var list = $('findingList');
    if (!text.trim()) {
      list.innerHTML = '<div class="empty-state"><b>아직 검수 결과가 없습니다</b>왼쪽에 문구를 붙여넣거나 샘플을 불러오세요.</div>';
      $('findingCount').textContent = '';
    } else if (!state.scanned) {
      list.innerHTML = '<div class="empty-state"><b>검수를 기다리는 중입니다</b>검수하기를 누르거나 Ctrl/⌘+Enter를 누르세요.</div>';
      $('findingCount').textContent = '';
    } else if (!filtered.length) {
      var msg = localActive.length ? '선택한 등급의 지적사항이 없습니다.' : '로컬 규칙에서 탐지된 위험 표현이 없습니다.';
      list.innerHTML = '<div class="clean-state"><b>표시할 지적사항이 없습니다</b>' + msg + '</div>' +
        (dismissedCount > 0 ? '<button type="button" class="btn btn-sm" id="btnRestore" style="align-self:flex-start;margin-top:10px">무시한 항목 ' + dismissedCount + '건 복원</button>' : '');
      $('findingCount').textContent = '· 로컬 ' + localActive.length + '건';
    } else {
      var shown = state.showAllFindings ? filtered : filtered.slice(0, MAX_FINDING_CARDS);
      var h = '';
      for (var i = 0; i < shown.length; i++) h += findingCardHtml(shown[i], false);
      if (shown.length < filtered.length) h += '<button type="button" class="btn btn-sm" id="btnMoreFindings" style="align-self:flex-start;margin-top:10px">남은 지적 ' + (filtered.length - shown.length) + '건 더 보기</button>';
      if (dismissedCount > 0) h += '<button type="button" class="btn btn-sm" id="btnRestore" style="align-self:flex-start;margin-top:10px">무시한 항목 ' + dismissedCount + '건 복원</button>';
      list.innerHTML = h;
      $('findingCount').textContent = '· 로컬 ' + filtered.length + '건' + (shown.length < filtered.length ? ' (상위 ' + shown.length + '건 표시)' : '');
    }

    // AI 결과 영역
    var aiActive = activeAi();
    var aiHtml = '';
    if (state.aiSummary) aiHtml += '<div class="ai-summary"><b>AI 요약</b><br>' + escapeHtml(state.aiSummary) + '</div>';
    if (aiActive.length) {
      var aiSorted = aiActive.slice().sort(function (a, b) { return SEV[a.sev].rank - SEV[b.sev].rank || (a.start || 0) - (b.start || 0); });
      aiHtml += '<div class="finding-list">';
      for (var j = 0; j < aiSorted.length; j++) {
        if (state.filter !== 'all' && aiSorted[j].sev !== state.filter) continue;
        aiHtml += findingCardHtml(aiSorted[j], true);
      }
      aiHtml += '</div>';
    }
    if (state.aiFindings.length && !aiActive.length) {
      aiHtml += '<div class="ai-summary">AI 문맥 검수에서 추가 지적사항은 없었습니다.</div>';
    }
    $('aiResult').innerHTML = aiHtml;
    $('aiResult').style.display = aiHtml ? 'block' : 'none';
  }

  /* ── 렌더: Diff ─────────────────────────── */
  function diffTokens(a, b) {
    var ta = a.match(/\s+|[^\s]+/g) || [];
    var tb = b.match(/\s+|[^\s]+/g) || [];
    var MAX = 900;
    var truncated = false;
    if (ta.length > MAX) { ta = ta.slice(0, MAX); truncated = true; }
    if (tb.length > MAX) { tb = tb.slice(0, MAX); truncated = true; }
    var n = ta.length, m = tb.length;
    var dp = new Int32Array((n + 1) * (m + 1));
    var i, j;
    for (i = n - 1; i >= 0; i--) {
      for (j = m - 1; j >= 0; j--) {
        if (ta[i] === tb[j]) dp[i * (m + 1) + j] = dp[(i + 1) * (m + 1) + (j + 1)] + 1;
        else dp[i * (m + 1) + j] = Math.max(dp[(i + 1) * (m + 1) + j], dp[i * (m + 1) + (j + 1)]);
      }
    }
    var ops = [];
    i = 0; j = 0;
    while (i < n && j < m) {
      if (ta[i] === tb[j]) { ops.push({ t: 'eq', v: ta[i] }); i++; j++; }
      else if (dp[(i + 1) * (m + 1) + j] >= dp[i * (m + 1) + (j + 1)]) { ops.push({ t: 'del', v: ta[i] }); i++; }
      else { ops.push({ t: 'ins', v: tb[j] }); j++; }
    }
    while (i < n) { ops.push({ t: 'del', v: ta[i++] }); }
    while (j < m) { ops.push({ t: 'ins', v: tb[j++] }); }
    return { ops: ops, truncated: truncated };
  }

  function renderDiff() {
    var panel = $('diffPanel');
    if (!panel.classList.contains('open')) return;
    var base = state.baselineText, cur = editor.value;
    var body = $('diffBody'), sum = $('diffSummary');
    var appliedHtml = '';
    if (state.applied.length) {
      appliedHtml = '<div class="diff-applied"><b>적용한 수정 ' + state.applied.length + '건</b><ul>';
      state.applied.slice(-8).forEach(function (a) {
        appliedHtml += '<li><del>' + escapeHtml(a.before) + '</del> → <ins>' + escapeHtml(a.after) + '</ins></li>';
      });
      appliedHtml += '</ul></div>';
    }
    if (!base && !cur) { body.innerHTML = '<span class="hint">비교할 문구가 없습니다.</span>' + appliedHtml; sum.textContent = ''; return; }
    if (base === cur) { body.innerHTML = '<span class="hint">아직 수정된 내용이 없습니다. 수정안을 적용하면 여기에 원문과 수정안이 나란히 표시됩니다.</span>' + appliedHtml; sum.textContent = '변경 없음'; return; }
    if (!base) { body.innerHTML = '<span class="hint">기준 문구가 없습니다. 검수하기를 먼저 실행하세요.</span>' + appliedHtml; sum.textContent = ''; return; }
    var d = diffTokens(base, cur);
    var del = 0, ins = 0, left = '', right = '', curType = null, buf = '';
    function flush() {
      if (!buf) return;
      var t = escapeHtml(buf);
      if (curType === 'del') left += '<del>' + t + '</del>';
      else if (curType === 'ins') right += '<ins>' + t + '</ins>';
      else { left += t; right += t; }
      buf = '';
    }
    for (var k = 0; k < d.ops.length; k++) {
      var op = d.ops[k];
      if (op.t === 'del') del++; if (op.t === 'ins') ins++;
      if (op.t !== curType) { flush(); curType = op.t; }
      buf += op.v;
    }
    flush();
    body.innerHTML = '<div class="diff-cols">' +
      '<div class="diff-col"><div class="diff-colhead">원문</div><div class="diff-text">' + left + '</div></div>' +
      '<div class="diff-col"><div class="diff-colhead">수정안</div><div class="diff-text">' + right + '</div></div></div>' +
      (d.truncated ? '<div class="hint" style="margin-top:8px">(문구가 길어 앞부분 기준으로 비교했습니다)</div>' : '') + appliedHtml;
    sum.textContent = '삭제 ' + del + '개 · 추가 ' + ins + '개 토큰' + (state.applied.length ? ' · 적용 수정 ' + state.applied.length + '건' : '');
  }

  /* ── 실시간 요약 바 (글자수 · 문장수 · 줄수 · 위험도) ── */
  function countSentences(text) {
    var flat = String(text || '').replace(/\s+/g, ' ').trim();
    if (!flat) return 0;
    var parts = flat.split(/[.!?。！？]+/).filter(function (s) { return s.trim().length > 0; });
    return parts.length;
  }
  function utf8Bytes(s) {
    s = String(s || '');
    try { return new TextEncoder().encode(s).length; }
    catch (e) { try { return unescape(encodeURIComponent(s)).length; } catch (e2) { return s.length; } }
  }
  function updateLenStatus() {
    var el = $('lenStatus'); if (!el) return;
    var lim = MEDIA_LIMITS[state.mediaPreset];
    if (!lim) { el.textContent = ''; el.className = 'hint'; return; }
    var n = editor.value.length;
    if (!n) { el.textContent = lim.label + ' 권장 ' + lim.max + '자 이내'; el.className = 'hint'; return; }
    var diff = n - lim.max;
    if (diff > 0) { el.textContent = lim.label + ' 권장 ' + lim.max + '자 이내 · 현재 ' + n + '자 (' + diff + '자 초과)'; el.className = 'hint over'; }
    else { el.textContent = lim.label + ' 권장 ' + lim.max + '자 이내 · 현재 ' + n + '자 (' + (lim.max - n) + '자 여유)'; el.className = 'hint ok'; }
  }
  function updateStatCounts() {
    var text = editor.value;
    var sc = $('sentenceCount'), lc = $('lineCount'), bc = $('byteCount');
    if (sc) sc.textContent = String(countSentences(text));
    if (lc) lc.textContent = String(text.trim() ? text.split(/\r?\n/).filter(function (l) { return l.trim(); }).length : 0);
    if (bc) bc.textContent = utf8Bytes(text).toLocaleString('ko-KR') + ' B';
    updateLenStatus();
  }
  function renderLiveRisk() {
    var el = $('liveRisk');
    if (!el) return;
    var text = editor.value;
    if (!text.trim()) { el.className = 'stat-pill risk-zero'; el.innerHTML = '위험도 <b>대기</b>'; return; }
    if (!state.scanned) { el.className = 'stat-pill risk-low'; el.innerHTML = '위험도 <b>검수 중…</b>'; return; }
    var active = activeAll();
    var score = computeScore(active);
    var cls = active.length === 0 ? 'risk-zero' : (score < 10 ? 'risk-zero' : (score < 30 ? 'risk-low' : (score < 60 ? 'risk-mid' : 'risk-high')));
    el.className = 'stat-pill ' + cls;
    el.innerHTML = '위험도 <b>' + score + '</b> · ' + (active.length ? ('지적 <b>' + active.length + '</b>') : '지적 0');
  }

  /* ── 렌더 진입점 ────────────────────────── */
  function render() {
    $('charCount').textContent = editor.value.length.toLocaleString('ko-KR') + '자';
    updateStatCounts();
    $('btnUndo').disabled = state.undoStack.length === 0;
    var tb = $('btnToggleBefore');
    if (tb) {
      if (state.togglePair && state.togglePair.before !== state.togglePair.after) {
        tb.hidden = false;
        tb.textContent = state.toggleView === 'before' ? '치환 후 보기' : '치환 전 보기';
      } else { tb.hidden = true; }
    }
    renderScore();
    renderLiveRisk();
    renderHighlight();
    renderFindings();
    renderDiff();
    updatePackSuggestion(editor.value);
  }

  function rescan(opts) {
    opts = opts || {};
    var text = editor.value;
    state.showAllFindings = false;
    state.findings = text.trim() ? scanText(text, state.pack) : [];
    if (!opts.keepAI) {
      locateAiFindings(text);
    } else {
      locateAiFindings(text);
    }
    state.scanned = true;
    state.lastScanAt = nowLabel().slice(11);
    if (state.selectedKey) {
      var still = activeAll().some(function (f) { return f.key === state.selectedKey; });
      if (!still) state.selectedKey = null;
    }
    render();
  }

  function selectFinding(key) {
    state.selectedKey = key;
    renderHighlight();
    // 카드 active 토글 (렌더 없이 클래스만 갱신)
    var cards = document.querySelectorAll('.finding');
    for (var i = 0; i < cards.length; i++) {
      var on = cards[i].getAttribute('data-card-key') === key;
      cards[i].classList.toggle('active', on);
      if (on) {
        try { cards[i].scrollIntoView({ block: 'center' }); } catch (e) { cards[i].scrollIntoView(); }
      }
    }
  }

  /* ── 팩 탭 ──────────────────────────────── */
  function renderPackTabs() {
    var box = $('packTabs');
    var html = '';
    Object.keys(PACKS).forEach(function (p) {
      html += '<button type="button" class="pack-tab' + (state.pack === p ? ' active' : '') + '" role="tab" aria-selected="' + (state.pack === p) + '" data-pack="' + escapeHtml(p) + '">' + escapeHtml(PACKS[p].label) + '<span class="cnt">' + packRuleCount(p) + '</span></button>';
    });
    box.innerHTML = html;
    $('packDesc').textContent = PACKS[state.pack].desc + ' · 적용 규칙 ' + packRuleCount(state.pack) + '개';
    updateChecklistVisibility();
  }
  function setPack(pack, opts) {
    if (!Object.prototype.hasOwnProperty.call(PACKS, pack)) return;
    state.pack = pack;
    state.dismissed = {};
    state.selectedKey = null;
    state.showAllFindings = false;
    state.aiFindings = []; state.aiSummary = ''; state.aiError = '';
    clearAiResult();
    renderPackTabs();
    if (editor.value.trim()) rescan(); else render();
  }

  /* ── 샘플 ───────────────────────────────── */
  function loadSample(key) {
    if (!Object.prototype.hasOwnProperty.call(SAMPLES, key)) return;
    var s = SAMPLES[key];
    if (!s) return;
    state.pack = s.pack;
    state.dismissed = {};
    state.selectedKey = null;
    state.applied = [];
    state.undoStack = [];
    state.togglePair = null; state.toggleView = 'after'; state.showAllFindings = false;
    state.aiFindings = []; state.aiSummary = ''; state.aiError = '';
    clearAiResult();
    var dpp = $('diffPanel'); if (dpp) dpp.classList.remove('open');
    editor.value = s.text;
    state.baselineText = s.text;
    state.filter = 'all';
    setFilterButtons();
    renderPackTabs();
    rescan();
    showToast('샘플 "' + s.label + '"을 불러와 즉시 검수했습니다.');
  }

  function resetAll() {
    editor.value = '';
    state.findings = []; state.aiFindings = []; state.aiSummary = ''; state.aiError = '';
    state.dismissed = {}; state.selectedKey = null; state.baselineText = '';
    state.applied = []; state.undoStack = []; state.scanned = false; state.lastScanAt = null; state.allowSuppressed = 0;
    state.reviewed = false; state.suppressed = null; state.truncated = null;
    state.togglePair = null; state.toggleView = 'after'; state.showAllFindings = false;
    state.filter = 'all'; setFilterButtons();
    $('customWords').value = '';
    $('clientName').value = ''; $('mediaName').value = '';
    if ($('channelName')) $('channelName').value = '';
    if ($('reviewNo')) $('reviewNo').value = '';
    var dp = $('diffPanel'); if (dp) dp.classList.remove('open');
    clearAiResult();
    $('aiStatus').textContent = '';
    render();
    updateChannelHint();
    showToast('초기화했습니다.');
  }

  function setFilterButtons() {
    /* 지적 카드 필터(#filterTabs)만 대상 — 일괄 검수 필터(.batch-filters .filter-btn)와 같은 클래스를 쓰므로 범위를 좁힌다 */
    var btns = document.querySelectorAll('#filterTabs .filter-btn');
    for (var i = 0; i < btns.length; i++) btns[i].classList.toggle('active', btns[i].getAttribute('data-filter') === state.filter);
  }

  /* ── 업종 자동 감지 제안: 현재 탭과 다른 업종 어휘가 뚜렷하게 많으면 1줄 배너로 전환 제안 ── */
  function detectOtherPack(text) {
    if (!text || text.length < 15) return null;
    var scores = {};
    Object.keys(PACK_HINTS).forEach(function (pk) {
      var ks = PACK_HINTS[pk], seen = {}, n = 0;
      for (var i = 0; i < ks.length; i++) { var k = ks[i]; if (!seen[k] && text.indexOf(k) >= 0) { seen[k] = 1; n++; } }
      scores[pk] = n;
    });
    var best = null, bestScore = 0;
    Object.keys(scores).forEach(function (pk) { if (pk !== state.pack && scores[pk] > bestScore) { best = pk; bestScore = scores[pk]; } });
    if (!best || bestScore < 3) return null;
    if (bestScore <= (scores[state.pack] || 0)) return null;
    return { pack: best, score: bestScore };
  }
  function updatePackSuggestion(text) {
    var box = $('packSuggest'); if (!box) return;
    var hit = (state.scanned && text && text.trim()) ? detectOtherPack(text) : null;
    if (!hit || !PACKS[hit.pack]) {
      if (!box.hidden) { box.hidden = true; box.innerHTML = ''; box.removeAttribute('data-pack'); }
      return;
    }
    var label = PACKS[hit.pack].label;
    box.innerHTML = '<span><b>' + escapeHtml(label) + '</b> 문구로 보입니다</span>' +
      '<button type="button" class="text-btn" data-switch-pack="' + escapeHtml(hit.pack) + '">' + escapeHtml(label) + ' 탭으로 전환 →</button>';
    box.setAttribute('data-pack', hit.pack);
    box.hidden = false;
  }

  /* ── BYOK (Gemini / OpenAI) ─────────────── */
  /* 모델 이름은 자주 바뀌고 종료된다(Gemini 2.0 Flash 2026-06-01 종료, 2.5는 신규 키에 막힘, gpt-4o-mini 2027-01-14 종료 예정).
     빈칸이면 키로 모델 목록을 받아 고른다. 아래 값은 목록 조회가 안 될 때만 쓰는 마지막 후보다. */
  var PROVIDER_DEFAULTS = { gemini: '', openai: '' };
  var MODEL_CACHE = {};
  function pickModel(provider, key) {
    var typed = ($('aiModel').value || '').trim();
    if (typed) return Promise.resolve(typed);
    var ck = provider + ':' + key.slice(-6);
    if (MODEL_CACHE[ck]) return Promise.resolve(MODEL_CACHE[ck]);
    var req = provider === 'openai'
      ? fetch('https://api.openai.com/v1/models', { headers: { 'Authorization': 'Bearer ' + key } })
      : fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } });
    return req.then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) throw new Error((provider === 'openai' ? 'OpenAI' : 'Gemini') + ' 모델 목록 오류: ' + ((data.error && data.error.message) || ('HTTP ' + res.status)));
        var names = provider === 'openai'
          ? (data.data || []).map(function (m) { return m.id; }).filter(function (id) { return /^(gpt|o\d)/.test(id) && !/(audio|realtime|tts|transcribe|image|search|embedding|instruct|deep-research|codex|computer-use|-pro\b|moderation)/.test(id); })
          : (data.models || []).filter(function (m) { return (m.supportedGenerationMethods || []).indexOf('generateContent') !== -1; })
              .map(function (m) { return String(m.name).replace(/^models\//, ''); })
              .filter(function (id) { return /^gemini/.test(id) && !/(embedding|image|tts|audio|live|exp)/.test(id); });
        if (!names.length) throw new Error('이 키로 쓸 수 있는 모델이 없습니다. 모델 이름을 직접 적어 주세요.');
        /* 싸고 빠른 쪽 우선: flash/mini → 미리보기(preview) 아닌 것 → 이름 사전순 마지막(대개 최신) */
        function score(id) { return (/(flash|mini|luna)/.test(id) ? 0 : 10) + (/preview/.test(id) ? 5 : 0) + (/lite|nano/.test(id) ? 1 : 0); }
        names.sort(function (a, b) { return score(a) - score(b) || (a < b ? 1 : -1); });
        MODEL_CACHE[ck] = names[0];
        $('aiModel').placeholder = '자동: ' + names[0];
        return names[0];
      });
    });
  }

  function buildAIPrompt(text, pack) {
    var local = activeLocal().slice(0, 30).map(function (f) { return '- [' + f.sev + '] ' + f.match + ' (' + f.title + ')'; }).join('\n');
    var clipText = text.length > 6000 ? text.slice(0, 6000) + '\n...(이하 생략)' : text;
    return [
      '당신은 한국 의료광고·화장품·건강기능식품 표시광고 규제 검토 보조자입니다. 법률 자문이 아니라 게시 전 참고용 위반 소지 점검을 합니다.',
      '업종 팩: ' + PACKS[pack].label + ' (' + PACKS[pack].desc + ')',
      '기준 법령(' + (VER.date || '버전 날짜 미상') + ' 규칙 기준): 의료법 제56조·제57조·제27조 제3항(환자 유인)·제89조·제64조, 의료법 시행령 제23조, 화장품법 제13조·제14조·제37조, 식품표시광고법 제8조·제9조·제10조·제26조·제27조, 표시광고법 제3조.',
      '아래 광고 문구에서 로컬 규칙 엔진이 이미 잡은 항목(중복 지적 금지) 외에, 문맥으로만 판단되는 위반 소지(우회 비교, 은근한 과장, 후기·체험담 암시, 부작용 누락, 단정적 효과 표현 등)를 찾아 주세요.',
      '반드시 입력 문구에 그대로 존재하는 "quote"만 제시하세요(원문 부분 문자열, 최대 80자). 없으면 빈 배열로 두세요.',
      '조문 번호가 불확실하면 "확인 필요"라고 적고 지어내지 마세요.',
      '',
      '[로컬 엔진이 이미 잡은 항목]',
      local || '(없음)',
      '',
      '[검수할 광고 문구]',
      '"""',
      clipText,
      '"""',
      '',
      '아래 JSON 객체 하나만 출력하세요(코드펜스·설명 금지):',
      '{"summary":"전체 문맥 검토 요약 2~3문장", "findings":[{"quote":"입력 문구의 정확한 부분 문자열", "severity":"fatal|warn|info", "category":"유형", "title":"짧은 제목", "law":"근거 조문 또는 확인 필요", "guide":"이유와 수정 방향", "rewrite":"클릭 한 번으로 바꿀 안전 문구(선택, 없으면 빈 문자열)"}]}'
    ].join('\n');
  }

  function extractJson(text) {
    if (!text) throw new Error('AI 응답이 비어 있습니다.');
    var s = String(text).trim();
    s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
    try { return JSON.parse(s); } catch (e1) { /* fallthrough */ }
    var startObj = s.indexOf('{'), startArr = s.indexOf('[');
    var start = startObj === -1 ? startArr : (startArr === -1 ? startObj : Math.min(startObj, startArr));
    var end = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'));
    if (start !== -1 && end > start) {
      var sub = s.slice(start, end + 1);
      try { return JSON.parse(sub); } catch (e2) { /* fallthrough */ }
    }
    throw new Error('AI 응답을 JSON으로 해석하지 못했습니다.');
  }

  function normalizeAIResponse(parsed) {
    var obj = (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : (Array.isArray(parsed) ? { findings: parsed } : {});
    var items = obj.findings || obj.results || obj.issues || obj.violations || [];
    if (!Array.isArray(items)) items = [];
    var summary = aiStr(obj.summary || obj.overall || obj.요약 || '', 800);
    var mapped = [];
    for (var i = 0; i < items.length && i < 40; i++) {
      var it = (items[i] && typeof items[i] === 'object' && !Array.isArray(items[i])) ? items[i] : {};
      var quote = aiStr(it.quote || it.text || it.phrase || '', 200);
      if (!quote) continue;
      var sv = aiStr(it.severity || it.level || 'warn', 20).toLowerCase();
      var sev = 'warn';
      if (/fatal|critical|high|치명|심각/.test(sv)) sev = 'fatal';
      else if (/info|low|minor|권장|경미/.test(sv)) sev = 'info';
      var rewrite = aiStr(it.rewrite || it.suggestion || it.fix || '', 300);
      mapped.push({
        key: 'AI::' + quote.slice(0, 80),
        ruleId: 'AI', cat: aiStr(it.category, 60) || 'AI 문맥', sev: sev, source: 'ai',
        title: aiStr(it.title, 120) || '문맥상 위반 소지',
        law: aiStr(it.law, 180) || 'AI 문맥 판단 — 조문은 원문 확인 필요',
        guide: aiStr(it.guide || it.reason || '', 600),
        match: quote.slice(0, 120), quote: quote,
        start: -1, end: -1,
        suggestions: rewrite ? [rewrite.slice(0, 200)] : [],
        append: null, isMissing: false
      });
    }
    return { summary: summary, findings: mapped };
  }

  function callGemini(model, key, prompt) {
    var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },   /* URL 쿼리에 키를 넣으면 기록·리퍼러에 남는다 */
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.1, responseMimeType: 'application/json', maxOutputTokens: 8192 }
      })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          var msg = (data.error && data.error.message) || ('HTTP ' + res.status);
          if (res.status === 404) msg += ' — 이 키로 쓸 수 없는 모델입니다. 모델 칸을 비우면 쓸 수 있는 모델을 자동으로 고릅니다.';
          if (res.status === 429) msg += ' — 무료 한도를 넘었습니다. 잠시 뒤 다시 시도하세요.';
          throw new Error('Gemini API 오류: ' + msg);
        }
        if (data.promptFeedback && data.promptFeedback.blockReason) throw new Error('Gemini가 안전 필터로 요청을 막았습니다(' + data.promptFeedback.blockReason + '). 의료 문구는 종종 막히니 OpenAI로 바꿔 보세요.');
        var cand = data.candidates && data.candidates[0];
        var parts = cand && cand.content && cand.content.parts;
        var text = parts ? parts.map(function (p) { return p.thought ? '' : (p.text || ''); }).join('') : '';
        if (cand && cand.finishReason && cand.finishReason !== 'STOP' && !text) throw new Error('Gemini 응답이 비었습니다(' + cand.finishReason + '). 문구를 줄이거나 다른 모델로 시도하세요.');
        if (cand && cand.finishReason === 'MAX_TOKENS') text = text + '\n';   /* extractJson이 잘린 JSON을 감지해 오류로 알린다 */
        return text;
      });
    });
  }

  function callOpenAI(model, key, prompt, noTemp) {
    var body = { model: model, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: prompt }] };
    if (!noTemp && !/^(gpt-[5-9]|o\d)/.test(model)) body.temperature = 0.1;
    return fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
      body: JSON.stringify(body)
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          var msg = (data.error && data.error.message) || ('HTTP ' + res.status);
          if (!noTemp && body.temperature !== undefined && /temperature/i.test(msg)) return callOpenAI(model, key, prompt, true);
          if (res.status === 401) msg += ' — 키가 틀렸거나 다른 제공자의 키입니다.';
          if (res.status === 404) msg += ' — 이 키로 쓸 수 없는 모델입니다. 모델 칸을 비우면 자동으로 고릅니다.';
          throw new Error('OpenAI API 오류: ' + msg);
        }
        var ch = data.choices && data.choices[0];
        if (ch && ch.message && ch.message.refusal) throw new Error('OpenAI가 답을 거절했습니다: ' + ch.message.refusal);
        if (ch && ch.finish_reason === 'length') throw new Error('OpenAI 응답이 길이 제한으로 잘렸습니다. 문구를 나눠서 검수하세요.');
        return (ch && ch.message && ch.message.content) || '';
      });
    });
  }

  function setAiError(msg) {
    state.aiError = msg || '';
    var el = $('aiError');
    if (msg) { el.textContent = msg; el.style.display = 'block'; }
    else { el.textContent = ''; el.style.display = 'none'; }
  }

  function runAIScan() {
    if (state.aiBusy) return;
    var text = editor.value;
    var provider = $('aiProvider').value;
    var key = ($('aiKey').value || '').trim();
    setAiError('');
    if (!text.trim()) { setAiError('먼저 검수할 문구를 입력하세요.'); return; }
    if (!key) { setAiError('API 키를 입력하세요. 키 없이도 로컬 룰 엔진 검수는 정상 동작합니다.'); return; }
    if (!state.scanned) rescan();
    state.aiBusy = true;
    $('aiStatus').textContent = 'AI 문맥 검수 중…';
    $('btnAI').disabled = true;
    var t0 = Date.now();
    var prompt = buildAIPrompt(text, state.pack);
    var p = pickModel(provider, key).then(function (model) {
      $('aiStatus').textContent = 'AI 문맥 검수 중… (' + model + ')';
      return provider === 'openai' ? callOpenAI(model, key, prompt) : callGemini(model, key, prompt);
    });
    p.then(function (raw) {
      var parsed = extractJson(raw);
      var norm = normalizeAIResponse(parsed);
      state.aiFindings = norm.findings;
      state.aiSummary = norm.summary;
      locateAiFindings(editor.value);
      $('aiStatus').textContent = 'AI 검수 완료 · ' + norm.findings.length + '건 · ' + ((Date.now() - t0) / 1000).toFixed(1) + 's';
      rescan();
      showToast('AI 문맥 검수 결과 ' + norm.findings.length + '건을 반영했습니다.');
    }).catch(function (err) {
      var msg = (err && err.message) ? err.message : String(err);
      if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) msg = '네트워크 요청에 실패했습니다. API 키·모델명·인터넷 연결과 해당 제공자의 브라우저 호출 허용 여부를 확인하세요. (' + msg + ')';
      setAiError(msg);
      $('aiStatus').textContent = 'AI 검수 실패';
    }).then(function () {
      state.aiBusy = false;
      $('btnAI').disabled = false;
    });
  }

  /* ── 리포트 (공식 제출·결재용 A4 리포트) ───────────────── */
  function fnv1aHex(s) {
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; }
    return ('00000000' + h.toString(16).toUpperCase()).slice(-8);
  }
  function reportSerial(text, pack) {
    var d = nowLabel().slice(0, 10).replace(/-/g, '');
    return 'AC-' + d + '-' + fnv1aHex(String(pack) + '|' + String(text || '')).slice(0, 6);
  }
  function buildReportHTML() {
    var text = editor.value;
    var active = activeAll();
    var score = computeScore(active);
    var g = gradeOf(score, active.length);
    var sevLabel = function (f) { return f.source === 'ai' ? ('AI ' + SEV[f.sev].label) : SEV[f.sev].label; };
    var sorted = active.slice().sort(function (a, b) {
      var r = SEV[a.sev].rank - SEV[b.sev].rank; if (r !== 0) return r;
      return (a.start || 0) - (b.start || 0);
    });
    var rows = '';
    if (!sorted.length) {
      rows = '<tr><td colspan="6" style="text-align:center">탐지된 위험 표현이 없습니다.</td></tr>';
    } else {
      sorted.forEach(function (f, i) {
        var expr = f.isMissing ? ('(문서 누락) ' + escapeHtml(f.title)) : ('&ldquo;' + escapeHtml(f.match) + '&rdquo;');
        var fix = (f.suggestions && f.suggestions.length) ? ('제안: ' + escapeHtml(f.suggestions[0])) : '';
        rows += '<tr><td>' + (i + 1) + '</td><td class="sev ' + (f.source === 'ai' ? 'ai' : f.sev) + '">' + sevLabel(f) + '</td><td>' + expr + '</td><td>' + escapeHtml(f.law) + '</td><td>' + escapeHtml(f.guide) + (fix ? '<br><b>' + fix + '</b>' : '') + '</td><td>' + escapeHtml(f.cat) + '</td></tr>';
      });
    }
    var appliedHtml = '';
    if (state.applied.length) {
      appliedHtml = '<h2>적용한 수정 내역 (' + state.applied.length + '건)</h2><ol class="r-list">';
      state.applied.slice(0, 40).forEach(function (a) {
        appliedHtml += '<li><del>' + escapeHtml(a.before) + '</del> → <ins style="text-decoration:none;font-weight:700">' + escapeHtml(a.after) + '</ins></li>';
      });
      appliedHtml += '</ol>';
    }
    var aiHtml = '';
    if (state.aiSummary) aiHtml = '<h2>AI 문맥 검수 요약 (BYOK · 참고용)</h2><p style="font-size:11px;margin:0 0 6px">' + escapeHtml(state.aiSummary) + '</p>';
    var client = ($('clientName').value || '').trim();
    var media = ($('mediaName').value || '').trim();
    var counts = { fatal: 0, warn: 0, info: 0, ai: 0 };
    active.forEach(function (f) { if (f.source === 'ai') counts.ai++; counts[f.sev]++; });
    var serial = reportSerial(text, state.pack);
    var html = '';
    html += '<div class="report">';
    html += '<div class="r-head"><div class="r-brand"><div class="r-brand-mark"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 4.6-2.9 8.2-7 10-4.1-1.8-7-5.4-7-10V6l7-3z"/><path d="M8.6 12.2l2.2 2.2 4.6-4.6"/></svg></div><div><div class="r-brand-name">ADCHECK PRO · 광고 문구 사전검수</div><h1>광고 문구 자체점검 리포트</h1></div></div>';
    html += '<div class="r-id">발급번호<b>' + escapeHtml(serial) + '</b>' + escapeHtml(nowLabel()) + '</div></div>';
    html += '<div class="report-sub">' + escapeHtml(PACKS[state.pack].label) + ' 업종 팩 · ' + escapeHtml(VER.date) + ' 법령 기준 · AdCheck 로컬 룰 엔진' + (state.aiFindings.length ? ' + BYOK AI 문맥 검수' : '') + '</div>';
    html += '<div class="r-meta">';
    html += '<div><span>점검 일시</span><b>' + escapeHtml(nowLabel()) + '</b></div>';
    html += '<div><span>업종 팩</span><b>' + escapeHtml(PACKS[state.pack].label) + '</b></div>';
    html += '<div><span>기관·브랜드</span><b>' + (client ? escapeHtml(client) : '—') + '</b></div>';
    html += '<div><span>매체·채널</span><b>' + (media ? escapeHtml(media) : '—') + '</b></div>';
    html += '<div><span>채널</span><b>' + (hasOwn(CHANNEL_LABEL, currentChannel()) ? escapeHtml(CHANNEL_LABEL[currentChannel()]) : '—') + '</b></div>';
    html += '<div><span>심의필 번호</span><b>' + (($('reviewNo') && $('reviewNo').value.trim()) ? escapeHtml($('reviewNo').value.trim()) : '—') + '</b></div>';
    html += '</div>';
    html += '<div class="r-score"><div><div class="r-score-num" style="color:' + g.color + '">' + score + '</div><div class="r-score-label">위험도 / 100</div></div>';
    html += '<div style="flex:1;min-width:0"><div class="r-grade" style="color:' + g.color + '">' + g.label + '</div>';
    html += '<div class="r-summary"><div><b>' + counts.fatal + '</b><span>치명</span></div><div><b>' + counts.warn + '</b><span>주의</span></div><div><b>' + counts.info + '</b><span>권장수정</span></div><div><b>' + active.length + '</b><span>총 지적</span></div></div></div>';
    html += '<div style="font-size:10.5px;color:#475569;margin-left:auto;max-width:38%">' + escapeHtml(g.sub) + (counts.ai ? (' · AI 문맥 ' + counts.ai + '건') : '') + '</div></div>';
    html += '<h2>지적사항 상세 (' + active.length + '건)</h2>';
    html += '<table><thead><tr><th style="width:26px">No</th><th style="width:52px">등급</th><th style="width:19%">지적 표현</th><th style="width:24%">근거 법령</th><th>수정 가이드</th><th style="width:70px">유형</th></tr></thead><tbody>' + rows + '</tbody></table>';
    html += aiHtml;
    html += appliedHtml;
    html += '<h2>검수 기준 문구 (현재 본문)</h2>';
    html += '<div class="r-text">' + (text.trim() ? escapeHtml(text) : '(본문 없음)') + '</div>';
    html += '<div class="r-sign"><div><b>검수 담당</b>자체 점검 · 자동 진단 기기록</div><div><b>결재 · 확인</b>기관명 / 담당자 서명</div></div>';
    html += '<div class="r-disclaimer"><b>면책 고지 · 반드시 확인하세요</b>이 리포트는 게시 전 위험 요소를 미리 확인하기 위한 <b>사전 참고용 자동 진단 결과</b>이며, 「변호사법」상 법률 자문이나 의료법 제57조에 따른 의료광고 자율심의기구의 사전심의를 대체하지 않습니다. 규칙 기반 탐지는 문맥을 완전히 반영하지 못하므로 과탐(오탐)과 미탐이 모두 있을 수 있습니다. 검수 결과는 적법성·심의 통과를 보증하지 않으며, 광고 게재 여부의 최종 판단과 그에 따른 행정처분·분쟁 등 모든 책임은 게시자에게 있습니다. 의료광고는 심의 대상 매체인 경우 사전심의를 받고 심의필 번호를 표시해야 합니다. 제재 수준: ' + escapeHtml(PACKS[state.pack].sanction) + '</div>';
    html += '<div class="r-foot"><span>AdCheck — 브라우저 로컬 검수 · 정적 사이트 (입력 문구 서버 전송 없음) · 발급번호 ' + escapeHtml(serial) + '</span><span>법령 기준일 ' + escapeHtml(VER.date) + ' · ' + escapeHtml(VER[state.pack] || '') + '</span></div>';
    html += '</div>';
    return html;
  }

  function openReport() {
    if (!editor.value.trim()) { showToast('먼저 검수할 문구를 입력하세요.'); return; }
    if (!state.scanned) rescan();
    var html = buildReportHTML();
    $('reportBody').innerHTML = html;
    $('printArea').innerHTML = html;
    $('reportOverlay').classList.add('open');
    document.body.classList.add('modal-open');
  }
  function closeReport() { $('reportOverlay').classList.remove('open'); document.body.classList.remove('modal-open'); }

  /* ── 이벤트 연결 ────────────────────────── */
  var debounceTimer = null;
  editor.addEventListener('input', function () {
    state.togglePair = null; state.toggleView = 'after';
    $('charCount').textContent = editor.value.length.toLocaleString('ko-KR') + '자';
    updateStatCounts();
    if (!editor.value.trim()) {
      state.findings = []; state.scanned = false; state.selectedKey = null; state.showAllFindings = false;
      render();
      return;
    }
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(function () {
      if (!editor.value.trim()) return;
      rescan();
    }, 220);
  });
  editor.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'z' || e.key === 'Z')) {
      if (state.undoStack.length) { e.preventDefault(); undo(); return; }
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      clearTimeout(debounceTimer);
      if (editor.value.trim()) rescan(); else render();
      showToast('즉시 검수했습니다.');
    }
  });

  $('btnScan').addEventListener('click', function () {
    clearTimeout(debounceTimer);
    if (!editor.value.trim()) { showToast('문구를 입력하세요.'); return; }
    state.baselineText = editor.value;
    rescan();
    showToast('검수 완료 · 지적 ' + activeAll().length + '건');
  });
  $('btnApplyAll').addEventListener('click', applyAllSafe);
  $('btnUndo').addEventListener('click', undo);
  if ($('btnToggleBefore')) $('btnToggleBefore').addEventListener('click', toggleBeforeAfter);
  document.addEventListener('keydown', function (e) {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
    if (e.key !== 'z' && e.key !== 'Z') return;
    var t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return; /* 입력칸은 브라우저 기본 실행 취소 */
    if (state.undoStack.length) { e.preventDefault(); undo(); }
  });
  if ($('btnCopy')) $('btnCopy').addEventListener('click', copyEditorText);
  $('btnDiff').addEventListener('click', function () {
    var panel = $('diffPanel');
    panel.classList.toggle('open');
    if (panel.classList.contains('open')) {
      if (!state.baselineText && editor.value.trim()) state.baselineText = editor.value;
      renderDiff();
      try { panel.scrollIntoView({ block: 'nearest' }); } catch (e) {}
    }
  });
  $('btnReset').addEventListener('click', resetAll);
  $('btnReport').addEventListener('click', openReport);
  $('btnCloseReport').addEventListener('click', closeReport);
  $('btnPrint').addEventListener('click', function () {
    if (!$('printArea').innerHTML) $('printArea').innerHTML = buildReportHTML();
    window.print();
  });
  $('reportOverlay').addEventListener('click', function (e) { if (e.target === this) closeReport(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && $('reportOverlay').classList.contains('open')) closeReport(); });

  $('packTabs').addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('.pack-tab') : null;
    if (!btn) return;
    setPack(btn.getAttribute('data-pack'));
  });
  $('samples').addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('.sample-btn') : null;
    if (!btn) return;
    var key = btn.getAttribute('data-sample');
    if (key === 'agency') {
      /* 대행사 샘플: 멀티라인 원고 8줄을 일괄 검수에 넣고 바로 실행 */
      if (state.pack !== 'hospital') { state.pack = 'hospital'; renderPackTabs(); updateChecklistVisibility(); }
      var bi = $('batchInput');
      if (bi) bi.value = BATCH_SAMPLE;
      runBatch();
      try { var bEl = $('batch'); if (bEl) bEl.scrollIntoView({ block: 'start' }); } catch (e2) {}
      showToast('대행사용 멀티라인 샘플 8줄을 일괄 검수했습니다.');
      return;
    }
    loadSample(key);
  });

  /* ── 카톡·슬랙 보고용 5줄 요약 복사 ── */
  function buildShareSummary() {
    var text = editor.value;
    if (!text.trim()) return '';
    var active = activeAll();
    var score = computeScore(active);
    var g = gradeOf(score, active.length);
    var cnt = { fatal: 0, warn: 0, info: 0 };
    active.forEach(function (f) { if (cnt[f.sev] !== undefined) cnt[f.sev]++; });
    var client = (($('clientName') || {}).value || '').trim();
    var packLabel = (PACKS[state.pack] && PACKS[state.pack].label) || state.pack;
    var worst = null; var sortedPen = active.slice().sort(function (a, b) { return SEV[a.sev].rank - SEV[b.sev].rank; });
    for (var i = 0; i < sortedPen.length; i++) { if (sortedPen[i].penaltyShort || sortedPen[i].penalty) { worst = sortedPen[i]; break; } }
    var fixes = active.slice().sort(function (a, b) { return SEV[a.sev].rank - SEV[b.sev].rank || (a.start || 0) - (b.start || 0); })
      .filter(function (f) { return f.suggestions && f.suggestions.length; }).slice(0, 3)
      .map(function (f) { return '“' + String(f.match || f.title).slice(0, 22) + '” → “' + String(f.suggestions[0]).slice(0, 34) + '”'; });
    return [
      '[AdCheck Pro 광고 문구 검수 요약]',
      '• 업종: ' + packLabel + (client ? (' · 기관: ' + client) : '') + ' · ' + nowLabel().slice(0, 16),
      '• 위험도 ' + score + '/100 (' + g.label + ') · 지적 ' + active.length + '건 (치명 ' + cnt.fatal + ' · 주의 ' + cnt.warn + ' · 권장 ' + cnt.info + ')',
      '• 최대 제재 리스크: ' + (worst ? (worst.penaltyShort || worst.penalty || '') : '없음'),
      '• 핵심 수정안: ' + (fixes.length ? fixes.join(' / ') : '안전 대체안 없음 — 직접 수정 필요')
    ].join('\n');
  }
  if ($('btnShareSummary')) $('btnShareSummary').addEventListener('click', function () {
    if (!editor.value.trim()) { showToast('먼저 검수할 문구를 입력하세요.'); return; }
    if (!state.scanned) rescan();
    copyText(buildShareSummary(), '보고용 5줄 요약을 클립보드에 복사했습니다.');
  });

  /* ── 모바일 하단 액션 바: 메인 버튼을 대신 클릭 ── */
  Array.prototype.forEach.call(document.querySelectorAll('[data-mirror]'), function (mb) {
    mb.addEventListener('click', function () {
      var target = $(mb.getAttribute('data-mirror'));
      if (target) target.click();
    });
  });
  $('customWords').addEventListener('input', function () {
    if (editor.value.trim()) { clearTimeout(debounceTimer); debounceTimer = setTimeout(function () { rescan(); }, 200); }
  });
  $('filterTabs').addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('.filter-btn') : null;
    if (!btn) return;
    state.filter = btn.getAttribute('data-filter');
    state.showAllFindings = false;
    setFilterButtons();
    renderFindings();
  });
  if ($('packSuggest')) $('packSuggest').addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-switch-pack]') : null;
    if (!b) return;
    var pk = b.getAttribute('data-switch-pack');
    if (!Object.prototype.hasOwnProperty.call(PACKS, pk)) return;
    setPack(pk);
    showToast('업종 탭을 ' + PACKS[pk].label + '(으)로 전환해 다시 검수했습니다.');
  });

  // 공통: 제안 적용 / 무시 / 직접 수정
  function findFinding(key) {
    var all = state.findings.concat(state.aiFindings);
    for (var i = 0; i < all.length; i++) if (all[i].key === key) return all[i];
    return null;
  }
  function handleActionClick(e) {
    var t = e.target;
    var card = t.closest ? t.closest('.finding') : null;
    var sugBtn = t.closest ? t.closest('.suggest-btn') : null;
    if (sugBtn) {
      e.stopPropagation();
      var k = sugBtn.getAttribute('data-key'), idx = Number(sugBtn.getAttribute('data-idx')) || 0;
      var f = findFinding(k);
      if (f && f.suggestions && f.suggestions[idx] !== undefined) {
        var sug = sugBtn.getAttribute('data-tone') === 'exp' ? toneVariant(f.suggestions[idx], state.pack) : f.suggestions[idx];
        applyReplacement(f, sug, idx);
      }
      return;
    }
    var copySug = t.closest ? t.closest('.copy-suggest-btn') : null;
    if (copySug) {
      e.stopPropagation();
      var fcs = findFinding(copySug.getAttribute('data-key'));
      if (fcs && fcs.suggestions && fcs.suggestions.length) copyText(toneVariant(fcs.suggestions[0], state.pack), '감성형 대체안을 클립보드에 복사했습니다.');
      return;
    }
    var exceptBtn = t.closest ? t.closest('.except-btn') : null;
    if (exceptBtn) {
      e.stopPropagation();
      var ek = exceptBtn.getAttribute('data-key');
      var fe = findFinding(ek);
      if (!fe || !STORE) return;
      var term = String(fe.match || '').trim().slice(0, 60);
      if (normKey(term).length < 2) { showToast('2글자 이상인 표현만 예외로 등록할 수 있습니다.'); return; }
      var already = STORE.list('terms').filter(function (x) { return x.kind === 'allow' && x.pack === state.pack && normKey(x.term) === normKey(term); })[0];
      if (already) { showToast('이미 허용어로 등록된 표현입니다.'); return; }
      STORE.upsert('terms', { kind: 'allow', term: term, pack: state.pack, note: '심의필 보유' });
      showToast('허용어로 등록했습니다: “' + term + '” — 재검수에서 제외됩니다.');
      if (editor.value.trim()) rescan();
      return;
    }
    var dismissBtn = t.closest ? t.closest('.dismiss-btn') : null;
    if (dismissBtn) {
      e.stopPropagation();
      var dk = dismissBtn.getAttribute('data-key');
      state.dismissed[dk] = true;
      if (state.selectedKey === dk) state.selectedKey = null;
      render();
      showToast('이 항목을 무시했습니다. 결과에서 제외됩니다.');
      return;
    }
    var cToggle = t.closest ? t.closest('.custom-toggle') : null;
    if (cToggle) {
      e.stopPropagation();
      var ck = cToggle.getAttribute('data-key');
      var editBox = null;
      var boxes = document.querySelectorAll('.custom-edit');
      for (var i = 0; i < boxes.length; i++) if (boxes[i].getAttribute('data-edit-for') === ck) editBox = boxes[i];
      if (editBox) {
        editBox.classList.toggle('open');
        if (editBox.classList.contains('open')) { var inp = editBox.querySelector('input'); if (inp) { inp.focus(); inp.select(); } }
      }
      return;
    }
    var cApply = t.closest ? t.closest('.custom-apply') : null;
    if (cApply) {
      e.stopPropagation();
      var ak = cApply.getAttribute('data-key');
      var box = cApply.closest('.custom-edit');
      var input = box ? box.querySelector('input') : null;
      var f2 = findFinding(ak);
      if (f2 && input) {
        var val = input.value;
        if (val === f2.match) { showToast('수정할 문구를 입력하세요.'); return; }
        applyReplacement(f2, val, 0);
      }
      return;
    }
    var moreBtn = t.closest ? t.closest('#btnMoreFindings') : null;
    if (moreBtn) { state.showAllFindings = true; renderFindings(); return; }
    var restoreBtn = t.closest ? t.closest('#btnRestore') : null;
    if (restoreBtn) { state.dismissed = {}; render(); showToast('무시한 항목을 복원했습니다.'); return; }
    if (card) {
      var ck2 = card.getAttribute('data-card-key');
      if (ck2) selectFinding(ck2);
    }
  }
  $('findingList').addEventListener('click', handleActionClick);
  $('findingList').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target && e.target.classList && e.target.classList.contains('finding')) {
      selectFinding(e.target.getAttribute('data-card-key'));
    }
  });
  $('aiResult').addEventListener('click', handleActionClick);
  $('hlBody').addEventListener('click', function (e) {
    var mark = e.target.closest ? e.target.closest('mark.hl') : null;
    if (!mark) return;
    selectFinding(mark.getAttribute('data-key'));
  });

  // AI 패널
  function keySlot(p) { return 'adcheck_ai_key_' + p; }
  function loadKeyFor(p) {
    var k = '';
    try { k = sessionStorage.getItem(keySlot(p)) || ''; } catch (e) {}
    $('aiKey').value = k;
    $('aiRemember').checked = !!k;
  }
  function saveKey() {
    try {
      var p = $('aiProvider').value;
      if ($('aiRemember').checked && $('aiKey').value) sessionStorage.setItem(keySlot(p), $('aiKey').value);
      else sessionStorage.removeItem(keySlot(p));
    } catch (e) {}
  }
  $('aiProvider').addEventListener('change', function () {
    $('aiModel').value = '';
    $('aiModel').placeholder = '비우면 키로 쓸 수 있는 모델을 자동 선택';
    loadKeyFor(this.value);           /* Gemini 키가 OpenAI로 전송되는 사고 방지 */
  });
  /* 로그아웃·계정 전환 시 AI API 키(입력칸·sessionStorage·모델 캐시)를 즉시 정리한다(공용 기기 누수 방지) */
  function clearSecrets() {
    try { $('aiKey').value = ''; if ($('aiRemember')) $('aiRemember').checked = false; } catch (e) {}
    try { Object.keys(sessionStorage).forEach(function (k) { if (k.indexOf('adcheck_ai_key_') === 0) sessionStorage.removeItem(k); }); } catch (e2) {}
    try { Object.keys(MODEL_CACHE).forEach(function (k) { delete MODEL_CACHE[k]; }); } catch (e3) {}
  }
  document.addEventListener('adcheck:auth-changed', function (e) { if (!e.detail || !e.detail.signedIn) clearSecrets(); });
  $('btnAI').addEventListener('click', runAIScan);
  $('aiRemember').addEventListener('change', saveKey);
  $('aiKey').addEventListener('input', saveKey);
  $('aiModel').value = '';
  $('aiModel').placeholder = '비우면 키로 쓸 수 있는 모델을 자동 선택';
  loadKeyFor($('aiProvider').value);

  /* ── 일괄 대량 검수(Batch Mode) ─────────────────────────
     한 줄에 하나(또는 "이름,문구" CSV)를 붙여넣으면 현재 업종 팩으로 전부 검수해 위험도 순으로 정렬한다. */
  var BATCH_SAMPLE = [
    '임플란트 이벤트 배너,12월 개원 이벤트! 임플란트 1+1 오늘만 40% 할인!',
    '국내 최고 의료진이 100% 완치를 보장합니다',
    '시술 후 주의사항과 부작용 가능성을 충분히 설명드립니다',
    '비포&애프터 사진 공개! 수술 전후 비교',
    '가격은 홈페이지 공지사항에서 확인하실 수 있습니다',
    '연예인도 찾는 피부과, 한 번에 성공 보장',
    '예약 변경은 진료일 전날까지 전화로 부탁드립니다',
    '100% 完治 보장 — 無부작용 시술'
  ].join('\n');
  var batchState = { rows: [], ms: 0, pack: null, at: '', filter: 'all', query: '' };
  function batchParse(raw) {
    var lines = String(raw || '').split(/\r?\n/), out = [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].replace(/^\uFEFF/, '').trim();
      if (!line) continue;
      var name = '', text = line;
      var tab = line.indexOf('\t'), comma = line.indexOf(',');
      var sep = tab >= 0 ? tab : -1;
      if (sep < 0 && comma > 0 && comma < 40) sep = comma;
      if (sep > 0) {
        var first = line.slice(0, sep).trim(), rest = line.slice(sep + 1).trim();
        if (rest.length >= 4 && !/[.!?。]$/.test(first)) { name = first.replace(/^"|"$/g, ''); text = rest.replace(/^"|"$/g, ''); }
      }
      out.push({ name: (name || ('#' + (out.length + 1))).slice(0, 120), text: text });
      if (out.length >= 500) break;
    }
    return out;
  }
  /* CSV 파일 파서 — 따옴표·쉼표·줄바꿈이 들어간 셀 지원, 머리글이 있으면 자동 인식 */
  function parseCsvRows(textIn) {
    var s = String(textIn || '').replace(/^\uFEFF/, '');
    var firstLine = s.split(/\r?\n/)[0] || '';
    var delim = ',';
    if (firstLine.indexOf('\t') >= 0 && firstLine.split('\t').length > firstLine.split(',').length) delim = '\t';
    var rows = [], row = [], cur = '', inQ = false;
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (inQ) {
        if (ch === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else inQ = false; }
        else cur += ch;
      } else if (ch === '"' && cur === '') inQ = true;
      else if (ch === delim) { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && s[i + 1] === '\n') i++;
        row.push(cur); cur = '';
        if (row.length > 1 || String(row[0]).trim()) rows.push(row);
        row = [];
      } else cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); if (row.length > 1 || String(row[0]).trim()) rows.push(row); }
    return rows;
  }
  function csvToBatchItems(textIn) {
    var rows = parseCsvRows(textIn);
    if (!rows.length) return [];
    var header = rows[0].map(function (c) { return String(c || '').trim().toLowerCase(); });
    var nameIdx = -1, textIdx = -1, skipHeader = false, i;
    for (i = 0; i < header.length; i++) {
      var h = header[i];
      if (nameIdx < 0 && /^(이름|name|제목|title|라인|상품명)$/.test(h)) { nameIdx = i; skipHeader = true; }
      if (textIdx < 0 && /^(문구|내용|text|원문|카피|copy|문장|광고문구)$/.test(h)) { textIdx = i; skipHeader = true; }
    }
    if (skipHeader) rows = rows.slice(1);
    var out = [];
    for (i = 0; i < rows.length; i++) {
      var cells = rows[i].map(function (c) { return String(c || '').replace(/\s+/g, ' ').trim(); });
      if (!cells.join('').trim()) continue;
      var name = '', txt = '';
      if (textIdx >= 0) { txt = cells[textIdx] || ''; name = nameIdx >= 0 ? (cells[nameIdx] || '') : ''; }
      else if (cells.length >= 2) { name = cells[0]; txt = cells.slice(1).filter(Boolean).join(' '); }
      else txt = cells[0] || '';
      if (!txt) continue;
      out.push({ name: (name || ('#' + (out.length + 1))).slice(0, 120), text: txt.slice(0, 20000) });
      if (out.length >= 500) break;
    }
    return out;
  }
  function scoreFindings(findings) {
    var prod = 1, perRule = {}, active = findings.filter(function (f) { return !f.isMissing; });
    for (var i = 0; i < active.length; i++) {
      var f = active[i], rid = f.ruleId || 'X';
      perRule[rid] = (perRule[rid] || 0) + 1;
      if (perRule[rid] <= 2) prod *= (1 - SEV[f.sev].w);
    }
    var score = Math.round((1 - prod) * 100);
    if (active.length && score < 1) score = 1;
    return Math.max(0, Math.min(100, score));
  }
  function runBatch(itemsOverride) {
    var raw = $('batchInput') ? $('batchInput').value : '';
    var items = Array.isArray(itemsOverride) && itemsOverride.length ? itemsOverride.slice(0, 500) : batchParse(raw);
    var sum = $('batchSummary'), table = $('batchTable');
    if (!items.length) { if (sum) sum.textContent = '검수할 문구를 한 줄에 하나씩 입력하세요 (또는 이름,문구 순서의 CSV).'; if (table) table.innerHTML = ''; batchState.rows = []; return; }
    var pack = state.pack;
    var t0 = (window.performance && performance.now) ? performance.now() : Date.now();
    var rows = [];
    for (var i = 0; i < items.length; i++) {
      var fs = [];
      if (ENGINE) {
        var res = ENGINE.scan(items[i].text, pack, RULES);
        fs = (res.findings || []).map(function (f) { f.source = 'local'; f.append = f.append || null; return f; });
      }
      fs = addCustomFindings(items[i].text, pack, fs, false).findings;   /* 저장된 커스텀 금칙어·허용어도 일괄 적용 */
      var hits = fs.filter(function (f) { return !f.isMissing && (f.sev === 'fatal' || f.sev === 'warn'); });
      var cnt = { fatal: 0, warn: 0, info: 0 };
      fs.forEach(function (f) { if (!f.isMissing && cnt[f.sev] !== undefined) cnt[f.sev]++; });
      var score = scoreFindings(fs);
      var g = gradeOf(score, fs.filter(function (f) { return !f.isMissing; }).length);
      rows.push({ idx: i + 1, name: items[i].name, text: items[i].text, score: score, grade: g, cnt: cnt, hits: hits, top: hits.slice(0, 3).map(function (h) { return h.title; }) });
    }
    var ms = ((window.performance && performance.now) ? performance.now() : Date.now()) - t0;
    rows.sort(function (a, b) { return b.score - a.score || b.cnt.fatal - a.cnt.fatal || a.idx - b.idx; });
    batchState = { rows: rows, ms: ms, pack: pack, at: nowLabel(), filter: 'all', query: '' };
    if ($('batchSearch')) $('batchSearch').value = '';
    var bf = $('batchFilters');
    if (bf) { var fb = bf.querySelectorAll('.filter-btn'); for (var q = 0; q < fb.length; q++) fb[q].classList.toggle('active', fb[q].getAttribute('data-bfilter') === 'all'); }
    renderBatch();
  }
  function batchFilteredRows() {
    var f = batchState.filter || 'all', q = normKey(batchState.query || '');
    return batchState.rows.filter(function (r) {
      if (f === 'fatal' && !(r.cnt.fatal > 0)) return false;
      if (f === 'warn' && !(r.hits.length > 0)) return false;
      if (f === 'safe' && r.hits.length > 0) return false;
      if (q && normKey(r.name + ' ' + r.text).indexOf(q) < 0) return false;
      return true;
    });
  }
  function renderBatch() {
    var rows = batchState.rows, table = $('batchTable'), sum = $('batchSummary');
    if (!table) return;
    if (!rows.length) { table.innerHTML = ''; if (sum) sum.textContent = ''; return; }
    var shown = batchFilteredRows();
    var risky = rows.filter(function (r) { return r.hits.length > 0; }).length;
    var fatalN = rows.filter(function (r) { return r.cnt.fatal > 0; }).length;
    if (sum) sum.textContent = rows.length + '건 검수 · ' + batchState.ms.toFixed(1) + 'ms (건당 ' + (batchState.ms / rows.length).toFixed(2) + 'ms) · 위반 소지 ' + risky + '건(치명 포함 ' + fatalN + '건) · 위험도 순 정렬 · ' + (PACKS[batchState.pack] ? PACKS[batchState.pack].label : batchState.pack) + ' 팩' + (shown.length !== rows.length ? ' · 필터 표시 ' + shown.length + '건' : '');
    if (!shown.length) { table.innerHTML = '<div class="hint" style="padding:10px 2px">조건에 맞는 일괄 검수 결과가 없습니다.</div>'; return; }
    var h = '<table class="batch-table"><thead><tr><th>#</th><th>이름/라인</th><th>위험도</th><th>등급</th><th>치명</th><th>주의</th><th>권장</th><th>주요 지적</th><th></th></tr></thead><tbody>';
    for (var i = 0; i < shown.length; i++) {
      var r = shown[i];
      h += '<tr class="' + (r.cnt.fatal ? 'row-fatal' : (r.hits.length ? 'row-warn' : 'row-safe')) + '"><td>' + (i + 1) + '</td><td><div class="b-name">' + escapeHtml(r.name) + '</div><div class="b-text">' + escapeHtml(r.text.slice(0, 90)) + (r.text.length > 90 ? '…' : '') + '</div></td>';
      h += '<td class="b-score">' + r.score + '</td><td>' + escapeHtml(r.grade.label) + '</td><td>' + r.cnt.fatal + '</td><td>' + r.cnt.warn + '</td><td>' + r.cnt.info + '</td>';
      h += '<td>' + (r.hits.length ? escapeHtml(r.top.join(', ')) + (r.hits.length > 3 ? ' 외 ' + (r.hits.length - 3) + '건' : '') : '—') + '</td>';
      h += '<td><button type="button" class="btn btn-sm batch-load-btn" data-batch-idx="' + r.idx + '">불러오기</button></td></tr>';
    }
    h += '</tbody></table>';
    table.innerHTML = h;
  }
  /* CSV Formula Injection 방어 (OWASP WSTG / USENIX WOOT 2025 'Comma Separated Vulnerabilities'):
     수식 트리거 문자(= + - @ 탭 CR LF 및 전각 ＝＋－＠)로 시작하거나, 공백·제로폭·BOM 뒤에 오는 셀은
     선행 아포스트로피(')를 붙여 스프레드시트가 텍스트로 읽게 하고 항상 큰따옴표로 감싼다. */
  var CSV_FORMULA_LEAD = /^[\s\u200B-\u200D\uFEFF\u00A0\u3000]*[=+\-@＝＋－＠]/;
  function csvCell(v) {
    v = String(v === null || v === undefined ? '' : v).replace(/[\r\n]+/g, ' ');
    if (CSV_FORMULA_LEAD.test(v) || /^[\t\r\n]/.test(v)) v = "'" + v;
    return '"' + v.replace(/"/g, '""') + '"';
  }
  function downloadBatchCsv() {
    if (!batchState.rows.length) { showToast('먼저 일괄 검수를 실행하세요.'); return; }
    /* 현재 필터·검색에 보이는 행만 내보낸다(대행사: '위반 행만' 필터 → 위반 건만 엑셀로). 원래 순번은 유지. */
    var shown = batchFilteredRows();
    if (!shown.length) { showToast('현재 필터에 해당하는 행이 없습니다. 필터를 바꾼 뒤 다시 시도하세요.'); return; }
    var idxOf = {};
    batchState.rows.forEach(function (r, i) { idxOf[r.idx] = i + 1; });
    var lines = ['순번,이름,위험도,등급,치명,주의,권장수정,주요지적,원문'];
    shown.forEach(function (r) {
      lines.push([idxOf[r.idx] || r.idx, r.name, r.score, r.grade.label, r.cnt.fatal, r.cnt.warn, r.cnt.info, r.top.join(' / '), r.text].map(csvCell).join(','));
    });
    var filtered = shown.length !== batchState.rows.length;
    var blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'adcheck-batch-' + nowLabel().replace(/[-: ]/g, '').slice(0, 12) + (filtered ? '-' + (batchState.filter || 'filter') : '') + '.csv';
    document.body.appendChild(a); a.click();
    setTimeout(function () { try { URL.revokeObjectURL(a.href); } catch (e) {} a.remove(); }, 800);
    showToast(shown.length + '건을 CSV로 내려받았습니다.' + (filtered ? ' (현재 필터 적용)' : ''));
  }
  function printBatch() {
    if (!batchState.rows.length) { showToast('먼저 일괄 검수를 실행하세요.'); return; }
    var pk = PACKS[batchState.pack] || { label: batchState.pack };
    var h = '<div class="report"><h1>광고 문구 일괄 검수 리포트</h1><div class="report-sub">' + escapeHtml(pk.label) + ' 업종 팩 · ' + escapeHtml(VER.date) + ' 법령 기준 · ' + batchState.rows.length + '건 · ' + escapeHtml(batchState.at) + '</div>';
    h += '<table><thead><tr><th>#</th><th>이름</th><th>위험도</th><th>등급</th><th>치명</th><th>주의</th><th>주요 지적</th><th>문구</th></tr></thead><tbody>';
    batchState.rows.forEach(function (r, i) {
      h += '<tr><td>' + (i + 1) + '</td><td>' + escapeHtml(r.name) + '</td><td>' + r.score + '</td><td>' + escapeHtml(r.grade.label) + '</td><td>' + r.cnt.fatal + '</td><td>' + r.cnt.warn + '</td><td>' + escapeHtml(r.top.join(', ')) + '</td><td>' + escapeHtml(r.text.slice(0, 200)) + '</td></tr>';
    });
    h += '</tbody></table><div class="r-disclaimer"><b>면책 고지</b>사전 참고용 자동 진단이며 법률 자문이나 의료광고 사전심의를 대체하지 않습니다. 검수 결과의 최종 판단과 게재 책임은 게시자에게 있습니다.</div></div>';
    $('printArea').innerHTML = h;
    window.print();
  }
  /* 파일을 읽어 일괄 검수에 넣는다 — .csv 는 CSV 파서, .txt 는 줄 단위(이름,문구 자동 인식) */
  function loadBatchFile(file) {
    var bi = $('batchInput');
    if (!file || !bi) return;
    if (file.size > 5 * 1024 * 1024) { showToast('파일이 너무 큽니다. (최대 5MB)'); return; }
    var isTxt = /\.txt$/i.test(file.name || '');
    var reader = new FileReader();
    reader.onload = function () {
      var buf = reader.result, txt = '';
      try { txt = new TextDecoder('utf-8', { fatal: true }).decode(buf); }
      catch (e1) { try { txt = new TextDecoder('euc-kr').decode(buf); } catch (e2) { txt = new TextDecoder('utf-8').decode(buf); } }
      var items = isTxt ? batchParse(txt) : csvToBatchItems(txt);
      if (!items.length) items = batchParse(txt);
      if (!items.length) { showToast('파일에서 검수할 문구를 찾지 못했습니다. (한 줄에 하나, 또는 이름,문구 형식)'); return; }
      bi.value = items.map(function (it) { return it.name + ',' + it.text; }).join('\n');
      runBatch(items);
      showToast((isTxt ? 'TXT ' : 'CSV ') + items.length + '건을 불러와 일괄 검수했습니다.');
    };
    reader.readAsArrayBuffer(file);
  }
  function bindBatch() {
    var bi = $('batchInput');
    if (!bi) return;
    $('btnBatch').addEventListener('click', function () { runBatch(); });
    if ($('btnBatchCsv')) $('btnBatchCsv').addEventListener('click', downloadBatchCsv);
    if ($('btnBatchPrint')) $('btnBatchPrint').addEventListener('click', printBatch);
    if ($('btnBatchSample')) $('btnBatchSample').addEventListener('click', function () { bi.value = BATCH_SAMPLE; runBatch(); });
    if ($('batchFile')) $('batchFile').addEventListener('change', function () {
      var file = this.files && this.files[0]; if (!file) return;
      loadBatchFile(file);
      this.value = '';
    });
    /* 드래그 & 드롭: .csv · .txt 파일을 일괄 검수 상자로 끌어다 놓기 */
    var dz = $('batchDrop') || $('batchInput');
    if (dz) {
      var hasFiles = function (e) { try { return e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0; } catch (err) { return false; } };
      dz.addEventListener('dragenter', function (e) { if (!hasFiles(e)) return; e.preventDefault(); dz.classList.add('dragover'); });
      dz.addEventListener('dragover', function (e) { if (!hasFiles(e)) return; e.preventDefault(); try { e.dataTransfer.dropEffect = 'copy'; } catch (err) {} dz.classList.add('dragover'); });
      dz.addEventListener('dragleave', function (e) { if (e.target === dz || !dz.contains(e.relatedTarget)) dz.classList.remove('dragover'); });
      dz.addEventListener('drop', function (e) {
        if (!hasFiles(e)) return;
        e.preventDefault(); dz.classList.remove('dragover');
        var f = e.dataTransfer.files && e.dataTransfer.files[0];
        if (f) loadBatchFile(f);
      });
    }
    var bf = $('batchFilters');
    if (bf) bf.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('.filter-btn') : null; if (!b) return;
      batchState.filter = b.getAttribute('data-bfilter') || 'all';
      var all = bf.querySelectorAll('.filter-btn');
      for (var i = 0; i < all.length; i++) all[i].classList.toggle('active', all[i] === b);
      renderBatch();
    });
    if ($('batchSearch')) $('batchSearch').addEventListener('input', function () { batchState.query = this.value || ''; renderBatch(); });
    if ($('batchTable')) $('batchTable').addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('.batch-load-btn') : null;
      if (!btn) return;
      var idx = Number(btn.getAttribute('data-batch-idx'));
      var row = null;
      for (var i = 0; i < batchState.rows.length; i++) if (batchState.rows[i].idx === idx) row = batchState.rows[i];
      if (!row) return;
      if (PACKS[batchState.pack] && state.pack !== batchState.pack) { state.pack = batchState.pack; state.dismissed = {}; state.selectedKey = null; renderPackTabs(); updateChecklistVisibility(); }
      var dp = $('diffPanel'); if (dp) dp.classList.remove('open');
      editor.value = row.text; state.baselineText = row.text; state.applied = []; state.undoStack = []; state.dismissed = {};
      state.togglePair = null; state.toggleView = 'after'; state.showAllFindings = false;
      rescan();
      try { $('editor').scrollIntoView({ block: 'center' }); } catch (e) {}
      showToast('일괄 검수 결과를 편집기로 불러왔습니다.');
    });
  }

  /* ══════════ 내 작업공간: 이력함 · 커스텀 규칙/허용어 · 브랜드·심의필 프리셋 · 체크리스트 · 채널 가이드 ══════════
     게스트에서는 localStorage(STORE)에만 저장하고, 로그인하면 cloud.js 가 같은 저장소를 클라우드와 동기화한다. */
  var CHANNEL_LABEL = { blog: '네이버 블로그', insta: '인스타그램', store: '스마트스토어', youtube: '유튜브' };
  function hasOwn(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function chanLabel(ch) { return hasOwn(CHANNEL_LABEL, ch) ? CHANNEL_LABEL[ch] : ch; }
  function packLabelOf(p) { return (PACKS[p] && PACKS[p].label) || p; }
  function currentChannel() { var el = $('channelName'); return el ? el.value : ''; }
  function fmtShort(iso) { try { var d = new Date(iso); if (isNaN(d.getTime())) return ''; function p(n) { return (n < 10 ? '0' : '') + n; } return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); } catch (e) { return ''; } }

  /* ── 채널별 톤 가이드 ── */
  var guideChannel = 'blog';
  function setGuideChannel(ch) {
    if (!hasOwn(CHANNEL_LABEL, ch)) ch = 'blog';
    guideChannel = ch;
    var tabs = document.querySelectorAll('#channelTabs .channel-tab');
    for (var i = 0; i < tabs.length; i++) { var on = tabs[i].getAttribute('data-channel') === ch; tabs[i].classList.toggle('active', on); tabs[i].setAttribute('aria-selected', on ? 'true' : 'false'); }
    var panels = document.querySelectorAll('.channel-panel');
    for (var j = 0; j < panels.length; j++) panels[j].classList.toggle('active', panels[j].getAttribute('data-channel-panel') === ch);
  }
  function updateChannelHint() {
    var ch = currentChannel();
    var hint = $('channelActiveHint');
    if (hint) hint.textContent = ch ? ('현재 채널: ' + (chanLabel(ch))) : '채널을 고르면 에디터·리포트에 연동됩니다';
    if (ch) setGuideChannel(ch);
  }

  /* ── 업종별 실전 체크리스트 ── */
  function updateChecklistVisibility() {
    var pack = state.pack;
    var blocks = document.querySelectorAll('.checklist[data-check-pack]');
    for (var i = 0; i < blocks.length; i++) blocks[i].hidden = blocks[i].getAttribute('data-check-pack') !== pack;
    var lbl = $('checklistPackLabel'); if (lbl) lbl.textContent = packLabelOf(pack);
    syncChecklistBoxes();
    updateChecklistProgress();
  }
  function checklistBoxes() { return document.querySelectorAll('.checklist[data-check-pack="' + state.pack + '"] input[type=checkbox]'); }
  function syncChecklistBoxes() {
    if (!STORE) return;
    var checks = STORE.getChecks() || {};
    var all = document.querySelectorAll('.checklist input[type=checkbox][data-chk]');
    for (var i = 0; i < all.length; i++) all[i].checked = !!checks[all[i].getAttribute('data-chk')];
  }
  function updateChecklistProgress() {
    var boxes = checklistBoxes(), n = 0;
    for (var i = 0; i < boxes.length; i++) if (boxes[i].checked) n++;
    var p = $('checklistProgress'); if (p) p.textContent = n + ' / ' + boxes.length + ' 확인';
  }

  /* ── 검수 이력함 ── */
  function historyTitleFor(text, client) {
    var line = String(text || '').split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean)[0] || '';
    line = line.replace(/\s+/g, ' ').slice(0, 40);
    if (client) return (client + ' · ' + (line || packLabelOf(state.pack))).slice(0, 80);
    return line || packLabelOf(state.pack);
  }
  function saveHistoryFromCurrent() {
    if (!STORE) { showToast('로컬 저장소를 사용할 수 없습니다.'); return; }
    var text = editor.value;
    if (!text.trim()) { showToast('먼저 검수할 문구를 입력하세요.'); return; }
    if (!state.scanned) rescan();
    var active = activeAll();
    var score = computeScore(active);
    var g = gradeOf(score, active.length);
    var counts = { fatal: 0, warn: 0, info: 0 };
    active.forEach(function (f) { if (counts[f.sev] !== undefined) counts[f.sev]++; });
    var hasResult = !!(state.baselineText && state.baselineText !== editor.value);
    var orig = hasResult ? state.baselineText : editor.value;
    var resultText = hasResult ? editor.value : '';
    var memo = String(($('histMemo') || {}).value || '').trim().slice(0, 300);
    var tags = String(($('histTags') || {}).value || '').split(/[,，]/).map(function (s) { return s.trim().slice(0, 24); }).filter(Boolean).slice(0, 10);
    var client = String(($('clientName') || {}).value || '').trim().slice(0, 60);
    var media = String(($('mediaName') || {}).value || '').trim().slice(0, 60);
    var rec = {
      pack: state.pack, title: historyTitleFor(orig, client), text: orig.slice(0, 20000), resultText: resultText.slice(0, 20000),
      score: score, grade: g.label, fatal: counts.fatal, warn: counts.warn, info: counts.info, total: active.length,
      memo: memo, tags: tags, client: client, media: media, channel: currentChannel(),
      reviewNo: String(($('reviewNo') || {}).value || '').trim().slice(0, 60)
    };
    var same = STORE.list('history').filter(function (h) { return h.pack === rec.pack && h.text === rec.text && (h.resultText || '') === (rec.resultText || ''); })[0];
    if (same) {
      rec.clientId = same.clientId;
      if (!rec.memo) rec.memo = same.memo;
      if (!rec.tags.length) rec.tags = same.tags;
      STORE.upsert('history', rec);
      showToast('같은 검수 결과가 이미 있어 이력 정보를 갱신했습니다.');
    } else {
      STORE.upsert('history', rec);
      showToast('검수 이력을 저장했습니다. (이력함에서 언제든 복원)');
    }
  }
  function historyMatches(h, q, pack, grade) {
    if (pack !== 'all' && h.pack !== pack) return false;
    if (grade === 'fatal' && !(h.fatal > 0)) return false;
    if (grade === 'warn' && !((h.fatal + h.warn) > 0)) return false;
    if (grade === 'safe' && (h.total > 0)) return false;
    if (q) {
      var hay = normKey([h.title, h.text, h.resultText, h.memo, (h.tags || []).join(' '), h.client, h.media].join(' '));
      if (hay.indexOf(normKey(q)) < 0) return false;
    }
    return true;
  }
  function renderHistory() {
    var box = $('historyList'); if (!box) return;
    var all = STORE ? STORE.list('history') : [];
    var cnt = $('historyCount'); if (cnt) cnt.textContent = all.length ? ('· ' + all.length + '건') : '';
    if (!all.length) {
      box.innerHTML = '<div class="empty-state"><b>아직 저장한 검수 이력이 없습니다</b>검수 화면의 <b>이력 저장</b>을 누르면 원문·점수·메모·태그가 여기에 쌓입니다. 게스트에서는 이 브라우저에만 저장됩니다.</div>';
      return;
    }
    var q = String(($('histSearch') || {}).value || '').trim();
    var pack = ($('histPackFilter') && $('histPackFilter').value) || 'all';
    var grade = ($('histGradeFilter') && $('histGradeFilter').value) || 'all';
    var list = all.filter(function (h) { return historyMatches(h, q, pack, grade); }).sort(function (a, b) { return String(b.createdAt || '').localeCompare(String(a.createdAt || '')); });
    if (!list.length) { box.innerHTML = '<div class="empty-state small"><b>조건에 맞는 이력이 없습니다</b>검색어나 필터를 바꿔 보세요.</div>'; return; }
    var h = '';
    list.forEach(function (it) {
      var gradeCls = it.fatal > 0 ? 'fatal' : ((it.warn > 0) ? 'warn' : 'info');
      h += '<article class="hist-item" data-hist-id="' + escapeHtml(it.clientId) + '">' +
        '<div class="hist-top"><span class="sev-pill ' + gradeCls + '">' + escapeHtml(it.grade || (it.total > 0 ? '주의' : '양호')) + '</span>' +
        '<span class="hist-pack">' + escapeHtml(packLabelOf(it.pack)) + '</span>' +
        '<span class="hist-score">위험도 <b>' + it.score + '</b></span>' +
        '<time class="hist-time">' + escapeHtml(fmtShort(it.createdAt)) + '</time></div>' +
        '<button type="button" class="hist-title" data-hist-load="' + escapeHtml(it.clientId) + '">' + escapeHtml(it.title || historyTitleFor(it.text, it.client)) + '</button>' +
        '<div class="hist-snippet">' + escapeHtml(String(it.resultText || it.text || '').replace(/\s+/g, ' ').slice(0, 110)) + '</div>' +
        '<div class="hist-counts">치명 ' + (it.fatal || 0) + ' · 주의 ' + (it.warn || 0) + ' · 권장 ' + (it.info || 0) + ' · 총 ' + (it.total || 0) + '건' + (it.resultText ? ' · 수정본 포함' : '') + '</div>' +
        ((it.tags && it.tags.length) ? '<div class="hist-tags">' + it.tags.map(function (t) { return '<span class="hist-tag">#' + escapeHtml(t) + '</span>'; }).join('') + '</div>' : '') +
        (it.memo ? '<div class="hist-memo">' + escapeHtml(it.memo) + '</div>' : '') +
        '<div class="hist-actions"><button type="button" class="btn btn-sm btn-accent" data-hist-load="' + escapeHtml(it.clientId) + '">에디터에 복원</button>' +
        '<button type="button" class="btn btn-sm" data-hist-del="' + escapeHtml(it.clientId) + '">삭제</button></div>' +
        '</article>';
    });
    box.innerHTML = h;
  }
  function loadHistory(id) {
    var rec = STORE ? STORE.find('history', id) : null; if (!rec || rec.deleted) return;
    state.dismissed = {}; state.selectedKey = null; state.applied = []; state.undoStack = []; state.aiFindings = []; state.aiSummary = ''; state.aiError = '';
    state.togglePair = null; state.toggleView = 'after'; state.showAllFindings = false;
    clearAiResult();
    if (PACKS[rec.pack]) state.pack = rec.pack;
    renderPackTabs(); updateChecklistVisibility();
    var cur = rec.resultText ? rec.resultText : rec.text;
    var dp = $('diffPanel'); if (dp) dp.classList.remove('open');
    editor.value = cur;
    state.baselineText = (rec.text && rec.text !== cur) ? rec.text : cur;
    if ($('clientName')) $('clientName').value = rec.client || '';
    if ($('mediaName')) $('mediaName').value = rec.media || '';
    if ($('channelName')) $('channelName').value = rec.channel || '';
    if ($('reviewNo')) $('reviewNo').value = rec.reviewNo || '';
    if ($('histMemo')) $('histMemo').value = rec.memo || '';
    if ($('histTags')) $('histTags').value = (rec.tags || []).join(', ');
    updateChannelHint();
    state.filter = 'all'; setFilterButtons();
    rescan();
    if (rec.text && rec.text !== cur) { if (dp) dp.classList.add('open'); renderDiff(); }
    try { var el = $('editor'); if (el) el.scrollIntoView({ block: 'center' }); } catch (e) {}
    showToast('이력을 불러와 에디터에 복원했습니다.');
  }

  /* ── 커스텀 규칙 · 허용어 ── */
  function termChipHtml(t) {
    var kindCls = t.kind === 'allow' ? 'allow' : 'block';
    var scope = t.pack === 'all' ? '모든 업종' : packLabelOf(t.pack);
    return '<span class="term-chip ' + kindCls + '" data-term-id="' + escapeHtml(t.clientId) + '">' +
      '<span class="term-kind">' + (t.kind === 'allow' ? '허용어' : '금칙어') + '</span>' +
      '<b class="term-text">' + escapeHtml(t.term) + '</b>' +
      '<span class="term-scope">' + escapeHtml(scope) + '</span>' +
      '<button type="button" class="term-del" data-term-del="' + escapeHtml(t.clientId) + '" aria-label="' + escapeHtml(t.term) + ' 삭제">×</button></span>';
  }
  function updateDictHint() {
    var el = $('dictHint'); if (!el) return;
    var terms = STORE ? STORE.list('terms') : [];
    var blocks = 0, allows = 0;
    terms.forEach(function (t) { if (t.kind === 'allow') allows++; else blocks++; });
    el.innerHTML = '내 금칙어·허용어 사전(localStorage) — <b>금칙어 ' + blocks + '</b> · <b>허용어 ' + allows + '</b> · <a href="#workspace">사전 관리</a>';
  }
  function renderTerms() {
    updateDictHint();
    var box = $('termList'); if (!box) return;
    var terms = STORE ? STORE.list('terms') : [];
    var blocks = terms.filter(function (t) { return t.kind !== 'allow'; });
    var allows = terms.filter(function (t) { return t.kind === 'allow'; });
    var cnt = $('termCount'); if (cnt) cnt.textContent = terms.length ? ('· ' + terms.length + '개') : '';
    if (!terms.length) { box.innerHTML = '<div class="empty-state small"><b>등록된 커스텀 규칙이 없습니다</b>비어 있으면 기본 331규칙만으로 검수합니다.</div>'; return; }
    var h = '<div class="term-group"><div class="term-group-title">금칙어 <span>' + blocks.length + '</span></div><div class="term-chips">' + (blocks.length ? blocks.map(termChipHtml).join('') : '<span class="hint">없음</span>') + '</div></div>';
    h += '<div class="term-group"><div class="term-group-title">허용어(화이트리스트) <span>' + allows.length + '</span></div><div class="term-chips">' + (allows.length ? allows.map(termChipHtml).join('') : '<span class="hint">없음</span>') + '</div></div>';
    box.innerHTML = h;
  }
  function addTermFromForm() {
    if (!STORE) return;
    var inp = $('termInput'); if (!inp) return;
    var term = String(inp.value || '').trim().slice(0, 60);
    if (!term || !normKey(term).replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD\u180E]/g, '')) { showToast('추가할 단어나 문구를 입력하세요.'); inp.focus(); return; }
    var kind = ($('termKind') && $('termKind').value === 'allow') ? 'allow' : 'block';
    var pack = ($('termPack') && $('termPack').value) || 'all';
    var ex = STORE.list('terms').filter(function (t) { return t.kind === kind && t.pack === pack && normKey(t.term) === normKey(term); })[0];
    if (ex) { showToast('이미 등록된 항목입니다.'); return; }
    inp.value = '';
    STORE.upsert('terms', { kind: kind, term: term, pack: pack, note: '' });
    showToast(kind === 'allow' ? '허용어를 추가했습니다. 이 표현은 지적에서 제외됩니다.' : '커스텀 금칙어를 추가했습니다. 기본 331규칙과 함께 즉시 반영됩니다.');
  }

  /* ── 브랜드 · 심의필 프리셋 ── */
  function renderPresets() {
    var box = $('presetList'); if (!box) return;
    var list = STORE ? STORE.list('presets') : [];
    var cnt = $('presetCount'); if (cnt) cnt.textContent = list.length ? ('· ' + list.length + '개') : '';
    if (!list.length) { box.innerHTML = '<div class="empty-state small"><b>저장된 프리셋이 없습니다</b>자주 쓰는 기관명·심의필 번호·채널을 저장해 두면 한 번에 불러올 수 있습니다.</div>'; return; }
    list.sort(function (a, b) { return String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')); });
    var h = '';
    list.forEach(function (p) {
      h += '<div class="preset-item" data-preset-id="' + escapeHtml(p.clientId) + '">' +
        '<div class="preset-main"><div class="preset-name">' + escapeHtml(p.name) + '</div>' +
        '<div class="preset-meta"><span class="sev-pill info">' + escapeHtml(packLabelOf(p.pack)) + '</span>' +
        (p.client ? ' <span>' + escapeHtml(p.client) + '</span>' : '') +
        (p.reviewNo ? ' · <span>' + escapeHtml(p.reviewNo) + '</span>' : '') +
        (p.channel ? ' · <span>' + escapeHtml(chanLabel(p.channel)) + '</span>' : '') +
        (p.memo ? ' · <span>' + escapeHtml(p.memo) + '</span>' : '') + '</div></div>' +
        '<div class="preset-actions"><button type="button" class="btn btn-sm btn-accent" data-preset-load="' + escapeHtml(p.clientId) + '">불러오기</button>' +
        '<button type="button" class="btn btn-sm" data-preset-del="' + escapeHtml(p.clientId) + '">삭제</button></div></div>';
    });
    box.innerHTML = h;
  }
  function savePresetFromForm() {
    if (!STORE) return;
    var name = String(($('presetName') || {}).value || '').trim().slice(0, 80);
    var client = String(($('presetClient') || {}).value || '').trim().slice(0, 60);
    var pack = ($('presetPack') && $('presetPack').value) || state.pack;
    var reviewNo = String(($('presetReviewNo') || {}).value || '').trim().slice(0, 60);
    var channel = ($('presetChannel') && $('presetChannel').value) || '';
    var memo = String(($('presetMemo') || {}).value || '').trim().slice(0, 200);
    if (!name) name = (client || packLabelOf(pack)) + (channel ? ' · ' + chanLabel(channel) : '');
    var ex = STORE.list('presets').filter(function (p) { return normKey(p.name) === normKey(name); })[0];
    var rec = { name: name, client: client, pack: pack, reviewNo: reviewNo, channel: channel, memo: memo };
    if (ex) rec.clientId = ex.clientId;
    STORE.upsert('presets', rec);
    if ($('presetName')) $('presetName').value = '';
    showToast(ex ? '프리셋을 업데이트했습니다.' : '프리셋을 저장했습니다.');
  }
  function loadPreset(id) {
    var p = STORE ? STORE.find('presets', id) : null; if (!p || p.deleted) return;
    if (PACKS[p.pack] && state.pack !== p.pack) { state.pack = p.pack; state.dismissed = {}; state.selectedKey = null; renderPackTabs(); updateChecklistVisibility(); }
    if ($('clientName')) $('clientName').value = p.client || '';
    if ($('channelName')) $('channelName').value = p.channel || '';
    if ($('reviewNo')) $('reviewNo').value = p.reviewNo || '';
    if (p.channel && hasOwn(CHANNEL_LABEL, p.channel)) setGuideChannel(p.channel);
    updateChannelHint();
    var hint = $('activePresetHint');
    if (hint) {
      hint.hidden = false;
      hint.innerHTML = '<b>적용 중:</b> ' + escapeHtml(p.name) + (p.client ? ' · ' + escapeHtml(p.client) : '') + (p.reviewNo ? ' · 심의필 ' + escapeHtml(p.reviewNo) : '') + (p.channel ? ' · ' + escapeHtml(chanLabel(p.channel)) : '') + (p.memo ? ' · ' + escapeHtml(p.memo) : '');
    }
    if (editor.value.trim()) rescan(); else render();
    showToast('프리셋 "' + p.name + '"을 불러왔습니다.');
  }

  /* ── JSON 백업 · 게스트 초기화 ── */
  function downloadBlob(filename, text, mime) {
    var blob = new Blob([text], { type: mime || 'application/json;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(function () { try { URL.revokeObjectURL(a.href); } catch (e) {} a.remove(); }, 800);
  }
  function exportBackup() {
    if (!STORE) return;
    var data = STORE.exportBackup();
    var stamp = nowLabel().replace(/[-: ]/g, '').slice(0, 12);
    downloadBlob('adcheck-backup-' + stamp + '.json', JSON.stringify(data, null, 1), 'application/json;charset=utf-8');
    showToast('JSON 백업 파일을 내려받았습니다. (이력 ' + STORE.list('history').length + ' · 규칙 ' + STORE.list('terms').length + ' · 프리셋 ' + STORE.list('presets').length + ')');
  }
  function importBackupText(txt) {
    if (!STORE) return null;
    var obj;
    try { obj = JSON.parse(String(txt || '')); } catch (e) { showToast('백업 파일을 읽을 수 없습니다. (JSON 형식 오류)'); return null; }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) { showToast('백업 파일 형식이 올바르지 않습니다.'); return null; }
    var res;
    try { res = STORE.importBackup(obj); }
    catch (e) { showToast('백업 파일을 처리하지 못했습니다. 형식과 크기를 확인하세요.'); return null; }
    renderHistory(); renderTerms(); renderPresets(); syncChecklistBoxes(); updateChecklistProgress();
    if (editor.value.trim()) rescan(); else render();
    showToast('백업을 가져왔습니다. (추가 ' + res.added + ' · 갱신 ' + res.updated + ' · 건너뜀 ' + res.skipped + ')');
    return res;
  }
  function importBackupFile(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { showToast('백업 파일이 너무 큽니다. (최대 5MB)'); return; }
    var reader = new FileReader();
    reader.onload = function () { importBackupText(reader.result); };
    reader.onerror = function () { showToast('백업 파일을 읽지 못했습니다.'); };
    reader.readAsText(file);
  }

  function initWorkspace() {
    if ($('btnSaveHistory')) $('btnSaveHistory').addEventListener('click', saveHistoryFromCurrent);
    if ($('btnSaveHistory2')) $('btnSaveHistory2').addEventListener('click', saveHistoryFromCurrent);
    if ($('historyList')) $('historyList').addEventListener('click', function (e) {
      var t = e.target;
      var del = t.closest ? t.closest('[data-hist-del]') : null;
      if (del) {
        var did = del.getAttribute('data-hist-del');
        if (window.confirm('이 이력을 삭제할까요? (로그인 상태면 다른 기기에서도 삭제됩니다)')) {
          STORE.remove('history', did);
          showToast('이력을 삭제했습니다.');
        }
        return;
      }
      var load = t.closest ? t.closest('[data-hist-load]') : null;
      if (load) { loadHistory(load.getAttribute('data-hist-load')); return; }
      var item = t.closest ? t.closest('.hist-item') : null;
      if (item && !(t.closest && t.closest('button'))) loadHistory(item.getAttribute('data-hist-id'));
    });
    if ($('histSearch')) $('histSearch').addEventListener('input', renderHistory);
    if ($('histPackFilter')) $('histPackFilter').addEventListener('change', renderHistory);
    if ($('histGradeFilter')) $('histGradeFilter').addEventListener('change', renderHistory);

    if ($('btnAddTerm')) $('btnAddTerm').addEventListener('click', addTermFromForm);
    if ($('termInput')) $('termInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); addTermFromForm(); } });
    if ($('termList')) $('termList').addEventListener('click', function (e) {
      var del = e.target.closest ? e.target.closest('[data-term-del]') : null; if (!del) return;
      STORE.remove('terms', del.getAttribute('data-term-del'));
      showToast('규칙을 삭제했습니다. 기본 엔진 기준으로 다시 검수합니다.');
    });

    if ($('btnSavePreset')) $('btnSavePreset').addEventListener('click', savePresetFromForm);
    if ($('btnPresetFill')) $('btnPresetFill').addEventListener('click', function () {
      if ($('presetClient')) $('presetClient').value = ($('clientName') || {}).value || '';
      if ($('presetPack')) $('presetPack').value = state.pack;
      if ($('presetReviewNo')) $('presetReviewNo').value = ($('reviewNo') || {}).value || '';
      if ($('presetChannel')) $('presetChannel').value = currentChannel();
      if ($('presetName') && !$('presetName').value) $('presetName').value = (($('clientName') || {}).value || packLabelOf(state.pack)) + (currentChannel() ? ' · ' + (chanLabel(currentChannel())) : '');
      showToast('현재 입력값을 프리셋 양식에 채웠습니다. 이름을 정하고 저장하세요.');
    });
    if ($('presetList')) $('presetList').addEventListener('click', function (e) {
      var t = e.target;
      var del = t.closest ? t.closest('[data-preset-del]') : null;
      if (del) { STORE.remove('presets', del.getAttribute('data-preset-del')); showToast('프리셋을 삭제했습니다.'); return; }
      var load = t.closest ? t.closest('[data-preset-load]') : null;
      if (load) loadPreset(load.getAttribute('data-preset-load'));
    });

    if ($('btnBackupExport')) $('btnBackupExport').addEventListener('click', exportBackup);
    if ($('backupFile')) $('backupFile').addEventListener('change', function () { var f = this.files && this.files[0]; if (f) importBackupFile(f); this.value = ''; });
    if ($('btnGuestReset')) $('btnGuestReset').addEventListener('click', function () {
      if (window.ADCHECK_CLOUD_API && window.ADCHECK_CLOUD_API.isSignedIn && window.ADCHECK_CLOUD_API.isSignedIn()) { showToast('로그인 중에는 게스트 초기화를 쓸 수 없습니다. 로그아웃 후 이용하세요.'); return; }
      if (!window.confirm('이 브라우저에 저장된 이력·커스텀 규칙·프리셋·체크리스트를 모두 지울까요? (클라우드 데이터는 유지됩니다)')) return;
      STORE.clearAll();
      if ($('histMemo')) $('histMemo').value = '';
      if ($('histTags')) $('histTags').value = '';
      syncChecklistBoxes();
      updateChecklistProgress();
      if (editor.value.trim() && state.scanned) rescan(); else render();   /* 지운 커스텀 규칙·허용어가 결과에 남지 않게 재검수 */
      showToast('게스트 데이터를 초기화했습니다.');
    });
    if ($('btnSaveCustomWords')) $('btnSaveCustomWords').addEventListener('click', function () {
      if (!STORE) { showToast('로컬 저장소를 사용할 수 없습니다.'); return; }
      var words = parseCustomWords();
      if (!words.length) { showToast('저장할 금칙어를 쉼표로 구분해 2자 이상 입력하세요.'); return; }
      var added = 0;
      words.forEach(function (w) {
        var ex = STORE.list('terms').filter(function (x) { return x.kind === 'block' && x.pack === 'all' && normKey(x.term) === normKey(w); })[0];
        if (!ex) { STORE.upsert('terms', { kind: 'block', term: w, pack: 'all', note: '빠른 입력' }, { silent: true }); added++; }
      });
      $('customWords').value = '';
      STORE.emit('terms', 'upsert');   /* 사전 목록·결과 한 번만 갱신 */
      showToast(added ? (added + '개를 금칙어 사전(localStorage)에 저장했습니다.') : '이미 사전에 등록된 단어입니다.');
    });

    /* 체크리스트 */
    var chkCard = $('checklistCard');
    if (chkCard) {
      chkCard.addEventListener('change', function (e) {
        var box = e.target;
        if (!box || !box.getAttribute) return;
        var id = box.getAttribute('data-chk'); if (!id) return;
        STORE.setCheck(id, !!box.checked);
        updateChecklistProgress();
      });
      if ($('btnChecklistReset')) $('btnChecklistReset').addEventListener('click', function () {
        STORE.clearChecks(state.pack); syncChecklistBoxes(); updateChecklistProgress(); showToast('이 업종의 체크를 초기화했습니다.');
      });
    }
    /* 채널 가이드 */
    if ($('channelTabs')) $('channelTabs').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('.channel-tab') : null; if (!b) return;
      setGuideChannel(b.getAttribute('data-channel'));
    });
    if ($('channelCard')) $('channelCard').addEventListener('click', function (e) {
      var s = e.target.closest ? e.target.closest('[data-set-channel]') : null; if (!s) return;
      var ch = s.getAttribute('data-set-channel');
      if ($('channelName')) $('channelName').value = ch;
      updateChannelHint(); setGuideChannel(ch);
      showToast('현재 채널을 ' + chanLabel(ch) + '(으)로 설정했습니다.');
    });
    if ($('channelName')) $('channelName').addEventListener('change', updateChannelHint);

    /* 저장소 변경(로컬 저장·클라우드 동기화) → 화면 갱신 */
    document.addEventListener('adcheck:datachanged', function (e) {
      var t = e.detail && e.detail.table;
      var reason = e.detail && e.detail.reason;
      if (!t || t === 'history') renderHistory();
      if (!t || t === 'terms') { renderTerms(); if (t === 'terms' && reason !== 'clear' && editor.value.trim() && state.scanned) rescan(); }
      if (!t || t === 'presets') renderPresets();
      if (!t && (reason === 'sync' || reason === 'clear' || reason === 'import')) { syncChecklistBoxes(); updateChecklistProgress(); }
      if (!t && reason === 'sync' && editor.value.trim() && state.scanned) rescan();   /* 다른 기기에서 규칙이 바뀌면 즉시 재검수 */
    });
  }

  /* ── 초기화 + 주소 파라미터 딥링크 ─────────────────────────
     ?pack=hospital|cosmetic|supplement  → 해당 업종 팩 선택
     ?sample=skin|dental|cosmetic         → 샘플 로드·즉시 검수
     sessionStorage.adcheck_prefill      → 랜딩 페이지 '빠른 검사'에서 넘긴 문구(로컬에만 저장) */
  function initFromQuery() {
    var q = '';
    try { q = window.location.search || ''; } catch (e) {}
    var params = Object.create(null);
    q.replace(/^\?/, '').split('&').forEach(function (kv) {
      if (!kv) return;
      var eq = kv.indexOf('=');
      var p = eq >= 0 ? [kv.slice(0, eq), kv.slice(eq + 1)] : [kv, ''];
      try {
        var k = decodeURIComponent(p[0]);
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') return;
        params[k] = decodeURIComponent((p[1] || '').replace(/\+/g, ' '));
      } catch (e) {}
    });
    if (params.sample && Object.prototype.hasOwnProperty.call(SAMPLES, params.sample)) { loadSample(params.sample); return; }
    if (params.pack && Object.prototype.hasOwnProperty.call(PACKS, params.pack)) { setPack(params.pack); }
    var prefill = '';
    try { prefill = sessionStorage.getItem('adcheck_prefill') || ''; sessionStorage.removeItem('adcheck_prefill'); } catch (e) {}
    if (prefill && prefill.trim()) {
      editor.value = prefill.slice(0, 20000);
      state.baselineText = editor.value;
      rescan();
      showToast('붙여넣은 문구를 바로 검수했습니다.');
    }
    if (window.location.hash === '#editor') {
      try { var el = document.getElementById('editor'); if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); } } catch (e) {}
    }
  }

  /* 매체 권장 길이 선택 — localStorage 에 기억(기기 로컬 전용) */
  (function initMediaPreset() {
    var sel = $('mediaPreset'); if (!sel) return;
    try { var saved = localStorage.getItem('adcheck_media_preset') || ''; if (Object.prototype.hasOwnProperty.call(MEDIA_LIMITS, saved)) { sel.value = saved; state.mediaPreset = saved; } } catch (e) {}
    sel.addEventListener('change', function () {
      state.mediaPreset = Object.prototype.hasOwnProperty.call(MEDIA_LIMITS, sel.value) ? sel.value : '';
      try { if (state.mediaPreset) localStorage.setItem('adcheck_media_preset', state.mediaPreset); else localStorage.removeItem('adcheck_media_preset'); } catch (e) {}
      updateLenStatus();
    });
  })();

  bindBatch();
  renderPackTabs();
  initWorkspace();
  renderHistory();
  renderTerms();
  renderPresets();
  updateChannelHint();
  updateChecklistVisibility();
  render();
  initFromQuery();

  /* 첫 클릭 지연 방지: 331개 규칙 정규식 컴파일을 유휴 시간에 미리 데워 둔다(화면·결과 변경 없음) */
  (function warmupRules() {
    if (!ENGINE) return;
    var warm = (typeof ENGINE.warmText === 'function') ? ENGINE.warmText() : '사전 점검 문구 100% 최고 완치 보장';
    var run = function () { PACK_ORDER.forEach(function (p) { try { ENGINE.scan(warm, p, RULES); } catch (e) {} }); };
    try { if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 1500 }); else setTimeout(run, 300); }
    catch (e) { setTimeout(run, 300); }
  })();

  window.ADCHECK_APP = {
    exportBackup: exportBackup, importBackupText: importBackupText, importBackupFile: importBackupFile,
    saveHistory: saveHistoryFromCurrent, loadHistory: loadHistory, addTerm: addTermFromForm,
    savePreset: savePresetFromForm, loadPreset: loadPreset,
    renderHistory: renderHistory, renderTerms: renderTerms, renderPresets: renderPresets
  };

  // 테스트/검증용 메타 (읽기 전용 정보)
  window.__ADCHECK_META__ = {
    version: VER,
    totalRuleDefs: RULES.length,
    packRuleCounts: (function () { var o = {}; PACK_ORDER.forEach(function (p) { o[p] = packRuleCount(p); }); return o; })(),
    packOrder: PACK_ORDER.slice(),
    idsUnique: (function () { var seen = {}, dup = 0; RULES.forEach(function (r) { if (seen[r.id]) dup++; seen[r.id] = 1; }); return dup === 0; })(),
    sevCounts: (function () { var c = { fatal: 0, warn: 0, info: 0 }; RULES.forEach(function (r) { c[r.sev] = (c[r.sev] || 0) + 1; }); return c; })(),
    engine: ENGINE ? ENGINE.version : null,
    api: { scanText: scanText, state: state, computeScore: computeScore, loadSample: loadSample, setPack: setPack, copyEditorText: copyEditorText, runBatch: runBatch, batchState: batchState, toneVariant: toneVariant, extractReviewMarks: extractReviewMarks,
      undo: undo, toggleBeforeAfter: toggleBeforeAfter, downloadBatchCsv: downloadBatchCsv, detectOtherPack: detectOtherPack, batchFilteredRows: batchFilteredRows,
      saveHistoryFromCurrent: saveHistoryFromCurrent, loadHistory: loadHistory, addTermFromForm: addTermFromForm, savePresetFromForm: savePresetFromForm, loadPreset: loadPreset,
      exportBackup: exportBackup, importBackupText: importBackupText, parseCsvRows: parseCsvRows, csvToBatchItems: csvToBatchItems, addCustomFindings: addCustomFindings }
  };
})();



