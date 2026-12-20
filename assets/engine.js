/* AdCheck v3 로컬 엔진 (브라우저 로컬, 외부 의존성 없음, 업종 팩 비의존 코어)
   - 정규화: NFKC, 제로폭 문자 제거, 한자→한글 음독 변환(完治→완치, 最高→최고),
             낱자 조합(ㅂㅜ→부, 완ㅊ1→완치), 기호 끼운 음절 결합(국.내.최.고→국내최고),
             우회 표기 결합(완.치→완치), 토큰 치환(100프로→100%, 1OO%→100%, No.1→1위, CURE→완치, 부작용.0→부작용 없음)
   - 원문 위치 지도: 정규화된 문자열에서 찾은 구간을 원문 구간으로 되돌린다(하이라이트·치환은 항상 원문 기준)
   - 문맥 필터: 부정문(보장하지 않습니다), 부재형 메타부정(없다고 단정할 수 없습니다),
             인용 해설("…"라는 표현), 법령 설명문(제56조에 따라 금지됩니다), 규칙별 예외
   - 규칙 유형: regex(단일 패턴) · pair(근접 공출현: 같은 문장 안에서 A와 B가 maxGap 이내에 함께) · missing(문서 누락)
   - 고유 키: 규칙ID@원문위치. 무시(dismiss)용 안정 키는 앱에서 규칙+문구+순번으로 따로 만든다
   - 치환: 문장형 제안은 문장 단위 교체, 구절형 제안은 조사 자동 보정
   브라우저: window.AdCheckEngine / Node: module.exports */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AdCheckEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var HANGUL = /[가-힣]/;
  /* 보이지 않는 형식 문자(제로폭·Bidi 오버라이드/격리·BOM·소프트하이픈 등)와 결합문자(Me/Mn/Mc),
     유니코드 태그 문자(U+E0000–E007F)를 정규화 전에 제거한다. '완\u202E치'·'완\u0301치' 같은
     문자 삽입 우회(Unicode normalization / Bidi spoofing, PortSwigger Top 10 2025 #4)를 무력화한다. */
  var ZW = /[\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFB]|\p{Cf}/u;
  var MARK = /\p{M}/u;
  /* 한자 음독 변환 — 광고에서 섞어 쓰는 흔한 한자(完治·最高·副作用·無 등)를 한글로 정규화 */
  var HANJA = {
    '無': '무', '完': '완', '治': '치', '療': '료', '效': '효', '果': '과', '副': '부', '作': '작', '用': '용',
    '保': '보', '障': '장', '最': '최', '高': '고', '上': '상', '初': '초', '唯': '유', '一': '일', '癌': '암',
    '痛': '통', '症': '증', '美': '미', '白': '백', '皺': '주', '藥': '약', '醫': '의', '院': '원', '糖': '당',
    '尿': '뇨', '血': '혈', '壓': '압', '減': '감', '量': '량', '肥': '비', '滿': '만', '満': '만', '免': '면',
    '疫': '역', '腸': '장', '關': '관', '節': '절', '再': '재', '生': '생', '術': '술', '試': '시', '驗': '험',
    '後': '후', '記': '기', '効': '효', '價': '가', '格': '격', '割': '할', '引': '인', '贈': '증', '品': '품',
    '券': '권', '費': '비', '買': '매', '賣': '매', '贈': '증', '達': '달', '成': '성', '功': '공', '新': '신',
    '技': '기', '特': '특', '許': '허', '國': '국', '內': '내', '外': '외', '第': '제', '號': '호', '的': '적',
    '真': '진', '實': '실', '安': '안', '全': '전', '無': '무', '毒': '독', '消': '소', '炎': '염', '脂': '지',
    '肪': '방', '體': '체', '重': '중', '專': '전', '家': '가', '推': '추', '薦': '천', '認': '인', '證': '증',
    '審': '심', '議': '의', '査': '사', '報': '보', '告': '고', '廣': '광', '警': '경', '稀': '희', '貴': '귀',
    '天': '천', '然': '연', '日': '일', '敏': '민', '感': '감', '毛': '모', '孔': '공'
  };
  var CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  var JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
  var JONG = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';

  /* 우회 표기로 자주 쪼개는 낱말(띄우거나 점·기호를 끼워 넣는 경우).
     기본 28개 + 병·의원/화장품/건기식 광고에서 자주 보이는 표현 58개 추가 */
  var LEXICON = ['완치', '완쾌', '부작용', '후기', '체험', '보장', '기적', '재발', '통증', '당뇨', '혈당', '고혈압',
    '할인', '무료', '최고', '최초', '유일', '명의', '리뷰', '효과', '치료', '흉터', '여드름', '탈모', '무통', '면역력',
    /* 추가 */
    '수술', '시술', '병원', '의원', '치과', '한의원', '피부과', '성형외과', '원장', '전문의', '의사',
    '주사', '레이저', '보톡스', '필러', '임플란트', '교정', '리프팅', '제모', '피부', '재생',
    '안전', '과장', '이벤트', '사은품', '상품권', '할인율', '패키지', '증정', '공짜', '선착순',
    '디톡스', '해독', '항암', '면역', '혈액', '혈관', '관절', '디스크', '비만', '다이어트',
    '지방분해', '가격', '최저가', '보장', '완벽', '최상', '최강', '독보적', '유기농', '천연',
    '기능성', '주름', '미백', '보습', '탄력', '모공', '각질', '피지', '기미', '잡티', '주근깨',
    '효능', '치유', '완화', '개선', '강화', '증진', '배출', '제거', '분해', '억제', '예방',
    '유해균', '유산균', '프로바이오틱스', '홍삼', '비타민', '오메가', '콜레스테롤', '중성지방',
    '부작용', '복용', '섭취', '체중', '감량', '다이어트', '피로', '회복', '활력', '노화'];
  /* 중복 제거 */
  LEXICON = LEXICON.filter(function (w, i, a) { return a.indexOf(w) === i; });

  var SEP = "(?:[ \\t\\u3000.·•*_\\-~/|,ㆍ'\"`^+&♡♥☆★✓✔︎]|\\p{Extended_Pictographic}|\\uFE0F){1,3}";
  var JOSA1 = '(?:이|가|을|를|은|는|도|의|로|으로|와|과|만|께서|께|의)';

  /* ── 1. 정규화 + 위치 지도 ───────────────────────────── */
  /* 위치 지도 셀 생성 — 빠른 경로: ASCII·완성형 한글·호환 자모는 형식문자/결합문자가 아니고 NFKC로도
     바뀌지 않으므로 검사 없이 바로 넣는다(긴 원고에서 문자열.normalize·유니코드 정규식을 글자마다 부르던
     180ms/15k자를 수 ms 수준으로 줄인다). 나머지 문자만 기존과 동일하게 처리한다. */
  function toCells(text) {
    var cells = [];
    for (var i = 0; i < text.length; i++) {
      var c0 = text.charCodeAt(i);
      var ch = text[i];
      if (c0 >= 0x20 && c0 < 0x7F) { cells.push({ c: ch, o: i, oe: i + 1 }); continue; }
      if (c0 >= 0xAC00 && c0 <= 0xD7A3) { cells.push({ c: ch, o: i, oe: i + 1 }); continue; }
      if (c0 === 10 || c0 === 13) {
        /* 문장이 끝나지 않은 줄바꿈은 공백으로 합친다(줄바꿈으로 문장을 쪼개는 우회 방지).
           단, 앞 글자가 . ! ? 따옴표·괄호 닫힘으로 끝나면 진짜 문장 경계이므로 줄바꿈을 유지한다. */
        var prev = '\n';
        for (var bi = cells.length - 1; bi >= 0; bi--) { if (cells[bi].c !== ' ') { prev = cells[bi].c; break; } }
        if (prev !== '\n' && !/[.!?…"'”’)\]]/.test(prev)) {
          cells.push({ c: ' ', o: i, oe: i + 1 });
        } else {
          cells.push({ c: '\n', o: i, oe: i + 1 });
        }
        continue;
      }
      var cp = c0, o = i, oe = i + 1;
      if (c0 >= 0xD800 && c0 <= 0xDBFF && i + 1 < text.length) {
        var c1 = text.charCodeAt(i + 1);
        if (c1 >= 0xDC00 && c1 <= 0xDFFF) { cp = (c0 - 0xD800) * 0x400 + (c1 - 0xDC00) + 0x10000; ch = text.slice(i, i + 2); oe = i + 2; i++; }
      }
      if (cp >= 0xE0000 && cp <= 0xE007F) continue;                                   /* 태그 문자 */
      if (cp >= 0x80 && (ZW.test(ch) || (cp >= 0x300 && MARK.test(ch)))) continue;   /* 형식문자·결합문자 */
      if ((cp >= 0x3131 && cp <= 0x318E)) { cells.push({ c: ch, o: o, oe: oe }); continue; } /* 호환 자모 */
      if (HANJA[ch]) ch = HANJA[ch];
      var n = ch.normalize('NFKC');
      for (var k = 0; k < n.length; k++) cells.push({ c: n[k], o: o, oe: oe });
    }
    return cells;
  }
  function str(cells) { var s = ''; for (var i = 0; i < cells.length; i++) s += cells[i].c; return s; }
  function span(cells, a, b) { return { o: cells[a].o, oe: cells[b - 1].oe }; }

  function composeJamo(cells) {
    var out = [];
    for (var i = 0; i < cells.length; i++) {
      var c = cells[i].c, ci = CHO.indexOf(c);
      var nx = cells[i + 1] && cells[i + 1].c;
      if (ci >= 0 && nx) {
        var vi = JUNG.indexOf(nx);
        /* "ㅊ1", "ㅊl", "ㅊI", "ㅊ|" 같은 숫자·영문으로 모음 흉내 */
        if (vi < 0 && /[1lI|]/.test(nx) && (i === 0 || !/[A-Za-z0-9]/.test(cells[i - 1].c))) vi = JUNG.indexOf('ㅣ');
        if (vi >= 0) {
          var ji = 0, used = 2;
          var n2 = cells[i + 2] && cells[i + 2].c, n3 = cells[i + 3] && cells[i + 3].c;
          if (n2 && JONG.indexOf(n2) > 0 && !(n3 && JUNG.indexOf(n3) >= 0)) { ji = JONG.indexOf(n2); used = 3; }
          out.push({ c: String.fromCharCode(0xAC00 + (ci * 21 + vi) * 28 + ji), o: cells[i].o, oe: cells[i + used - 1].oe });
          i += used - 1;
          continue;
        }
      }
      out.push(cells[i]);
    }
    return out;
  }

  /* 정규식으로 찾은 구간을 다른 글자로 바꾸고, 새 글자는 원래 구간 전체를 가리키게 한다.
     바뀐 구간이 없으면 같은 배열을 그대로 돌려준다(호출부에서 문자열 재구성·다음 패스 낭비를 막음). */
  function replaceCells(cells, re, fn, sIn) {
    var s = sIn === undefined ? str(cells) : sIn;
    var out = null, last = 0, m;
    re.lastIndex = 0;
    while ((m = re.exec(s)) !== null) {
      if (!m[0].length) { re.lastIndex++; continue; }
      var rep = fn(m, s);
      if (rep === null) continue;
      if (out === null) { out = []; for (var i0 = 0; i0 < m.index; i0++) out.push(cells[i0]); }
      else { for (var i = last; i < m.index; i++) out.push(cells[i]); }
      var sp = span(cells, m.index, m.index + m[0].length);
      for (var k = 0; k < rep.length; k++) out.push({ c: rep[k], o: sp.o, oe: sp.oe });
      last = m.index + m[0].length;
    }
    if (out === null) return cells;
    for (var j = last; j < cells.length; j++) out.push(cells[j]);
    return out;
  }

  /* 기호로 한 글자씩 끊어 쓴 음절 결합: 국.내.최.고 → 국내최고, 수.술.후 → 수술후, 노.폐.물 → 노폐물.
     공백은 제외하고 문장부호 계열만 이어 붙인다. 문장 끝(마침표 뒤 공백)은 건드리지 않는다. */
  var SYLLABLE_DOT = /([가-힣])(?:[.·•*_^+\-~\/|&]|\p{Extended_Pictographic}|\uFE0F){1,2}(?=[가-힣])/gu;
  function joinSyllableDots(cells) {
    for (var pass = 0; pass < 8; pass++) {
      var s = str(cells), out = [], last = 0, m, found = false;
      SYLLABLE_DOT.lastIndex = 0;
      while ((m = SYLLABLE_DOT.exec(s)) !== null) {
        found = true;
        for (var i = last; i < m.index; i++) out.push(cells[i]);
        var sp = span(cells, m.index, m.index + m[0].length);
        out.push({ c: m[1], o: sp.o, oe: sp.oe });
        last = m.index + m[0].length;
      }
      if (!found) break;
      for (var j = last; j < cells.length; j++) out.push(cells[j]);
      cells = out;
    }
    return cells;
  }

  /* 우회 표기 결합 — 단어 첫 글자가 나타난 자리에서만 고정(sticky) 정규식을 돌린다.
     기존처럼 단어 100여 개의 전역 정규식을 문장 전체에 각각 돌리면 정규화가 글자 수에 비례해
     느려졌다(15k자에서 수십 ms). 첫 글자 위치만 확인하면 정규식 실행 횟수가 크게 줄어든다. */
  var JOIN_RE = LEXICON.map(function (w) { return new RegExp(w.split('').join('(?:' + SEP + ')?'), 'uy'); });
  var JOIN_JOSA_RE = new RegExp('^' + JOSA1 + '(?![가-힣])');
  function joinRep(word, m, s) {
    if (m[0] === word) return null;                         /* 이미 붙어 있음 */
    var prev = s[m.index - 1];
    if (prev && HANGUL.test(prev)) return null;             /* 보완 치료 → 완치 로 붙이지 않음 */
    var onlySpace = /^\s*$/.test(m[0].replace(new RegExp('[' + word + ']', 'g'), ''));
    if (onlySpace) {                                         /* 띄어쓰기만 끼운 경우는 뒤도 단어 경계여야 함 */
      var rest = s.slice(m.index + m[0].length, m.index + m[0].length + 3);
      if (rest && HANGUL.test(rest[0]) && !JOIN_JOSA_RE.test(rest)) return null;
    } else {
      /* 기호로 끊은 경우에도 뒤 글자가 한글이면 조사 하나일 때만 붙인다(완.치료 → 잘못 합침 방지) */
      var rest2 = s.slice(m.index + m[0].length, m.index + m[0].length + 3);
      if (rest2 && HANGUL.test(rest2[0]) && !JOIN_JOSA_RE.test(rest2)) return null;
    }
    return word;
  }
  function joinObfuscated(cells) {
    var sCur = str(cells);
    for (var r = 0; r < LEXICON.length; r++) {
      var word = LEXICON[r], ch0 = word.charAt(0);
      if (sCur.indexOf(ch0) < 0) continue;                  /* 첫 글자가 없으면 맞을 수 없다 */
      var re = JOIN_RE[r], out = null, last = 0, from = 0, pos;
      while ((pos = sCur.indexOf(ch0, from)) !== -1) {
        re.lastIndex = pos;
        var m = re.exec(sCur);
        if (!m) { from = pos + 1; continue; }
        var rep = joinRep(word, m, sCur);
        if (rep === null) { from = pos + m[0].length; continue; }
        if (out === null) { out = []; for (var i0 = 0; i0 < pos; i0++) out.push(cells[i0]); }
        else { for (var i = last; i < pos; i++) out.push(cells[i]); }
        var sp = span(cells, pos, pos + m[0].length);
        for (var k = 0; k < rep.length; k++) out.push({ c: rep[k], o: sp.o, oe: sp.oe });
        last = pos + m[0].length;
        from = last;
      }
      if (out !== null) {
        for (var j = last; j < cells.length; j++) out.push(cells[j]);
        cells = out; sCur = str(cells);
      }
    }
    return cells;
  }

  var TOKEN_MAPS = [
    /* 한자 단어 → 한글 단어(두 글자 치환): 皺→주름, 肌→피부 */
    [/皺/g, function () { return '주름'; }],
    [/肌/g, function () { return '피부'; }],
    /* 무(無)부작용 → 부작용 없음 */
    [/무\s*부작용/g, function () { return '부작용 없음'; }],
    /* 초성 우회: ㅂㅈㅇ(부작용)·ㅇㅊ(완치)·ㅈㅂ(재발) — 앞뒤가 한글 낱자가 아닐 때만 */
    [/(?<![ㄱ-ㅎㅏ-ㅣ])ㅂㅈㅇ(?![ㄱ-ㅎㅏ-ㅣ])/g, function () { return '부작용'; }],
    [/(?<![ㄱ-ㅎㅏ-ㅣ])ㅇㅊ(?=\s*(?:보장|율|률|사례|가능))/g, function () { return '완치'; }],
    /* 공집합·영 기호: 부작용 Ø·∅ → 부작용 0 (아래 '부작용 0 → 없음'으로 이어짐) */
    [/[ØøØ∅⌀]/g, function () { return '0'; }],
    /* 영문 표기 */
    [/(?<![A-Za-z])whitening(?![A-Za-z])/gi, function () { return '화이트닝'; }],
    /* 숫자 모양 우회: 1OO%·l0O% → 100% */
    [/(?<![0-9A-Za-z])([0-9OoIl]{1,3})\s*%/g, function (m) { return m[1].replace(/[Oo]/g, '0').replace(/[Il]/g, '1') + '%'; }],
    /* 영문 혼용: 100% CURE·HEALING → 100% 완치 */
    [/(?<![A-Za-z])(?:cure[sd]?|healing)(?![A-Za-z])/gi, function () { return '완치'; }],
    [/(?<![A-Za-z])(?:anti[\s-]?aging)(?![A-Za-z])/gi, function () { return '안티에이징'; }],
    /* 100프로·백퍼센트·100 % → 100% / 1 위·1 위 → 1위 */
    [/(?<![가-힣0-9])(?:100|백)\s*(?:프로|퍼센트|퍼)(?![가-힣])/gi, function () { return '100%'; }],
    [/(\d)\s+%/g, function (m) { return m[1] + '%'; }],
    [/(?<![가-힣0-9])(\d)\s+(위|등|회|번|개|명|년|일|주|개월|달|kg|cm)(?![가-힣a-z])/gi, function (m) { return m[1] + m[2]; }],
    /* No.1·넘버원·원탑 → 1위 */
    [/(?<![a-z])no\.?\s*1(?![0-9])|넘버\s*원|원\s*탑(?![가-힣])/gi, function () { return '1위'; }],
    /* 부작용 0·부.작.용.0·부작용 제로·부작용 zero·부작용 X → 부작용 없음 */
    [/(부작용|통증|재발|자극|트러블|흉터|붓기|멍|숙취|출혈|통증|지방|부기)(\s*(?:걱정|우려|위험))?\s*(?:은|는|이|가)?\s*[ \t.·•*_\-~/|,^+]*\s*(?:0\s*%?|0(?![0-9.,일개명회원년])|zero|제로|no|❌|✖|ⓧ|x)(?![가-힣a-z0-9])/gi,
      function (m) { return m[1] + (m[2] || '') + ' 없음'; }],
    /* 단 1도 없·1도 없는 → 전혀 없 */
    [/(?:단\s*)?1\s*도\s*(?=없|안\s|못\s)/g, function () { return '전혀 '; }],
    [/(?:하나\s*도|하나\s*도)\s*(?=(?:없|안\s|못\s))/g, function () { return '전혀 '; }],
    /* 무(無)부작용·노(X) → 부작용 없음 (한자 괄호 표기) */
    [/무\s*\(\s*無\s*\)\s*(부작용|흉터|통증)/g, function (m) { return m[1] + ' 없음'; }],
    [/(부작용|흉터|통증)\s*無/g, function (m) { return m[1] + ' 없음'; }],
    /* XX% 할인 표기 통일: 반값→반값 유지, 50 퍼 → 50% */
    [/(\d)\s*(?:퍼센트|프로|퍼)(?![가-힣])/gi, function (m) { return m[1] + '%'; }]
  ];

  function normalize(text) {
    var cells = toCells(String(text || ''));
    cells = composeJamo(cells);
    cells = joinSyllableDots(cells);
    cells = joinObfuscated(cells);
    cells = joinSyllableDots(cells);
    var sTok = str(cells);
    for (var t = 0; t < TOKEN_MAPS.length; t++) {
      var nextTok = replaceCells(cells, TOKEN_MAPS[t][0], TOKEN_MAPS[t][1], sTok);
      if (nextTok !== cells) { cells = nextTok; sTok = str(cells); }
    }
    return { norm: sTok, cells: cells };
  }

  /* ── 2. 문맥 필터 ─────────────────────────────────────── */
  /* 주장형: 바로 뒤 서술어가 부정이면 지적하지 않는다(완치를 보장하지 않습니다) */
  var CLAUSE_CUT = /[.!?\n,;]|(?:하며|이며|하며|하고|이고|되어|되고|해서|라서|니까|으니|하니|지만|는데)/;
  var NEG_AFTER = /^(?:(?:이|가|은|는|도)?\s*(?:전혀\s*)?없(?:습니다|어요|다|음|으며|는\s*(?:제품|식품|약))|[^.!?\n,;]{0,20}?(?:(?:지|진)\s*(?:는\s*|도\s*)?(?:않|못)|(?:이|가|은|는)\s*(?:전혀\s*)?없(?:습니다|어요|다|음)|(?:수|리)\s*(?:는\s*|도\s*)?없|아니|아닙|않습|않아|않는다|불가|금지|위반|불법|위법|처벌|과태료|제한(?:될|됩)|주의하|조심|삼가|피하|쓰지\s*(?:않|마)|사용할\s*수\s*없|사용하지|하지\s*마|단정할\s*수|장담하지|게시하지|진행하지|드릴\s*수\s*없|말씀드릴\s*수|허용되지|해당하지|어렵|안\s*됩|안\s*되|표방할\s*수\s*없|쓸\s*수\s*없))/;
  /* 부재형(부작용이 없다): 없다 자체가 주장이므로 "…없다고 단정할 수 없다" 같은 메타부정만 걸러낸다 */
  var META_NEG = /^(?:습니다|다|음|어요|는|은)?\s*(?:고|는|다는|다고|단|다는\s*것)?\s*(?:것은?|것이|시술은?|제품은?|치료는?|약은?|수술은?|화장품은?|성분은?|의약품은?|식품은?|문구는?|표현은?)?\s*(?:단정|보장|장담|말씀|약속|아니|아닙|없다|없음|없\s*수|어렵|금지|위반|불가)/;
  var QUOTE_OPEN = '"\'“‘「『《〈';
  var QUOTE_CLOSE = { '"': '"', "'": "'", '“': '”', '‘': '’', '「': '」', '『': '』', '《': '》', '〈': '〉' };
  var QUOTE_CRITIC = /(?:근거가\s*필요|근거\s*없|과장\s*(?:광고|표현)|허위|거짓|문제가?\s*(?:있|됩|될)|위험|해당(?:합|될|됩)|쓰면\s*안|안\s*되)/;
  var META_AFTER_QUOTE = /^\s*(?:이?라는|이란|와|과|같은|등의|은|는|처럼)?\s*(?:같은\s*)?(?:광고\s*)?(?:표현|문구|문장|단어|말|주장|카피|용어)/;

  /* 법령·금지 표현을 설명하는 정보성 문장. 예: "의료법 제56조에 따라 질병 치료 효능을 표방할 수 없습니다." */
  var LAW_CITE = /(?:의료법|화장품법|식품표시광고법|표시광고법|민법|소비자기본법)?\s*제\s*\d+\s*조(?:의\s*\d+)?|(?:의료법|화장품법|식품표시광고법|표시광고법|시행령|시행규칙)\s*(?:상|에\s*따라|에\s*의거)/;
  var LAW_BAN = /(?:금지|불가|위반|할\s*수\s*없|쓸\s*수\s*없|표방할\s*수\s*없|사용할\s*수\s*없|제한(?:된|될|됩)|주의|처벌|과태료|허용되지|해당하지\s*않|어렵|피해야|삼가)/;
  var META_PHRASE = /(?:라는|다는|이란|이라는)\s*(?:표현|문구|문장|단어|카피|말)[은는이가세,]?\s*[^.!?\n]{0,30}?(?:금지|불가|위반|제한|허용되지|쓸\s*수\s*없|사용할\s*수\s*없|표방할\s*수\s*없|쓰면\s*안|써서는\s*안|쓰지\s*말|안\s*되는|주의|조심|피해야|삼가|거짓|사실이\s*아니|틀린|잘못된|오해)|(?:표현|문구|단어|용어)\s*(?:은|는|이|가)\s*(?:의료법|법령|광고에서|화장품법|식품표시광고법)?\s*(?:금지|불가|위반|제한|허용되지|쓸\s*수\s*없|사용할\s*수\s*없|표방할\s*수\s*없|주의)/;

  /* 문장 경계 탐색은 앞뒤 SENT_MAX자에서 멈춘다. 마침표 없는 인스타 캡션·붙여넣은 장문에서
     매치마다 문서 끝까지 훑으면 O(n·매치수)로 20,000자에 3~4초 UI가 멈춘다(perf.js 실측). */
  var SENT_MAX = 240;
  function sentenceAround(norm, s, e) {
    var a = s, aMin = Math.max(0, s - SENT_MAX); while (a > aMin && !/[.!?\n]/.test(norm[a - 1])) a--;
    var b = e, bMax = Math.min(norm.length, e + SENT_MAX); while (b < bMax && !/[.!?\n]/.test(norm[b])) b++;
    return { a: a, b: b, text: norm.slice(a, b) };
  }
  /* 절 단위 문맥: 쉼표·세미콜론·연결어미에서 자른다. "면책 문구는 아니지만 ~" 같은 위장 공격에서
     면책 표현이 포함된 절만 걸러내고, 뒤따르는 위법 표현은 그대로 지적하기 위해 사용한다. */
  var CLAUSE_BOUNDARY = /[.!?\n,;]|(?:하며|이며|하고|이고|되어|되고|해서|라서|니까|으니|하니|지만|는데|으나|면서|더라도|어도|해도|지마는)/g;
  function clauseAround(norm, s, e) {
    var sen = sentenceAround(norm, s, e);
    var text = norm.slice(sen.a, sen.b);
    var re = new RegExp(CLAUSE_BOUNDARY.source, 'g'), m;
    var a = sen.a, b = sen.b;
    re.lastIndex = 0;
    while ((m = re.exec(text)) !== null) {
      if (!m[0].length) { re.lastIndex++; continue; }
      var ms = sen.a + m.index, me = ms + m[0].length;
      if (me <= s) a = me;
      else if (ms >= e) { b = ms; break; }
    }
    return { a: a, b: b, text: norm.slice(a, b) };
  }
  function insideMetaQuote(norm, s, e) {
    var lineStart = Math.max(norm.lastIndexOf('\n', s - 1) + 1, s - 80, 0); /* 따옴표는 80자 안에서만 찾는다(긴 줄에서 제곱 시간 방지) */
    for (var i = s - 1; i >= lineStart; i--) {
      var q = norm[i];
      if (QUOTE_OPEN.indexOf(q) < 0) continue;
      var close = norm.indexOf(QUOTE_CLOSE[q], e);
      if (close < 0 || close - e > 80 || norm.slice(e, close).indexOf('\n') >= 0) continue;
      if (META_AFTER_QUOTE.test(norm.slice(close + 1, close + 24))) {
        var rest = norm.slice(close + 1, close + 60).split(/[.!?\n]/)[0];
        if ((LAW_BAN.test(rest) || QUOTE_CRITIC.test(rest)) && !EMPHATIC_NEG.test(rest) && !/(?:현실|사실|진짜|정말|실제|증명|입증|가능|드립니다|됩니다)/.test(rest)) return true;
      }
    }
    return false;
  }
  function isMetaSentence(norm, s, e) {
    var sen = sentenceAround(norm, s, e);
    if (sen.b - sen.a > 160) sen = { a: Math.max(sen.a, s - 80), b: Math.min(sen.b, e + 80) };
    var st = norm.slice(sen.a, sen.b);
    var cl = clauseAround(norm, s, e);
    var ct = norm.slice(cl.a, cl.b);
    /* 법령 설명문·금지 설명은 '지적된 구간이 속한 절'에 금지 서술이 있을 때만 제외한다.
       "…에 따라 금지되지만 이 시술은 완치됩니다" 같은 뒤 절의 위반은 그대로 지적된다. */
    if (LAW_CITE.test(st) && LAW_BAN.test(ct)) return true;
    if (META_PHRASE.test(ct) && !EMPHATIC_NEG.test(ct)) return true;
    return false;
  }
  /* 부정어가 주장 자체가 아니라 '과장·거짓·과언·아깝다' 같은 평가어를 부정하면 오히려 주장을 강조하는 반어다 */
  var EMPHATIC_NEG = /(?:과장|거짓|허위|뻥|구라|오버|빈말|농담|과대\s*광고|광고|과언|허풍|헛소문|사기)\s*(?:이|가|은|는|도)?\s*(?:절대\s*|결코\s*|전혀\s*)?(?:아니|아님|아닙|아녜|아냐)|(?:아깝|과하|부족하|모자라|어색하|무색하|손색|틀리)\s*(?:지|진)?\s*(?:는\s*|도\s*)?(?:않|없)/;
  /* 이중 부정: '부작용이 없는 시술은 없습니다' */
  /* 식약처 인정 기능성 문구의 정형: '체지방 감소에 도움을 줄 수 있음', '유해균 억제에 도움을 줄 수 있습니다'.
     건강기능식품(supplement) 팩에서만, '도움을 줄 수 있음/있습니다' 형태에만 적용한다.
     '도움을 줍니다' 단독이나 다른 업종의 '~치료에 도움을 줍니다'까지 부정으로 읽으면 실제 위반이 통과된다. */
  var APPROVED_FORM = /^\s*(?:에|을|를)?\s*(?:도움을|도움이)\s*줄\s*수\s*있(?:음|습니다)/;
  var DOUBLE_NEG = /^\s*(?:는|다는|을)\s*[가-힣\s]{1,12}?(?:은|는|이|가)\s*(?:세상에\s*)?(?:없|존재하지\s*않|드뭅|드물)/;
  function negatedAfter(norm, e, absence, pack) {
    var tail = norm.slice(e, e + 30);
    var sen = norm.slice(e, Math.min(norm.length, e + 40)).split(/[.!?\n]/)[0];
    if (EMPHATIC_NEG.test(sen)) return false;
    if (!absence && pack === 'supplement' && APPROVED_FORM.test(tail)) return true;
    if (absence) return META_NEG.test(tail) || DOUBLE_NEG.test(tail);
    var cut = tail.search(CLAUSE_CUT);
    if (cut >= 0) tail = tail.slice(0, cut);
    return NEG_AFTER.test(tail);
  }

  /* ── 3. 규칙 컴파일(한 번만) ─────────────────────────── */
  var cache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function compiled(rule) {
    var c = cache && cache.get(rule);
    if (c) return c;
    c = {
      re: (rule.type === 'missing' || rule.type === 'pair') ? null : new RegExp(rule.src, (rule.flags || 'gi').replace('g', '') + 'g'),
      when: rule.when ? new RegExp(rule.when, 'i') : null,
      absent: rule.absent ? new RegExp(rule.absent, 'i') : null,
      except: rule.except ? new RegExp(rule.except, 'i') : null,
      anchor: rule.anchor ? new RegExp(rule.anchor, 'gi') : null,
      reA: rule.type === 'pair' ? new RegExp(rule.a, (rule.flags || 'gi').replace('g', '') + 'g') : null,
      reB: rule.type === 'pair' ? new RegExp(rule.b, (rule.flags || 'gi').replace('g', '') + 'g') : null
    };
    if (cache) cache.set(rule, c);
    return c;
  }

  var RANK = { fatal: 0, warn: 1, info: 2 };
  var GUARD = 600;

  /* ── 4. 스캔 ─────────────────────────────────────────── */
  function scan(text, pack, rules, opts) {
    opts = opts || {};
    var N = normalize(text), norm = N.norm, cells = N.cells;
    var raw = [], miss = [], suppressed = [], truncated = [];
    for (var r = 0; r < rules.length; r++) {
      var rule = rules[r];
      if (rule.pack !== pack) continue;
      if (rule.type === 'missing') { miss.push(rule); continue; }
      var c = compiled(rule), m, g = 0;
      if (rule.type === 'pair') {
        /* 근접 공출현(pair): 같은 문장 안(또는 cross:true면 maxGap 안)에서 A 뒤 maxGap 이내에 B가 함께 나오면 지적.
           both:true면 A 앞쪽도 본다. 지적 구간은 A~B 전체를 하이라이트한다. */
        var gap = rule.maxGap || 24, cross = !!rule.cross, both = !!rule.both;
        var reA = c.reA, reB = c.reB, am, ag = 0;
        reA.lastIndex = 0;
        while ((am = reA.exec(norm)) !== null) {
          if (!am[0].length) { reA.lastIndex++; continue; }
          if (++ag > GUARD) { truncated.push(rule.id); break; }
          var as = am.index, ae = as + am[0].length;
          var sen = cross ? { a: 0, b: norm.length } : sentenceAround(norm, as, ae);
          var fLo = ae, fHi = cross ? Math.min(norm.length, ae + gap) : Math.min(sen.b, ae + gap);
          reB.lastIndex = 0;
          var winF = norm.slice(fLo, fHi), bm = reB.exec(winF), bs = -1, be = -1;
          if (bm && bm[0].length) { bs = fLo + bm.index; be = bs + bm[0].length; }
          if (bs < 0 && both) {
            var bLo = cross ? Math.max(0, as - gap) : Math.max(sen.a, as - gap);
            var winB = norm.slice(bLo, as); reB.lastIndex = 0;
            var bm2, lastB = null;
            while ((bm2 = reB.exec(winB)) !== null) { if (!bm2[0].length) { reB.lastIndex++; continue; } lastB = bm2; }
            if (lastB) { bs = bLo + lastB.index; be = bs + lastB[0].length; }
          }
          if (bs < 0) continue;
          var s = Math.min(as, bs), e = Math.max(ae, be);
          var whyP = null;
          if (insideMetaQuote(norm, s, e)) whyP = 'quote';
          else if (isMetaSentence(norm, s, e)) whyP = 'meta';
          else if (negatedAfter(norm, e, !!rule.absence, pack)) whyP = 'negation';
          else if (c.except) {
            var senP = sentenceAround(norm, s, e);
            if (c.except.test(norm.slice(Math.max(senP.a, s - 20), Math.min(senP.b, e + 20)))) whyP = 'except';
          }
          var spP = span(cells, s, e);
          var fP = {
            ruleId: rule.id, sev: rule.sev, cat: rule.cat, title: rule.title, law: rule.law, guide: rule.guide, penalty: rule.penalty || '', penaltyShort: rule.penaltyShort || '',
            suggestions: rule.suggest || [], start: spP.o, end: spP.oe, match: String(text).slice(spP.o, spP.oe),
            normMatch: norm.slice(s, e), isMissing: false, key: rule.id + '@' + spP.o
          };
          if (whyP) { fP.suppressedBy = whyP; suppressed.push(fP); } else raw.push(fP);
        }
        continue;
      }
      c.re.lastIndex = 0;
      while ((m = c.re.exec(norm)) !== null) {
        if (!m[0].length) { c.re.lastIndex++; continue; }
        if (++g > GUARD) { truncated.push(rule.id); break; }
        var s = m.index, e = s + m[0].length;
        var why = null;
        if (insideMetaQuote(norm, s, e)) why = 'quote';
        else if (isMetaSentence(norm, s, e)) why = 'meta';
        else if (negatedAfter(norm, e, !!rule.absence, pack)) why = 'negation';
        else if (c.except) {
          var sen = sentenceAround(norm, s, e);
          if (c.except.test(norm.slice(Math.max(sen.a, s - 20), Math.min(sen.b, e + 20)))) why = 'except';
        }
        var sp = span(cells, s, e);
        var f = {
          ruleId: rule.id, sev: rule.sev, cat: rule.cat, title: rule.title, law: rule.law, guide: rule.guide, penalty: rule.penalty || '', penaltyShort: rule.penaltyShort || '',
          suggestions: rule.suggest || [], start: sp.o, end: sp.oe, match: String(text).slice(sp.o, sp.oe),
          normMatch: m[0], isMissing: false, key: rule.id + '@' + sp.o
        };
        if (why) { f.suppressedBy = why; suppressed.push(f); } else raw.push(f);
      }
    }
    raw.sort(function (a, b) { return RANK[a.sev] - RANK[b.sev] || a.start - b.start || (b.end - b.start) - (a.end - a.start); });
    var kept = [];
    for (var i = 0; i < raw.length; i++) {
      var f2 = raw[i], clash = false;
      for (var k = 0; k < kept.length; k++) if (f2.start < kept[k].end && kept[k].start < f2.end) { clash = true; break; }
      if (!clash) kept.push(f2);
    }
    for (var j = 0; j < miss.length; j++) {
      var mr = miss[j], mc = compiled(mr);
      if (mc.when && !mc.when.test(norm)) continue;
      if (mc.absent && mc.absent.test(norm)) continue;
      var mstart = -1, mend = -1, mmatch = mr.title;
      if (mc.anchor) {
        mc.anchor.lastIndex = 0;
        var am, ag = 0;
        while ((am = mc.anchor.exec(norm)) !== null) {
          if (!am[0].length) { mc.anchor.lastIndex++; continue; }
          if (++ag > 200) break;
          var as = am.index, ae = as + am[0].length, clash2 = false;
          for (var kk = 0; kk < kept.length; kk++) {
            var kf = kept[kk];
            if (kf.start >= 0 && as < kf.end && kf.start < ae) { clash2 = true; break; }
          }
          if (!clash2) { var asp = span(cells, as, ae); mstart = asp.o; mend = asp.oe; mmatch = String(text).slice(asp.o, asp.oe); break; }
        }
      }
      kept.push({ ruleId: mr.id, sev: mr.sev, cat: mr.cat, title: mr.title, law: mr.law, guide: mr.guide, penalty: mr.penalty || '', penaltyShort: mr.penaltyShort || '',
        suggestions: mr.suggest || [], start: mstart, end: mend, match: mmatch, isMissing: true, key: mr.id + '@missing',
        append: mr.append || null });
    }
    kept.sort(function (a, b) { return (a.start < 0 ? 1e9 : a.start) - (b.start < 0 ? 1e9 : b.start); });
    return { findings: kept, suppressed: suppressed, truncated: truncated, normalized: norm,
      reviewed: /심의필|심의\s*번호\s*제?\s*\d/.test(norm) };
  }

  /* ── 5. 치환 ─────────────────────────────────────────── */
  function hasBatchim(ch) {
    if (!ch) return false;
    var code = ch.charCodeAt(0);
    if (code >= 0xAC00 && code <= 0xD7A3) return (code - 0xAC00) % 28 !== 0;
    /* 숫자 받침: 0(영) 1(일) 3(삼) 6(육) 7(칠) 8(팔) */
    return /[013678]/.test(ch);
  }
  function rieulBatchim(ch) {
    var c = ch && ch.charCodeAt(0);
    if (c >= 0xAC00 && c <= 0xD7A3) return (c - 0xAC00) % 28 === 8;
    return /[178]/.test(ch || '');
  }
  var JOSA_PAIRS = [['으로', '로'], ['이', '가'], ['을', '를'], ['은', '는'], ['과', '와'], ['이나', '나'], ['이랑', '랑']];
  function fixJosa(prevWord, after) {
    var last = prevWord.replace(/[\s"'”’)\]]+$/, '').slice(-1);
    if (!last) return after;
    var b = hasBatchim(last);
    for (var p = 0; p < JOSA_PAIRS.length; p++) {
      var withB = JOSA_PAIRS[p][0], noB = JOSA_PAIRS[p][1];
      var re = new RegExp('^(' + withB + '|' + noB + ')(?![가-힣])');
      var m = re.exec(after);
      if (!m) continue;
      var want = withB === '으로' ? (b && !rieulBatchim(last) ? '으로' : '로') : (b ? withB : noB);
      return want + after.slice(m[1].length);
    }
    return after;
  }
  function isSentenceSuggestion(s) { return /(?:다|요|니다|세요)\s*\.?$/.test(s); }
  function sentenceBounds(text, s, e) {
    var a = s; while (a > 0 && !/[.!?\n]/.test(text[a - 1])) a--;
    while (a < s && /\s/.test(text[a])) a++;
    var b = e; while (b < text.length && !/[.!?\n]/.test(text[b])) b++;
    return { a: a, b: b, end: b < text.length && /[.!?]/.test(text[b]) ? text[b] : '' };
  }

  /* 한 건 치환. 원문이 바뀌었으면 null */
  function applyOne(text, f, suggestion) {
    if (f.isMissing) return f.append ? text.replace(/\s*$/, '') + f.append.replace(/\\n/g, '\n') : text;
    if (f.start < 0 || f.end > text.length || text.slice(f.start, f.end) !== f.match) return null;
    if (isSentenceSuggestion(suggestion)) {
      var sb = sentenceBounds(text, f.start, f.end);
      var rep = suggestion.replace(/\.$/, '');
      return { text: text.slice(0, sb.a) + rep + text.slice(sb.b), from: sb.a, to: sb.a + rep.length, mode: 'sentence' };
    }
    var after = fixJosa(suggestion, text.slice(f.end));
    return { text: text.slice(0, f.start) + suggestion + after, from: f.start, to: f.start + suggestion.length, mode: 'phrase' };
  }

  /* 안전 일괄 치환: 뒤에서부터, 겹치는 문장은 한 번만, 최대 3회 재검사 */
  function applyAll(text, pack, rules, opts) {
    opts = opts || {};
    var warnings = [], applied = 0, cur = String(text);
    if (/심의필|심의\s*번호\s*제?\s*\d/.test(cur))
      warnings.push('심의필 번호가 있는 문구입니다. 심의 받은 내용과 달라지면 의료법 제56조 제2항 제11호(심의 내용과 다른 광고)가 될 수 있으니, 고친 문구는 다시 심의를 받아야 합니다.');
    for (var pass = 0; pass < 3; pass++) {
      var res = scan(cur, pack, rules, opts);
      var fs = res.findings.filter(function (f) { return !f.isMissing && f.suggestions.length && f.sev !== 'info'; });
      if (!fs.length) break;
      fs.sort(function (a, b) { return b.start - a.start; });
      var lockedFrom = Infinity, changed = false;
      for (var i = 0; i < fs.length; i++) {
        var f = fs[i];
        if (f.end > lockedFrom) continue;                       /* 이미 바꾼 문장과 겹치면 다음 회차로 */
        var out = applyOne(cur, f, f.suggestions[0]);
        if (!out) continue;
        cur = out.text; applied++; changed = true;
        lockedFrom = out.mode === 'sentence' ? sentenceBounds(cur, out.from, out.from).a : f.start;
      }
      if (!changed) break;
    }
    var fin = scan(cur, pack, rules, opts);
    fin.findings.forEach(function (f) { if (f.isMissing && f.append && f.sev !== 'info') { cur = applyOne(cur, f, ''); applied++; } });
    return { text: cur, applied: applied, warnings: warnings };
  }

  /* 워밍업용 문자열: 모든 우회결합 단어의 첫 글자와 토큰 정규식이 걸리는 표현을 담아
     첫 사용 시 정규식 지연 컴파일이 버튼 클릭 중에 일어나지 않게 한다. */
  var WARM_TEXT = (function () {
    var s = '';
    for (var i = 0; i < LEXICON.length; i++) s += LEXICON[i].charAt(0) + ' ';
    return s + '완 치 부 작 용 없음 국.내.최.고 100프로 1 위 No.1 無부작용 最高 完治 皺 肌 ㅂㅈㅇ CURE 안티에이징 10 % 3 개';
  })();
  return { normalize: normalize, scan: scan, applyOne: applyOne, applyAll: applyAll, fixJosa: fixJosa, warmText: function () { return WARM_TEXT; }, version: '2026-12-20-v4sec' };
});
