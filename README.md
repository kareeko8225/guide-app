# スマブラSP 対策ガイド 閲覧専用PWA（guide-app）

回4発注書にもとづく閲覧専用PWAです。データ正本は GitHub プライベートリポジトリ kareeko8225/guide-data（main）で、アプリは GitHub REST API の GET のみで読み取ります。書き込みは一切しません。編集・保存は回5、クイックメモ・inbox は回6の範囲外です。

## 構成

    index.html            アプリの起点
    styles.css            画面の見た目（スマホ・PC両対応）
    parser.js             書式パーサ（front matter・節分割・出典分割・バッジ計算・Markdown描画・検索）
    app.js                画面・GitHub読み取り・IndexedDBキャッシュ・ダミーモード
    sw.js                 アプリシェルのオフラインキャッシュ（同一オリジンのみ）
    manifest.webmanifest  PWAマニフェスト
    icon.svg              アイコン
    .nojekyll             GitHub Pages で Jekyll を無効化
    package.json          テスト実行用（依存なし）
    dummy-data/           開発・テスト用の架空データ（実データではありません）
    tests/                自動テストと実データサンプル4件（fixtures）

実データ・実トークンはこの zip に含めていません。tests/fixtures/ の4ファイルは発注時に渡されたサンプルで、テスト専用です。

## GitHub Pages の有効化手順

    1. guide-app リポジトリにこの一式を置きます（公開リポジトリで構いません。中身に実データはありません）。
    2. GitHub のリポジトリ画面で Settings を開きます。
    3. 左の Pages を開きます。
    4. Build and deployment の Source で Deploy from a branch を選びます。
    5. Branch で main と / (root) を選び、Save を押します。
    6. 数分後、表示される https://（ユーザー名）.github.io/guide-app/ を開きます。
    7. iPhone Safari では共有ボタンから「ホーム画面に追加」で PWA として使えます。

## PAT の設定手順

    1. GitHub の Settings（自分のアカウント）から Developer settings を開きます。
    2. Personal access tokens から Fine-grained tokens を開き、Generate new token を押します。
    3. Token name は guide-app-read など分かりやすい名前にします。
    4. Expiration は運用に合わせて短めにします（目安は半年以内）。
    5. Repository access で Only select repositories を選び、kareeko8225/guide-data だけを選びます。
    6. Permissions で Repository permissions の Contents を Read-only、Metadata を Read-only にします。
       それ以外の権限は付けません。書き込み権限は不要です。
    7. Generate token を押し、表示されたトークンをコピーします（この画面でしか見られません）。
    8. アプリを開き、接続設定の fine-grained PAT 欄に貼り付けて「保存して読み込む」を押します。
    9. トークンはこの端末の IndexedDB にだけ保存します。送信先は api.github.com のみです。
       端末を紛失したときは GitHub 側でトークンを失効させてください。
    10. 無効・期限切れの場合は画面に理由（401/403）を表示して再入力を促します。
        接続設定の「トークンを削除」で端末から消せます。

## ダミーモード（トークンなしで確認）

    1. アプリを開き、接続設定の「トークンなしでダミーモードを開く」を押します。
       または上部の「ダミーモード」ボタンを押します。
    2. 架空キャラ3体（テスト・ファイターA／B／C）の一覧が表示されます。
    3. A は統合版の出典10行ではなく2行と確認できず1件、B は sources 節が空で節内の出典2件、
       C は統合版・りぜあす版とも全節空（未収録相当）です。
    4. キャラを開くと節が固定順に並び、りぜあす版（ルキナ視点）が統合版より先に表示されます。
    5. 付録ボタンから付録5件（付録1〜3・統合版の背景・りぜあす版の背景）が読めます。
    6. ダミーモードでは GitHub に一切接続しません。

## テスト

Node.js があれば、zip を展開した場所で次を実行します。

    npm test

これは node --test tests/parser.test.mjs を実行します。依存パッケージはありません。
ブラウザだけの場合は tests/run.html をブラウザで開きます（ファイルのまま開けます）。

