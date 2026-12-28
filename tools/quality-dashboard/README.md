# TV FIT ダッシュボード

Claude 上のアーティファクト。画面上部の概要カード（今月の報酬・セッション28日・検索クリック28日・データの点検。押すとそのタブを開く）で要点を見て、タブで切り替えて詳しく見る（左から `#revenue` `#traffic` `#search` `#automation` `#data`。URL にタブの指定が無いときは報酬を開く）。タブごとに色を分けている（データ点検は紺、自動化は青緑、検索流入は青、アクセスは紫、報酬は緑）。

Claude のデスクトップアプリで開くと、右上に「アプリとしてインストール」ボタンが出る（アーティファクトのメニューの「Install as app」でも同じ）。インストールすると専用のウィンドウとアイコン（サイトのロゴ）を持つアプリとして開ける。中身は同じアーティファクトなので、公開し直すとアプリも新しい版になる。宣言は `capabilities` に `desktop: {}`（manifest の permissions は `["full-access"]`。データシートの「保存」で gh コマンドを動かして PR を作るため）。公開し直すときは capabilities を渡さない（今の宣言を引き継ぐ）か、渡すなら db・downloads・user・desktop をすべて書く。

| タブ | 中身 | データ |
| --- | --- | --- |
| データ点検 | CMS の空欄・要確認の値・CSV との食い違い（下記） | 公開した `data/`（GitHub の `cms-snapshot` と `main` から毎朝集計） |
| データ点検（空欄の見える化） | 項目ごとの空欄の数、メーカー × 主要項目の空欄のマス（テレビ・外形寸法・スタンド・スタンドの仕様）。項目やマスを押すとデータシートが開き、空欄のマスにだけ直接入力できる（入力の形式・範囲・VESA の横縦・出典と確認日をその場で点検）。表示中の行を CSV でダウンロードし、埋めた CSV をアップロードするとまとめて入力できる（空欄だったマスだけ）。入力は「保存待ち」としてブラウザに残り、「保存」で PR を作る | 保存はインストールしたデスクトップアプリで full-access を許可したときだけ。この PC の `gh` で main の `data/televisions.csv`・`tv-details.csv`・`stands.csv`・`stand-specs.csv` を読み（GitHub の blob の SHA と照合して文字化けを防ぐ）、空欄のマスだけを書き換えたブランチ `dashboard/fill-blanks-*` と PR を作る。マージ後、テレビ・スタンドは CMS import（push 時は `--fill-blanks --include-published`）が CMS の空欄を埋め、外形寸法・仕様はビルドでサイトに出る |
| 自動化 | 直近1か月に main に入った変更：PR ごとの内訳、追加したテレビ・ディスプレイ（日時・型番・インチ・発売日・質量・VESA）、変更された適合情報（日時・テレビとスタンドの組み合わせ・変更内容）。両方の表の右端に CMS の状態（公開・下書き・CMS に無い）をアイコンと文字で出す（CMS の書き出しから） | 公開した `data/changes.json`（`changes.mjs` が main の履歴から毎朝集計。各コミットの `data/televisions.csv`・`data/compatibility.csv` を1つ前と比べる。日時はマージした日時） |
| 検索流入 | Search Console のクリック・表示回数・CTR・掲載順位、日別推移、ページの種類別、デバイス別、キーワード・ページ別（伸びしろ・クリック減）、Google のインデックス状況（sitemap の各ページの登録の有無・未登録の理由と対策） | ファイル `analytics/sc_*.json`・`analytics/ix_*.json`（`tools/analytics/README.md`）。下の「最新の数値の取得」も |
| アクセス | GA4 のセッション・チャネル・ページ・ストアへのクリック | ファイル `analytics/ga_*.json` |
| 報酬 | バリューコマースと Amazonアソシエイトの合計の報酬（発生・確定・保留）、月別（「直近28日」で日別に切り替え）、商品・広告主別、注文の一覧 | ファイル `analytics/vc_*.json`、Amazon は DB の `analytics/az_*`（画面から取り込む。`tools/analytics/README.md`） |

