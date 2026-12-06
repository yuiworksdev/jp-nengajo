#!/usr/bin/env python3
"""jp-nengajo embed-font: 年賀状HTMLで使っている文字だけをフォントから切り出し、HTMLに埋め込む。

  python3 scripts/embed-font.py nengajo.html
  python3 scripts/embed-font.py nengajo.html --font assets/fonts/DotGothic16-Regular.ttf --extra "壱弐"

HTML に <style id="nenga-font"> があること（template-pixel-intro.html に入っている）。
必要なもの: pip install fonttools brotli
既定のフォント DotGothic16 は SIL Open Font License 1.1（assets/fonts/OFL.txt）。
"""
import argparse
import base64
import io
import re
import sys
from pathlib import Path

try:
    from fontTools import subset
    from fontTools.ttLib import TTFont
except ImportError:
    sys.exit("✖ fonttools がありません: pip install fonttools brotli")

HERE = Path(__file__).resolve().parent
DEFAULT_FONT = HERE.parent / "assets" / "fonts" / "DotGothic16-Regular.ttf"

# 手直しで使いそうな文字は常に入れておく（かな・数字・よく使う記号）
BASE = "".join(chr(c) for c in range(0x3041, 0x3097)) + "".join(chr(c) for c in range(0x30A1, 0x30FB)) \
    + "ー・、。「」『』（）！？〜…　0123456789０１２３４５６７８９〇一二三四五六七八九十元年月日旦" \
    + "子丑寅卯辰巳午未申酉戌亥"


def used_chars(html: str) -> str:
    s = re.sub(r"<!--.*?-->", "", html, flags=re.S)
    s = re.sub(r"<(script|style|title)[^>]*>.*?</\1>", "", s, flags=re.S | re.I)
    s = re.sub(r"<[^>]+>", "", s)
    s = s.replace("&nbsp;", " ").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
    return "".join(sorted({ch for ch in s if not ch.isspace() or ch == "　"}))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("html")
    ap.add_argument("--font", default=str(DEFAULT_FONT))
    ap.add_argument("--family", default="NengaDot")
    ap.add_argument("--extra", default="")
    a = ap.parse_args()

    path = Path(a.html)
    html = path.read_text(encoding="utf-8")
    if not re.search(r'<style id="nenga-font">', html):
        sys.exit('✖ <style id="nenga-font"> が見つかりません（ドット絵・登場シーン版テンプレートを使ってください）')

    chars = "".join(sorted(set(used_chars(html) + BASE + a.extra)))
    font = TTFont(a.font)
    cmap = font.getBestCmap()
    missing = [c for c in used_chars(html) if ord(c) not in cmap and not c.isspace()]

    opts = subset.Options()
    opts.flavor = "woff2"
    opts.layout_features = ["vert", "vrt2", "vkna", "kern", "palt", "vpal", "liga"]
    opts.name_IDs = ["*"]          # ライセンス表記を残す
    opts.notdef_outline = True
    sub = subset.Subsetter(options=opts)
    sub.populate(text=chars)
    sub.subset(font)
    buf = io.BytesIO()
    font.flavor = "woff2"
    font.save(buf)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")

    listed = used_chars(html).replace("*/", "")
    block = (
        f'<style id="nenga-font">\n'
        f"/* 埋め込みフォント: {Path(a.font).name}（SIL OFL 1.1）。scripts/embed-font.py で再生成 */\n"
        f"/*FONT-CHARS:{listed}*/\n"
        f'@font-face{{font-family:"{a.family}";src:url(data:font/woff2;base64,{b64}) format("woff2");font-display:block}}\n'
        f"</style>"
    )
    html = re.sub(r'<style id="nenga-font">.*?</style>', lambda m: block, html, count=1, flags=re.S)
    path.write_text(html, encoding="utf-8")
    print(f"✔ {path}: {len(chars)}字を埋め込み（{len(buf.getvalue()) // 1024}KB）")
    if missing:
        print(f"⚠ フォントにない文字: {''.join(missing)}（その文字だけ代わりのフォントで表示されます）")


if __name__ == "__main__":
    main()
