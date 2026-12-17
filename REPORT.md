# 回5 実装・検証報告

## 結果

編集・保存機能のコード一式を納品する。Node共通テスト12/12、Chromiumの同一テスト12/12、DOM＋IndexedDBシムの操作試験は合格。回1の回収版validate.pyで通常の3a/3b（エコーとno-diffを含む4ファイル）の検証は終了コード0。ただし `_common` について旧validate.pyに互換性問題がある（下記）。実機・実PATへの保存試験は未実施であり、本番受け入れ完了ではない。

## 変更ファイル一覧

| ファイル | 区分 | 内容 |
|---|---|---|
| app.js | 変更 | 自キャラ選択、self同期・重ね表示、編集画面、下書き、競合選択、Contents GET/PUT、端末内モック、キャッシュのリポジトリ分離 |
| parser.js | 変更 | 閲覧パーサ維持、インラインMarkdown描画時に生成済みHTMLを再置換しない安全化 |
| index.html | 変更 | 編集トグル、自キャラ・同期導線、エディタ領域、CSP |
| styles.css | 変更 | 編集・プレビュー・競合比較・モバイルタブ、バッジ |
| sw.js | 変更 | v5キャッシュ、editor.js・架空データを含む相対スコープ対応、APIは非キャッシュ |
| README.md | 変更 | 回4の README(1).md を回5仕様に改訂 |
| editor.js | 新規 | 位置ベースのパーサ・検証・差分書き戻し・テンプレート・競合アルゴリズム |
| package.json / tests/ | 再作成・追加 | Node・ブラウザ共通テスト、架空生成サンプル、回収版検証ツール、任意の互換修正案、Chromium試験スクリプト |
| manifest.webmanifest / icon.svg / .nojekyll / dummy-data/ | 再作成 | 添付外だった回4資材を独立起動用に再構築。実データなし |
| REPORT.md | 新規 | 本報告 |

## 自動テスト

| ケース | Node | Chromium |
|---|---|---|
| 1. 部分差し替え：BOM/CRLF・更新行の引用符とコメント・他節完全保持 | PASS | PASS |
| 2. 無変更：PUT 0回 | PASS | PASS |
| 3. 他節競合：元sha→最新shaで1回だけ再試行、他節の先行変更保持 | PASS | PASS |
| 4. 同節競合：最初の失敗PUTのみ、双方の本文を返し上書きなし | PASS | PASS |
| 5. 3a/3b/common/no-diff：固定順・front matter・practice書式 | PASS | PASS |
| 6. エコー6組すべて、リュウ・ケンおよび非対象 | PASS | PASS |
| 7. 禁止パス・未知ID・sources拒否 | PASS | PASS |
| 8. practice追記、上書き拒否 | PASS | PASS |
| 9. オフラインPUTなし | PASS | PASS |
| 10. 再試行の競合で停止 | PASS | PASS |
| 11. コードフェンス・追加節・欠落節補完 | PASS | PASS |
| 12. 閲覧パーサの確認できず集計・検索・Markdown無害化 | PASS | PASS |

Node v22.16.0、`npm test` = 12 passed / 0 failed。Chromiumでは環境のURLBlocklistが全URLを拒否したため、ブラウザの空ページに配布するテストの同じJSを読み込ませて実行し、12/12 PASSを確認した。配信されたURLの `tests/run.html` を直接開く試験とは区別する。実行ログは tests/logs/ に同梱する。

追加UI試験：Chromiumの390×844ビューポートでDOMとアプリ本体を読み込み、IndexedDBをテスト用メモリシムに置き換えた。ダミー3体の表示、編集切替、3b作成、入力・プレビュー、下書き復元、保存、同節競合の双方表示と最新採用、グリッド印、差分なし、3a作成、閲覧モードで編集ボタン非表示を確認。fetchは意図しない通信を拒否するテスト設定。実IndexedDBの永続化、実Service Worker、Safariの検証ではない。

## validate.py と `_common` について

添付9ファイルの中には validate.py がないため、回1納品のライブラリから取得した版を `tests/reference/validate.py` としてそのまま使用した。`tests/samples/self` の4ファイル（guide、通常vs、エコーvs、no-diff）は全て合格。no-diffも旧版の必須節チェックに合わせ、本文が空の固定6節を生成する。