集計結果はアーティファクトのファイル `analytics/*.json` に置く（アーティファクトを開ける人だけが読める）。以前の置き場所の DB `analytics`（`rules: [{path: "analytics", read: "view", write: "admin"}]`）は、ファイルが1つも無いときの予備として読む。

## 最新の数値の取得（検索流入・アクセス・報酬）

検索流入・アクセス・報酬の右上の「更新」で最新の数値を取る。

- **インストールしたデスクトップアプリで full-access を許可しているとき**：開くたびに自動で、また「更新」を押すたびに、この PC の `~/tv-fit` で `tools/analytics/fetch-search-console.mjs`・`fetch-ga4.mjs`・`fetch-valuecommerce.mjs` を同時に動かし（約10秒）、`tools/analytics/out/` の結果を画面に出す。鍵は PC の `%USERPROFILE%\.tv-fit` にだけあり、画面には出ない。取れなかった種類は前の数値のまま「一部取得できませんでした」と出す。取った数値は DB の `analytics` コレクションにも置き、ブラウザで開いたときも公開ファイルと DB のうち取得日時（`*_meta.fetched_at`）の新しい方を見せる。
- 許可は、ダッシュボードを公開し直すと取り直しになる（「更新」を押すと許可を求める。開いたときの自動取得は許可済みのときだけ）。
- **ブラウザ・許可前**：API には届かないので、毎朝の集計（公開ファイル）と DB を読み直すだけ。

## データ点検

tv-fit.com の CMS に登録されたテレビ・スタンド・適合情報について、空欄・要確認の値・CSV との食い違いを一覧にする。

- 公開先：https://claude.ai/artifact/EvDDZssreUegZdo8eBfaFR （非公開。共有は画面の Share メニューから）
- 修正用 CSV の書き出し（data/*.csv と同じ列、Excel 用に BOM 付き UTF-8）
- 修正した CSV の取り込み：CMS の値と比べて「新規／空欄を埋める／候補→確認済み／発売日の変更／管理画面での修正が必要／取り込めない」に分け、修正依頼としてアーティファクトのデータベース（`requests`）に保存する

## データの流れ

1. GitHub Actions「CMS snapshot」が CMS の全件（下書き・公開済み）を `cms-snapshot` ブランチに書き出す（毎日 4:00、CMS import の後、手動実行）。
2. 毎朝の定期タスク（`tv-fit-search-console-daily`）が `git fetch origin main cms-snapshot` → `node tools/quality-dashboard/build-data.mjs tools/quality-dashboard/out` で集計し、claude-artifacts の `publish_files`（patch モード）で `out/` をアーティファクトの `data/` として公開する（ページ本体の index.html は送らないので変わらない）。手動で公開し直すときも同じ。ページを直したときは index.html だけを同じ方法で公開する。
   - 画面右上の「更新」ボタン：インストールしたデスクトップアプリで full-access を許可しているときは、この PC の `~/tv-fit` で `git fetch` → `build-data.mjs` を動かし、`out/` の集計を画面に出す（開いたときも自動。30秒ほど）。ブラウザ・許可前は、公開済みの `data/` を読み直すだけ（画面からは claude.ai 以外へ通信できないため）。
   - `build-data.mjs` は main の CSV を `origin/main` から読む（作業ツリーが別ブランチでもよい）。
3. 修正依頼は Claude が claude-artifacts の DB ツール（`db_list`・`db_get`・`db_write`）で `requests`（本体）と `requests/<id>/chunks`（行）を読み、data/*.csv に反映して PR を作る。反映後に依頼の `status` を `applied`（見送りは `rejected`）にし、`note` に PR を書く。

## 反映方法の決まり（CMS import の制約）

- 新規の行：マージで下書き登録。
- 空欄を埋めただけ：CMS import を `fill_blanks`（公開済みも直すなら `include_published`）で手動実行。
- 候補→確認済み（根拠が個別確認）：マージ後の CMS import が自動で反映。
- 発売日の変更：`fill_blanks`・`include_published`・`overwrite_release_date` で手動実行。
- それ以外の既存値の変更：CSV からは取り込めない（取込全体が止まる）。管理画面で直してから CSV を合わせる。
