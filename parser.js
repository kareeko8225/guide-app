// parser.js: guide-data の Markdown を読む純粋関数群。DOM に依存しない。
// Node からは module.exports、ブラウザでは window.GuideParser として使う。
(function () {
'use strict';
var SECTION_ORDER = ['sources', 'preamble', 'threats', 'weakness', 'edgeguard', 'defense', 'neutral', 'other'];
var SECTION_LABELS = { sources: '出典', preamble: '前置き', threats: '警戒すべき主力技・行動', weakness: '弱点・隙', edgeguard: '復帰阻止の狙い方', defense: 'ガードや被弾時の注意点', neutral: '基本の立ち回り方針', other: 'その他' };
var UNCONFIRMED_RE = /確認できず|確認できておらず|確認できない|確認できなかった/g;
var URL_RE = /https?:\/\/[^\s)>"]+/;
function unquote(s) { s = String(s == null ? '' : s).trim(); if ((s[0] === '"' && s[s.length - 1] === '"') || (s[0] === "'" && s[s.length - 1] === "'")) return s.slice(1, -1); return s; }
function parseFrontMatter(text) {
  var fm = {}; var body = String(text == null ? '' : text);
  if (body.indexOf('---') !== 0) return { frontMatter: fm, body: body };
  var end = body.indexOf('\n---', 3);
  if (end < 0) return { frontMatter: fm, body: body };
  var raw = body.slice(3, end).replace(/^\n/, '');
  body = body.slice(end + 4).replace(/^\n/, '');
  raw.split('\n').forEach(function (line) { var i = line.indexOf(':'); if (i < 0) return; var k = line.slice(0, i).trim(); var v = line.slice(i + 1).trim(); if (k) fm[k] = unquote(v); });
  return { frontMatter: fm, body: body };
}
function parseSections(body) {
  var sections = []; var cur = null;
  String(body == null ? '' : body).split('\n').forEach(function (line) {
    var m = line.match(/^##\s+(.*?)\s*$/);
    if (m) { if (cur) sections.push(cur); cur = { heading: m[1], id: null, lines: [] }; return; }
    if (cur && cur.id === null) { var im = line.match(/^\s*<!--\s*id:\s*([A-Za-z0-9-]+)\s*-->\s*$/); if (im) { cur.id = im[1]; return; } }
    if (cur) cur.lines.push(line);
  });
  if (cur) sections.push(cur);
  sections.forEach(function (s) { if (!s.id) s.id = 'x-' + s.heading.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase(); s.text = s.lines.join('\n').replace(/<!--[^>]*-->/g, '').trim(); s.lines = s.lines.filter(function (l) { return l.indexOf('<!--') < 0; }); });
  return sections;
}
function sectionOrderIndex(id) { var i = SECTION_ORDER.indexOf(id); return i < 0 ? 90 : i; }
function sortSections(sections) { return sections.slice().sort(function (a, b) { return sectionOrderIndex(a.id) - sectionOrderIndex(b.id); }); }
function isEmptySection(s) { return !s || !String(s.text || '').trim(); }
function countUnconfirmed(text) { var m = String(text || '').match(UNCONFIRMED_RE); return m ? m.length : 0; }
// 本文の節だけで数える。sources 節は数えない（※注記の過大カウント防止）。
function computeBadges(parsed) {
  var perSection = {}; var total = 0; var empty = [];
  parsed.sections.forEach(function (s) {
    var n = 0;
    if (s.id !== 'sources') { n = countUnconfirmed(s.text); total += n; }
    perSection[s.id] = { unconfirmed: n, empty: isEmptySection(s) };
    if (isEmptySection(s)) empty.push(s.id);
  });
  var allEmpty = parsed.sections.length > 0 && parsed.sections.every(isEmptySection);
  return { totalUnconfirmed: total, perSection: perSection, emptySections: empty, unrecorded: allEmpty };
}
function splitSourceLine(line) {
  var raw = String(line || '').trim();
  var body = raw.replace(/^・/, '');
  var fields = body.split('｜');
  var urlIndex = -1;
  for (var i = 0; i < fields.length; i++) { if (/^https?:\/\//.test(fields[i].trim())) { urlIndex = i; break; } }
  if (urlIndex < 0) return { ok: false, raw: raw, medium: '', title: '', author: '', url: '', date: '' };
  var url = fields[urlIndex].trim();
  var medium = fields[0] ? fields[0].trim() : '';
  var author = urlIndex >= 2 ? fields[urlIndex - 1].trim() : '';
  var title = urlIndex > 1 ? fields.slice(1, urlIndex - 1).join('｜').trim() : '';
  var date = fields.slice(urlIndex + 1).join('｜').trim();
  if (!medium || !url) return { ok: false, raw: raw, medium: medium, title: title, author: author, url: url, date: date };
  return { ok: true, raw: raw, medium: medium, title: title, author: author, url: url, date: date };
}
function parseInSectionSource(segment) {
  var raw = String(segment || '').trim(); if (!raw) return null;
  var um = raw.match(URL_RE); if (!um) return null;
  var url = um[0].replace(/[、。，．]+$/, '');
  var before = raw.slice(0, um.index).trim(); var after = raw.slice(um.index + um[0].length).trim();
  var medium = ''; var title = ''; var author = '';
  var q = before.match(/『([^』]+)』/);
  if (q) { title = q[1]; medium = before.slice(0, q.index).trim(); author = before.slice(q.index + q[0].length).trim(); }
  else { var parts = before.split(/\s+/); medium = parts[0] || ''; author = parts.slice(1).join(' ').trim(); }
  if (!medium && !title && !author) return { ok: false, raw: raw, medium: '', title: '', author: '', url: url, date: after };
  return { ok: true, raw: raw, medium: medium, title: title, author: author, url: url, date: after, inSection: true };
}
function collectInSectionSources(sections) {
  var out = []; var seen = {};
  sections.forEach(function (s) {
    if (s.id === 'sources') return;
    s.lines.forEach(function (line) {
      if (line.indexOf('http') < 0) return;
      line.split('／').forEach(function (seg) {
        var p = parseInSectionSource(seg);
        if (p && p.url && !seen[p.url]) { seen[p.url] = true; p.sectionId = s.id; out.push(p); }
      });
    });
  });
  return out;
}
function parseSources(parsed) {
  var src = null;
  parsed.sections.forEach(function (s) { if (s.id === 'sources') src = s; });
  var rows = []; var notes = []; var rawLines = [];
  if (src) {
    src.lines.forEach(function (line) {
      var t = line.trim(); if (!t) return;
      if (t[0] === '※') { notes.push(t); return; }
      if (t[0] === '・') { rawLines.push(t); rows.push(splitSourceLine(t)); return; }
      if (t.indexOf('http') >= 0) rawLines.push(t);
    });
  }
  var inSection = collectInSectionSources(parsed.sections);
  return { rows: rows, notes: notes, rawLines: rawLines, inSection: inSection };
}
function parseCharacterFile(text) {
  var fm = parseFrontMatter(text);
  var sections = sortSections(parseSections(fm.body));
  var parsed = { frontMatter: fm.frontMatter, sections: sections };
  parsed.badges = computeBadges(parsed);
  parsed.sources = parseSources(parsed);
  return parsed;
}
function normalizeSearch(s) {
  var t = String(s == null ? '' : s).normalize('NFKC').toLowerCase();
  t = t.replace(/[ァ-ン]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x60); });
  return t.replace(/[\s　・\-_/／.()（）&]/g, '');
}
function matchesCharacter(ch, query) {
  var q = normalizeSearch(query); if (!q) return true;
  var hay = [ch.name, ch.id, ch.no].concat(ch.aliases || []).map(normalizeSearch).join(' ');
  return hay.indexOf(q) >= 0;
}
function escapeHtml(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function inlineMd(s) {
  var token = /\[([^\]\r\n]+)\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s<>]+)|\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`/g;
  var out='',last=0,m;
  while((m=token.exec(s))){out+=escapeHtml(s.slice(last,m.index));if(m[1]||m[3]){var url=m[2]||m[3];out+='<a href="'+escapeHtml(url)+'" target="_blank" rel="noopener noreferrer">'+escapeHtml(m[1]||url)+'</a>';}else if(m[4])out+='<strong>'+escapeHtml(m[4])+'</strong>';else if(m[5])out+='<em>'+escapeHtml(m[5])+'</em>';else out+='<code>'+escapeHtml(m[6])+'</code>';last=token.lastIndex;}
  return out+escapeHtml(s.slice(last));
}
function renderMarkdown(text) {
  var lines = String(text || '').split('\n'); var html = ''; var list = null;
  function closeList() { if (list) { html += list === 'ul' ? '</ul>' : '</ol>'; list = null; } }
  lines.forEach(function (line) {
    var t = line.trim();
    if (!t) { closeList(); return; }
    if (t.indexOf('<!--') === 0) return;
    var h = t.match(/^(#{1,4})\s+(.*)$/);
    if (h) { closeList(); var lv = Math.min(4, h[1].length + 2); html += '<h' + lv + '>' + inlineMd(h[2]) + '</h' + lv + '>'; return; }
    var ul = t.match(/^[-*・]\s+(.*)$/);
    if (ul) { if (list !== 'ul') { closeList(); html += '<ul>'; list = 'ul'; } html += '<li>' + inlineMd(ul[1]) + '</li>'; return; }
    var ol = t.match(/^(\d+)\.\s+(.*)$/);
    if (ol) { if (list !== 'ol') { closeList(); html += '<ol>'; list = 'ol'; } html += '<li>' + inlineMd(ol[2]) + '</li>'; return; }
    closeList(); html += '<p>' + inlineMd(t) + '</p>';
  });
  closeList();
  return html;
}
var GuideParser = { SECTION_ORDER: SECTION_ORDER, SECTION_LABELS: SECTION_LABELS, parseFrontMatter: parseFrontMatter, parseSections: parseSections, sortSections: sortSections, isEmptySection: isEmptySection, countUnconfirmed: countUnconfirmed, computeBadges: computeBadges, splitSourceLine: splitSourceLine, parseInSectionSource: parseInSectionSource, collectInSectionSources: collectInSectionSources, parseSources: parseSources, parseCharacterFile: parseCharacterFile, normalizeSearch: normalizeSearch, matchesCharacter: matchesCharacter, escapeHtml: escapeHtml, renderMarkdown: renderMarkdown };
if (typeof module !== 'undefined' && module.exports) { module.exports = GuideParser; }
if (typeof window !== 'undefined') { window.GuideParser = GuideParser; }
})();
