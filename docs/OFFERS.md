# 販売情報（価格・在庫）の自動チェック

適合情報（CMS）とは別に、スタンド・壁掛け金具の価格・在庫を販売店ごとに自動で確認して表示する。

> **現状（2026-11-24）**：サンワダイレクトは Cloudflare からのアクセスを HTTP 403 で拒否するため、販売ページは読まない。バリューコマースと提携し、**商品API**（`src/lib/valuecommerce.ts`）から価格・在庫・商品画像・アフィリエイトリンクを取る（`shops.sanwa_direct.source = 'valuecommerce'`）。
>
> - トークンは Cloudflare のシークレット `VC_API_TOKEN`（Workers → tv-fit → 設定 → 変数とシークレット、種類「シークレット」）。Git・README・チャットには書かない。未設定ならサンワダイレクトは確認せず、購入ボタンは販売ページへの直接リンクのまま。
> - 検索はスタンドの型番（`sku`）で行い、結果のうち販売ページURLが一致するもの、なければ同じ販売サイトで型番（`modelCode`/`productCode`）が一致するものを採る。
> - キーワード検索は商品名・説明文だけが対象で、型番が商品名に無い商品は見つからない。そのため広告主サイトコード（ecCode）が分かっている販売サイトは、`ecCode` と `product_id`（商品コードの完全一致）で探す（`VC_EC_CODES`。サンワダイレクトは `j22up`）。
> - 商品APIはリンク・計測タグを `//ck.jp.ap.valuecommerce.com/...` のようにスキームを省略して返すので、`https:` を補う。
> - 商品説明（`description`）も保存し（`tvfit_stand_offers.description`、2026-11-26 追加の列）、商品カードの品番の下に出す。商品APIは値を `"…"` で囲み、「〜」が「?」に化けて返すので、引用符を外して数字に挟まれた「?」を「〜」に戻す。「【WEB限定商品】」の表記は外す（`vcDescription`）。
> - 商品APIに見つからない商品は「一時的なエラー」として記録し、販売終了にはしない（APIに載っていないだけのことがあるため）。
> - アフィリエイトリンク（`link`）は、規約どおり表示数計測タグ（`pvImg` の画像）と必ず対で表示する。どちらかが欠けたらアフィリエイトリンクを使わない。「PR」は商品カードごとに直販サイトのボタンの右に1つだけ出し、直販サイトかモール（Yahoo!）のどちらかがアフィリエイトリンクなら表示する（景品表示法のステルスマーケティング規制）。直販サイトのボタンが出ないときだけ、モールのボタンの下に出す。モールのボタンの表記は「Amazon」「楽天市場」「Yahoo!」。
> - API が返す `http://` のリンク・画像は `https://` にして保存する。
>
> **直販サイトの MyLink 形式のリンク（2026-11-26 追加）**：商品APIで商品が取れないとき（商品データに無い商品、APIの不調など）の予備。商品APIのアフィリエイトリンクが無いときは、バリューコマースの MyLink と同じ形（`ck.jp.ap.valuecommerce.com/servlet/referral?sid=…&pid=…&vc_url=<商品ページ>`）で直販ボタンをアフィリエイトリンクにし、計測タグと「PR」を出す（`src/lib/direct-affiliate.ts`）。この場合、価格・在庫は出ない。
>
> - `pid` は Cloudflare のシークレット `SANWA_VC_PID`（MyLink のコードの `pid=`）。`sid` は `SANWA_VC_SID`、無ければ `YAHOO_VC_SID`（同じサイトのID）。未設定なら商品ページへ直接リンク。
> - 対象は `direct.sanwa.co.jp` の商品ページだけ。商品APIで商品が取れたら、そちらのリンクを優先する。
>
> **Yahoo!ショッピング（2026-11-25 追加）**：バリューコマース経由で Yahoo!ショッピングと提携済み。直販サイト（サンワダイレクト）で売っている商品は、Yahoo!ショッピングの**サンワダイレクト公式ストア**（ストアID `sanwadirect`）の出品も確認する（`shops.yahoo_sanwa`、`src/lib/yahoo-shopping.ts`）。
>
> - 価格・在庫・画像は Yahoo!ショッピング商品検索API（v3）。アプリケーションID（Client ID）を Cloudflare のシークレット `YAHOO_APP_ID` に置く。未設定なら確認しない。
> - アフィリエイトリンクは、バリューコマースの Yahoo!ショッピングのプログラムの `sid`・`pid`（シークレット `YAHOO_VC_SID`・`YAHOO_VC_PID`、数字のみ）で商品ページを包んで作り、表示数計測タグと対で出す。未設定なら商品ページへ直接リンク（「PR」なし）。
> - 照合は商品コード `sanwadirect_<型番の小文字>` の完全一致だけ。他のストアの出品は使わない。見つからなければ一時的なエラーとし、ボタンは登録済みの商品ページへのリンクにする（無ければボタンを出さない。販売終了にはしない）。
> - 商品検索APIの結果を表示するので、フッターに「Web Services by Yahoo! JAPAN」のクレジットを出している。
>
> **モールの商品ページ（2026-11-25）**：Amazon・楽天市場・Yahoo!ショッピングの商品ページURLと JAN コードを `data/mall-links.csv`（`stand_id,sku,amazon_url,rakuten_url,yahoo_url,jan`）に置く。ビルド時に Worker へ取り込み（CMS は経由しない）、URL の形はテスト・ビルド時に検証する（Amazon は `/dp/ASIN/`、楽天は `item.rakuten.co.jp`、Yahoo!は `store.shopping.yahoo.co.jp`）。空欄・未登録のモールはボタンを出さない（2026-12-01 から。検索結果へはリンクしない）。3つとも無ければモールのボタン欄ごと出さない。スタンドを追加したら、この CSV にも行を足す。
>
> **公式ストアの無いメーカー（ハヤミ工産など、2026-12-01 追加）**：直販サイトの登録（`product_url`）が無いスタンドは、`data/mall-links.csv` の `jan` 列（JAN コード、チェックディジットまで検証）で Yahoo!ショッピング商品検索APIを引き、JAN が一致する出品のうち**在庫ありで最安**のもの（在庫ありが無ければ最安）を毎回選ぶ（`observeYahooLowest`）。記録は `yahoo_sanwa` の行に入れ、商品ページURLは選んだ出品のもの。見つからない・APIの不調は一時的なエラーで、前回の商品ページを残す。アフィリエイトリンク・計測タグ・「PR」の扱いは公式ストアと同じ。
>
> - JAN コードはメーカー公式の商品ページの「JANコード」から取る。
> - Amazon の商品ページ（`/dp/ASIN/`）は登録済み。見つからなかった型番は空欄（ボタンなし）。
> - 楽天市場の商品ページ（`item.rakuten.co.jp/<店>/<商品>/`）も登録済み（2026-12-11）。楽天市場の検索で型番を引き、商品名に型番がそのまま含まれ、URL に JAN コードを含む新品の出品から、大手家電量販店（ビックカメラ・エディオン・Joshin・コジマ・ケーズデンキ・ノジマ・ヤマダ）を優先して選ぶ。見つからなかった型番は空欄（ボタンなし）。
>
> **Amazon・楽天市場（2026-12-10 バリューコマース経由で提携）**：登録済みの商品ページ（`data/mall-links.csv`）を、MyLink と同じ形（`ck.jp.ap.valuecommerce.com/servlet/referral?sid=…&pid=…&vc_url=<商品ページ>`）で包んでアフィリエイトリンクにし、表示数計測タグと対で出す（`mallMyLink`、`src/lib/direct-affiliate.ts`）。「PR」の表示はほかのアフィリエイトリンクと同じ。
>
> - `pid` は Cloudflare のシークレット `AMAZON_VC_PID`・`RAKUTEN_VC_PID`（それぞれの MyLink のコードの `pid=`）。`sid` は `SANWA_VC_SID`、無ければ `YAHOO_VC_SID`。未設定のモールは商品ページへ直接リンク（「PR」なし）。
> - 包むのは `www.amazon.co.jp` と `item.rakuten.co.jp` の商品ページだけ。商品ページが無いモールのボタンは出さない。
> - Amazon の価格・在庫・画像は取らない。バリューコマースの商品API（`VC_API_TOKEN`）の対象ECサイト（EC_CODE 一覧、2026-12-10 確認）は Yahoo!ショッピングとサンワダイレクトだけで、Amazon・楽天市場は含まれない。Amazon は Amazon アソシエイトの PA-API が必要で、商品ページの機械読み取りは規約で禁止。

