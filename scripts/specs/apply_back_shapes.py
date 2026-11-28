"""背面の形（back_shape）を、寸法図の側面図を目視で判断した結果（back-shape-judgements.tsv）から tv-details.csv に入れる。

判断は運営者の依頼でシリーズごとに1枚の寸法図を見て行った（シリーズ内のサイズは同じ形とみなす）。
はっきり判断できたものだけを表に載せ、迷ったものは載せていない（空欄のまま）。
  flat         背面が上から下までほぼ一定の厚さ
  lower_bulge  上部が薄く、下半分に厚い部分がある
シリーズの書き方：Hisense・TVS REGZA は公式URLのシリーズ名（例 a6r・e350r）、LG は「寸法図カタログのシリーズ名:サイズ,…」。
使い方: python3 -I scripts/specs/apply_back_shapes.py scripts/specs/back-shape-judgements.tsv data/televisions.csv data/tv-details.csv
"""
import csv
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

judgements_tsv, tv_csv, details_csv = map(Path, sys.argv[1:4])
judged = {}
for line in judgements_tsv.read_text(encoding='utf-8').splitlines():
    if not line or line.startswith('#'):
        continue
    maker, series, shape, reason = line.split('\t')
    judged[(maker, series)] = (shape, reason)


def lg_series(model):
    m = re.fullmatch(r'OLED(\d+)([A-Z]\d)([A-Z]?)[A-Z]{2,3}', model)
    if m:
        name = f'OLED {m.group(2)}' + ('M' if m.group(2).startswith('B6') and m.group(3) == 'M' else '')
        return name, int(m.group(1))
    m = re.fullmatch(r'(\d+)(NANO80|QNED70|NU85[01])[A-Z]+', model)
    if m:
        return ('NU850B/851B' if m.group(2).startswith('NU85') else m.group(2)), int(m.group(1))
    return None, None


def lookup(tv):
    maker = tv['manufacturer']
    if maker == 'Hisense':
        m = re.search(r'/tv/([^/]+)/', tv['source_url'])
        return judged.get((maker, m.group(1))) if m else None
    if maker == 'TVS REGZA':
        m = re.search(r'/lineup/([^/]+)/', tv['source_url'])
        return judged.get((maker, m.group(1))) if m else None
    if maker == 'LG':
        series, size = lg_series(tv['model'])
        for (mk, key), value in judged.items():
            if mk != 'LG':
                continue
            name, _, sizes = key.partition(':')
            if name == series and str(size) in sizes.split(','):
                return value
    return None


tvs = {r['id']: r for r in csv.DictReader(tv_csv.open(encoding='utf-8-sig'))}
rows = list(csv.DictReader(details_csv.open(encoding='utf-8')))
fields = list(rows[0].keys())
count = 0
for row in rows:
    hit = lookup(tvs[row['television_id']])
    if not hit or row['back_shape'] or not row['source_url']:
        continue
    shape, reason = hit
    row['back_shape'] = shape
    note = f'背面の形はシリーズの寸法図の側面図から目視で判断（{reason}）'
    row['detail_note'] = f'{row["detail_note"]}。{note}' if row['detail_note'] else note
    count += 1
with details_csv.open('w', encoding='utf-8', newline='') as fh:
    writer = csv.DictWriter(fh, fieldnames=fields, lineterminator='\n')
    writer.writeheader()
    writer.writerows(rows)
print(f'back_shape を {count} 機種に記入')
