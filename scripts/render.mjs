#!/usr/bin/env node
// jp-nengajo render: 年賀状HTMLを PNG（印刷用）/ MP4 / GIF に書き出す
// 依存パッケージなし。Node.js 22+ と Chrome/Chromium、動画には ffmpeg が必要。
//
//   node scripts/render.mjs nengajo.html --out out
//   node scripts/render.mjs nengajo.html --formats png,mp4 --fps 30 --print-scale 1.4
//
// HTML 側は window.__nengajo = { meta, setTime(t) } を持っていること（テンプレート参照）。

import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, basename, extname } from "node:path";
import { pathToFileURL } from "node:url";

const args = parseArgs(process.argv.slice(2));
if (!args._[0] || args.help) {
  console.log(`使い方: node render.mjs <nengajo.html> [--out dir] [--formats png,mp4,gif]
  --fps N            動画のフレームレート（既定: HTMLのmeta.fps または 30）
  --duration S       長さ（秒）（既定: meta.duration）
  --print-scale X    印刷用PNGの倍率（既定 meta.printScale か 1.4 ≒ はがき約355dpi）
  --video-scale X    動画の倍率（既定 meta.videoScale か 1.08 → 1080px幅）
                     ドット絵（meta.pixel）は 1ドットが整数pxになる倍率にすること
  --still-time S     印刷用PNGを撮る時刻（既定: meta.still）
  --gif-width N      GIFの横幅（既定 540）
  --audio file       MP4に音をのせる（任意）
  --keep-frames      連番PNGを残す
  --chrome path      Chromeの場所（環境変数 CHROME でも可）`);
  process.exit(args.help ? 0 : 1);
}

const input = resolve(args._[0]);
if (!existsSync(input)) die(`ファイルがありません: ${input}`);
const outDir = resolve(args.out || "out");
const formats = String(args.formats || "png,mp4,gif").split(",").map((s) => s.trim()).filter(Boolean);
const stem = basename(input, extname(input));
mkdirSync(outDir, { recursive: true });

const needVideo = formats.includes("mp4") || formats.includes("gif");
const hasFfmpeg = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0;
if (needVideo && !hasFfmpeg) {
  console.warn("⚠ ffmpeg が見つからないため、動画のかわりに連番PNGを書き出します。");
}

const chrome = findChrome(args.chrome || process.env.CHROME);
if (!chrome) die("Chrome / Chromium が見つかりません。--chrome か環境変数 CHROME で場所を指定してください。");

const profile = mkdtempSync(join(tmpdir(), "nengajo-chrome-"));
const proc = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
  "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--mute-audio",
  "--disable-gpu-vsync", "--force-color-profile=srgb", "--font-render-hinting=none",
  "about:blank"
], { stdio: ["ignore", "ignore", "pipe"] });

let cdp;
try {
  const wsUrl = await waitForWs(proc);
  cdp = await connect(wsUrl);
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const page = (method, params = {}) => cdp.send(method, params, sessionId);

  await page("Page.enable");
  await page("Runtime.enable");

  // まず meta を読む
  await setViewport(page, 1000, 1480, 1);
  await navigate(cdp, page, sessionId, pathToFileURL(input).href + "?capture=1");
  const meta = await evaluate(page, `document.fonts.ready.then(() => {
    if (!window.__nengajo) throw new Error("window.__nengajo がありません（テンプレートの起動部分を残してください）");
    return Promise.resolve(window.__nengajo.ready).then(() => window.__nengajo.meta);
  })`);
  const W = meta.width || 1000, H = meta.height || 1480;
  const fps = Number(args.fps || meta.fps || 30);
  const duration = Number(args.duration || meta.duration || 6);
  const fontInfo = await evaluate(page, `(() => {
    const el = document.querySelector('[data-field="kashi"]') || document.body;
    return getComputedStyle(el).fontFamily;
  })()`);
  console.log(`▶ ${basename(input)}  ${W}×${H}  ${duration}s @ ${fps}fps${meta.pixel ? "  （ドット絵モード：整数倍で拡大）" : ""}`);
  console.log(`  フォント指定: ${fontInfo}`);

  // 1) 印刷用 PNG
  if (formats.includes("png")) {
    const s = Number(args["print-scale"] || meta.printScale || 1.4);
    await setViewport(page, W, H, s);
    await setTime(page, args["still-time"] !== undefined ? Number(args["still-time"]) : (meta.still ?? 0));
    const file = join(outDir, `${stem}.png`);
    writeFileSync(file, await shot(page));
    console.log(`✔ 印刷用PNG  ${file}  (${Math.round(W * s)}×${Math.round(H * s)})`);
  }

  // 2) 動画用の連番
  if (needVideo) {
    const vs = Number(args["video-scale"] || meta.videoScale || 1.08);
    await setViewport(page, W, H, vs);
    const framesDir = join(outDir, `${stem}_frames`);
    rmSync(framesDir, { recursive: true, force: true });
    mkdirSync(framesDir, { recursive: true });
    const total = Math.round(duration * fps);
    for (let i = 0; i < total; i++) {
      await setTime(page, i / fps);
      writeFileSync(join(framesDir, `f${String(i).padStart(5, "0")}.png`), await shot(page));
      if (i % fps === 0) process.stdout.write(`\r  コマ書き出し ${i}/${total}`);
    }
    process.stdout.write(`\r  コマ書き出し ${total}/${total}\n`);

    if (hasFfmpeg) {
      const pattern = join(framesDir, "f%05d.png");
      if (formats.includes("mp4")) {
        const file = join(outDir, `${stem}.mp4`);
        const a = ["-y", "-loglevel", "error", "-framerate", String(fps), "-i", pattern];
        if (args.audio) a.push("-i", resolve(args.audio), "-shortest", "-c:a", "aac", "-b:a", "160k");
        a.push("-vf", `scale=trunc(iw/2)*2:trunc(ih/2)*2${meta.pixel ? ":flags=neighbor" : ""}`, "-c:v", "libx264", "-preset", "veryfast",
               "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", file);
        run("ffmpeg", a);
        console.log(`✔ MP4  ${file}`);
      }
      if (formats.includes("gif")) {
        const file = join(outDir, `${stem}.gif`);
        const gw = Number(args["gif-width"] || meta.gifWidth || 540);
        const gfps = Math.min(15, fps);
        run("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(fps), "-i", pattern,
          "-vf", meta.pixel
            ? `fps=${gfps},scale=${gw}:-1:flags=neighbor,split[a][b];[a]palettegen=max_colors=64:stats_mode=full[p];[b][p]paletteuse=dither=none`
            : `fps=${gfps},scale=${gw}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=192:stats_mode=full[p];[b][p]paletteuse=dither=sierra2_4a`,
          "-loop", "0", file]);
        console.log(`✔ GIF  ${file}`);
      }
      if (!args["keep-frames"]) rmSync(framesDir, { recursive: true, force: true });
      else console.log(`  連番PNG  ${framesDir}`);
    } else {
      console.log(`✔ 連番PNG  ${framesDir}`);
    }
  }
} catch (e) {
  console.error("✖ " + (e && e.message ? e.message : e));
  process.exitCode = 1;
} finally {
  try { cdp && cdp.close(); } catch {}
  proc.kill("SIGKILL");
  await new Promise((r) => setTimeout(r, 200));
  rmSync(profile, { recursive: true, force: true });
}