> **楽天市場の価格・在庫・画像（2026-12-10）**：楽天ウェブサービスの楽天市場商品検索API（`src/lib/rakuten-shopping.ts`）で定期チェックする。販売店キーは `rakuten`。
>
> - Cloudflare のシークレット `RAKUTEN_APP_ID`（アプリID）と `RAKUTEN_ACCESS_KEY`（アクセスキー）が両方あるときだけ動く（売れ筋順と共用）。楽天ウェブサービスのアプリ設定で「許可されたWebサイト」に `tv-fit.com` を登録する（リクエストに `Referer`/`Origin: https://tv-fit.com/` を付ける）。
> - `data/mall-links.csv` に楽天の商品ページがあれば、その商品（`ショップ:商品管理番号`）だけを使う。無ければ JAN コードで検索し、商品名に型番を含む出品のうち在庫ありで最安（無ければ最安）を選ぶ。
> - ボタンのリンク先は、選んだ商品ページを MyLink 形式で包んだもの。価格・在庫をボタンに添える。
> - 見つからない・APIの不調は一時的なエラー（販売終了とは数えない）。

> **表示の優先順位（2026-12-10）**：代表として出す価格・画像は、価格を取れている販売店のうち **直販サイト ＞ Amazon ＞ 楽天市場 ＞ Yahoo!ショッピング** の順（`shopPriority`・`primaryOffer`・`offersByPriority`、`src/lib/offers.ts`）。同じ順位どうしは在庫あり・安い順。どこも価格が無いときは在庫の状態で選ぶ。商品画像も同じ順で最初に取れたもの。

