"""寸法図PDFから、tv-details.csv の vesa_center_from_bottom_mm と screw を埋める。

使い方: python3 -I scripts/specs/fill_from_drawings.py <寸法図のディレクトリ> data/televisions.csv data/tv-details.csv <evidence.txt>
寸法図のディレクトリ：
  sony/<型番>.pdf        … https://www.sony.jp/bravia/tvsize/ の型番ごとのPDF（単位 cm）
  hisense/<シリーズ>.pdf … https://www.hisense.co.jp/tv/<シリーズ>/assets/pdf/size.pdf（ページごとに「NNV型」、単位 mm）
値は vesa_position.py の条件をすべて満たしたときだけ入れる。既に値がある欄は変えない。
"""
import csv
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from vesa_position import page_texts, screw_size, vesa_center  # noqa: E402

drawings, tv_csv, details_csv, evidence_txt = map(Path, sys.argv[1:5])

tvs = {r['id']: r for r in csv.DictReader(tv_csv.open(encoding='utf-8-sig'))}
rows = list(csv.DictReader(details_csv.open(encoding='utf-8')))
fields = list(rows[0].keys())
evidence, counts = [], {}

for row in rows:
    tv = tvs[row['television_id']]
    maker, model = tv['manufacturer'], tv['model']
    pdf_path, url, unit, page = None, None, 'mm', None
    if maker == 'SONY':
        pdf_path = drawings / 'sony' / f'{model}.pdf'
        url = f'https://www.sony.jp/bravia/tvsize/pdfs/{model.split("-")[1][2:].lower() if False else ""}'
        unit = 'cm'
    elif maker == 'Hisense':
        m = re.search(r'/tv/([^/]+)/', tv['source_url'])
        if m:
            pdf_path = drawings / 'hisense' / f'{m.group(1)}.pdf'
            url = f'https://www.hisense.co.jp/tv/{m.group(1)}/assets/pdf/size.pdf'
    if pdf_path is None:
        continue
    key = maker
    if not pdf_path.exists():
        counts[(key, '寸法図なし')] = counts.get((key, '寸法図なし'), 0) + 1
        evidence.append(f'{maker}\t{model}\t寸法図なし')
        continue
    pdf = pdf_path.read_bytes()
    if maker == 'SONY':
        url = f'https://www.sony.jp/bravia/tvsize/ （{model}.pdf）'
    if maker == 'Hisense':
        texts = page_texts(pdf)
        hits = [i + 1 for i, t in enumerate(texts) if re.search(rf'(?<!\d){tv["screen_inches"]}\s*V型', t)]
        if len(hits) != 1:
            counts[(key, 'ページが決まらない')] = counts.get((key, 'ページが決まらない'), 0) + 1
            evidence.append(f'{maker}\t{model}\t{tv["screen_inches"]}V型のページが{len(hits)}件')
            continue
        page = hits[0]
    notes = []
    if not row['vesa_center_from_bottom_mm'] and row['height_mm'] and tv['vesa_height_mm']:
        value, why = vesa_center(pdf, vesa_h_mm=float(tv['vesa_height_mm']), body_h_mm=float(row['height_mm']), page=page, unit=unit)
        if value is not None:
            row['vesa_center_from_bottom_mm'] = str(int(value)) if float(value).is_integer() else str(value)
            notes.append(f'VESA中心は寸法図の {why} から')
        status = 'OK' if value is not None else why
    else:
        status = 'VESA縦または本体の高さが無い' if not row['vesa_center_from_bottom_mm'] else '記入済み'
    if not row['screw']:
        size, why_screw = screw_size(pdf)
        if size:
            row['screw'] = size
            notes.append(why_screw)
    if notes:
        note = f'{"・".join(notes)}（{url}）'
        row['detail_note'] = f'{row["detail_note"]}。{note}' if row['detail_note'] else note
    counts[(key, status)] = counts.get((key, status), 0) + 1
    evidence.append(f'{maker}\t{model}\t{status}\tvesa_center={row["vesa_center_from_bottom_mm"]}\tscrew={row["screw"]}')

with details_csv.open('w', encoding='utf-8', newline='') as fh:
    writer = csv.DictWriter(fh, fieldnames=fields, lineterminator='\n')
    writer.writeheader()
    writer.writerows(rows)
evidence_txt.write_text('\n'.join(evidence) + '\n', encoding='utf-8')
for (maker, status), n in sorted(counts.items()):
    print(f'{maker}\t{status}\t{n}')
