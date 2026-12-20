/* AdCheck Pro — 로컬 저장소 (게스트 기본값 · localStorage, 외부 요청 0)
   - 저장 대상: 검수 이력(history) · 커스텀 금칙어/허용어(terms) · 브랜드·심의필 프리셋(presets) · 체크리스트(checks)
   - 모든 레코드는 clientId + updatedAt + deleted(소프트 삭제) 를 가져 로그인 시 클라우드와
     마지막 쓰기 우선(LWW) 병합이 가능하다. (cloud.js 가 이 API 위에서 동작한다)
   - localStorage 를 쓸 수 없는 환경(file:// 등)은 메모리 저장으로 자동 폴백한다.
   - 이 파일은 네트워크를 전혀 쓰지 않는다. */
(function (root) {
  'use strict';
  var NS = 'adcheck.v1.';
  var KEY = { history: NS + 'history', terms: NS + 'terms', presets: NS + 'presets', meta: NS + 'meta', checks: NS + 'checks' };
  var TABLES = ['history', 'terms', 'presets'];
  var ACTIVE_LIMIT = { history: 300, terms: 200, presets: 100 };
  var TOMBSTONE_KEEP_DAYS = 90;

  var MAX_FUTURE_SKEW_MS = 10 * 60 * 1000;            /* 클라이언트 시계 오차 허용(10분) — 초과 미래 시각은 now() 로 클램프 */
  var MIN_TS_MS = Date.parse('2000-01-01T00:00:00Z');
  var CHECK_ID_RE = /^(hospital|cosmetic|supplement)-\d{1,3}$/;
  var mem = {};
  var lsOK = (function () {
    try { var k = NS + 'probe'; root.localStorage.setItem(k, '1'); root.localStorage.removeItem(k); return true; } catch (e) { return false; }
  })();

  function readRaw(key) {
    try {
      if (lsOK) return root.localStorage.getItem(key);
      return Object.prototype.hasOwnProperty.call(mem, key) ? mem[key] : null;
    } catch (e) { return null; }
  }
  function writeRaw(key, val) {
    try {
      if (lsOK) { root.localStorage.setItem(key, val); return true; }
      mem[key] = val; return true;
    } catch (e) {
      /* 용량 초과 등: 이력에서 오래된 항목을 덜어내고 한 번 더 시도한다 */
      try {
        if (db.history && db.history.length > 20) {
          db.history.sort(function (a, b) { return ts(a.createdAt) - ts(b.createdAt); });
          db.history = db.history.slice(Math.floor(db.history.length / 4));
          if (lsOK) root.localStorage.setItem(key, val); else mem[key] = val;
          return true;
        }
      } catch (e2) {}
      return false;
    }
  }
  function nowISO() { return new Date().toISOString(); }
  function ts(v) { var n = Date.parse(v || ''); return isNaN(n) ? 0 : n; }
  /* 객체·배열은 문자열로 강제 변환하지 않는다(String({toString:'x'}) 크래시·프로토 가젯 방지) */
  function str(v, max) {
    if (v === null || v === undefined) return '';
    var t = typeof v;
    if (t === 'object' || t === 'function' || t === 'symbol') return '';
    v = String(v);
    return max ? v.slice(0, max) : v;
  }
  function bool(v) { return v === true || v === 'true' || v === 1; }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function pick(o, k) { return Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined; }
  function num(v, lo, hi) {
    var n = (typeof v === 'number') ? v : parseInt(str(v, 20), 10);
    if (!isFinite(n)) n = lo || 0;
    n = Math.floor(n);
    if (typeof lo === 'number' && n < lo) n = lo;
    if (typeof hi === 'number' && n > hi) n = hi;
    return n;
  }
  /* 위험 키(__proto__/constructor/prototype)와 임의 문자열 ID 차단 */
  function isDangerKey(k) { k = String(k); return k === '__proto__' || k === 'constructor' || k === 'prototype'; }
  function safeId(v) {
    var s = str(v, 80).trim();
    if (!s || isDangerKey(s) || !/^[A-Za-z0-9._:@-]{1,80}$/.test(s)) return newId();
    return s;
  }
  /* 시각 검증: 파싱 불가·2000년 이전·now+10분 초과(미래 LWW 영구 잠금 공격)는 now() 로 클램프 */
  function safeISO(v, fallback) {
    var s = str(v, 60).trim();
    var t = Date.parse(s);
    var now = Date.now();
    if (isNaN(t) || t > now + MAX_FUTURE_SKEW_MS || t < MIN_TS_MS) {
      if (!s && fallback === 'keep') return nowISO();
      return nowISO();
    }
    var iso = new Date(t).toISOString();
    return iso;
  }
  function newId() {
    try { if (root.crypto && typeof root.crypto.randomUUID === 'function') return 'c-' + root.crypto.randomUUID(); } catch (e) {}
    return 'c-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
  }
  function parseArray(txt) {
    if (!txt) return [];
    try { var v = JSON.parse(txt); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function obj(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    if (typeof Node !== 'undefined' && v.nodeType) return {};   /* DOM 클로버링 요소 방어 */
    return v;
  }
  /* 체크리스트 키: 허용된 패턴만, 프로토타입 키·임의 키 폐기, 200개 상한 */
  function sanitizeChecks(v) {
    var src = obj(v), out = {}, n = 0, keys = Object.keys(src).slice(0, 500);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (isDangerKey(k) || !CHECK_ID_RE.test(k)) continue;
      if (pick(src, k)) { out[k] = true; if (++n >= 200) break; }
    }
    return out;
  }

  /* ── 레코드 정규화 (불러온 값·클라우드 행·가져온 백업 모두 통과) ─────────── */
  function normHistory(r) {
    r = obj(r);
    var pack = pick(r, 'pack');
    var rawTags = arr(pick(r, 'tags')).slice(0, 20);
    var out = {
      clientId: safeId(pick(r, 'clientId')),
      pack: ['hospital', 'cosmetic', 'supplement'].indexOf(pack) >= 0 ? pack : 'hospital',
      title: str(pick(r, 'title'), 120),
      text: str(pick(r, 'text'), 20000),
      resultText: str(pick(r, 'resultText'), 20000),
      score: num(pick(r, 'score'), 0, 100),
      grade: str(pick(r, 'grade'), 20),
      fatal: num(pick(r, 'fatal'), 0, 100000),
      warn: num(pick(r, 'warn'), 0, 100000),
      info: num(pick(r, 'info'), 0, 100000),
      total: num(pick(r, 'total'), 0, 100000),
      memo: str(pick(r, 'memo'), 300),
      tags: rawTags.map(function (t) { return str(t, 24).trim(); }).filter(Boolean).slice(0, 10),
      client: str(pick(r, 'client'), 60),
      media: str(pick(r, 'media'), 60),
      channel: str(pick(r, 'channel'), 12),
      reviewNo: str(pick(r, 'reviewNo'), 60),
      createdAt: safeISO(pick(r, 'createdAt')),
      updatedAt: safeISO(pick(r, 'updatedAt')),
      deleted: bool(pick(r, 'deleted'))
    };
    return out;
  }
  function normTerm(r) {
    r = obj(r);
    var pack = pick(r, 'pack');
    var out = {
      clientId: safeId(pick(r, 'clientId')),
      kind: pick(r, 'kind') === 'allow' ? 'allow' : 'block',
      term: str(pick(r, 'term'), 80).trim(),
      pack: ['all', 'hospital', 'cosmetic', 'supplement'].indexOf(pack) >= 0 ? pack : 'all',
      note: str(pick(r, 'note'), 200),
      createdAt: safeISO(pick(r, 'createdAt')),
      updatedAt: safeISO(pick(r, 'updatedAt')),
      deleted: bool(pick(r, 'deleted'))
    };
    return out;
  }
  function normPreset(r) {
    r = obj(r);
    var pack = pick(r, 'pack');
    var out = {
      clientId: safeId(pick(r, 'clientId')),
      name: str(pick(r, 'name'), 80).trim(),
      client: str(pick(r, 'client'), 60),
      pack: ['hospital', 'cosmetic', 'supplement'].indexOf(pack) >= 0 ? pack : 'hospital',
      reviewNo: str(pick(r, 'reviewNo'), 60),
      channel: str(pick(r, 'channel'), 12),
      memo: str(pick(r, 'memo'), 200),
      createdAt: safeISO(pick(r, 'createdAt')),
      updatedAt: safeISO(pick(r, 'updatedAt')),
      deleted: bool(pick(r, 'deleted'))
    };
    return out;
  }
  function normRow(table, r) {
    if (table === 'history') return normHistory(r);
    if (table === 'terms') return normTerm(r);
    return normPreset(r);
  }

  /* ── 초기 로드 ──────────────────────────────────────────────────────────── */
  var db = { history: [], terms: [], presets: [], meta: {}, checks: {} };
  function load() {
    TABLES.forEach(function (t) {
      db[t] = parseArray(readRaw(KEY[t])).map(function (r) { return normRow(t, r); }).slice(0, 600);
    });
    var rawMeta = obj((function () { try { return JSON.parse(readRaw(KEY.meta) || '{}'); } catch (e) { return {}; } })());
    db.meta = {};
    if (pick(rawMeta, 'ownerUserId')) db.meta.ownerUserId = str(pick(rawMeta, 'ownerUserId'), 80);
    if (pick(rawMeta, 'lastSyncAt')) db.meta.lastSyncAt = str(pick(rawMeta, 'lastSyncAt'), 60);
    db.checks = sanitizeChecks((function () { try { return JSON.parse(readRaw(KEY.checks) || '{}'); } catch (e) { return {}; } })());
  }
  function save(table) { return writeRaw(KEY[table], JSON.stringify(db[table])); }
  function saveMeta() { writeRaw(KEY.meta, JSON.stringify(db.meta)); }
  function saveChecks() { writeRaw(KEY.checks, JSON.stringify(db.checks)); }

  function emit(table, reason) {
    try {
      var ev;
      if (typeof root.CustomEvent === 'function') ev = new root.CustomEvent('adcheck:datachanged', { detail: { table: table || null, reason: reason || 'change' } });
      else { ev = document.createEvent('CustomEvent'); ev.initCustomEvent('adcheck:datachanged', false, false, { table: table || null, reason: reason || 'change' }); }
      document.dispatchEvent(ev);
    } catch (e) {}
  }
  function emitAll(reason) { emit(null, reason || 'change'); }

  /* ── 정리: 소프트 삭제 묘비 보관 기한 · 활성 항목 상한 ──────────────────── */
  function prune() {
    var cutoff = Date.now() - TOMBSTONE_KEEP_DAYS * 86400000;
    var changed = false;
    TABLES.forEach(function (t) {
      var before = db[t].length;
      db[t] = db[t].filter(function (r) { return !(r.deleted && ts(r.updatedAt) < cutoff); });
      var active = db[t].filter(function (r) { return !r.deleted; });
      if (active.length > ACTIVE_LIMIT[t]) {
        active.sort(function (a, b) { return ts(b.createdAt) - ts(a.createdAt); });
        var keep = Object.create(null);
        active.slice(0, ACTIVE_LIMIT[t]).forEach(function (r) { keep[r.clientId] = 1; });
        db[t] = db[t].filter(function (r) { return r.deleted || keep[r.clientId]; });
      }
      if (db[t].length !== before) { save(t); changed = true; }
    });
    return changed;
  }

  /* ── 공개 API ───────────────────────────────────────────────────────────── */
  function list(table) {
    return db[table].filter(function (r) { return !r.deleted; }).map(function (r) { return r; });
  }
  function find(table, clientId) {
    for (var i = 0; i < db[table].length; i++) if (db[table][i].clientId === clientId) return db[table][i];
    return null;
  }
  function upsert(table, rec, opts) {
    opts = opts || {};
    var norm = normRow(table, rec);
    var idx = -1;
    for (var i = 0; i < db[table].length; i++) if (db[table][i].clientId === norm.clientId) { idx = i; break; }
    if (idx >= 0) {
      var prev = db[table][idx];
      norm.createdAt = prev.createdAt || norm.createdAt;
      if (!norm.updatedAt || norm.updatedAt === prev.updatedAt) norm.updatedAt = nowISO();
      db[table][idx] = norm;
    } else {
      if (!norm.createdAt) norm.createdAt = nowISO();
      norm.updatedAt = nowISO();
      db[table].push(norm);
    }
    save(table);
    if (!opts.silent) emit(table, 'upsert');
    return norm;
  }
  function remove(table, clientId, opts) {
    opts = opts || {};
    var r = find(table, clientId);
    if (!r) return false;
    r.deleted = true;
    r.updatedAt = nowISO();
    save(table);
    if (!opts.silent) emit(table, 'delete');
    return true;
  }
  function mergeRemote(table, remoteRows, opts) {
    opts = opts || {};
    remoteRows = arr(remoteRows).map(function (r) { return normRow(table, r); });
    var localById = Object.create(null), remoteById = Object.create(null), i;
    for (i = 0; i < db[table].length; i++) localById[db[table][i].clientId] = db[table][i];
    for (i = 0; i < remoteRows.length; i++) remoteById[remoteRows[i].clientId] = remoteRows[i];
    var changed = false, toPush = [], seen = Object.create(null);
    remoteRows.forEach(function (rr) {
      var lr = localById[rr.clientId];
      if (!lr) { db[table].push(rr); localById[rr.clientId] = rr; changed = true; }
      else if (ts(rr.updatedAt) > ts(lr.updatedAt)) {
        for (var k = 0; k < db[table].length; k++) if (db[table][k].clientId === rr.clientId) { db[table][k] = rr; break; }
        localById[rr.clientId] = rr; changed = true;
      } else if (ts(lr.updatedAt) > ts(rr.updatedAt) || (lr.deleted !== rr.deleted)) {
        if (!seen[lr.clientId]) { toPush.push(lr); seen[lr.clientId] = 1; }
      }
    });
    db[table].forEach(function (lr) {
      if (!remoteById[lr.clientId] && !seen[lr.clientId]) { toPush.push(lr); seen[lr.clientId] = 1; }
    });
    if (changed) { save(table); if (!opts.silent) emit(table, 'merge'); }
    return { changed: changed, toPush: toPush };
  }
  function getMeta() {
    var owner = db.meta.ownerUserId;
    if (!(typeof owner === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(owner))) owner = null;
    return { ownerUserId: owner, lastSyncAt: db.meta.lastSyncAt || null };
  }
  function setMeta(patch) {
    patch = obj(patch);
    if (Object.prototype.hasOwnProperty.call(patch, 'ownerUserId')) db.meta.ownerUserId = patch.ownerUserId ? str(patch.ownerUserId, 80) : null;
    if (Object.prototype.hasOwnProperty.call(patch, 'lastSyncAt')) db.meta.lastSyncAt = patch.lastSyncAt ? safeISO(patch.lastSyncAt) : null;
    saveMeta();
  }
  /* 게스트 초기화 / 다른 계정 로그인 시 로컬 캐시 비우기 — 클라우드는 건드리지 않는다 */
  function clearLocalData(opts) {
    opts = opts || {};
    TABLES.forEach(function (t) { db[t] = []; try { if (lsOK) root.localStorage.removeItem(KEY[t]); else delete mem[KEY[t]]; } catch (e) {} });
    if (opts.includeChecks) {
      db.checks = {};
      try { if (lsOK) root.localStorage.removeItem(KEY.checks); else delete mem[KEY.checks]; } catch (e2) {}
    }
    if (opts.includeOwner) {
      db.meta = {};
      try { if (lsOK) root.localStorage.removeItem(KEY.meta); else delete mem[KEY.meta]; } catch (e3) {}
    }
    if (!opts.silent) emitAll(opts.reason || 'clear');
  }
  function clearAll() {
    var wasOwner = db.meta.ownerUserId || null;
    TABLES.forEach(function (t) { db[t] = []; try { if (lsOK) root.localStorage.removeItem(KEY[t]); else delete mem[KEY[t]]; } catch (e) {} });
    db.checks = {};
    db.meta = { ownerUserId: null, lastSyncAt: null };
    try {
      if (lsOK) { root.localStorage.removeItem(KEY.checks); root.localStorage.removeItem(KEY.meta); }
      else { delete mem[KEY.checks]; delete mem[KEY.meta]; }
    } catch (e2) {}
    emitAll('clear');
    return { previousOwner: wasOwner };
  }

  /* ── 체크리스트(업종별 실전 체크) ──────────────────────────────────────── */
  function getChecks() { return db.checks; }
  function setCheck(id, on) {
    id = String(id || '');
    if (!CHECK_ID_RE.test(id)) return db.checks;
    if (on) db.checks[id] = true; else delete db.checks[id];
    saveChecks();
    return db.checks;
  }
  function clearChecks(prefix) {
    if (!prefix) { db.checks = {}; }
    else { Object.keys(db.checks).forEach(function (k) { if (k.indexOf(prefix + '-') === 0) delete db.checks[k]; }); }
    saveChecks();
    return db.checks;
  }

  /* ── JSON 백업 내보내기 · 가져오기 ─────────────────────────────────────── */
  function exportBackup() {
    var checksOut = {};
    Object.keys(db.checks).forEach(function (k) { if (CHECK_ID_RE.test(k) && db.checks[k]) checksOut[k] = true; });
    return {
      app: 'adcheck-pro', schema: 1, exportedAt: nowISO(),
      data: {
        history: db.history.slice(),
        terms: db.terms.slice(),
        presets: db.presets.slice(),
        checks: checksOut
      }
    };
  }
  function importBackup(objIn) {
    var o = obj(objIn);
    var rawData = Object.prototype.hasOwnProperty.call(o, 'data') ? o.data : o;
    var data = obj(rawData);
    var now = nowISO(), counts = { added: 0, updated: 0, skipped: 0 };
    var MAX_ROWS = 1000, MAX_CHECKS_IMPORT = 500;
    TABLES.forEach(function (t) {
      var src = Object.prototype.hasOwnProperty.call(data, t) ? data[t] : [];
      var all = arr(src);
      var rows = all.slice(0, MAX_ROWS);
      if (all.length > MAX_ROWS) counts.skipped += all.length - MAX_ROWS;
      rows.forEach(function (raw) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { counts.skipped++; return; }
        var r = normRow(t, raw);
        if (t === 'terms' && !r.term) { counts.skipped++; return; }
        if (t === 'presets' && !r.name) { counts.skipped++; return; }
        if (t === 'history' && !r.text) { counts.skipped++; return; }
        if (!pick(raw, 'updatedAt')) r.updatedAt = now;
        var prev = find(t, r.clientId);
        if (!prev) { db[t].push(r); counts.added++; }
        else if (ts(r.updatedAt) >= ts(prev.updatedAt)) { r.createdAt = prev.createdAt || r.createdAt; db[t][db[t].indexOf(prev)] = r; counts.updated++; }
        else counts.skipped++;
      });
      save(t);
    });
    var ch = sanitizeChecks(Object.prototype.hasOwnProperty.call(data, 'checks') ? data.checks : {});
    var added = 0, ckeys = Object.keys(ch).slice(0, MAX_CHECKS_IMPORT);
    ckeys.forEach(function (k) { db.checks[k] = true; added++; });
    saveChecks();
    prune();
    emitAll('import');
    return counts;
  }

  /* ── 검색 시 활성 커스텀 규칙 조회 (app.js 스캔에서 사용) ──────────────── */
  function activeTerms(kind, pack) {
    var out = [], seen = Object.create(null);
    db.terms.forEach(function (r) {
      if (r.deleted || r.kind !== kind) return;
      if (r.pack !== 'all' && r.pack !== pack) return;
      var key = r.term.toLowerCase().replace(/\s+/g, '');
      if (!key || seen[key]) return;
      seen[key] = 1; out.push(r.term);
    });
    return out;
  }

  load();
  prune();

  root.ADCHECK_STORE = {
    TABLES: TABLES,
    list: list, find: find, upsert: upsert, remove: remove, mergeRemote: mergeRemote,
    getTombstones: function (t) { return db[t].filter(function (r) { return r.deleted; }); },
    getMeta: getMeta, setMeta: setMeta,
    clearLocalData: clearLocalData, clearAll: clearAll, prune: prune,
    getChecks: getChecks, setCheck: setCheck, clearChecks: clearChecks,
    exportBackup: exportBackup, importBackup: importBackup,
    activeTerms: activeTerms,
    newId: newId, emit: emit, emitAll: emitAll, normRow: normRow,
    isPersistent: function () { return lsOK; }
  };
})(typeof window !== 'undefined' ? window : this);
