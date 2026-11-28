"""寸法図PDFから「本体下端からVESA取付穴の中心までの高さ」を読む。

背面図には、縦方向に「上端〜上の穴」「穴の間隔（VESA縦）」「下の穴〜下端」の3つの寸法が並ぶことが多い。
次の条件をすべて満たす3つの数字が見つかったときだけ値を返す（見つからなければ None）。
  - 3つが同じ列に縦に並んでいる（文字の中心の横位置が近く、上から a・v・b の順）
  - 真ん中 v が登録済みの VESA 縦（mm）と一致する（図面の単位が cm なら ×10）
  - a + v + b が本体（スタンドなし）の高さと一致する（mm 図面は ±1mm、cm 図面は ±0.5cm）
答えは b + v / 2（mm）。数字の読み取りは pdftotext -bbox（poppler-data が必要）。
"""
import re
import subprocess
from dataclasses import dataclass


@dataclass
class Word:
    text: str
    x: float
    y: float
    page: int


def words(pdf: bytes) -> list[Word]:
    out = subprocess.run(['pdftotext', '-bbox', '-', '-'], input=pdf, capture_output=True).stdout.decode('utf-8', 'replace')
    result, page = [], 0
    for line in out.splitlines():
        if '<page ' in line:
            page += 1
        m = re.search(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)</word>', line)
        if m:
            x0, y0, x1, y1 = map(float, m.groups()[:4])
            result.append(Word(m.group(5), (x0 + x1) / 2, (y0 + y1) / 2, page))
    return result


def page_texts(pdf: bytes) -> list[str]:
    out = subprocess.run(['pdftotext', '-layout', '-', '-'], input=pdf, capture_output=True).stdout.decode('utf-8', 'replace')
    return out.split('\f')


def vesa_center(pdf: bytes, *, vesa_h_mm: float, body_h_mm: float, page: int | None = None, unit: str = 'mm', column_tol: float = 30.0):
    """条件を満たす組が1つに決まれば (中心の高さmm, 根拠の文字列)。決まらなければ (None, 理由)。"""
    scale = 10.0 if unit == 'cm' else 1.0
    tol = 0.5 if unit == 'cm' else 1.0
    nums = [w for w in words(pdf) if re.fullmatch(r'\d+(?:\.\d+)?', w.text) and (page is None or w.page == page)]
    found = set()
    for v in nums:
        if abs(float(v.text) * scale - vesa_h_mm) > 0.01:
            continue
        column = [w for w in nums if w.page == v.page and abs(w.x - v.x) <= column_tol and w is not v]
        above = [w for w in column if w.y < v.y]
        below = [w for w in column if w.y > v.y]
        for a in above:
            for b in below:
                total = float(a.text) + float(v.text) + float(b.text)
                if abs(total * scale - body_h_mm) <= tol * scale:
                    found.add((round((float(b.text) + float(v.text) / 2) * scale, 1), f'{a.text}+{v.text}+{b.text}{unit}'))
    if len(found) == 1:
        return found.pop()
    if not found:
        return None, '上端・VESA縦・下端の3つの寸法が見つからない'
    return None, f'候補が複数（{"; ".join(sorted(e for _, e in found))}）'


def screw_size(pdf: bytes) -> tuple[str | None, str]:
    """寸法図に「壁掛け…取付穴(M6)」のように書かれたネジ径。1種類に決まるときだけ返す。"""
    text = ' '.join(page_texts(pdf))
    sizes = set(re.findall(r'(?:壁掛け|取付穴|取り付け穴|取付け穴)[^。\n]{0,30}?[（(]\s*(M\d+)\s*[）)]', text))
    if len(sizes) == 1:
        size = sizes.pop()
        return size, f'寸法図「取付穴({size})」'
    return None, '記載なし' if not sizes else f'複数の記載（{"・".join(sorted(sizes))}）'
