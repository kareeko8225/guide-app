// app.js: 閲覧専用PWAの画面と GitHub 読み取り。書き込み API は使わない。
// 外部への送信先は https://api.github.com のみ。ダミーデータは同一オリジンの相対パスで読む。
(function () {
'use strict';
var P = window.GuideParser;
var API_BASE = 'https://api.github.com';
var DEFAULT_REPO = 'kareeko8225/guide-data';
var DB_NAME = 'guide-app'; var STORE_SETTINGS = 'settings'; var STORE_CACHE = 'cache'; var STORE_META = 'meta';
var state = { repo: DEFAULT_REPO, token: '', mode: 'github', characters: [], files: {}, appendix: [], lastSync: null, offline: false };
var $ = function (id) { return document.getElementById(id); };
function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function setStatus(msg, offline) { var s = $('statusBar'); s.textContent = msg; s.classList.toggle('offline', !!offline); }
// ---- IndexedDB ----
function openDb() { return new Promise(function (res, rej) { var r = indexedDB.open(DB_NAME, 1); r.onupgradeneeded = function () { var db = r.result; if (!db.objectStoreNames.contains(STORE_SETTINGS)) db.createObjectStore(STORE_SETTINGS); if (!db.objectStoreNames.contains(STORE_CACHE)) db.createObjectStore(STORE_CACHE); if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META); }; r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); }
function idbGet(db, store, key) { return new Promise(function (res, rej) { var t = db.transaction(store, 'readonly'); var q = t.objectStore(store).get(key); q.onsuccess = function () { res(q.result); }; q.onerror = function () { rej(q.error); }; }); }
function idbPut(db, store, key, value) { return new Promise(function (res, rej) { var t = db.transaction(store, 'readwrite'); var q = t.objectStore(store).put(value, key); q.onsuccess = function () { res(); }; q.onerror = function () { rej(q.error); }; }); }
function idbDelete(db, store, key) { return new Promise(function (res, rej) { var t = db.transaction(store, 'readwrite'); var q = t.objectStore(store).delete(key); q.onsuccess = function () { res(); }; q.onerror = function () { rej(q.error); }; }); }
var dbPromise = null;
function getDb() { if (!dbPromise) dbPromise = openDb(); return dbPromise; }
// ---- GitHub 読み取り（GET のみ） ----
function ghFetch(path) {
  var url = API_BASE + '/repos/' + state.repo + path;
  var headers = { 'Accept': 'application/vnd.github+json' };
  if (state.token) headers['Authorization'] = 'Bearer ' + state.token;
  return fetch(url, { headers: headers }).then(function (resp) {
    if (resp.status === 401 || resp.status === 403) throw new Error('GitHub の認証に失敗しました（401/403）。トークンの権限・有効期限を確認してください。');
    if (resp.status === 404) throw new Error('リポジトリまたはファイルが見つかりません（404）。リポジトリ名を確認してください。');
    if (!resp.ok) throw new Error('GitHub API の取得に失敗しました（HTTP ' + resp.status + '）。');
    return resp.json();
  });
}
function ghGetText(path, sha) {
  return getDb().then(function (db) { return idbGet(db, STORE_CACHE, path).then(function (cached) {
    if (cached && cached.sha === sha) return cached.content;
    return ghFetch('/contents/' + path + '?ref=main').then(function (data) {
      var content = '';
      if (data && data.content) { content = decodeURIComponent(escape(window.atob(String(data.content).replace(/\n/g, '')))); }
      else if (typeof data === 'string') { content = data; }
      return idbPut(db, STORE_CACHE, path, { sha: sha, content: content, updatedAt: Date.now() }).then(function () { return content; });
    });
  }); });
}
function loadFromGitHub() {
  setStatus('GitHub からファイル一覧を取得しています…');
  return ghFetch('/git/trees/main?recursive=1').then(function (tree) {
    var entries = (tree.tree || []).filter(function (e) { return e.type === 'blob'; });
    var byPath = {};
    entries.forEach(function (e) { byPath[e.path] = e.sha; });
    var charPath = 'characters.json';
    if (!byPath[charPath]) throw new Error('characters.json がリポジトリに見つかりません。');
    return ghGetText(charPath, byPath[charPath]).then(function (charsText) {
      state.characters = JSON.parse(charsText).slice().sort(function (a, b) { return a.order - b.order; });
      var wanted = [];
      state.characters.forEach(function (ch) {
        ['collected/integrated/' + ch.id + '.md', 'collected/rizeas/' + ch.id + '.md'].forEach(function (p) { if (byPath[p]) wanted.push(p); });
      });
      var appPaths = ['appendix/appendix-1.md', 'appendix/appendix-2.md', 'appendix/appendix-3.md', 'appendix/integrated-context.md', 'appendix/rizeas-context.md'];
      appPaths.forEach(function (p) { if (byPath[p]) wanted.push(p); });
      var jobs = wanted.map(function (p) { return ghGetText(p, byPath[p]).then(function (t) { state.files[p] = t; }); });
      return Promise.all(jobs).then(function () {
        state.lastSync = new Date(); state.offline = false;
        return getDb().then(function (db) { return idbPut(db, STORE_META, 'lastSync', state.lastSync.getTime()); }).then(function () {
          setStatus('同期しました（' + state.lastSync.toLocaleString('ja-JP') + '）。キャラ ' + state.characters.length + ' 体。');
        });
      });
    });
  }).catch(function (err) {
    return getDb().then(function (db) { return idbGet(db, STORE_META, 'lastSync'); }).then(function (last) {
      if (state.characters.length) { state.offline = true; setStatus('オフライン：キャッシュで表示しています（最終同期 ' + (last ? new Date(last).toLocaleString('ja-JP') : '不明') + '）。' + err.message, true); return; }
      throw err;
    });
  });
}
// ---- ダミーモード（トークンなし。架空キャラ3体） ----
function dummyFetch(path) {
  if (window.__DUMMY_FILES__ && window.__DUMMY_FILES__[path] != null) return Promise.resolve(window.__DUMMY_FILES__[path]);
  return fetch(path).then(function (r) { if (!r.ok) throw new Error('ダミーデータが読めません：' + path); return r.text(); });
}
function loadDummy() {
  setStatus('ダミーモードで表示しています（架空データ。GitHub には接続しません）。');
  state.mode = 'dummy'; state.characters = []; state.files = {}; state.offline = false;
  return dummyFetch('dummy-data/characters.json').then(function (t) {
    state.characters = JSON.parse(t).slice().sort(function (a, b) { return a.order - b.order; });
    var paths = [];
    state.characters.forEach(function (ch) { paths.push('dummy-data/collected/integrated/' + ch.id + '.md'); paths.push('dummy-data/collected/rizeas/' + ch.id + '.md'); });
    ['dummy-data/appendix/appendix-1.md', 'dummy-data/appendix/appendix-2.md', 'dummy-data/appendix/appendix-3.md', 'dummy-data/appendix/integrated-context.md', 'dummy-data/appendix/rizeas-context.md'].forEach(function (p) { paths.push(p); });
    return Promise.all(paths.map(function (p) { return dummyFetch(p).then(function (t) { state.files[p] = t; }).catch(function () { state.files[p] = ''; }); }));
  }).then(function () { setStatus('ダミーモード（架空データ3体）で表示しています。GitHub には接続していません。'); });
}
function fileText(lineage, id) {
  var prefix = state.mode === 'dummy' ? 'dummy-data/' : '';
  return state.files[prefix + 'collected/' + lineage + '/' + id + '.md'] || '';
}
function appendixText(name) { var prefix = state.mode === 'dummy' ? 'dummy-data/' : ''; return state.files[prefix + 'appendix/' + name] || ''; }
// ---- 画面 ----
function showPanel(name) { $('listPanel').hidden = name !== 'list'; $('charPanel').hidden = name !== 'char'; $('appendixPanel').hidden = name !== 'appendix'; $('settingsPanel').hidden = name !== 'settings'; }
function badge(text, cls) { var s = el('span', 'badge ' + cls, text); return s; }
function renderList() {
  var q = $('searchInput').value || '';
  var grid = $('charGrid'); grid.innerHTML = '';
  var list = state.characters.filter(function (ch) { return P.matchesCharacter(ch, q); });
  $('charCount').textContent = list.length + ' / ' + state.characters.length + ' 体';
  if (!list.length) { grid.appendChild(el('p', 'hint', '該当するキャラがありません。')); return; }
  list.forEach(function (ch) {
    var b = el('button', 'card'); b.setAttribute('role', 'listitem');
    b.appendChild(el('span', 'no', 'No.' + ch.no));
    b.appendChild(el('div', 'name', ch.name));
    b.appendChild(el('div', 'alias', (ch.aliases || []).slice(0, 3).join(' / ')));
    var r = P.parseCharacterFile(fileText('rizeas', ch.id));
    var g = P.parseCharacterFile(fileText('integrated', ch.id));
    if (r.badges.unrecorded) b.appendChild(badge('りぜあす：未収録', 'b-empty'));
    else if (r.badges.totalUnconfirmed) b.appendChild(badge('りぜあす：確認できず ' + r.badges.totalUnconfirmed + '件', 'b-warn'));
    if (g.badges.totalUnconfirmed) b.appendChild(badge('統合版：確認できず ' + g.badges.totalUnconfirmed + '件', 'b-warn'));
    b.addEventListener('click', function () { renderCharacter(ch); });
    grid.appendChild(b);
  });
}
function sourceTable(src) {
  var wrap = el('div');
  if (src.rows.length) {
    var table = el('table', 'sources');
    var tr = el('tr'); ['媒体', 'タイトル', '投稿者', 'URL', '公開日メモ'].forEach(function (h) { tr.appendChild(el('th', null, h)); }); table.appendChild(tr);
    src.rows.forEach(function (r) {
      var row = el('tr');
      if (r.ok) {
        row.appendChild(el('td', null, r.medium)); row.appendChild(el('td', null, r.title)); row.appendChild(el('td', null, r.author));
        var td = el('td'); var a = el('a', null, '開く'); a.href = r.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; td.appendChild(a); row.appendChild(td);
        row.appendChild(el('td', null, r.date));
      } else { var td2 = el('td'); td2.colSpan = 5; td2.textContent = r.raw; row.appendChild(td2); }
      table.appendChild(row);
    });
    wrap.appendChild(table);
  }
  if (src.inSection.length) {
    wrap.appendChild(el('h4', null, '節内の出典（sources 節が空の場合などに他節から拾ったもの）'));
    var table2 = el('table', 'sources');
    var tr2 = el('tr'); ['媒体', 'タイトル', '投稿者', 'URL', '由来の節'].forEach(function (h) { tr2.appendChild(el('th', null, h)); }); table2.appendChild(tr2);
    src.inSection.forEach(function (r) {
      var row = el('tr');
      if (r.ok) { row.appendChild(el('td', null, r.medium)); row.appendChild(el('td', null, r.title)); row.appendChild(el('td', null, r.author)); var td = el('td'); var a = el('a', null, '開く'); a.href = r.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; td.appendChild(a); row.appendChild(td); row.appendChild(el('td', null, P.SECTION_LABELS[r.sectionId] || r.sectionId)); }
      else { var td2 = el('td'); td2.colSpan = 5; td2.textContent = r.raw; row.appendChild(td2); }
      table2.appendChild(row);
    });
    wrap.appendChild(table2);
  }
  src.notes.forEach(function (n) { wrap.appendChild(el('p', 'note', n)); });
  if (!src.rows.length && !src.inSection.length && !src.notes.length) wrap.appendChild(el('p', 'empty', '出典はありません。'));
  return wrap;
}
function sectionBlock(parsed, lineage, label, cls) {
  var box = el('div', 'block ' + cls);
  var head = el('h4'); head.appendChild(el('span', null, label + '　'));
  head.appendChild(badge(lineage === 'rizeas' ? 'りぜあす（ルキナ視点）' : '統合版', lineage === 'rizeas' ? 'b-rizeas' : 'b-integrated'));
  box.appendChild(head);
  return box;
}
function renderCharacter(ch) {
  showPanel('char');
  var panel = $('charPanel'); panel.innerHTML = '';
  panel.appendChild(el('h2', null, 'No.' + ch.no + '　' + ch.name));
  var back = el('button', null, '← 一覧に戻る'); back.addEventListener('click', function () { showPanel('list'); }); panel.appendChild(back);
  var rizeas = P.parseCharacterFile(fileText('rizeas', ch.id));
  var integrated = P.parseCharacterFile(fileText('integrated', ch.id));
  var memoNote = el('p', 'hint', '自分メモ（層3b）の表示枠：回5の編集機能でここに最上段として追加されます。今回は収集情報のみを表示します。');
  panel.appendChild(memoNote);
  if (rizeas.badges.unrecorded) panel.appendChild(badge('りぜあす版：未収録（全節が空です）', 'b-empty'));
  var total = rizeas.badges.totalUnconfirmed + integrated.badges.totalUnconfirmed;
  if (total) panel.appendChild(badge('確認できず：合計 ' + total + '件（本文の節のみ。sources 節の注記は数えていません）', 'b-warn'));
  var link = el('p', null, ''); var a = el('a', null, '付録を見る'); a.href = '#'; a.addEventListener('click', function (ev) { ev.preventDefault(); renderAppendix(); }); link.appendChild(a); panel.appendChild(link);
  P.SECTION_ORDER.forEach(function (sid) {
    var rs = null; var gs = null;
    rizeas.sections.forEach(function (s) { if (s.id === sid) rs = s; });
    integrated.sections.forEach(function (s) { if (s.id === sid) gs = s; });
    if (!rs && !gs) return;
    var sec = el('section', 'section');
    var h = el('h3', null, P.SECTION_LABELS[sid] || sid);
    var counts = [];
    if (rs && rs.id !== 'sources' && rizeas.badges.perSection[sid] && rizeas.badges.perSection[sid].unconfirmed) counts.push('りぜあす：確認できず ' + rizeas.badges.perSection[sid].unconfirmed + '件');
    if (gs && gs.id !== 'sources' && integrated.badges.perSection[sid] && integrated.badges.perSection[sid].unconfirmed) counts.push('統合版：確認できず ' + integrated.badges.perSection[sid].unconfirmed + '件');
    if (rs && P.isEmptySection(rs)) counts.push('りぜあす：未記入');
    if (gs && P.isEmptySection(gs)) counts.push('統合版：未記入');
    sec.appendChild(h);
    counts.forEach(function (c) { sec.appendChild(badge(c, 'b-warn')); });
    if (sid === 'sources') {
      var merged = { rows: integrated.sources.rows, notes: integrated.sources.notes, rawLines: integrated.sources.rawLines, inSection: [] };
      var seen = {};
      integrated.sources.inSection.forEach(function (x) { seen[x.url] = true; merged.inSection.push(x); });
      rizeas.sources.inSection.forEach(function (x) { if (!seen[x.url]) { seen[x.url] = true; merged.inSection.push(x); } });
      if (integrated.sources.rows.length || integrated.sources.notes.length) { sec.appendChild(el('h4', null, '統合版の出典')); sec.appendChild(sourceTable(merged)); }
      else if (merged.inSection.length) { sec.appendChild(el('p', 'note', 'sources 節は空ですが、他節に残っていた出典行を拾いました。')); sec.appendChild(sourceTable(merged)); }
      else { sec.appendChild(el('p', 'empty', '出典はありません。')); }
      if (integrated.sources.notes.length) sec.appendChild(badge('確認範囲限定', 'b-source'));
      if (rizeas.sources.rows.length) { var rb = sectionBlock(rizeas, 'rizeas', 'りぜあす版の出典', 'rizeas'); rb.appendChild(sourceTable(rizeas.sources)); sec.appendChild(rb); }
    } else {
      var rb2 = sectionBlock(rizeas, 'rizeas', P.SECTION_LABELS[sid] || sid, 'rizeas');
      if (rs && !P.isEmptySection(rs)) { var md = el('div', 'md'); md.innerHTML = P.renderMarkdown(rs.text); rb2.appendChild(md); } else { rb2.appendChild(el('p', 'empty', '（未記入）')); }
      sec.appendChild(rb2);
      var gb = sectionBlock(integrated, 'integrated', P.SECTION_LABELS[sid] || sid, 'integrated');
      if (gs && !P.isEmptySection(gs)) { var md2 = el('div', 'md'); md2.innerHTML = P.renderMarkdown(gs.text); gb.appendChild(md2); } else { gb.appendChild(el('p', 'empty', '（未記入）')); }
      sec.appendChild(gb);
    }
    panel.appendChild(sec);
  });
  window.scrollTo(0, 0);
}
var APPENDIX_FILES = [['appendix-1.md', '付録1'], ['appendix-2.md', '付録2'], ['appendix-3.md', '付録3'], ['integrated-context.md', '統合版の背景'], ['rizeas-context.md', 'りぜあす版の背景']];
function renderAppendix() {
  showPanel('appendix');
  var list = $('appendixList'); list.innerHTML = '';
  APPENDIX_FILES.forEach(function (pair) {
    var b = el('button', null, pair[1] + '（' + pair[0] + '）');
    b.addEventListener('click', function () {
      var view = $('appendixView'); view.innerHTML = '';
      view.appendChild(el('h3', null, pair[1]));
      var md = el('div', 'md'); md.innerHTML = P.renderMarkdown(appendixText(pair[0])); view.appendChild(md);
    });
    list.appendChild(b);
  });
}
function bind() {
  $('navList').addEventListener('click', function () { showPanel('list'); });
  $('navAppendix').addEventListener('click', renderAppendix);
  $('navSettings').addEventListener('click', function () { showPanel('settings'); });
  $('navDummy').addEventListener('click', function () { loadDummy().then(renderList).then(function () { showPanel('list'); }); });
  $('homeLink').addEventListener('click', function (ev) { ev.preventDefault(); showPanel('list'); });
  $('searchInput').addEventListener('input', renderList);
  $('dummyBtn').addEventListener('click', function () { loadDummy().then(renderList).then(function () { showPanel('list'); }); });
  $('saveTokenBtn').addEventListener('click', function () {
    var repo = $('repoInput').value.trim() || DEFAULT_REPO;
    var token = $('tokenInput').value.trim();
    if (!token) { $('tokenState').textContent = 'トークンを入力してください。'; return; }
    state.repo = repo; state.token = token; state.mode = 'github';
    getDb().then(function (db) { return Promise.all([idbPut(db, STORE_SETTINGS, 'repo', repo), idbPut(db, STORE_SETTINGS, 'token', token)]); }).then(function () {
      $('tokenState').textContent = 'トークンを保存しました。読み込みます…';
      return loadFromGitHub();
    }).then(function () { renderList(); showPanel('list'); $('tokenState').textContent = '接続しました。'; }).catch(function (err) { setStatus('読み込みに失敗しました：' + err.message); $('tokenState').textContent = err.message; });
  });
  $('deleteTokenBtn').addEventListener('click', function () {
    getDb().then(function (db) { return idbDelete(db, STORE_SETTINGS, 'token'); }).then(function () { state.token = ''; $('tokenInput').value = ''; $('tokenState').textContent = 'トークンを削除しました。'; });
  });
}
function init() {
  bind();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) { navigator.serviceWorker.register('sw.js').catch(function () {}); }
  getDb().then(function (db) { return Promise.all([idbGet(db, STORE_SETTINGS, 'repo'), idbGet(db, STORE_SETTINGS, 'token'), idbGet(db, STORE_META, 'lastSync')]); }).then(function (vals) {
    if (vals[0]) { state.repo = vals[0]; $('repoInput').value = vals[0]; }
    if (vals[1]) { state.token = vals[1]; $('tokenState').textContent = '保存済みのトークンがあります（表示しません）。'; }
    if (state.token) { return loadFromGitHub().then(function () { renderList(); showPanel('list'); }); }
    setStatus('初回は接続設定で fine-grained PAT を入力するか、ダミーモードでお試しください。');
    showPanel('settings');
  }).catch(function (err) { setStatus('初期化に失敗しました：' + err.message); showPanel('settings'); });
}
document.addEventListener('DOMContentLoaded', init);
})();