### 修正依頼に対する再検証（2026-12-17）

回1の取得元 `validate.py` と同梱版がバイト単位で一致することを確認した。添付の確定78体名簿を一時ディレクトリに複製して、同じ `self/_common/vs/mario.md` のテンプレートを使い、self 欄だけを変えた7候補と2対照を実際に実行した。本番名簿は納品ZIPに含めていない。全候補の完全な標準出力・終了コードは `tests/logs/common-candidates.txt` に保存した。再現用スクリプトは `python3 tests/check-common.py [characters.jsonのパス]`（省略時は架空名簿）。

| 候補 | 終了コード | 判定 |
|---|---:|---|
| (a) `self: "*"` | 1 | E08 |
| (b) `self: _common` | 1 | E08 |
| `self: "_common"` | 1 | E08 |
| `self: _common` ＋ `scope: common` | 1 | E08 |
| selfを省略しoppのみ残す | 1 | E06 |
| `self:`（空欄） | 1 | E06 |
| `self: common` | 1 | E08 |
| 対照：`self: mario` | 0 | 構文上通過、共通の意味を失うため不採用 |
| 対照：`self: mario` ＋ `scope: common` | 0 | 同上。scope は検証器が解釈しない未定義項目 |

各不合格候補のエラーメッセージ全文（検証器の出力そのまま、パス・行番号・エラーコードを含む）：

```text
a-star/self/_common/vs/mario.md:5: ERROR [E08] self が characters.json に存在しません: *
b-common/self/_common/vs/mario.md:5: ERROR [E08] self が characters.json に存在しません: _common
b-quoted-common/self/_common/vs/mario.md:5: ERROR [E08] self が characters.json に存在しません: _common
b-common-scope/self/_common/vs/mario.md:5: ERROR [E08] self が characters.json に存在しません: _common
b-omitted/self/_common/vs/mario.md:1: ERROR [E06] front matter の必須項目がありません、または空です: self
b-empty/self/_common/vs/mario.md:5: ERROR [E06] front matter の必須項目がありません、または空です: self
b-common-word/self/_common/vs/mario.md:5: ERROR [E08] self が characters.json に存在しません: common
```

旧validate.py の `check_front_matter` は層3bの self を必須とし、値が名簿にない場合 E08 とする。`*` の例外は回収版では proposal に限定されている。schema.md の共通対策 `*` の許可は collected に対する互換規則であり、self の共通メモへの許可ではない。名簿IDを仮のselfとして入れる対照は旧検証器がパスとself値の対応を検査しないため通過するだけで、scopeの意味・パス整合性を壊すため採用しない。名簿を変更する方法も発注範囲外。

**結論：発注書の `self/_common/vs/<opp>.md` というパス定義と、回1 validate.py の self=characters.json 照合は両立しない。** アプリ側の書式変更だけで仕様の意味を維持して通過する候補はなかった。発注者側で予約値 `_common`（または仕様を明確化したうえで `*`）を当該パスの層3bに限り許可する必要がある。現行アプリのテンプレート・サンプル・共通テストは `self: _common` を維持する。旧版の任意修正案 `tests/reference/optional-common.patch` を一時コピーに適用し、共通サンプルの終了コード0も再確認した（本番には未適用）。受け入れ条件5は通常4/4合格、共通メモのみ旧版では未達。通常4件は架空名簿と確定78体名簿の両方で終了コード0を再確認した。

### 修正依頼の追加3点の確認

1. **dummy-data：回4と同一ではない。** 3体の表示名（テスト・ファイターA／B／C）は一致するが、元の回4資材は添付されておらず、ライブラリ検索でも回4 ZIPを取得できなかった。回4 README §ダミーモードと今回の実ファイルを照合した結果、回4のAは出典2行・確認できず1件、Bは節内出典2件と記載されるが、回5ではA/Bとも出典0行・節内出典0件・確認できず0件。Cの未収録相当は一致。元ファイルのバイト比較は不可能であり、少なくともA/Bの内容は同一でない。今回の依頼では同一性の確認のみ行い、ダミーデータは変更していない。
2. **削除：記載どおり。** `memoBlock` → `openEditor(path,sid,true)` → 入力を空にして明示保存。ファイル・固定節ID・見出しは保持され、練習課題は削除対象外。GitHubへのファイル削除操作はない（トークン／下書き削除とは別）。
3. **マルス／ルキナ：記載どおり。** 確定名簿の正規IDは `marth` のみ。`refreshToolbar` は `marth:marth` と `marth:lucina` を表示し、パスには共通の `marth` を使用する。りぜあす版は `isLucina()` によりルキナ選択時だけ表示する。