> **テレビ本体の Amazon・楽天市場ボタン（2026-12-10、楽天は 2026-12-11）**：型番ページの見出し横（テレビの画像、無ければ VESA の図）に「このテレビを Amazon で見る」「このテレビを 楽天市場 で見る」を出す（`src/components/TvMallLink.astro`、読み込みは `src/lib/tv-mall-links.ts`）。
>
> - 楽天市場の商品ページは `data/tv-rakuten-links.csv`（`television_id,model,rakuten_url`、URL は `https://item.rakuten.co.jp/<店>/<商品>/` の形だけ。検索結果・クエリ付きは不可）。商品名に型番がそのまま含まれる新品の出品から、大手家電量販店（ビックカメラ・エディオン・Joshin・コジマ・ケーズデンキ・ノジマ・ヤマダ・ソフマップ）を優先して選ぶ。中古・展示品・アウトレット・「初期不良対応不可」・セット品・後継機（例：`K-65XR80` に対する `K-65XR80M2`）は使わない。見つからない機種は行を作らない。楽天は MyLink（`RAKUTEN_VC_PID`）で包む。楽天ウェブサービスが止まっている間は価格を出さない。
> - Amazon の商品ページは `data/tv-amazon-links.csv`（`television_id,model,amazon_url`）。商品名に型番がそのまま含まれる新品の商品ページ（`/dp/ASIN/`）だけを登録する。セット品・海外版・中古だけの出品は使わない。見つからない機種は行を作らない（ボタンなし）。型番は `data/televisions.csv` と一致することをテストで確かめる。
> - リンクはスタンドの Amazon ボタンと同じく MyLink で包む（`AMAZON_VC_PID`）。表示数計測タグと対で出し、「PR」はモールのボタンの最後に1つだけ（Yahoo!の画像の「PR」と合わせて1つ）。
> - 画像は Yahoo!ショッピングのまま（Amazon の商品画像は PA-API 経由でしか使えないため）。

