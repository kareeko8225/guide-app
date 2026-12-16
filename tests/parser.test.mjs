// パーサの自動テスト。実行方法: npm test （node --test tests/parser.test.mjs）
// 実データサンプル4件（tests/fixtures/）を使ったケースを含む。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
var require = createRequire(import.meta.url);
var P = require('../parser.js');
var dir = dirname(fileURLToPath(import.meta.url));
function fixture(name) { return readFileSync(join(dir, 'fixtures', name), 'utf8'); }
var mario = fixture('sample-integrated-mario.md');
var sora = fixture('sample-integrated-sora.md');
var rizeasMario = fixture('sample-rizeas-mario.md');
var isabelle = fixture('sample-rizeas-isabelle.md');
test('統合版マリオ: front matter と節の固定順', function () {
  var p = P.parseCharacterFile(mario);
  assert.equal(p.frontMatter.opp, 'mario');
  assert.equal(p.frontMatter.lineage, 'integrated');
  assert.equal(p.frontMatter.no, '01');
  assert.deepEqual(p.sections.map(function (s) { return s.id; }), ['sources', 'threats', 'weakness', 'edgeguard', 'defense', 'neutral']);
});
test('統合版マリオ: 出典10行を5欄に分割する', function () {
  var p = P.parseCharacterFile(mario);
  assert.equal(p.sources.rows.length, 10);
  var first = p.sources.rows[0];
  assert.equal(first.ok, true);
  assert.equal(first.medium, 'YouTube');
  assert.ok(first.title.indexOf('マリオの最強行動') >= 0);
  assert.ok(first.author.indexOf('Zackray') >= 0);
  assert.equal(first.url, 'https://www.youtube.com/watch?v=m3Ad0geR4Vk');
  assert.ok(first.date.indexOf('約4年前') >= 0);
  assert.equal(p.sources.notes.length, 1);
  assert.ok(p.sources.notes[0].indexOf('※') === 0);
});
test('統合版マリオ: 確認できずは本文の節だけ数え、sources 注記は数えない', function () {
  var p = P.parseCharacterFile(mario);
  assert.equal(p.badges.totalUnconfirmed, 1);
  assert.equal(p.badges.perSection.defense.unconfirmed, 1);
  assert.equal(p.badges.perSection.threats.unconfirmed, 0);
  assert.equal(p.badges.unrecorded, false);
});
test('統合版ソラ: sources 空でも他節の出典行を6件拾う', function () {
  var p = P.parseCharacterFile(sora);
  assert.equal(p.sources.rows.length, 0);
  assert.equal(p.sources.inSection.length, 6);
  var urls = p.sources.inSection.map(function (x) { return x.url; });
  assert.ok(urls.indexOf('https://note.com/unitama5/n/n5332fa5fb087') >= 0);
  assert.ok(urls.indexOf('https://www.youtube.com/watch?v=hP_qebTUluA') >= 0);
  assert.ok(urls.indexOf('https://note.com/tezzerecco/n/nff36dd5f11c0') >= 0);
  assert.equal(p.sources.inSection[0].sectionId, 'threats');
});
test('統合版ソラ: 確認できずは weakness と defense で各1件、合計2件', function () {
  var p = P.parseCharacterFile(sora);
  assert.equal(p.badges.totalUnconfirmed, 2);
  assert.equal(p.badges.perSection.weakness.unconfirmed, 1);
  assert.equal(p.badges.perSection.defense.unconfirmed, 1);
  assert.equal(p.badges.unrecorded, false);
});
test('りぜあす版マリオ: 全節あり・未収録ではない・確認できず0件', function () {
  var p = P.parseCharacterFile(rizeasMario);
  assert.equal(p.frontMatter.lineage, 'rizeas');
  assert.equal(p.badges.unrecorded, false);
  assert.equal(p.badges.totalUnconfirmed, 0);
  assert.equal(p.badges.emptySections.length, 1);
  assert.equal(p.badges.emptySections[0], 'sources');
});
test('りぜあす版しずえ: 全節空＝未収録', function () {
  var p = P.parseCharacterFile(isabelle);
  assert.equal(p.badges.unrecorded, true);
  assert.equal(p.badges.totalUnconfirmed, 0);
  assert.deepEqual(p.badges.emptySections, ['sources', 'threats', 'weakness', 'edgeguard', 'defense', 'neutral']);
});
test('出典行の分割: 分割できない行はそのまま（ok=false）', function () {
  var bad = P.splitSourceLine('・媒体だけの行');
  assert.equal(bad.ok, false);
  assert.equal(bad.raw, '・媒体だけの行');
  var noUrl = P.parseInSectionSource('うにたま（同上）');
  assert.equal(noUrl, null);
});
test('検索: ひらがな・カタカナ・英語・別名を吸収する', function () {
  var marioCh = { id: 'mario', no: '01', name: 'マリオ', aliases: ['Mario'], order: 1 };
  var dk = { id: 'donkey-kong', no: '02', name: 'ドンキーコング', aliases: ['Donkey Kong', 'DK', 'ドンキー'], order: 2 };
  var marth = { id: 'marth', no: '21 / 21ε', name: 'マルス / ルキナ', aliases: ['Marth', 'Lucina', 'ルキナ'], order: 21 };
  assert.equal(P.matchesCharacter(marioCh, 'まりお'), true);
  assert.equal(P.matchesCharacter(marioCh, 'Mario'), true);
  assert.equal(P.matchesCharacter(marioCh, 'マリオ'), true);
  assert.equal(P.matchesCharacter(dk, 'DK'), true);
  assert.equal(P.matchesCharacter(dk, 'ドンキー'), true);
  assert.equal(P.matchesCharacter(marth, 'ルキナ'), true);
  assert.equal(P.matchesCharacter(marth, 'Lucina'), true);
  assert.equal(P.matchesCharacter(marioCh, 'ゼルダ'), false);
});
test('Markdown描画: HTMLを無害化し、外部リンクは新規タブにする', function () {
  var html = P.renderMarkdown('**太字**と[リンク](https://example.com/x)');
  assert.ok(html.indexOf('<strong>太字</strong>') >= 0);
  assert.ok(html.indexOf('target="_blank"') >= 0);
  var escaped = P.renderMarkdown('<scr' + 'ipt>alert(1)</scr' + 'ipt>');
  assert.ok(escaped.indexOf('<script>') < 0);
  assert.ok(escaped.indexOf('&lt;script&gt;') >= 0);
});
