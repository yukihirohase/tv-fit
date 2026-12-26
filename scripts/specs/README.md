# 仕様データの下書きを作る道具

`data/stand-specs.csv` と `data/tv-details.csv` の下書きを、メーカー公式ページから作るための Python スクリプト。CI では使わない。出力は必ず人が確認し、`npm run validate:data` を通してから `data/` に置く。

## 1. 公式ページを保存する（1ページずつ、間隔を空けて）

```sh
mkdir -p tmp/sanwa tmp/tv
# スタンド：stands.csv の source_url を sku 名で保存
awk -F, 'NR>1{print $3" "$7}' data/stands.csv | while read sku url; do
  curl -sS -A "Mozilla/5.0 (compatible; TVFIT-spec-check)" -o "tmp/sanwa/$sku.html" "$url"; sleep 1; done
# テレビ：televisions.csv の source_url を URL の SHA-1 先頭16文字で保存
awk -F, 'NR>1{print $8}' data/televisions.csv | sort -u | while read url; do
  curl -sSL -A "Mozilla/5.0 (compatible; TVFIT-spec-check)" -o "tmp/tv/$(printf '%s' "$url" | sha1sum | cut -c1-16)" "$url"; sleep 1; done
```

## 2. 下書きを作る

```sh
python3 -I scripts/specs/extract_stand_specs.py tmp/sanwa data/stands.csv tmp/stand-specs.csv tmp/stand-evidence.txt data/stand-specs.csv
python3 -I scripts/specs/extract_tv_details.py tmp/tv data/televisions.csv tmp/tv-details.csv tmp/tv-evidence.txt tmp/tcl-json
```

`*-evidence.txt` に、各値をどの記載から取ったか（空欄の理由）が出る。確認してから `data/` へコピーする。

## 方針

- 5つ目の引数に今の `data/stand-specs.csv` を渡すと、運営者が書いた `one_liner` を引き継ぐ（設置タイプの運営者判断は `STYLE_OVERRIDES`）。

- 公式に明記された値だけを使う。読めない・食い違う値は空欄（`spec_note`／`detail_note` に理由）。
- スタンドの角度（`tilt`・`swivel`）は表記がまちまちなので、`extract_stand_specs.py` の `ANGLES` に公式の文言を書き写して管理する。
- テレビは、ページの各サイズの記録のうち「本体のみの質量」が `televisions.csv` の `weight_kg` と一致したものだけを使う（列ずれ防止）。同じ質量が複数あるときは画面サイズに合う幅で絞り、決まらなければ空欄。
- TCL は製品ページが読み込む仕様JSON（`https://www.tcl.com/content/brandsite/jp/ja/tvs/98c8l/jcr:content/root/container/container/container/subnav_menus/specifications1/product_spec.<base64>.json`、`<base64>` は `/content/brandsite-product/jp/ja/tvs/<シリーズ>/<型番>` を Base64 にしたもの）を `<型番を小文字・空白なし>.json` で保存し、5つ目の引数にそのディレクトリを渡す。シリーズと型番の組は製品ページの HTML に `brandsite-product/jp/ja/tvs/…` として載っている。
- Panasonic の仕様書PDFは `pdftotext`（poppler-utils）で読む。

## 寸法図から VESA の位置・ネジ径を読む（SONY・Hisense）

```sh
sudo apt-get install -y poppler-data   # 日本語の寸法図の文字を読むのに必要
# tmp/draw/sony/<型番>.pdf（https://www.sony.jp/bravia/tvsize/ の型番ごとのPDF）
# tmp/draw/hisense/<シリーズ>.pdf（https://www.hisense.co.jp/tv/<シリーズ>/assets/pdf/size.pdf）
python3 -I scripts/specs/fill_from_drawings.py tmp/draw data/televisions.csv data/tv-details.csv tmp/draw-evidence.txt
```

- 背面図で「上端〜上の穴」「穴の間隔（VESA縦）」「下の穴〜下端」の3つの寸法が縦に並び、真ん中が登録済みの VESA 縦と一致し、合計が本体の高さと一致したときだけ、`下の穴〜下端 + VESA縦 ÷ 2` を `vesa_center_from_bottom_mm` に入れる（`vesa_position.py`）。
- ネジ径は寸法図の「壁掛けユニット取付穴(M6)」のような記載から。
- 使った寸法図のURLは `detail_note` に残す。
- 背面の形（`back_shape`）は図の見た目の判断になるため自動では入れない。このスクリプトで読めない図は、下の `drawing-readings.csv` に目視で書き写す。

## 目視で読んだもの（TCL 以外の画像の寸法図・背面の形）

- **LG の VESA の位置**：年度別の寸法図カタログ（https://www.lg.com/jp/catalog/ の「TV dimension」PDF）の表は文字が画像のため、`lg-dimension-tables.tsv` に目視で書き写し、`fill_lg_from_tables.py` で照合して入れる（上端＋VESA縦＋下端＝本体の高さ、左端＋VESA横＋右端＝本体の幅が成り立つ組が1つに決まるときだけ）。
- **背面の形**：シリーズごとに1枚の寸法図の側面図を目視で判断し、`back-shape-judgements.tsv` に記録。`apply_back_shapes.py` で同じシリーズの全サイズに入れる。はっきり判断できたもの（`flat`・`lower_bulge`）だけを記録し、迷ったものは空欄。
- SONY の側面図は細すぎて判断できないため、背面の形は空欄。TCL は未着手。

## 図から読み取った値の一覧（Panasonic・SHARP・REGZA・SONY・Hisense）

公式の寸法図を1機種ずつ見て書き写した値が `drawing-readings.csv`。根拠（`basis`）と図のURL（`drawing_url`）も入れる。

```sh
python3 -I scripts/specs/fill_from_readings.py scripts/specs/drawing-readings.csv data/televisions.csv data/tv-details.csv 2026-12-26 [メーカー ...]
```

- 空欄だけを埋める。図の VESA や登録済みの値と食い違う機種、VESA の穴が本体からはみ出す機種は入れず、終了コード1で知らせる。メーカー名を付けると、そのメーカーだけを入れる。
- 寸法図の場所
  - Panasonic：`televisions.csv` の `source_url` の仕様書PDFの2ページ目（ネジ径の記載なし）
  - SHARP：`https://jp.sharp/support/aquos/doc/size_*.pdf`（シリーズの組ごとに1ファイル。実際のURLは `drawing-readings.csv` を参照）
  - REGZA：`https://www.regza.com/tv/lineup/<シリーズ>/features/design`（画像とネジの種類）
  - SONY の法人向け：`https://www.sony.jp/bravia-biz/supportbiz/<型番>.pdf`
- 図に出てこない値、図から1つに決まらない値は空欄のまま。例：スタンドの取付位置が2通りある機種のスタンド幅、100U7N の VESA の位置（同じ間隔の穴が上下に2組ある）、K-115XR90M2 の VESA。
