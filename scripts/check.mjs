#!/usr/bin/env node
// jp-nengajo check: 年賀状HTMLの文面・縦書き組版・書き出し安全性を一次チェックする
//   node scripts/check.mjs nengajo.html [--to boss|friend|business] [--year 2027] [--json]
// 終了コード: エラーがあれば 1（警告だけなら 0）

import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const argv = process.argv.slice(2);
const opt = { _: [] };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith("--")) { const v = argv[i + 1]; if (!v || v.startsWith("--")) opt[a.slice(2)] = true; else { opt[a.slice(2)] = v; i++; } }
  else opt._.push(a);
}
if (!opt._[0]) { console.log("使い方: node check.mjs <nengajo.html> [--to boss|friend|business] [--year 2027] [--json]"); process.exit(1); }
const file = resolve(opt._[0]);
if (!existsSync(file)) { console.error("✖ ファイルがありません: " + file); process.exit(1); }
const html = readFileSync(file, "utf8");

const findings = [];
const add = (level, rule, msg, hint = "") => findings.push({ level, rule, msg, hint });

/* ---------- 文字の取り出し ---------- */
const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join("\n");
const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join("\n")
  .replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");  // コメントは除外
const bodyHtml = html
  .replace(/<!--[\s\S]*?-->/g, "")
  .replace(/<script[\s\S]*?<\/script>/gi, "")
  .replace(/<style[\s\S]*?<\/style>/gi, "")
  .replace(/<svg[\s\S]*?<\/svg>/gi, "")
  .replace(/<title[\s\S]*?<\/title>/gi, "");
