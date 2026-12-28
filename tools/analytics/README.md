# アクセス・報酬データの取得（ダッシュボード用）

TV FIT ダッシュボード（https://claude.ai/artifact/EvDDZssreUegZdo8eBfaFR ）の「検索流入」「アクセス」「報酬」タブのデータを、PC 上で API から集計してダッシュボードの非公開のファイル（`analytics/*.json`）として公開する。

- アクセス数や報酬は公開リポジトリ（GitHub）に置かない。集計結果はダッシュボード（非公開のアーティファクト）のファイルにだけ置く。
- 鍵・トークンは PC にだけ置く。Git・チャット・ダッシュボードには書かない。

## Search Console（検索流入タブ）

### 最初に一度だけ（自分の Google アカウントでログインする方式）

この Google Cloud の組織では、組織ポリシー `iam.disableServiceAccountKeyCreation` によりサービスアカウントの鍵を作れない。そのため、Search Console を見られる自分のアカウントでログインし、読み取り専用の更新トークンを PC に保存する。

1. Google Cloud コンソールで「API とサービス」→「ライブラリ」を開き、**Google Search Console API** を有効にする（GA4 を使うときは **Google Analytics Data API** と **Google Analytics Admin API** も）。
2. 「Google Auth Platform」で次を設定する。
   - ブランディング：アプリ名（例：TV FIT ダッシュボード）とサポートメールを入れる。
   - 対象：**外部**にし、公開ステータスを**本番環境**にする（「アプリを公開」）。ログインするのが組織外の Gmail アカウントだと「内部」では `org_internal` で弾かれる。「テスト中」のままだとトークンが7日で切れ、毎日の更新が止まる。審査は受けないので、ログイン時に「Google で確認されていません」と出るが、「詳細」→「（安全ではないページ）に移動」で進める。
   - クライアント：「クライアントを作成」→ 種類「**デスクトップ アプリ**」。作成後に JSON をダウンロードし、`%USERPROFILE%\.tv-fit\google-oauth-client.json` に保存する。
3. ログインする。ブラウザで Google の画面が開くので、Search Console（と GA4）を見られるアカウントで「許可」を押す。

   ```sh
   node tools/analytics/google-login.mjs
   ```

   更新トークンが `%USERPROFILE%\.tv-fit\google-oauth-token.json` に保存される。権限は Search Console と GA4 の**読み取りだけ**。不要になったら https://myaccount.google.com/permissions で取り消せる（取り消すと再ログインが要る）。
4. プロパティがドメインプロパティ（`sc-domain:tv-fit.com`）でない場合は、環境変数 `SC_SITE_URL` に `https://tv-fit.com/` のように入れる。

サービスアカウントの鍵を使える環境では、鍵を `%USERPROFILE%\.tv-fit\google-service-account.json` に置き、そのメールアドレスを Search Console のユーザー（制限付き）に追加してもよい（ログインのトークンがあればそちらを優先する）。

### 取得とダッシュボードへの反映

```sh
node tools/analytics/fetch-search-console.mjs
```

`tools/analytics/out/`（Git 管理外）に次の JSON ができる。Claude が claude-artifacts の `publish_files`（patch モード）で、ダッシュボードのファイル `analytics/<文書名>.json` として公開する（ファイルの中身は会話を通らない）。ダッシュボードはこのファイルを優先して読み、1つも無いときだけ以前の置き場所（DB の `analytics` コレクション）を読む。

| 文書 | 中身 |
| --- | --- |
| `sc_meta` | 取得日時、データの最終日（`data_through`）、プロパティ、期間別のデバイス内訳 |
| `sc_daily` | 日別のクリック・表示回数・平均掲載順位（約16か月） |
| `sc_q7` `sc_q28` `sc_q90` | キーワード別の今期と前期（上位1000件） |
| `sc_p7` `sc_p28` `sc_p90` | ページ別の今期と前期（上位3000件、tv-fit.com はパスだけ） |
| `sc_pq28` | ページ×キーワード（直近28日、上位3000件） |

行は容量を抑えるため TSV 文字列（`cols` が列名、`rows` が行）。1文書 256KiB の上限に収まるよう、超える場合は下位の行を切り詰める（`count` / `total_rows`）。

Search Console のデータは2〜3日遅れで確定する。スクリプトは確定済み（`dataState: final`）だけを使い、期間は `data_through` を終わりとして数える。

## インデックス状況（検索流入タブの「Google のインデックス状況」）

Search Console の URL 検査 API で、本番の sitemap.xml にある各ページが Google に登録されているかと、登録されていない理由（クロール済み・未登録、検出・未登録、重複など）を調べる。ログインは上と同じ（Search Console の読み取り権限）。

```sh
node tools/analytics/fetch-index-status.mjs            # 既定で400ページ
node tools/analytics/fetch-index-status.mjs --limit 1500
```

- URL 検査 API は1プロパティ1日2000件まで。1回に調べるのは `--limit` 件で、前回の結果（`out/ix_pages.json`）を引き継ぐ。まだ調べていないページ → 未登録のページ（古い順）→ 登録済みで7日以上前に調べたページ（古い順）の順に調べ直す。毎朝動かせば数日で全ページがそろう。
- 400ページで数分かかるため、ダッシュボードの「更新」では動かさない。毎朝の自動更新で動かす。

| 文書 | 中身 |
| --- | --- |
| `ix_meta` | 取得日時、sitemap のページ数、今回調べた数、登録済みの数、状態別の件数 |
| `ix_pages` | ページ別（TSV）：パス・判定（verdict）・状態（coverageState、英語）・インデックス可否・robots.txt・取得結果・最終クロール日時・Google が選んだ正規URL（違うときだけ）・調査日時 |

