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
  function str(v, max) { v = (v === null || v === undefined) ? '' : String(v); return max ? v.slice(0, max) : v; }
  function bool(v) { return v === true || v === 'true' || v === 1; }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function newId() {
    try { if (root.crypto && typeof root.crypto.randomUUID === 'function') return 'c-' + root.crypto.randomUUID(); } catch (e) {}
    return 'c-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
  }
  function parseArray(txt) {
    if (!txt) return [];
    try { var v = JSON.parse(txt); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function obj(v) { return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {}; }

  /* ── 레코드 정규화 (불러온 값·클라우드 행·가져온 백업 모두 통과) ─────────── */
  function normHistory(r) {
    r = obj(r);
    var out = {
      clientId: str(r.clientId, 80),
      pack: ['hospital', 'cosmetic', 'supplement'].indexOf(r.pack) >= 0 ? r.pack : 'hospital',
      title: str(r.title, 120),
      text: str(r.text, 20000),
      resultText: r.resultText ? str(r.resultText, 20000) : '',
      score: Math.max(0, Math.min(100, parseInt(r.score, 10) || 0)),
      grade: str(r.grade, 20),
      fatal: Math.max(0, parseInt(r.fatal, 10) || 0),
      warn: Math.max(0, parseInt(r.warn, 10) || 0),
      info: Math.max(0, parseInt(r.info, 10) || 0),
      total: Math.max(0, parseInt(r.total, 10) || 0),
      memo: str(r.memo, 300),
      tags: arr(r.tags).map(function (t) { return str(t, 24).trim(); }).filter(Boolean).slice(0, 10),
      client: str(r.client, 60),
      media: str(r.media, 60),
      channel: str(r.channel, 12),
      reviewNo: str(r.reviewNo, 60),
      createdAt: str(r.createdAt, 40) || nowISO(),
      updatedAt: str(r.updatedAt, 40) || nowISO(),
      deleted: bool(r.deleted)
    };
    if (!out.clientId) out.clientId = newId();
    return out;
  }
  function normTerm(r) {
    r = obj(r);
    var out = {
      clientId: str(r.clientId, 80),
      kind: r.kind === 'allow' ? 'allow' : 'block',
      term: str(r.term, 80).trim(),
      pack: ['all', 'hospital', 'cosmetic', 'supplement'].indexOf(r.pack) >= 0 ? r.pack : 'all',
      note: str(r.note, 200),
      createdAt: str(r.createdAt, 40) || nowISO(),
      updatedAt: str(r.updatedAt, 40) || nowISO(),
      deleted: bool(r.deleted)
    };
    if (!out.clientId) out.clientId = newId();
    return out;
  }
  function normPreset(r) {
    r = obj(r);
    var out = {
      clientId: str(r.clientId, 80),
      name: str(r.name, 80).trim(),
      client: str(r.client, 60),
      pack: ['hospital', 'cosmetic', 'supplement'].indexOf(r.pack) >= 0 ? r.pack : 'hospital',
      reviewNo: str(r.reviewNo, 60),
      channel: str(r.channel, 12),
      memo: str(r.memo, 200),
      createdAt: str(r.createdAt, 40) || nowISO(),
      updatedAt: str(r.updatedAt, 40) || nowISO(),
      deleted: bool(r.deleted)
    };
    if (!out.clientId) out.clientId = newId();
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
    db.meta = obj((function () { try { return JSON.parse(readRaw(KEY.meta) || '{}'); } catch (e) { return {}; } })());
    db.checks = obj((function () { try { return JSON.parse(readRaw(KEY.checks) || '{}'); } catch (e) { return {}; } })());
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
        var keep = {};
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
    var localById = {}, remoteById = {}, i;
    for (i = 0; i < db[table].length; i++) localById[db[table][i].clientId] = db[table][i];
    for (i = 0; i < remoteRows.length; i++) remoteById[remoteRows[i].clientId] = remoteRows[i];
    var changed = false, toPush = [], seen = {};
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
  function getMeta() { return { ownerUserId: db.meta.ownerUserId || null, lastSyncAt: db.meta.lastSyncAt || null }; }
  function setMeta(patch) {
    patch = obj(patch);
    for (var k in patch) if (Object.prototype.hasOwnProperty.call(patch, k)) db.meta[k] = patch[k];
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
    return {
      app: 'adcheck-pro', schema: 1, exportedAt: nowISO(),
      data: {
        history: db.history.slice(),
        terms: db.terms.slice(),
        presets: db.presets.slice(),
        checks: db.checks
      }
    };
  }
  function importBackup(objIn) {
    var o = obj(objIn);
    var data = obj(o.data && typeof o.data === 'object' ? o.data : o);
    var now = nowISO(), counts = { added: 0, updated: 0, skipped: 0 };
    TABLES.forEach(function (t) {
      var rows = arr(data[t]);
      rows.forEach(function (raw) {
        if (!raw || typeof raw !== 'object') { counts.skipped++; return; }
        var r = normRow(t, raw);
        if (t === 'terms' && !r.term) { counts.skipped++; return; }
        if (t === 'presets' && !r.name) { counts.skipped++; return; }
        if (t === 'history' && !r.text) { counts.skipped++; return; }
        if (!raw.updatedAt) r.updatedAt = now;
        var prev = find(t, r.clientId);
        if (!prev) { db[t].push(r); counts.added++; }
        else if (ts(r.updatedAt) >= ts(prev.updatedAt)) { r.createdAt = prev.createdAt || r.createdAt; db[t][db[t].indexOf(prev)] = r; counts.updated++; }
        else counts.skipped++;
      });
      save(t);
    });
    var ch = obj(data.checks);
    Object.keys(ch).forEach(function (k) { if (ch[k]) db.checks[k] = true; });
    saveChecks();
    emitAll('import');
    return counts;
  }

  /* ── 검색 시 활성 커스텀 규칙 조회 (app.js 스캔에서 사용) ──────────────── */
  function activeTerms(kind, pack) {
    var out = [], seen = {};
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