/* ---------------- helpers ---------------- */

async function setViewport(page, width, height, deviceScaleFactor) {
  await page("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor, mobile: false });
}
async function setTime(page, t) {
  // setTime → 2フレーム待ってから撮る（レイアウト反映を確実に）
  await evaluate(page, `new Promise((r) => { window.__nengajo.setTime(${t});
    requestAnimationFrame(() => requestAnimationFrame(() => r(true))); })`);
}
async function shot(page) {
  const { data } = await page("Page.captureScreenshot", { format: "png", fromSurface: true });
  return Buffer.from(data, "base64");
}
async function evaluate(page, expression) {
  const r = await page("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) {
    const d = r.exceptionDetails;
    throw new Error((d.exception && d.exception.description) || d.text);
  }
  return r.result.value;
}
async function navigate(cdp, page, sessionId, url) {
  const loaded = cdp.once("Page.loadEventFired", sessionId);
  await page("Page.navigate", { url });
  await Promise.race([loaded, new Promise((_, j) => setTimeout(() => j(new Error("読み込みがタイムアウトしました")), 30000))]);
}

function connect(url) {
  return new Promise((resolveConn, reject) => {
    const ws = new WebSocket(url);
    let id = 0;
    const pending = new Map();
    const waiters = [];
    ws.onopen = () => resolveConn({
      send(method, params = {}, sessionId) {
        const msg = { id: ++id, method, params };
        if (sessionId) msg.sessionId = sessionId;
        ws.send(JSON.stringify(msg));
        return new Promise((res, rej) => pending.set(msg.id, { res, rej, method }));
      },
      once(method, sessionId) {
        return new Promise((res) => waiters.push({ method, sessionId, res }));
      },
      close() { ws.close(); }
    });
    ws.onerror = (e) => reject(new Error("DevTools に接続できません: " + (e.message || "")));
    ws.onmessage = (ev) => {
      const m = JSON.parse(typeof ev.data === "string" ? ev.data : ev.data.toString());
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(`${p.method}: ${m.error.message}`)) : p.res(m.result);
      } else if (m.method) {
        for (let i = waiters.length - 1; i >= 0; i--) {
          const w = waiters[i];
          if (w.method === m.method && (!w.sessionId || w.sessionId === m.sessionId)) { waiters.splice(i, 1); w.res(m.params); }
        }
      }
    };
  });
}

function waitForWs(child) {
  return new Promise((res, rej) => {
    let buf = "";
    const timer = setTimeout(() => rej(new Error("Chrome の起動がタイムアウトしました")), 20000);
    child.stderr.on("data", (d) => {
      buf += d.toString();
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) { clearTimeout(timer); res(m[1]); }
    });
    child.on("exit", (code) => { clearTimeout(timer); rej(new Error(`Chrome が終了しました (code ${code})\n${buf.slice(-800)}`)); });
  });
}

function findChrome(explicit) {
  const c = [explicit,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Google\\Chrome\\Application\\chrome.exe"),
    "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/snap/bin/chromium"
  ].filter(Boolean);
  return c.find((p) => existsSync(p));
}

function run(cmd, a) {
  const r = spawnSync(cmd, a, { stdio: "inherit" });
  if (r.status !== 0) throw new Error(`${cmd} が失敗しました (code ${r.status})`);
}
function parseArgs(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") o.help = true;
    else if (a.startsWith("--")) {
      const k = a.slice(2);
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("--")) o[k] = true; else { o[k] = v; i++; }
    } else o._.push(a);
  }
  return o;
}
function die(msg) { console.error("✖ " + msg); process.exit(1); }