const toText = (s) => s.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(span|div|p)>/gi, "\n").replace(/<[^>]+>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const text = toText(bodyHtml);
const flat = text.replace(/\s+/g, "");

const field = (name) => {
  const m = bodyHtml.match(new RegExp(`<([a-z0-9]+)[^>]*data-field=["']${name}["'][^>]*>([\\s\\S]*?)</\\1>`, "i"));
  return m ? toText(m[2]).replace(/[\s　]+/g, (s) => (s.includes("　") ? "　" : " ")).trim() : null;
};
const kashi = field("kashi"), bodyText = field("body"), dateText = field("date"), nameText = field("name"), etoText = field("eto");

/* ---------- 1. 重複表現 ---------- */
[
  [/新年(あけまして|明けまして)/, "「新年あけまして」は重複表現とされます", "「あけましておめでとうございます」か「新年おめでとうございます」に"],
  [/(一月一日|1月1日|１月１日)\s*元旦/, "「一月一日 元旦」は重複（元旦＝1月1日の朝）", "「令和九年 元旦」または「令和九年 一月一日」に"],
  [/元旦の朝/, "「元旦の朝」は重複（元旦に朝の意味がある）", "「元日の朝」に"],
  [/元旦の日/, "「元旦の日」は重複", "「元日」に"],
  [/(謹賀新年|恭賀新年|賀正|迎春)[\s\S]{0,20}(あけまして|明けまして)おめでとう/, "賀詞が二重になっています", "賀詞はどちらか一つに"],
].forEach(([re, msg, hint]) => { if (re.test(flat)) add("error", "重複表現", msg, hint); });

/* ---------- 2. 忌み言葉 ---------- */
[
  ["去年", "「去年」は「去る」を含むため年賀状では避けるのが無難", "「昨年」「旧年」に"],
  ["去る", "忌み言葉「去る」", "言い換える"],
  ["失う", "忌み言葉「失う」", ""], ["失っ", "忌み言葉「失う」", ""],
  ["衰え", "忌み言葉「衰える」", ""], ["倒れ", "忌み言葉「倒れる」", ""],
  ["破れ", "忌み言葉「破れる」", ""], ["滅び", "忌み言葉「滅びる」", ""],
  ["枯れ", "忌み言葉「枯れる」", ""], ["絶え", "忌み言葉「絶える」", ""],
  ["別れ", "忌み言葉「別れる」", ""], ["終わり", "忌み言葉「終わる」", ""],
  ["病気", "病気の話題は年賀状では避けるのが一般的", "近況は前向きな表現で"],
].forEach(([w, msg, hint]) => { if (flat.includes(w)) add("warn", "忌み言葉", `${msg}（「${w}」）`, hint); });

/* ---------- 3. 句読点 ---------- */
const formalText = [kashi, bodyText].filter(Boolean).join("");
if (/[、。,.，．]/.test(formalText)) {
  add("warn", "句読点", "賀詞・本文に句読点があります。年賀状では句読点を使わないのが慣習です", "区切りは改行や空白で。親しい相手へのカジュアルな文なら許容");
}

/* ---------- 4. 相手と賀詞 ---------- */
const to = opt.to || "boss";
if (kashi) {
  const short = /^(賀正|迎春|寿|福|頌春|初春|慶春|賀春|新春|賀)$/.test(kashi.replace(/\s/g, ""));
  if (short && (to === "boss" || to === "business")) {
    add("warn", "賀詞と相手", `「${kashi}」のような一〜二字の賀詞は目上の人には略式とされます`, "目上・取引先には「謹賀新年」「恭賀新年」や「謹んで新春のお慶びを申し上げます」を");
  }
  if (/A\s*HAPPY\s*NEW\s*YEAR/i.test(kashi)) add("info", "賀詞と相手", "英語の賀詞は親しい相手向け。正しくは「Happy New Year」（Aを付けない）とされます");
} else add("warn", "構造", "data-field=\"kashi\"（賀詞）が見つかりません");

/* ---------- 5. 年・元号・干支の整合 ---------- */
const ETO = ["子","丑","寅","卯","辰","巳","午","未","申","酉","戌","亥"];
const etoOf = (y) => ETO[((y - 4) % 12 + 12) % 12];
const kanjiNum = (s) => {
  const d = { "〇":0,"零":0,"一":1,"二":2,"三":3,"四":4,"五":5,"六":6,"七":7,"八":8,"九":9 };
  if (s === "元") return 1;
  if (/^[0-9０-９]+$/.test(s)) return Number(s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)));
  let n = 0, cur = 0;
  for (const c of s) {
    if (c in d) cur = d[c];
    else if (c === "十") { n += (cur || 1) * 10; cur = 0; }
    else if (c === "百") { n += (cur || 1) * 100; cur = 0; }
    else return NaN;
  }
  return n + cur;
};
let year = opt.year ? Number(opt.year) : null;
const metaYear = scripts.match(/year\s*:\s*(\d{4})/);
if (!year && metaYear) year = Number(metaYear[1]);
const reiwa = flat.match(/令和([元〇一二三四五六七八九十百0-9０-９]+)年/);
const seireki = flat.match(/(?:^|[^0-9０-９])([2２][0０][0-9０-９]{2})年?/) || flat.match(/(二〇[〇一二三四五六七八九]{2})年/);
if (reiwa) {
  const n = kanjiNum(reiwa[1]);
  const y = 2018 + n;
  if (year && y !== year) add("error", "年号", `「令和${reiwa[1]}年」は${y}年です（想定は${year}年）`, `${year}年は令和${year - 2018}年`);
  if (!year) year = y;
}
if (seireki) {
  const raw = seireki[1];
  const y = raw.startsWith("二") ? Number([...raw].map((c) => "〇一二三四五六七八九".indexOf(c)).join("")) : kanjiNum(raw);
  if (year && y !== year) add("error", "年号", `西暦「${raw}」と想定の${year}年が一致しません`);
}
if (/[0-9０-９]○|○[0-9０-９]|二○|○○[年一二三四五六七八九]/.test(flat)) {
  add("error", "漢数字", "数字に記号の「○」（U+25CB）が使われています", "漢数字のゼロは「〇」（U+3007）");
}
if (year) {
  const want = etoOf(year);
  const etoMeta = scripts.match(/eto\s*:\s*["'](.)["']/);
  const found = new Set([etoText, etoMeta && etoMeta[1]].filter(Boolean).map((s) => s.trim()[0]));
  const mentioned = ETO.filter((e) => flat.includes(e + "年") || flat.includes(e + "歳"));
  mentioned.forEach((e) => found.add(e));
  for (const e of found) if (ETO.includes(e) && e !== want) add("error", "干支", `${year}年の干支は「${want}」ですが「${e}」が使われています`);
}

/* ---------- 6. 置き換え忘れ ---------- */
if (nameText && /(山田\s*[　]?\s*太郎|〇〇|○○|××|氏名|お名前|NAME)/i.test(nameText)) {
  add("warn", "置き換え忘れ", `差出人名がサンプルのままです（「${nameText}」）`, "実際の名前に差し替える");
}
if (/(〇〇|○○|ここに|サンプル|TODO|lorem)/i.test(text.replace(nameText || "", ""))) {
  add("warn", "置き換え忘れ", "本文にサンプル文や伏せ字が残っています");
}

/* ---------- 7. 縦書き組版 ---------- */
const tateHtml = [...bodyHtml.matchAll(/<([a-z0-9]+)[^>]*class=["'][^"']*\btate\b[^"']*["'][^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => m[2]).join("\n");
if (!/writing-mode\s*:\s*vertical-rl/.test(styles)) add("warn", "縦書き", "writing-mode: vertical-rl が見つかりません（横書きの年賀状ならこの警告は無視してOK）");
if (tateHtml) {
  const noTcu = tateHtml.replace(/<span[^>]*class=["'][^"']*\btcu\b[^"']*["'][^>]*>[\s\S]*?<\/span>/gi, "");
  const plain = toText(noTcu);
  const digits3 = plain.match(/[0-9]{3,}/g);
  if (digits3) add("warn", "縦書き", `縦書きに3桁以上の半角数字があります（${[...new Set(digits3)].join("、")}）。横倒しになります`, "漢数字にする（2027 → 二〇二七）");
  const digits2 = plain.match(/(?<![0-9])[0-9]{1,2}(?![0-9])/g);
  if (digits2) add("warn", "縦書き", `縦書きの半角数字が縦中横になっていません（${[...new Set(digits2)].join("、")}）`, "<span class=\"tcu\">12</span> で囲むか漢数字に");
  const latin = plain.match(/[A-Za-z]{2,}/g);
  if (latin) add("info", "縦書き", `縦書きに半角英字があります（${[...new Set(latin)].slice(0, 5).join("、")}）。横倒しで表示されます`, "全角にするか、横書きの別要素に分ける");
  if (/[!?]{1,2}/.test(plain)) add("warn", "縦書き", "縦書きに半角の「!」「?」があります", "全角「！」「？」、「!!」「!?」は縦中横に");
  if (/[~〜]/.test(plain)) add("info", "縦書き", "「〜」は縦書きでフォントにより向きが崩れることがあります", "書き出した画像で向きを確認する");
  if (/-/.test(plain)) add("warn", "縦書き", "縦書きに半角ハイフン「-」があります（横向きのまま残ります）", "長音なら「ー」、区切りなら「―」に");
  const lines = [...tateHtml.matchAll(/class=["'][^"']*\bline\b[^"']*["'][^>]*>([\s\S]*?)<\//gi)].map((m) => toText(m[1]).trim());
  lines.forEach((l) => {
    if (/^[」』）。、ーっゃゅょぁぃぅぇぉ]/.test(l)) add("warn", "縦書き", `行頭禁則の文字で始まる行があります（「${l.slice(0, 8)}…」）`, "改行位置を変える");
    if (l.length > 18) add("info", "縦書き", `1行が長めです（${l.length}字：「${l.slice(0, 10)}…」）`, "はがきでは1行12〜16字程度が読みやすい");
  });
}

/* ---------- 8. 書き出しの再現性 ---------- */
if (/@keyframes|animation\s*:|animation-name\s*:|transition\s*:/.test(styles)) {
  add("error", "書き出し", "CSS の animation / transition が使われています。書き出しでコマがずれます", "動きは render(t) の中で t から計算する");
}
if (/Math\.random\b/.test(scripts)) add("error", "書き出し", "Math.random() が使われています。書き出すたびに絵が変わります", "テンプレートのシード付き乱数 rand() を使う");
if (/Date\.now\s*\(|new Date\s*\(/.test(scripts)) add("warn", "書き出し", "現在時刻に依存するコードがあります", "時刻は setTime(t) の t だけを使う");
if (!/__nengajo/.test(scripts)) add("error", "書き出し", "window.__nengajo（meta と setTime）がありません", "テンプレートの起動部分を残す");
if (/<img[^>]+src=["']https?:/i.test(html) || /url\(\s*["']?https?:/i.test(styles)) add("warn", "書き出し", "外部URLの画像・素材を読み込んでいます", "1ファイルで完結させる（データURIかSVGで埋め込む）");
if (/<img[^>]+src=["'][^"']*(kashi|nenga|text|moji)[^"']*\.(png|jpe?g|webp)/i.test(html)) {
  add("warn", "文字の画像化", "文字を画像で入れている可能性があります", "賀詞・本文はHTMLテキストで組む");
}

/* ---------- 9. 埋め込みフォント ---------- */
const fontChars = html.match(/\/\*FONT-CHARS:([\s\S]*?)\*\//);
if (/<style id="nenga-font">/.test(html)) {
  if (!/@font-face/.test(html.match(/<style id="nenga-font">([\s\S]*?)<\/style>/)[1])) {
    add("warn", "フォント", "ドット風フォントがまだ埋め込まれていません", "python3 scripts/embed-font.py <html>");
  } else if (fontChars) {
    const have = new Set([...fontChars[1]]);
    const need = [...new Set([...text.replace(/\s/g, "")])].filter((c) => !have.has(c));
    if (need.length) add("warn", "フォント", `埋め込みフォントに入っていない文字があります（${need.join("")}）`, "文字を変えたら python3 scripts/embed-font.py <html> を実行");
  }
}

/* ---------- 10. 印刷の安全領域 ---------- */
const pos = [...styles.matchAll(/#(kashi|body|date|name|seal)\s*\{([^}]*)\}/g)];
pos.forEach(([, id, decl]) => {
  for (const side of ["top", "right", "bottom", "left"]) {
    const m = decl.match(new RegExp(`(?:^|;|\\s)${side}\\s*:\\s*(-?\\d+)px`));
    if (m && Number(m[1]) < 50) add("warn", "印刷", `#${id} が端から${m[1]}px（5mm未満）です。フチなし印刷で切れることがあります`, "外周50px（はがき比1000×1480の場合）より内側に");
  }
});

/* ---------- 出力 ---------- */
const order = { error: 0, warn: 1, info: 2 };
findings.sort((a, b) => order[a.level] - order[b.level]);
if (opt.json) { console.log(JSON.stringify({ file, year, to, findings }, null, 2)); }
else {
  const icon = { error: "✖", warn: "⚠", info: "ℹ" };
  console.log(`jp-nengajo check: ${file}`);
  console.log(`  想定: ${year ?? "年不明"}年${year ? `（令和${year - 2018}年・${etoOf(year)}年）` : ""} / 相手: ${to}`);
  if (kashi) console.log(`  賀詞: ${kashi}`);
  if (!findings.length) console.log("✔ 問題は見つかりませんでした");
  for (const f of findings) {
    console.log(`${icon[f.level]} [${f.rule}] ${f.msg}`);
    if (f.hint) console.log(`    → ${f.hint}`);
  }
  const c = (l) => findings.filter((f) => f.level === l).length;
  console.log(`\nエラー ${c("error")} / 警告 ${c("warn")} / 情報 ${c("info")}`);
}
process.exit(findings.some((f) => f.level === "error") ? 1 : 0);