## 仕組み

- Cloudflare の Cron Trigger（`wrangler.jsonc` の `triggers.crons`、6時間ごと）で `src/worker.ts` の `scheduled()` が動く。
- `scheduled()` は内部経路 `/internal/offer-check`（外部からは 404）を Astro のハンドラーへ直接渡し、`src/pages/internal/offer-check.ts` が公開済みスタンドを読んでチェックする。
- 各スタンドの `product_url`（アフィリエイトリンクなら中の販売ページ）を1秒間隔で取得し、商品ページの schema.org `Product`（JSON-LD）から価格・在庫・画像URL・型番を読む（`src/lib/offers.ts`）。
- 結果は D1 の専用表 `tvfit_stand_offers`（1スタンド × 1販売店で1行）に保存する（`src/lib/offer-store.ts`）。表は初回チェック時に `CREATE TABLE IF NOT EXISTS` で作る。EmDash の表には触れない。

## 判定

| 結果 | 記録 |
|---|---|
| Product データあり | 価格・在庫を更新 |
| 404/410、または Product データなし | `missing_count` を加算。3回続いたら `discontinued`（販売終了） |
| 5xx・通信エラー | 前回の値を維持し `error_count` を加算 |

その回に1件も Product データを読めなかった場合は、販売店側の障害やアクセス制限とみなし、「見つからない」も一時的なエラーとして記録する（全商品が誤って販売終了になるのを防ぐ）。

Yahoo!ショッピングAPI（`shopping.yahooapis.jp`）は、販売情報・売れ筋順・テレビ本体の画像で同じアプリケーションIDを使う。1回の定期チェックの中では共通の fetch（`throttleYahoo`、`src/lib/yahoo-throttle.ts`）で呼び出しを1.5秒以上あけ、HTTP 429・503 は `Retry-After`（無ければ5秒・10秒）待って最大2回やり直す（2026-12-10、429 が42件出ていたため）。

テレビ本体の画像（`src/lib/tv-offers.ts`）は1回に100件、取れたものは7日ごとに取り直す。API の一時的なエラー（403・429・タイムアウトなど）で取れなかったものは、7日待たずに5時間たてば次の定期チェックで優先して取り直す（2026-12-10、12/06 の 403×300・429×83 が7日間そのまま残っていたため）。「型番が一致するテレビなし」は7日ごと。

運用確認用に https://tv-fit.com/offer-status.json で件数・最終確認日時・失敗理由（上位10件）を見られる（価格やURLは出さない）。

## 表示

- 商品カードと比較表に、在庫・価格（税込）・販売店・確認日時を出す。
- 最後に読み取れてから48時間を過ぎた価格は出さない（「在庫は購入先で確認」）。
- 販売終了の商品は購入ボタンを出さず、型番ページ下部の「販売終了品」にまとめる（適合情報は残す）。
- 商品画像は、ASP の商品データが返した画像を商品カードの上部に表示する（CSP の `img-src` は `https:` を許可）。

## 販売店を追加するとき

1. `src/lib/offers.ts` の `shops` に販売店IDと表示名・ホスト名を足す。販売ページを直接読んでよい（拒否されない）販売店だけ `source: 'page'` にする（JSON-LD を持つ直販サイトはこれだけで動く）。バリューコマースの広告主なら `source: 'valuecommerce'`。
2. JSON-LD を持たない販売店（Amazon など）は、各社の商品APIから同じ `Offer` 形式を作る取得部品を追加する。
3. アフィリエイトの転送URLは `affiliateRedirectors` に足すと、中の販売ページを確認する。
