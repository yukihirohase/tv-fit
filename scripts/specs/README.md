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
