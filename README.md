# jp-nengajo

縦書きが崩れない「動く年賀状」を作る AI エージェント用スキル。

- 賀詞・本文は HTML テキストで縦組み。数字の横倒しや変な改行を防ぐ
- 干支・日の出・霞・梅だけを動かす、継ぎ目のない6秒ループ
- イラスト版、ドット絵版、登場シーン版（10秒）、干支の引き継ぎ版（12秒）の4テンプレート
- 登場シーン版：日の出 → ひつじが走り込む → 光の粒が集まって賀詞がドット文字に → 本文が1字ずつ → 朱印
- 干支の引き継ぎ版：去年の馬をひつじが頭で押し出して入れ替わる → 朱印が「午」から「未」に
- LINE 用 MP4、GIF、印刷用 PNG（約355dpi）、単体 HTML に書き出し
- 賀詞と相手、重複表現（新年あけまして等）、忌み言葉、年号と干支の整合をチェック
- 追加の npm パッケージなし、MIT ライセンス

## 導入

```bash
npx skills add yuiworksdev/jp-nengajo
```

または `jp-nengajo/` フォルダをエージェントの skills フォルダにコピーする。

## 使い方

エージェントに頼むだけ。

> 上司に送る動く年賀状を作って。名前は○○で、LINEで送れる動画にして

> 友だち向けにドット絵の年賀状を作って

> オープニング付きで、文字もドットの年賀状にして

手動で使う場合：

```bash
cp jp-nengajo/assets/template.html nengajo.html   # 文字を差し替える
node jp-nengajo/scripts/check.mjs nengajo.html --to boss
node jp-nengajo/scripts/render.mjs nengajo.html --out out
```

## 必要な環境

Node.js 22+、Chrome / Chromium、ffmpeg（動画を作るときだけ）、日本語の明朝フォント。登場シーン版で文字を変えるときは Python 3 と fonttools。

## 構成

```
jp-nengajo/
├── SKILL.md              エージェント向けの手順
├── assets/
│   ├── template.html       未年・イラスト版（はがき比 1000×1480）
│   ├── template-pixel.html 未年・ドット絵版（125×185ドット×8）
│   ├── template-pixel-intro.html 未年・ドット絵＋登場シーン版（10秒）
│   ├── template-pixel-handover.html 午→未・干支の引き継ぎ版（12秒）
│   └── fonts/               DotGothic16（SIL OFL 1.1）
├── references/
│   ├── kashi.md          賀詞・文面・年号と干支
│   ├── tategaki.md       縦書き組版
│   └── motion.md         動きと書き出し
└── scripts/
    ├── check.mjs         文面・組版・書き出しのチェック
    ├── render.mjs        PNG / MP4 / GIF 書き出し
    └── embed-font.py     使う文字だけフォントを切り出して埋め込む
```

## ライセンス

MIT © YuiWorks

同梱フォント DotGothic16 は SIL Open Font License 1.1（`assets/fonts/OFL.txt`）。Copyright 2020 The DotGothic16 Project Authors。