## GA4（アクセスタブ）

ログインは Search Console と同じ（ログイン画面で「Google アナリティクスのデータの参照」にもチェックを入れる）。Google Cloud で **Google Analytics Data API** と **Google Analytics Admin API** を有効にしておく。

```sh
node tools/analytics/fetch-ga4.mjs
```

プロパティは `.env.production` の測定 ID（`PUBLIC_GA4_MEASUREMENT_ID`）を持つものを Admin API で探す。環境変数 `GA4_PROPERTY_ID`（数字）を入れると探さずにそれを使う。期間は日本時間の昨日を終わりとして数える。

| 文書 | 中身 |
| --- | --- |
| `ga_meta` | 取得日時、データの最終日、プロパティ、期間別の合計（セッション・ユーザー・ページビュー・エンゲージメント）とイベント回数・デバイス内訳 |
| `ga_daily` | 日別×チャネルのセッション・ユーザー・ページビュー（180日） |
| `ga_ch7` `ga_ch28` `ga_ch90` | チャネル別（自然検索・直接・SNS など）の今期と前期 |
| `ga_src7` `ga_src28` `ga_src90` | 参照元／メディア別（上位500件） |
| `ga_lp7` `ga_lp28` `ga_lp90` | 入口のページ別（上位3000件） |
| `ga_pg7` `ga_pg28` `ga_pg90` | ページ別のページビュー・閲覧時間（上位3000件） |

「ストアへのクリック」はサイトが送る `affiliate_click`（購入ボタン）と `mall_click`（各ストアで探すリンク）の合計。GA4 はサイトの Cookie 同意で「同意する」を選んだ人だけを数えるので、Search Console のクリック数より少なくなる。

## バリューコマース（報酬タブ）

注文別レポートAPI（アフィリエイトサイト向け v3）で、注文日で直近25か月（今月＋過去24か月、API が参照できる範囲）の注文と報酬を取る。仕様は https://pub-docs.valuecommerce.ne.jp/docs/as-78-order-report-api/ 。

### 最初に一度だけ

1. バリューコマースの管理画面で「ツール」→「レポートAPI」を開き、認証キー（CLIENT_KEY と CLIENT_SECRET）を発行する。
2. `%USERPROFILE%.tv-fitaluecommerce-report.json` に次の形で保存する（Git・チャットには書かない）。

   ```json
   { "client_key": "…", "client_secret": "…" }
   ```

   環境変数 `VC_REPORT_CLIENT_KEY` / `VC_REPORT_CLIENT_SECRET` があればそちらを使う。

### 取得とダッシュボードへの反映

```sh
node tools/analytics/fetch-valuecommerce.mjs
```

| 文書 | 中身 |
| --- | --- |
| `vc_meta` | 取得日時、期間（`from`〜`through`、日本時間）、注文数 |
| `vc_orders` | 注文別（TSV。注文日・クリック日・処理日・状態・広告主・プログラム・商品名・数量・注文金額・報酬（税込・税抜）・デバイス・承認期限）。新しい順で、256KiB を超える分は古い注文から切り詰める |

状態は `pending`（保留＝未確定）・`approved`（承認）・`billed`（請求済み）・`rejected`（否認）。報酬額は API の値で、実際の支払額は支払時の消費税計算で変わることがある（正確な額は管理画面の「サイト別支払レポート」）。トークンは30分で切れるので毎回取り直す。30分に900回を超えるリクエストで30分ロックされる（通常の実行は数回）。

## Amazonアソシエイト（報酬タブ）

2026-12-26 時点で、紹介料を取れる公式の API は見つかっていない（Creators API は商品情報だけ）。アソシエイト・セントラルへの自動ログインや画面の自動読み取りはせず、ダウンロードした**売上レポート**をダッシュボードの画面が読む（スクリプトは無い）。

1. アソシエイト・セントラルの「レポート」→「レポートをダウンロードする」で「売上レポート」と「CSV」を選び、期間を指定してダウンロードする（zip のままでよい）。
2. インストールしたデスクトップアプリ（full-access を許可済み）では、「ダウンロード」フォルダのファイル名に `Fee-Earnings` が入る新しいレポートを、開いたときと「更新」を押したときに自動で取り込む。ブラウザでは報酬タブの「売上レポートを取り込む」でファイルを選ぶ。

- 発送日で集計する。発送済みは「確定」、返品は差し引き。発送前の注文は売上レポートに出ないため含まない。
- トラッキングID `tvfit-22` の行だけを数える。
- レポートの対象期間の行を丸ごと入れ替えるので、同じ期間を取り込み直しても二重に数えない。
- 結果は DB の `analytics/az_orders`（`vc_orders` と同じ列）と `analytics/az_meta`（取り込んだ期間）にだけ置く。
- 列は見出しの名前（日本語・英語）で探す。発送日か紹介料の列が見つからないときは、取り込まずに見つかった列を画面に出す。

## 毎朝の自動更新

Claude デスクトップアプリの定期タスク「【毎朝】TV FIT 検索流入データ更新」（`tv-fit-search-console-daily`、毎日 8:00）で、上の3つのスクリプトと `fetch-index-status.mjs` を実行（バリューコマースは認証キーを置いてから） → `analytics` に書き込む。続けて「データ点検」タブの CMS データも集計して載せ直す（`tools/quality-dashboard/README.md`）。アプリが閉じていた日は、次に開いたときに実行される。ログインが切れたと報告されたら `node tools/analytics/google-login.mjs` で再ログインする。
