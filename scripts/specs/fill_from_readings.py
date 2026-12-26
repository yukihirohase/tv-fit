"""公式の寸法図から読み取った値（drawing-readings.csv）を tv-details.csv の空欄に入れる。

使い方: python3 -I scripts/specs/fill_from_readings.py scripts/specs/drawing-readings.csv data/televisions.csv data/tv-details.csv <確認日 YYYY-MM-DD> [メーカー ...]
- メーカーを付けると、そのメーカーの行だけを入れる。
- 既に値がある欄は変えない。読み取った値と食い違えば、その機種は何も入れずに終了コード1で知らせる。
- 図の VESA が televisions.csv と一致しない機種、VESA の穴が本体からはみ出す機種は入れない。
"""
import csv
import sys
from pathlib import Path

readings_csv, tv_csv, details_csv = map(Path, sys.argv[1:4])
checked_at = sys.argv[4]
manufacturers = set(sys.argv[5:])
NUMBERS = ['width_mm', 'height_mm', 'depth_mm', 'height_with_stand_mm', 'depth_with_stand_mm', 'stand_width_mm', 'vesa_center_from_bottom_mm']

tvs = {(r['manufacturer'], r['model']): r for r in csv.DictReader(tv_csv.open(encoding='utf-8-sig'))}
rows = list(csv.DictReader(details_csv.open(encoding='utf-8', newline='')))
fields = list(rows[0].keys())
by_id = {r['television_id']: r for r in rows}
filled, problems, changed = {}, [], 0

for reading in csv.DictReader(readings_csv.open(encoding='utf-8')):
    if manufacturers and reading['manufacturer'] not in manufacturers:
        continue
    name = f"{reading['manufacturer']} {reading['model']}"
    tv = tvs[(reading['manufacturer'], reading['model'])]
    row = by_id[tv['id']]
    errors = [f'{c} 図 {reading[c]} / 登録 {tv[c]}' for c in ('vesa_width_mm', 'vesa_height_mm') if reading[c] != tv[c]]
    errors += [f'{c} 図 {reading[c]} / 登録 {row[c]}' for c in NUMBERS if reading[c] and row[c] and abs(float(reading[c]) - float(row[c])) > 0.5]
    errors += [f'{c} 図 {reading[c]} / 登録 {row[c]}' for c in ('back_shape', 'screw') if reading[c] and row[c] and reading[c] != row[c]]
    center, height = reading['vesa_center_from_bottom_mm'], reading['height_mm'] or row['height_mm']
    if center and not float(tv['vesa_height_mm']) / 2 < float(center) < float(height) - float(tv['vesa_height_mm']) / 2:
        errors.append(f'VESA の穴が本体からはみ出す（中心 {center} / 高さ {height}）')
    if errors:
        problems.append(f'{name}: ' + '、'.join(errors))
        continue
    new = [c for c in [*NUMBERS, 'back_shape', 'screw'] if reading[c] and not row[c]]
    if not new:
        continue
    for c in new:
        row[c] = reading[c]
        filled[c] = filled.get(c, 0) + 1
    row['detail_note'] = '・'.join(x for x in (row['detail_note'], f"{reading['basis']}（{reading['drawing_url']}）" if reading['basis'] else '') if x)
    row['source_url'] = row['source_url'] or reading['drawing_url']
    row['checked_at'] = checked_at
    changed += 1

with details_csv.open('w', encoding='utf-8', newline='') as f:
    writer = csv.DictWriter(f, fields, lineterminator='\n')
    writer.writeheader()
    writer.writerows(rows)
print(f'{changed}機種を更新: ' + ' / '.join(f'{k} {v}' for k, v in filled.items()))
for p in problems:
    print('食い違い:', p)
sys.exit(1 if problems else 0)