テスト内容（全10件。ダミーデータの読み込みはダミーモードの動作確認で検証）

    - 統合版マリオ：front matter と節の固定順（sources→threats→weakness→edgeguard→defense→neutral）
    - 統合版マリオ：出典10行の5欄分割（先頭行の媒体・タイトル・投稿者・URL・公開日メモ）
    - 統合版マリオ：確認できずは本文の節だけで合計1件（sources 節の注記は数えない）
    - 統合版ソラ：sources 節が空でも他節から出典行を6件拾う
    - 統合版ソラ：確認できずは weakness・defense で各1件、合計2件
    - りぜあす版マリオ：未収録ではなく、空節は sources のみ、確認できず0件
    - りぜあす版しずえ：全節空＝未収録
    - 出典行の分割：分割できない行はそのまま表示する
    - 検索：ひらがな・カタカナ・英語・別名を吸収する（まりお／Mario／DK／ルキナ など）
    - Markdown描画：HTMLの無害化と外部リンクの新規タブ化
    - ダミーデータの読み込み（ダミーモードの動作確認で検証）

## 画面の仕様

    - キャラ一覧：characters.json の order 順。検索は名前・別名・番号・英語名で、ひらがなとカタカナを同一視します。
    - キャラページ：節は固定順（出典→前置き→警戒すべき主力技・行動→弱点・隙→復帰阻止→ガードや被弾時の注意点→基本の立ち回り方針→その他）。
      各節は「りぜあす（ルキナ視点）」→「統合版」の順に重ねて表示します。自分メモの表示枠は最上段に用意してあり、回5で使います。
    - バッジは読み込み時に計算し、保存しません。「確認できず」は本文の節だけを数え、sources 節の注記は数えません。
      「未記入」は本文がない節、「未収録」は全節が空のファイルです。
    - 出典：sources 節の出典行は媒体・タイトル・投稿者・URL・公開日メモの5欄に分けて表示し、分割できない行は原文のまま表示します。
      sources 節が空でも、他節の末尾に残る URL を含む出典行を「節内の出典」として拾って表示します。
      ※で始まる注記は「確認範囲限定」として表示します。
    - 付録ビューア：appendix/ の5ファイル（appendix-1〜3、integrated-context、rizeas-context）を一覧から開いて読めます。
    - Markdown描画：HTMLコメント行（節IDなど）は表示せず、外部リンクは新規タブで開きます。

## 通信と保存

    - 外部への送信先は https://api.github.com のみです。app.js の API_BASE を確認してください。
      ダミーデータは同一オリジンの相対パスで読むだけで、外部送信ではありません。
    - 使う GitHub API は GET のみです。Git Trees API（recursive）で全ファイルのパスと blob sha を取得し、
      sha が変わっていないファイルは IndexedDB のキャッシュを使います。
    - トークンは IndexedDB（guide-app データベース、settings）に保存します。画面には表示しません。
    - オフライン時はキャッシュがあれば閲覧のみ可能で、「オフライン（最終同期 時刻）」を表示します。
    - Service Worker はアプリシェル（同一オリジン）だけをキャッシュし、api.github.com はキャッシュしません。

## 検証範囲と未検証の範囲

検証済み（この納品で確認した範囲）

    - パーサの自動テスト全10件が合格すること（Node のテストとブラウザ版の両方で同じケースを確認）。
    - ダミーモードでキャラ一覧→キャラページ→付録まで一通り動作すること。
    - 通信先が api.github.com のみであること（app.js の fetch は GitHub API と同一オリジンのダミーデータのみ）。
    - 成果物に実データ（78体分のガイド本文）・実トークンが含まれていないこと。

未検証（発注者側での確認が必要な範囲）

    - 実データ（kareeko8225/guide-data の78体）での動作確認。発注者の PAT を使った確認は発注者側で行ってください。
    - iPhone Safari 実機での PWA 追加とオフライン動作。
    - GitHub Pages への実際の配信（手順は本 README のとおりですが、配信先リポジトリは発注者側で用意してください）。

## 今回やらないこと

編集・保存（回5）、クイックメモ・inbox（回6）、層1（general/）の抽出・表示、エコー組の差分メモ欄は実装していません。
アプリから guide-data への書き込みは一切しません。
