# アクセス・報酬データの取得（ダッシュボード用）

TV FIT ダッシュボード（https://claude.ai/artifact/EvDDZssreUegZdo8eBfaFR ）の「検索流入」タブのデータを、PC 上で API から集計してダッシュボードの非公開データベースに入れる。

- アクセス数や報酬は公開リポジトリ（GitHub）に置かない。集計結果はダッシュボードの DB（`analytics` コレクション）にだけ入る。
- 鍵・トークンは PC にだけ置く。Git・チャット・ダッシュボードには書かない。

## Search Console（検索流入タブ）

### 最初に一度だけ

1. Google Cloud コンソールでプロジェクトを選び（無ければ作る）、「API とサービス」→「ライブラリ」で **Google Search Console API** を有効にする。
2. 「IAM と管理」→「サービスアカウント」で作成する（ロールは不要）。作ったアカウントの「鍵」→「鍵を追加」→「JSON」で鍵をダウンロードする。
3. 鍵を `%USERPROFILE%\.tv-fit\google-service-account.json` に保存する（フォルダが無ければ作る）。別の場所に置くときは環境変数 `GOOGLE_APPLICATION_CREDENTIALS` に場所を入れる。
4. Search Console で tv-fit.com のプロパティを開き、「設定」→「ユーザーと権限」→「ユーザーを追加」で、サービスアカウントのメールアドレス（`…@….iam.gserviceaccount.com`）を **制限付き** で追加する。
5. プロパティがドメインプロパティ（`sc-domain:tv-fit.com`）でない場合は、環境変数 `SC_SITE_URL` に `https://tv-fit.com/` のように入れる。

GA4 を連携するときは、同じサービスアカウントを GA4 のプロパティにも「閲覧者」で追加すれば鍵を使い回せる。

### 取得とダッシュボードへの反映

```sh
node tools/analytics/fetch-search-console.mjs
```

`tools/analytics/out/`（Git 管理外）に次の JSON ができる。Claude が ArtifactData でダッシュボードの `analytics` コレクションに同じ ID の文書として書き込む。既存の文書は `version` を `if_version` に指定して置き換える。各文書の `version` は、ArtifactData の `list`（collection `analytics`）に `out_dir` を付けると中身を読み込まずに一覧で分かる。1回の batch は 1MiB までなので2〜3回に分ける。

| 文書 | 中身 |
| --- | --- |
| `sc_meta` | 取得日時、データの最終日（`data_through`）、プロパティ、期間別のデバイス内訳 |
| `sc_daily` | 日別のクリック・表示回数・平均掲載順位（約16か月） |
| `sc_q7` `sc_q28` `sc_q90` | キーワード別の今期と前期（上位1000件） |
| `sc_p7` `sc_p28` `sc_p90` | ページ別の今期と前期（上位3000件、tv-fit.com はパスだけ） |
| `sc_pq28` | ページ×キーワード（直近28日、上位3000件） |

行は容量を抑えるため TSV 文字列（`cols` が列名、`rows` が行）。1文書 256KiB の上限に収まるよう、超える場合は下位の行を切り詰める（`count` / `total_rows`）。

Search Console のデータは2〜3日遅れで確定する。スクリプトは確定済み（`dataState: final`）だけを使い、期間は `data_through` を終わりとして数える。

### 毎朝の自動更新

Claude デスクトップアプリの定期タスクで、上のスクリプトを実行 → `analytics` に書き込む。アプリが閉じていた日は、次に開いたときに実行される。
