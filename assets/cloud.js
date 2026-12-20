/* AdCheck Pro — 선택적 클라우드 로그인 · 동기화 (Supabase Auth + PostgREST + Realtime)
   - 기본 상태는 게스트(guest): localStorage 에만 저장하고 외부 요청 0건.
   - window.ADCHECK_CLOUD.supabaseUrl / supabaseKey(또는 supabaseAnonKey) 가 유효할 때만
     로컬 번들(assets/vendor/supabase.min.js)을 불러와 로그인 기능을 켠다.
   - 로그인하면 게스트 시절 로컬 데이터(이력·커스텀 규칙·프리셋)를 클라우드에 자동 병합하고,
     이후 변경은 즉시 push, 포커스 복귀·30초 폴링·Realtime(설정 시)으로 pull 한다.
   - 로컬 캐시는 항상 먼저 갱신되므로 오프라인·오류 시에도 앱은 그대로 동작한다.
   - Secret key(service_role)는 절대 쓰지 않는다. 공개 클라이언트용 Publishable/anon key 만 사용. */
(function (root) {
  'use strict';
  var STORE = root.ADCHECK_STORE;
  var doc = root.document;

  var DEFAULT_CFG = {
    supabaseUrl: '',
    supabaseKey: '',
    supabaseAnonKey: '',
    sdkLocal: 'assets/vendor/supabase.min.js',
    redirectPath: '',
    realtime: true,
    pollMs: 30000,
    enableGoogleOAuth: false   /* Supabase 대시보드에서 Google Provider 를 켠 뒤에만 true 로 변경 */
  };
  var hasOwn = Object.prototype.hasOwnProperty;
  function cfg() {
    var c = root.ADCHECK_CLOUD;
    if (!c || typeof c !== 'object' || c.nodeType) c = {};   /* DOM 클로버링(요소)으로 설정이 덮이지 않게 타입 확인 */
    var out = {};
    for (var k in DEFAULT_CFG) if (hasOwn.call(DEFAULT_CFG, k)) out[k] = (hasOwn.call(c, k) && c[k] !== undefined && c[k] !== null && c[k] !== '') ? c[k] : DEFAULT_CFG[k];
    if (c.enableGoogleOAuth === false) out.enableGoogleOAuth = false;
    if (c.enableGoogleOAuth === true) out.enableGoogleOAuth = true;
    if (hasOwn.call(c, 'supabaseKey') && c.supabaseKey) out.supabaseKey = c.supabaseKey;
    if (hasOwn.call(c, 'supabaseAnonKey') && c.supabaseAnonKey) out.supabaseAnonKey = c.supabaseAnonKey;
    return out;
  }
  function cleanUrl(u) { return String(u || '').trim().replace(/\/+$/, ''); }
  function keyOf(c) { return String(c.supabaseKey || c.supabaseAnonKey || '').trim(); }
  function isValidConfig() {
    var c = cfg();
    var url = cleanUrl(c.supabaseUrl), key = keyOf(c);
    return /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.supabase\.co$/i.test(url) && key.length >= 20;
  }

  var TABLE_NAME = { history: 'adcheck_history', terms: 'adcheck_custom_terms', presets: 'adcheck_presets' };
  var TABLES = ['history', 'terms', 'presets'];

  var S = {
    configured: false, ready: false, user: null, nickname: '', sync: 'guest', lastSyncAt: null, lastError: '',
    view: 'login', recovery: false, client: null, sdkPromise: null, syncing: null, syncQueued: false,
    channels: [], timersStarted: false, lastEvent: ''
  };

  function $(id) { return doc.getElementById(id); }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function toast(msg) {
    var t = $('toast');                       /* 검수기 페이지의 토스트를 우선 사용 */
    if (t) {
      t.textContent = msg; t.classList.add('show');
      clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('show'); }, 2400);
      return;
    }
    if (typeof root.ADCHECK_TOAST === 'function') root.ADCHECK_TOAST(msg);
  }

  /* ── 원격 행 ↔ 로컬 레코드 매핑 ─────────────────────────────────────────── */
  function toRemote(table, r, uid) {
    if (table === 'history') {
      return {
        user_id: uid, client_id: r.clientId, pack: r.pack, title: r.title || '', text: r.text || '',
        result_text: r.resultText ? r.resultText : null, score: r.score || 0, grade: r.grade || '',
        fatal_count: r.fatal || 0, warn_count: r.warn || 0, info_count: r.info || 0, total_count: r.total || 0,
        memo: r.memo || '', tags: r.tags || [], client: r.client || '', media: r.media || '',
        channel: r.channel || '', review_no: r.reviewNo || '',
        created_at: r.createdAt, updated_at: r.updatedAt, deleted: !!r.deleted
      };
    }
    if (table === 'terms') {
      return {
        user_id: uid, client_id: r.clientId, kind: r.kind, term: r.term, pack: r.pack || 'all',
        note: r.note || '', created_at: r.createdAt, updated_at: r.updatedAt, deleted: !!r.deleted
      };
    }
    return {
      user_id: uid, client_id: r.clientId, name: r.name, client: r.client || '', pack: r.pack || 'hospital',
      review_no: r.reviewNo || '', channel: r.channel || '', memo: r.memo || '',
      created_at: r.createdAt, updated_at: r.updatedAt, deleted: !!r.deleted
    };
  }
  function fromRemote(table, row) {
    if (table === 'history') {
      return {
        clientId: row.client_id, pack: row.pack, title: row.title || '', text: row.text || '',
        resultText: row.result_text || '', score: row.score || 0, grade: row.grade || '',
        fatal: row.fatal_count || 0, warn: row.warn_count || 0, info: row.info_count || 0, total: row.total_count || 0,
        memo: row.memo || '', tags: row.tags || [], client: row.client || '', media: row.media || '',
        channel: row.channel || '', reviewNo: row.review_no || '',
        createdAt: row.created_at, updatedAt: row.updated_at, deleted: !!row.deleted
      };
    }
    if (table === 'terms') {
      return {
        clientId: row.client_id, kind: row.kind, term: row.term, pack: row.pack || 'all', note: row.note || '',
        createdAt: row.created_at, updatedAt: row.updated_at, deleted: !!row.deleted
      };
    }
    return {
      clientId: row.client_id, name: row.name, client: row.client || '', pack: row.pack || 'hospital',
      reviewNo: row.review_no || '', channel: row.channel || '', memo: row.memo || '',
      createdAt: row.created_at, updatedAt: row.updated_at, deleted: !!row.deleted
    };
  }

  /* ── SDK 로드 (로컬 번들 우선, 실패 시에만 CDN) ─────────────────────────── */
  function loadSdk() {
    if (S.sdkPromise) return S.sdkPromise;
    var c = cfg();
    S.sdkPromise = new Promise(function (resolve, reject) {
      if (root.supabase && typeof root.supabase.createClient === 'function') return resolve(root.supabase);
      /* 로컬 동일 출처 번들만 로드한다(CDN 폴백 제거 — 제3자 스크립트 공급망·CSP 우회 표면 차단).
         경로는 assets/vendor/*.js 화이트리스트로 고정해 설정 오염 시에도 임의 스크립트를 불러오지 않는다. */
      var src = String(c.sdkLocal || 'assets/vendor/supabase.min.js');
      if (!/^assets\/vendor\/[A-Za-z0-9._-]+\.js$/.test(src)) src = 'assets/vendor/supabase.min.js';
      var s = doc.createElement('script');
      s.src = src; s.async = true; s.setAttribute('data-adcheck-cloud-sdk', '1');
      s.onload = function () {
        if (root.supabase && typeof root.supabase.createClient === 'function') resolve(root.supabase);
        else reject(new Error('SDK 전역 객체를 찾지 못했습니다.'));
      };
      s.onerror = function () { reject(new Error('SDK 로드 실패: ' + src)); };
      doc.head.appendChild(s);
    });
    return S.sdkPromise;
  }

  /* ── 동기화 엔진 ───────────────────────────────────────────────────────── */
  var syncTimer = null;
  function scheduleSync(delay) {
    if (!S.user) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(function () { if (S.user) syncNow({ silent: true }); }, typeof delay === 'number' ? delay : 700);
  }
  function upsertRows(table, recs, uid) {
    var rows = recs.map(function (r) { return toRemote(table, r, uid); });
    var chain = Promise.resolve();
    for (var i = 0; i < rows.length; i += 100) {
      (function (chunk) {
        chain = chain.then(function () {
          return S.client.from(TABLE_NAME[table]).upsert(chunk, { onConflict: 'user_id,client_id' }).then(function (res) {
            if (res && res.error) throw res.error;
          });
        });
      })(rows.slice(i, i + 100));
    }
    return chain;
  }
  function syncNow(opts) {
    opts = opts || {};
    if (!S.client || !S.user) return Promise.resolve();
    if (S.syncing) { S.syncQueued = true; return S.syncing; }
    var uid = S.user.id;
    S.sync = 'syncing'; S.lastError = ''; renderSyncPill();
    S.syncing = (function () {
      var migrated = 0, changedAny = false;
      var meta = STORE.getMeta();
      if (meta.ownerUserId && meta.ownerUserId !== uid) {
        /* 이 브라우저 캐시가 다른 계정 것으로 남아 있으면 새 계정 데이터로 교체한다(체크리스트 포함, 섞이지 않게). */
        STORE.clearLocalData({ silent: true, includeChecks: true });
        changedAny = true;
      }
      var wasGuest = !STORE.getMeta().ownerUserId;
      var chain = Promise.resolve();
      TABLES.forEach(function (t) {
        chain = chain.then(function () {
          return S.client.from(TABLE_NAME[t]).select('*').eq('user_id', uid).then(function (res) {
            if (res && res.error) throw res.error;
            var remote = (res && res.data ? res.data : []).map(function (row) { return fromRemote(t, row); });
            var m = STORE.mergeRemote(t, remote, { silent: true });
            changedAny = changedAny || m.changed;
            if (m.toPush.length) {
              return upsertRows(t, m.toPush, uid).then(function () { if (wasGuest) migrated += m.toPush.length; });
            }
          });
        });
      });
      return chain.then(function () {
        var stamp = new Date().toISOString();
        STORE.setMeta({ ownerUserId: uid, lastSyncAt: stamp });
        STORE.prune();
        S.lastSyncAt = stamp; S.sync = 'synced'; S.lastError = '';
        if (changedAny) STORE.emitAll('sync');   /* 병합·캐시 교체가 있었을 때만 화면 갱신(주기 폴링은 조용히) */
        if (wasGuest && migrated > 0) toast('게스트 데이터 ' + migrated + '건을 클라우드에 병합했습니다.');
        else if (opts.notify) toast('클라우드와 동기화했습니다.');
      }).catch(function (err) {
        S.sync = 'error';
        S.lastError = (err && (err.message || err.error_description || err.msg || err.hint)) || String(err);
        if (opts.notify) toast('동기화에 실패했습니다. 로컬 저장은 그대로 유지됩니다.');
      }).then(function () {
        S.syncing = null; renderSyncPill();
        if (S.syncQueued) { S.syncQueued = false; return syncNow({ silent: true }); }
      });
    })();
    return S.syncing;
  }

  function subscribeRealtime(uid) {
    if (!S.client || typeof S.client.channel !== 'function') return;
    if (cfg().realtime === false) return;
    try {
      S.channels.forEach(function (ch) { try { S.client.removeChannel(ch); } catch (e) {} });
      S.channels = [];
      TABLES.forEach(function (t) {
        var ch = S.client.channel('adcheck-' + t + '-' + String(uid).slice(0, 8))
          .on('postgres_changes', { event: '*', schema: 'public', table: TABLE_NAME[t], filter: 'user_id=eq.' + uid }, function () { scheduleSync(450); })
          .subscribe();
        S.channels.push(ch);
      });
    } catch (e) { S.channels = []; /* 폴링·포커스 동기화가 대신한다 */ }
  }
  function unsubscribeRealtime() {
    if (!S.client) { S.channels = []; return; }
    try { S.channels.forEach(function (ch) { S.client.removeChannel(ch); }); } catch (e) {}
    S.channels = [];
  }
  function startTimers() {
    if (S.timersStarted) return;
    S.timersStarted = true;
    setInterval(function () {
      if (S.user && doc.visibilityState !== 'hidden') syncNow({ silent: true });
    }, Number(cfg().pollMs) || 30000);
    root.addEventListener('focus', function () { if (S.user) syncNow({ silent: true }); });
    doc.addEventListener('visibilitychange', function () { if (doc.visibilityState === 'visible' && S.user) syncNow({ silent: true }); });
  }

  /* ── 인증 상태 전환 ─────────────────────────────────────────────────────── */
  function pickNickname(u) {
    var m = (u && u.user_metadata) || {};
    return String(m.nickname || m.full_name || m.name || '').trim().slice(0, 40);
  }
  function handleSignedIn(session, opts) {
    opts = opts || {};
    var u = session && session.user; if (!u) return;
    var same = !!(S.user && S.user.id === u.id && S.sync !== 'guest');
    S.user = u; S.nickname = pickNickname(u);
    if (same) { renderSyncPill(); return; }
    S.sync = 'syncing'; S.lastError = '';
    renderAccount();
    subscribeRealtime(u.id);
    syncNow({ migrate: true, notify: !!opts.notify });
    try { doc.dispatchEvent(new CustomEvent('adcheck:auth-changed', { detail: { signedIn: true } })); } catch (e) {}
  }
  function handleSignedOut() {
    var had = !!S.user;
    S.user = null; S.nickname = ''; S.sync = 'guest'; S.lastSyncAt = null; S.lastError = ''; S.recovery = false; S.lastEvent = '';
    if (S.client) { try { S.client.removeAllChannels(); } catch (e) {} }
    unsubscribeRealtime();
    renderAccount();
    if (had) { try { doc.dispatchEvent(new CustomEvent('adcheck:auth-changed', { detail: { signedIn: false } })); } catch (e) {} }
  }

  /* ── 헤더 계정 영역 · 작업공간 안내 ─────────────────────────────────────── */
  function syncPillText() {
    if (S.sync === 'syncing') return '동기화 중…';
    if (S.sync === 'synced') return '동기화됨';
    if (S.sync === 'error') return '동기화 오류';
    return '로컬 저장';
  }
  function syncPillTitle() {
    if (S.sync === 'synced' && S.lastSyncAt) return '마지막 동기화 ' + fmtTime(S.lastSyncAt);
    if (S.sync === 'error') return S.lastError || '동기화 오류';
    return '클라우드 동기화 상태';
  }
  function fmtTime(iso) {
    try {
      var d = new Date(iso); if (isNaN(d.getTime())) return String(iso);
      function p(n) { return (n < 10 ? '0' : '') + n; }
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
    } catch (e) { return String(iso || ''); }
  }
  function renderSyncPill() {
    var pill = $('syncPill'); if (!pill) return;
    pill.textContent = syncPillText();
    pill.setAttribute('data-state', S.sync === 'syncing' ? 'syncing' : (S.sync === 'synced' ? 'synced' : (S.sync === 'error' ? 'error' : 'idle')));
    pill.title = syncPillTitle();
    var modalPill = $('authSyncState');
    if (modalPill) { modalPill.textContent = syncPillText(); modalPill.setAttribute('data-state', S.sync); }
  }
  function renderAccount() {
    var box = $('acctBox');
    if (box) {
      var h = '';
      if (S.user) {
        var name = S.nickname || S.user.email || '내 계정';
        h += '<button type="button" class="acct-user" id="acctBadge" title="계정 · 동기화 관리 (클릭)"><span class="acct-dot" aria-hidden="true"></span><span class="acct-name">' + esc(name) + '</span></button>';
        h += '<span class="sync-pill" id="syncPill" data-state="' + esc(S.sync) + '" title="' + esc(syncPillTitle()) + '" role="status">' + esc(syncPillText()) + '</span>';
        h += '<button type="button" class="btn btn-sm acct-btn" id="btnLogout">로그아웃</button>';
      } else {
        h += '<span class="acct-badge guest" id="acctBadge" title="로그인 없이도 모든 기능을 그대로 쓸 수 있습니다"><span class="acct-dot" aria-hidden="true"></span>게스트</span>';
        h += '<button type="button" class="btn btn-sm acct-btn" id="btnAuth">로그인 / 동기화</button>';
      }
      box.innerHTML = h;
    }
    doc.body.classList.toggle('signed-in', !!S.user);
    renderWorkspaceNotice();
    var reset = $('btnGuestReset');
    if (reset) {
      reset.disabled = !!S.user;
      reset.title = S.user ? '로그인 중에는 게스트 초기화를 쓸 수 없습니다. 로그아웃 후 이용하세요.' : '이 브라우저의 로컬 데이터를 모두 지웁니다';
    }
  }
  function renderWorkspaceNotice() {
    var text = $('workspaceNoticeText'), btn = $('workspaceLoginBtn');
    if (!text) return;
    if (S.user) {
      var name = S.nickname || S.user.email || '내 계정';
      text.innerHTML = '<b>' + esc(name) + '</b> 계정으로 로그인되어 이력·커스텀 규칙·프리셋이 클라우드와 자동 동기화됩니다.';
      if (btn) { btn.textContent = '계정 관리'; btn.setAttribute('data-open-auth', 'account'); }
      var nt = $('workspaceNotice');
      if (nt) nt.setAttribute('data-state', 'signed-in');
    } else {
      text.innerHTML = S.configured
        ? '지금은 <b>게스트 모드</b>입니다. 이력·커스텀 규칙·프리셋은 이 브라우저에만 저장되며, 로그인하면 게스트 데이터가 클라우드로 자동 병합됩니다.'
        : '지금은 <b>게스트 모드</b>입니다. 이력·커스텀 규칙·프리셋은 이 브라우저에만 저장되며 외부로 전송되지 않습니다. 클라우드 로그인은 준비 중입니다.';
      if (btn) { btn.textContent = S.configured ? '로그인 / 동기화' : '로그인 안내'; btn.setAttribute('data-open-auth', 'login'); }
      var nt2 = $('workspaceNotice');
      if (nt2) nt2.setAttribute('data-state', 'guest');
    }
  }

  /* ── 인증 오류 메시지 ───────────────────────────────────────────────────── */
  function mapAuthError(err) {
    var msg = (err && (err.message || err.msg || err.error_description)) || '요청을 처리하지 못했습니다. 잠시 후 다시 시도하세요.';
    var code = (err && (err.code || err.error_code)) || '';
    if (/invalid login credentials/i.test(msg)) return '이메일 또는 비밀번호가 올바르지 않습니다.';
    if (/email not confirmed/i.test(msg)) return '이메일 인증이 아직 완료되지 않았습니다. 메일함의 인증 링크를 눌러 주세요.';
    if (/user already registered|already been registered/i.test(msg)) return '이미 가입된 이메일입니다. 로그인 또는 비밀번호 재설정을 이용하세요.';
    if (/password should be at least/i.test(msg)) return '비밀번호는 6자 이상이어야 합니다.';
    if (/unable to validate email|invalid email|invalid format/i.test(msg)) return '올바른 이메일 주소를 입력하세요.';
    if (/rate limit|too many requests|over_email_send_rate_limit/i.test(msg) || code === 'over_email_send_rate_limit') return '요청이 너무 잦습니다. 잠시 후 다시 시도하세요.';
    if (/failed to fetch|networkerror|load failed|fetch failed/i.test(msg)) return '네트워크에 연결할 수 없습니다. 인터넷 연결을 확인하세요.';
    if (/auth session missing/i.test(msg)) return '로그인 세션이 만료되었습니다. 다시 로그인하세요.';
    return msg;
  }

  /* ── 인증 모달 ──────────────────────────────────────────────────────────── */
  function redirectUrl() {
    try {
      var c = cfg(), loc = root.location;
      var origin = (loc.origin && loc.origin !== 'null') ? loc.origin : '';
      var fallback = origin ? (origin + loc.pathname) : String(loc.href).split(/[?#]/)[0];
      if (!c.redirectPath) return fallback;
      var u = new URL(c.redirectPath, loc.href);
      if (origin && u.origin !== origin) return fallback;   /* 외부·프로토콜상대 리다이렉트 차단 */
      return u.href;
    } catch (e) { return String(root.location.href).split(/[?#]/)[0]; }
  }
  function openAuth(view) {
    S.view = view || (S.user ? 'account' : 'login');
    if (S.view === 'account' && !S.user) S.view = 'login';
    renderAuthModal();
    var ov = $('authOverlay'); if (ov) ov.classList.add('open');
    doc.body.classList.add('modal-open');
    setTimeout(function () { var f = $('authEmail'); if (f && S.view !== 'account') { try { f.focus(); } catch (e) {} } }, 40);
  }
  function closeAuth() {
    var ov = $('authOverlay'); if (ov) ov.classList.remove('open');
    doc.body.classList.remove('modal-open');
  }
  function authViewsTabs(active) {
    return '<div class="auth-tabs" role="tablist" aria-label="로그인 방식">' +
      '<button type="button" class="auth-tab' + (active === 'login' ? ' active' : '') + '" data-auth-view="login" role="tab" aria-selected="' + (active === 'login') + '">로그인</button>' +
      '<button type="button" class="auth-tab' + (active === 'signup' ? ' active' : '') + '" data-auth-view="signup" role="tab" aria-selected="' + (active === 'signup') + '">회원가입</button>' +
      '<button type="button" class="auth-tab' + (active === 'reset' ? ' active' : '') + '" data-auth-view="reset" role="tab" aria-selected="' + (active === 'reset') + '">비밀번호 재설정</button>' +
      '</div>';
  }
  function authLegalHtml() {
    return '<p class="auth-legal">계속하면 <a href="privacy.html" target="_blank" rel="noopener noreferrer">개인정보처리방침</a> · <a href="terms.html" target="_blank" rel="noopener noreferrer">이용약관</a>에 동의하는 것으로 봅니다.</p>';
  }
  function renderAuthModal() {
    var body = $('authBody'); if (!body) return;
    var h = '';
    if (!S.configured) {
      h += '<div class="auth-setup">' +
        '<div class="auth-note info"><b>클라우드 로그인은 아직 설정되지 않았습니다</b>지금은 <b>게스트 모드</b>로 동작합니다. 이력·커스텀 규칙·프리셋·체크리스트는 이 브라우저(localStorage)에만 안전하게 저장되며 외부로 전송되지 않습니다.<br>운영자가 Supabase 프로젝트 주소와 Publishable(anon) 키를 <code>site-config.js</code>에 연결하면 이 창에서 이메일·Google 로그인과 기기 간 동기화가 켜집니다.</div>' +
        '<div class="auth-actions"><button type="button" class="btn btn-sm" id="btnAuthBackup">JSON 백업 내보내기</button>' +
        '<label class="btn btn-sm" for="authBackupFile">JSON 백업 가져오기</label>' +
        '<input type="file" id="authBackupFile" accept="application/json,.json" hidden></div>' +
        '<p class="auth-hint">게스트 데이터는 <b>데이터 관리 → JSON 백업</b>으로 언제든 내보내고 다른 브라우저에서 가져올 수 있습니다.</p>' +
        authLegalHtml() + '</div>';
      body.innerHTML = h; return;
    }
    if (S.recovery) {
      h += '<div class="auth-setup"><div class="auth-note info"><b>새 비밀번호 설정</b>재설정 메일의 링크로 접속했습니다. 새 비밀번호를 입력하세요.</div>' +
        '<form class="auth-form" id="authForm" data-view="recovery" novalidate>' +
        '<label for="authPassword">새 비밀번호</label><input type="password" id="authPassword" name="password" autocomplete="new-password" placeholder="새 비밀번호 (6자 이상)" required>' +
        '<label for="authPassword2">새 비밀번호 확인</label><input type="password" id="authPassword2" name="password2" autocomplete="new-password" placeholder="한 번 더 입력" required>' +
        '<div class="auth-error" id="authError" role="alert" hidden></div><div class="auth-success" id="authSuccess" role="status" hidden></div>' +
        '<button type="submit" class="btn btn-primary auth-submit" id="authSubmit">비밀번호 변경</button></form>' + authLegalHtml() + '</div>';
      body.innerHTML = h; return;
    }
    if (S.user && S.view === 'account') {
      var u = S.user, name = S.nickname || u.email || '내 계정';
      var counts = { history: 0, block: 0, allow: 0, presets: 0 };
      try {
        counts.history = STORE.list('history').length;
        STORE.list('terms').forEach(function (t) { if (t.kind === 'allow') counts.allow++; else counts.block++; });
        counts.presets = STORE.list('presets').length;
      } catch (e) {}
      var initial = (name || '?').trim().charAt(0).toUpperCase();
      h += '<div class="acct-panel">' +
        '<div class="acct-head"><span class="acct-avatar" aria-hidden="true">' + esc(initial) + '</span><div><div class="acct-name-lg">' + esc(name) + '</div><div class="acct-email">' + esc(u.email || '') + '</div></div></div>' +
        '<div class="acct-sync-row"><span class="sync-pill" id="authSyncState" data-state="' + esc(S.sync) + '">' + esc(syncPillText()) + '</span>' +
        '<span class="hint">' + (S.lastSyncAt ? ('마지막 동기화 ' + esc(fmtTime(S.lastSyncAt))) : '로그인 시 자동 동기화됩니다') + '</span></div>' +
        '<div class="acct-stats">' +
        '<div><b>' + counts.history + '</b><span>검수 이력</span></div>' +
        '<div><b>' + (counts.block + counts.allow) + '</b><span>커스텀 규칙</span></div>' +
        '<div><b>' + counts.presets + '</b><span>프리셋</span></div></div>' +
        '<div class="auth-actions"><button type="button" class="btn btn-primary btn-sm" id="btnSyncNow">지금 동기화</button>' +
        '<button type="button" class="btn btn-sm" id="btnAuthBackup">JSON 백업 내보내기</button>' +
        '<label class="btn btn-sm" for="authBackupFile">JSON 백업 가져오기</label>' +
        '<input type="file" id="authBackupFile" accept="application/json,.json" hidden></div>' +
        '<p class="auth-hint">다른 기기에서도 같은 이메일로 로그인하면 이력·커스텀 규칙·프리셋이 그대로 이어집니다. 로그아웃해도 이 브라우저에는 마지막 동기화 캐시가 남아 게스트처럼 이어서 쓸 수 있습니다.</p>' +
        '<div class="auth-actions"><button type="button" class="btn btn-sm" id="btnAuthLogout">로그아웃</button>' +
        '<button type="button" class="btn btn-sm btn-danger-ghost" id="btnDeleteCloud">클라우드 데이터 삭제</button></div>' +
        authLegalHtml() + '</div>';
      body.innerHTML = h; return;
    }
    /* 로그인 / 회원가입 / 비밀번호 재설정 */
    var view = (S.view === 'signup' || S.view === 'reset') ? S.view : 'login';
    h += authViewsTabs(view);
    h += '<form class="auth-form" id="authForm" data-view="' + view + '" novalidate>';
    if (view === 'signup') {
      h += '<label for="authNickname">닉네임 <span class="hint">(선택 · 헤더와 리포트에 표시)</span></label>' +
        '<input type="text" id="authNickname" name="nickname" maxlength="40" autocomplete="nickname" placeholder="예: OO피부과 마케팅팀">';
    }
    h += '<label for="authEmail">이메일</label><input type="email" id="authEmail" name="email" autocomplete="' + (view === 'login' ? 'username' : 'email') + '" placeholder="you@example.com" required>';
    if (view !== 'reset') {
      h += '<label for="authPassword">비밀번호</label><input type="password" id="authPassword" name="password" autocomplete="' + (view === 'login' ? 'current-password' : 'new-password') + '" placeholder="' + (view === 'signup' ? '비밀번호 (6자 이상)' : '비밀번호') + '" required>';
    }
    h += '<div class="auth-error" id="authError" role="alert" hidden></div><div class="auth-success" id="authSuccess" role="status" hidden></div>';
    h += '<button type="submit" class="btn btn-primary auth-submit" id="authSubmit">' + (view === 'login' ? '이메일로 로그인' : (view === 'signup' ? '회원가입' : '재설정 메일 보내기')) + '</button>';
    h += '</form>';
    if (view !== 'reset' && cfg().enableGoogleOAuth === true) {
      h += '<div class="auth-divider"><span>또는</span></div>' +
        '<button type="button" class="btn auth-google" id="btnGoogle"><span class="g-mark" aria-hidden="true">G</span>Google 계정으로 계속하기</button>';
    }
    h += '<p class="auth-hint">' + (view === 'login'
      ? '게스트로 쌓은 이력·커스텀 규칙·프리셋은 로그인하면 클라우드로 자동 병합됩니다. 로그인하지 않아도 모든 기능을 무료로 쓸 수 있습니다.'
      : (view === 'signup'
        ? '가입 후 받은 인증 메일의 링크를 누르면 계정이 활성화됩니다. 게스트 데이터는 첫 로그인 때 자동으로 병합됩니다.'
        : '가입한 이메일로 비밀번호 재설정 링크를 보내 드립니다.')) +
      (cfg().enableGoogleOAuth === true ? '' : ' Google 로그인은 준비 중이며, 지금은 이메일 로그인을 이용할 수 있습니다.') + '</p>';
    h += authLegalHtml();
    body.innerHTML = h;
  }
  function setAuthMessage(kind, msg) {
    var err = $('authError'), ok = $('authSuccess');
    if (err) { if (kind === 'error') { err.textContent = msg; err.hidden = false; } else { err.hidden = true; err.textContent = ''; } }
    if (ok) { if (kind === 'success') { ok.textContent = msg; ok.hidden = false; } else { ok.hidden = true; ok.textContent = ''; } }
  }
  function setAuthBusy(busy) {
    var btn = $('authSubmit'); if (btn) { btn.disabled = !!busy; if (busy) btn.setAttribute('data-label', btn.textContent); }
    var g = $('btnGoogle'); if (g) { g.disabled = !!busy; }
  }

  function doLogin(email, password) {
    if (!S.client) return setAuthMessage('error', '클라우드 로그인을 불러오는 중입니다. 잠시 후 다시 시도하세요.');
    if (!email || !password) return setAuthMessage('error', '이메일과 비밀번호를 입력하세요.');
    setAuthMessage('', ''); setAuthBusy(true);
    S.client.auth.signInWithPassword({ email: email, password: password }).then(function (res) {
      setAuthBusy(false);
      if (res.error) return setAuthMessage('error', mapAuthError(res.error));
      if (res.data && res.data.session) {
        closeAuth();
        handleSignedIn(res.data.session, { notify: true });
        toast('로그인했습니다. 클라우드와 동기화를 시작합니다.');
      } else setAuthMessage('error', '로그인에 실패했습니다.');
    }).catch(function (err) { setAuthBusy(false); setAuthMessage('error', mapAuthError(err)); });
  }
  function doSignup(email, password, nickname) {
    if (!S.client) return setAuthMessage('error', '클라우드 로그인을 불러오는 중입니다. 잠시 후 다시 시도하세요.');
    if (!email || !password) return setAuthMessage('error', '이메일과 비밀번호를 입력하세요.');
    if (password.length < 6) return setAuthMessage('error', '비밀번호는 6자 이상이어야 합니다.');
    setAuthMessage('', ''); setAuthBusy(true);
    S.client.auth.signUp({ email: email, password: password, options: { data: { nickname: nickname || '' }, emailRedirectTo: redirectUrl() } }).then(function (res) {
      setAuthBusy(false);
      if (res.error) return setAuthMessage('error', mapAuthError(res.error));
      if (res.data && res.data.session) {
        closeAuth();
        handleSignedIn(res.data.session, { notify: true });
        toast('회원가입과 로그인이 완료되었습니다. 클라우드와 동기화를 시작합니다.');
      } else {
        setAuthMessage('success', '가입 확인 메일을 보냈습니다. 메일함의 인증 링크를 누른 뒤 로그인하세요.');
      }
    }).catch(function (err) { setAuthBusy(false); setAuthMessage('error', mapAuthError(err)); });
  }
  function doReset(email) {
    if (!S.client) return setAuthMessage('error', '클라우드 로그인을 불러오는 중입니다. 잠시 후 다시 시도하세요.');
    if (!email) return setAuthMessage('error', '가입한 이메일 주소를 입력하세요.');
    setAuthMessage('', ''); setAuthBusy(true);
    S.client.auth.resetPasswordForEmail(email, { redirectTo: redirectUrl() }).then(function (res) {
      setAuthBusy(false);
      if (res.error) return setAuthMessage('error', mapAuthError(res.error));
      setAuthMessage('success', '비밀번호 재설정 메일을 보냈습니다(가입된 이메일인 경우). 메일의 링크를 눌러 새 비밀번호를 설정하세요.');
    }).catch(function (err) { setAuthBusy(false); setAuthMessage('error', mapAuthError(err)); });
  }
  function doUpdatePassword(pw, pw2) {
    if (!S.client) return;
    if (!pw || pw.length < 6) return setAuthMessage('error', '비밀번호는 6자 이상이어야 합니다.');
    if (pw !== pw2) return setAuthMessage('error', '두 비밀번호가 서로 다릅니다.');
    setAuthMessage('', ''); setAuthBusy(true);
    S.client.auth.updateUser({ password: pw }).then(function (res) {
      setAuthBusy(false);
      if (res.error) return setAuthMessage('error', mapAuthError(res.error));
      S.recovery = false;
      closeAuth();
      toast('비밀번호를 변경했습니다.');
    }).catch(function (err) { setAuthBusy(false); setAuthMessage('error', mapAuthError(err)); });
  }
  function doGoogle() {
    if (cfg().enableGoogleOAuth !== true) return setAuthMessage('error', 'Google 로그인은 준비 중입니다. 지금은 이메일 로그인을 이용해 주세요.');
    if (!S.client) return setAuthMessage('error', '클라우드 로그인을 불러오는 중입니다. 잠시 후 다시 시도하세요.');
    setAuthMessage('', '');
    try {
      var p = S.client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirectUrl(), queryParams: { prompt: 'select_account' } } });
      if (p && p.then) p.then(function (res) { if (res && res.error) setAuthMessage('error', mapAuthError(res.error)); }).catch(function (err) { setAuthMessage('error', mapAuthError(err)); });
    } catch (e) { setAuthMessage('error', mapAuthError(e)); }
  }
  function doLogout() {
    if (S.client && S.user) {
      S.client.auth.signOut().then(function () { handleSignedOut(); toast('로그아웃했습니다. 이 브라우저에서는 게스트 모드로 이어서 사용할 수 있습니다.'); })
        .catch(function () { handleSignedOut(); showLogoutFallback(); });
    } else {
      handleSignedOut();
    }
  }
  function showLogoutFallback() {
    /* 네트워크가 끊겨도 로컬 세션은 지운다 */
    try { Object.keys(root.localStorage).forEach(function (k) { if (k.indexOf('sb-') === 0 && k.indexOf('-auth-token') > 0) root.localStorage.removeItem(k); }); } catch (e) {}
  }

  /* ── 이벤트 연결 ────────────────────────────────────────────────────────── */
  function onDocClick(e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var openBtn = t.closest('[data-open-auth]');
    if (openBtn) { e.preventDefault(); openAuth(openBtn.getAttribute('data-open-auth') || 'login'); return; }
    if (t.closest('#btnAuth')) { openAuth('login'); return; }
    if (t.closest('#acctBadge, #syncPill')) { if (S.user) openAuth('account'); return; }
    if (t.closest('#btnLogout')) { doLogout(); return; }
    if (t.closest('#authClose') || t.id === 'authOverlay') { closeAuth(); return; }
  }
  function onAuthBodyClick(e) {
    var t = e.target; if (!t || !t.closest) return;
    var tab = t.closest('[data-auth-view]');
    if (tab) { S.view = tab.getAttribute('data-auth-view'); S.recovery = false; renderAuthModal(); return; }
    var bEl = t.closest('button[id]');
    var id = bEl ? bEl.id : t.id;
    if (id === 'btnGoogle') { doGoogle(); return; }
    if (id === 'btnSyncNow') { syncNow({ notify: true }).then(function () { renderAuthModal(); }); return; }
    if (id === 'btnAuthLogout') { closeAuth(); doLogout(); return; }
    if (id === 'btnAuthBackup') { if (root.ADCHECK_APP && root.ADCHECK_APP.exportBackup) root.ADCHECK_APP.exportBackup(); return; }
    if (id === 'btnDeleteCloud') { doDeleteCloudData(); return; }
  }
  function doDeleteCloudData() {
    if (!S.client || !S.user) return;
    if (!root.confirm('클라우드에 동기화된 이력·커스텀 규칙·프리셋을 모두 삭제할까요? 계정(로그인)은 유지되며, 이 브라우저에 캐시된 목록도 비워집니다. 이 작업은 되돌릴 수 없습니다.')) return;
    S.client.rpc('adcheck_delete_my_data').then(function (res) {
      if (res && res.error) throw res.error;
      STORE.clearLocalData({ silent: true });
      STORE.setMeta({ ownerUserId: S.user.id, lastSyncAt: null });
      STORE.emitAll('sync');
      S.lastSyncAt = null; S.sync = 'synced'; renderSyncPill();
      renderAuthModal();
      toast('클라우드 데이터를 삭제했습니다.');
    }).catch(function (err) {
      setAuthMessage('error', (err && (err.message || err.msg)) || '데이터 삭제에 실패했습니다. 잠시 후 다시 시도하세요.');
    });
  }
  function onAuthBodySubmit(e) {
    var form = e.target;
    if (!form || !form.getAttribute) return;
    e.preventDefault();
    var view = form.getAttribute('data-view');
    var emailEl = form.querySelector('#authEmail');
    var pwEl = form.querySelector('#authPassword');
    var email = emailEl ? String(emailEl.value || '').trim() : '';
    var pw = pwEl ? String(pwEl.value || '') : '';
    if (view === 'login') doLogin(email, pw);
    else if (view === 'signup') { var nEl = form.querySelector('#authNickname'); doSignup(email, pw, nEl ? String(nEl.value || '').trim() : ''); }
    else if (view === 'reset') doReset(email);
    else if (view === 'recovery') { var p2 = form.querySelector('#authPassword2'); doUpdatePassword(pw, p2 ? String(p2.value || '') : ''); }
  }
  function onKeydown(e) {
    if (e.key === 'Escape') {
      var ov = $('authOverlay');
      if (ov && ov.classList && ov.classList.contains('open')) closeAuth();
    }
  }
  function bind() {
    doc.addEventListener('click', onDocClick);
    doc.addEventListener('keydown', onKeydown);
    var body = $('authBody');
    if (body) { body.addEventListener('click', onAuthBodyClick); body.addEventListener('submit', onAuthBodySubmit); }
    doc.addEventListener('adcheck:datachanged', function (e) {
      var reason = e.detail && e.detail.reason;
      if (!S.user || reason === 'sync') return;
      scheduleSync(reason === 'import' || reason === 'merge' ? 120 : 700);
    });
  }

  /* ── 초기화 ─────────────────────────────────────────────────────────────── */
  function init() {
    S.configured = isValidConfig();
    renderAccount();
    bind();
    if (!S.configured) return;
    loadSdk().then(function (sb) {
      var c = cfg();
      S.client = sb.createClient(cleanUrl(c.supabaseUrl), keyOf(c), {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' }
      });
      S.ready = true;
      try {
        S.client.auth.onAuthStateChange(function (event, session) {
          S.lastEvent = event;
          if (event === 'PASSWORD_RECOVERY') { S.recovery = true; S.view = 'recovery'; openAuth('recovery'); return; }
          if (event === 'SIGNED_OUT' || !session) { handleSignedOut(); return; }
          if (session) handleSignedIn(session, {});
        });
      } catch (e) {}
      S.client.auth.getSession().then(function (res) {
        var session = res && res.data && res.data.session;
        if (session) handleSignedIn(session, {}); else handleSignedOut();
      }).catch(function () { handleSignedOut(); });
      startTimers();
    }).catch(function () { S.ready = false; /* SDK 로드 실패 → 게스트 모드 유지 */ });
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init);
  else init();

  root.ADCHECK_CLOUD_API = {
    getState: function () {
      return {
        configured: S.configured, ready: S.ready, signedIn: !!S.user,
        email: S.user ? (S.user.email || '') : '', nickname: S.nickname, userId: S.user ? S.user.id : null,
        sync: S.sync, lastSyncAt: S.lastSyncAt, lastError: S.lastError, lastEvent: S.lastEvent,
        realtime: cfg().realtime !== false
      };
    },
    isConfigured: function () { return S.configured; },
    isSignedIn: function () { return !!S.user; },
    syncNow: syncNow, signOut: doLogout, openAuth: openAuth, closeAuth: closeAuth,
    renderAccount: renderAccount, refresh: syncNow,
    _internals: { S: S, toRemote: toRemote, fromRemote: fromRemote, mapAuthError: mapAuthError, redirectUrl: redirectUrl }
  };
})(typeof window !== 'undefined' ? window : this);
