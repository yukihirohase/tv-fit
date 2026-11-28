"""LG の寸法図（https://www.lg.com/jp/catalog/ の年度別「TV dimension」PDF）の表から、VESA中心の高さを埋める。

表の数字は画像の文字なので、運営者の依頼で目視で書き写した（lg-dimension-tables.tsv）。
書き写しの誤りを避けるため、次をすべて満たすときだけ値を入れる。
  - 表の中に、登録済みの VESA 縦（mm）と、2つの寸法の組で「上端〜穴 + VESA縦 + 穴〜下端 = 本体の高さ（tv-details.csv、±3mm）」になる組が1つだけある
  - 同じ表に「左端〜穴 + VESA横 + 穴〜右端 = 本体の幅（±3mm）」になる組がある（同じ寸法が左右に使われてもよい）
上下の余白は、隣り合う文字（例 K・L）か、VESA縦の文字をはさむ文字（例 N・O・P）の組に限る。
下端の寸法は、組のうちアルファベットが後の文字（どの表でも上から順に振られている）。
使い方: python3 -I scripts/specs/fill_lg_from_tables.py scripts/specs/lg-dimension-tables.tsv data/televisions.csv data/tv-details.csv <evidence.txt>
"""
import csv
import re
import sys
from pathlib import Path

tables_tsv, tv_csv, details_csv, evidence_txt = map(Path, sys.argv[1:5])
SOURCE = {'2025': 'https://www.lg.com/content/dam/channel/wcms/jp/catalog/pdf/2025_tv_dimension_20250821.pdf',
          '2026': 'https://www.lg.com/content/dam/channel/wcms/jp/catalog/pdf/2026_tv_dimension.pdf'}

tables = {}
for line in tables_tsv.read_text(encoding='utf-8').splitlines():
    if not line or line.startswith('#'):
        continue
    year, page, series, size, values = line.split('\t')
    scale = 1.0 if 'unit=mm' in values else 10.0
    letters = {k: float(v) * scale for k, v in re.findall(r'\b([A-Z])=([\d.]+)', values)}
    tables[(series, int(size))] = (year, int(page), letters)


def series_of(model: str):
    m = re.fullmatch(r'OLED(\d+)([A-Z]\d)([A-Z]?)[A-Z]{2,3}', model)
    if m:
        name = f'OLED {m.group(2)}'
        return (name + 'M' if m.group(2).startswith('B6') and m.group(3) == 'M' else name), int(m.group(1))
    m = re.fullmatch(r'(\d+)(NANO80|QNED70|NU85[01])[A-Z]+', model)
    if m:
        return ('NU850B/851B' if m.group(2).startswith('NU85') else m.group(2)), int(m.group(1))
    return None, None


tvs = {r['id']: r for r in csv.DictReader(tv_csv.open(encoding='utf-8-sig'))}
rows = list(csv.DictReader(details_csv.open(encoding='utf-8')))
fields = list(rows[0].keys())
evidence, counts = [], {}
for row in rows:
    tv = tvs[row['television_id']]
    if tv['manufacturer'] != 'LG':
        continue
    series, size = series_of(tv['model'])
    key = (series, size)
    status = ''
    if key not in tables:
        status = '寸法図の表なし'
    elif not (row['height_mm'] and row['width_mm'] and tv['vesa_height_mm'] and tv['vesa_width_mm']):
        status = '本体の寸法またはVESAが無い'
    elif row['vesa_center_from_bottom_mm']:
        status = '記入済み'
    else:
        year, page, letters = tables[key]
        H, W = float(row['height_mm']), float(row['width_mm'])
        vh, vw = float(tv['vesa_height_mm']), float(tv['vesa_width_mm'])
        names = sorted(letters)
        if not any(abs(v - vh) < 0.01 for v in letters.values()):
            status = '表に VESA 縦が無い'
        else:
            # 上下の余白は、隣り合う文字（例 K・L）か、VESA縦の文字をはさむ文字（例 N・O・P）だけ
            def shape_ok(a, b):
                if any(abs(letters[x] - v) < 0.01 for x in (a, b) for v in (vh, vw)):
                    return False  # VESA の間隔そのものは余白ではない
                gap = ord(b) - ord(a)
                return gap == 1 or (gap == 2 and abs(letters.get(chr(ord(a) + 1), -1) - vh) < 0.01)
            pairs = {(a, b) for a in names for b in names if a < b and shape_ok(a, b) and abs(letters[a] + vh + letters[b] - H) <= 3}
            width_ok = any(abs(letters[a] + vw + letters[b] - W) <= 3 for a in names for b in names)
            values = {(letters[a], letters[b]) for a, b in pairs}
            if len(values) == 1 and width_ok:
                a, b = sorted(pairs)[0]
                center = letters[b] + vh / 2
                row['vesa_center_from_bottom_mm'] = str(int(center)) if center.is_integer() else str(round(center, 1))
                note = f'VESA中心は寸法図の表（{series} {size}V：{a}{letters[a]:g}+VESA縦{vh:g}+{b}{letters[b]:g}mm、目視で書き写し）から（{SOURCE[year]} {page}ページ）'
                row['detail_note'] = f'{row["detail_note"]}。{note}' if row['detail_note'] else note
                status = 'OK'
            else:
                status = '組が見つからない' if not values else ('幅の確認ができない' if not width_ok else f'組が複数 {sorted(values)}')
    counts[status] = counts.get(status, 0) + 1
    evidence.append(f'{tv["model"]}\t{series}\t{size}\t{status}\t{row["vesa_center_from_bottom_mm"]}')

with details_csv.open('w', encoding='utf-8', newline='') as fh:
    writer = csv.DictWriter(fh, fieldnames=fields, lineterminator='\n')
    writer.writeheader()
    writer.writerows(rows)
evidence_txt.write_text('\n'.join(evidence) + '\n', encoding='utf-8')
for status, n in sorted(counts.items()):
    print(f'LG\t{status}\t{n}')