### 今回の修正差分と再テスト

変更：`REPORT.md`、`README.md`、`tests/logs/`（再実行ログ）。追加：`tests/check-common.py`、`tests/logs/common-candidates.txt`、`tests/logs/validator-roster78.txt`。アプリ本体、テンプレート、通常サンプル・共通サンプル、既存12ケース、ダミーデータは変更なし（通常サンプルは再生成して一致を確認）。Node 12/12、Chromium 12/12、Chromium DOM＋ストレージシム UI PASS、通常validate 4/4、共通旧版不合格・任意パッチ適用コピー合格。実機・実PAT・実IndexedDBの未検証範囲は従前どおり。

## 実装上の判断・制約

- 新規ファイルはContents API上、元blobが存在しないのでshaを省略する。既存更新では元sha必須。新規作成も確認操作で1PUT、1ファイル、1コミット。無変更ではPUTなし。
- `marth` がマルス／ルキナの名簿上の唯一のID。表示上の選択を分け、データの正規IDは共有する。ルキナ選択時のみりぜあす表示。
- 削除は本文を空にする操作として実装。固定節やファイルの削除・state遷移は、PUT限定・既存ファイルの節本文＋updated限定のため対象外。no-diffの既存ファイルは本文編集不可。状態を変更する場合は正本側で明示変更し再同期する。
- `sources` と `preamble` は3bに存在しないIDなので収集ブロックからの同ID編集は対象外。3b許可節を編集する。他の節は一切書き換えない。末尾改行がなく既存の節を変えないと追加できない場合は拒否する。
- 更新日は端末のローカル日付 YYYY-MM-DD。日付が同じならupdatedの値は変わらない。本文が変わらなければupdatedも変更しない。
- 回4の元ダミー、manifest、icon、テストfixturesが添付されていないため、架空サンプルで再構成した。元の実データfixtureによる回4の全回帰テストは未実施。旧キャッシュは新形式の完全同期で再構築するため、回5初回はオンライン同期が必要。

## 通信と書き込み制限の確認

`app.js` の `API_BASE` は `https://api.github.com` 固定。GitHubのPUTは `makeStore().put` のみで、`E.validate` と `E.pathInfo` により、名簿に存在するIDの `self/<id>/guide.md`、`self/<id>/vs/<opp>.md`、`self/_common/vs/<opp>.md` に限定し、リポジトリは `kareeko8225/guide-data`、ブランチはmain固定。AuthorizationはこのAPI呼び出しにのみ付与し、redirect:error。CSPのconnect-srcも同一オリジンとapi.github.comに制限。同一オリジンのダミー取得、Service Workerのアプリシェル取得を除き、外部への自動通信はGitHub APIのみ。出典リンクの利用者による明示的な外部遷移は回4どおり。ダミー保存はIndexedDBだけ。実PATは一切使用・収録していない。

## 発注者側の受け入れ確認（未検証）

- 現行guide-dataのvalidate.pyで共通予約IDのルールを確認し、必要な修正を正本側で判断。
- iPhone SafariとGitHub Pages実配信、78体の同期・既存データの重ね表示、PWA更新・再起動、実IndexedDBの下書き・モック永続性、実オフライン再訪。
- Contents読み書きPATを使った実PUT、実コミットのdiffが対象節とupdatedのみ、SHA競合・権限エラー（401/403等）の実際の応答、無変更時のコミット不生成。別端末やGitHub画面で他節・同節の編集を行い再試行・選択画面を確認。
- 旧版回4の元fixtureを使った回帰、iPhone実機でのモバイル操作性。

実データを使う検証は安全のため実施していない。回5コードは本番受け入れ試験に供する納品であり、上記未検証範囲の合格を保証するものではない。
