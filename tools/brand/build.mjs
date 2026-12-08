// Jogger brand asset generator.
// Single source of truth for the running-figure symbol and the "jogger" wordmark.
// Usage: node tools/brand/build.mjs          -> writes SVGs into public/brand/
//        node tools/brand/build.mjs --png    -> also rasterizes PNG/ICO via headless Chrome/Edge
import { writeFileSync, mkdirSync, readFileSync, existsSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT = join(ROOT, "public", "brand");
mkdirSync(OUT, { recursive: true });

export const COLORS = {
  blue: "#079FF0",   // primary brand blue
  white: "#FFFFFF",
  navy: "#0B1424",   // dark background
  ink: "#0B1424",    // monochrome ink
};

// ---------------------------------------------------------------------------
// Symbol: white running figure, drawn on a 512x512 grid (circle r=256 at 256,256).
// Built from thick round-capped strokes so it stays solid at favicon sizes.
// ---------------------------------------------------------------------------
const FIGURE = {
  head: { cx: 318, cy: 128, r: 44 },
  torso: { d: "M290 198 L236 300", w: 76 },
  limbs: [
    { d: "M276 214 L212 240 L168 206", w: 46 }, // back arm
    { d: "M284 214 L350 252 L400 230", w: 46 }, // front arm
    { d: "M246 284 L306 344 L280 414", w: 50 }, // front leg
    { d: "M240 286 L194 372 L114 352", w: 50 }, // back leg (kick)
  ],
};

function figure(fill) {
  const s = (d, w) =>
    `<path d="${d}" stroke-width="${w}"/>`;
  return [
    `<g fill="none" stroke="${fill}" stroke-linecap="round" stroke-linejoin="round">`,
    `  ${s(FIGURE.torso.d, FIGURE.torso.w)}`,
    ...FIGURE.limbs.map((l) => `  ${s(l.d, l.w)}`),
    `</g>`,
    `<circle cx="${FIGURE.head.cx}" cy="${FIGURE.head.cy}" r="${FIGURE.head.r}" fill="${fill}"/>`,
  ].join("\n");
}

// Figure fitted into an arbitrary square (for maskable icons with safe-zone padding).
function figureIn(fill, scale, cx = 256, cy = 250) {
  const t = `translate(${cx - 256 * scale} ${cy - 256 * scale}) scale(${scale})`;
  return `<g transform="${t}">\n${figure(fill)}\n</g>`;
}

const svg = (w, h, body, title, viewBox = `0 0 ${w} ${h}`) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${w}" height="${h}" role="img" aria-label="${title}">\n<title>${title}</title>\n${body}\n</svg>\n`;

// Primary mark: blue disc + white figure. The figure is scaled slightly inside the disc.
const MARK_SCALE = 1.04;
const primaryBody = (disc, fig) =>
  `<circle cx="256" cy="256" r="256" fill="${disc}"/>\n${figureIn(fig, MARK_SCALE)}`;

// Monochrome: single-ink disc with the figure knocked out (true transparency).
const monoBody = (ink, id) =>
  `<defs><mask id="${id}"><rect width="512" height="512" fill="#fff"/>${figureIn("#000", MARK_SCALE)}</mask></defs>\n` +
  `<circle cx="256" cy="256" r="256" fill="${ink}" mask="url(#${id})"/>`;

// ---------------------------------------------------------------------------
// Wordmark: lowercase "jogger", custom geometric glyphs (no font dependency).
// Baseline y=0, x-height 100, stroke 24, round caps to match the symbol.
// ---------------------------------------------------------------------------
const SW = 24;
const GLYPHS = {
  j: { w: 24, off: 12, body: (c) =>
      `<path d="M0 -88 V30 A30 30 0 0 1 -30 60" stroke="${c}"/>` +
      `<circle cx="0" cy="-138" r="15" fill="${c}"/>` },
  o: { w: 100, off: 0, body: (c) => `<circle cx="50" cy="-50" r="38" stroke="${c}"/>` },
  g: { w: 100, off: 0, body: (c) =>
      `<circle cx="50" cy="-50" r="38" stroke="${c}"/>` +
      `<path d="M88 -88 V22 A38 38 0 0 1 17 41" stroke="${c}"/>` },
  e: { w: 100, off: 0, body: (c) =>
      `<path d="M14 -50 H88 A38 38 0 1 0 80 -26" stroke="${c}"/>` },
  r: { w: 70, off: 0, body: (c) =>
      `<path d="M12 -12 V-56 A36 36 0 0 1 48 -88 H64" stroke="${c}"/>` },
};
const TRACK = 16;

function wordmarkGroup(color) {
  let x = 42; // left bearing: the j hook reaches x = -30 minus half the stroke
  const parts = [];
  for (const ch of "jogger") {
    const g = GLYPHS[ch];
    parts.push(`<g transform="translate(${x + g.off} 0)">${g.body(color)}</g>`);
    x += g.w + TRACK + (ch === "j" ? 12 : 0);
  }
  return {
    width: x - TRACK + 6,
    body: `<g fill="none" stroke-width="${SW}" stroke-linecap="round" stroke-linejoin="round">${parts.join("")}</g>`,
  };
}

// Wordmark viewBox: top = j dot top (-153), bottom = descenders (+72).
function wordmarkSvg(color, title) {
  const wm = wordmarkGroup(color);
  const top = -156, bottom = 76;
  return svg(wm.width, bottom - top, wm.body, title, `0 ${top} ${wm.width} ${bottom - top}`)
    .replace(/width="[\d.]+" height="[\d.]+"/, `width="${Math.round(wm.width)}" height="${bottom - top}"`);
}

// Horizontal lockup: mark + wordmark, mark height ~ 1.9x x-height.
function lockupSvg(disc, fig, text, title) {
  const wm = wordmarkGroup(text);
  const markSize = 232;                // disc diameter in wordmark units
  const gap = 44;
  const top = -156, bottom = 76;
  const markY = -50 - markSize / 2;    // disc centred on x-height middle
  const markScale = markSize / 512;
  const w = markSize + gap + wm.width;
  const minY = Math.min(top, markY), maxY = Math.max(bottom, markY + markSize);
  const body =
    `<g transform="translate(0 ${markY}) scale(${markScale})">\n${primaryBody(disc, fig)}\n</g>\n` +
    `<g transform="translate(${markSize + gap - 30} 0)">${wm.body}</g>`;
  const h = maxY - minY;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${minY} ${w} ${h}" width="${Math.round(w)}" height="${Math.round(h)}" role="img" aria-label="${title}">\n<title>${title}</title>\n${body}\n</svg>\n`;
}

// ---------------------------------------------------------------------------
const files = {
  // 1. Primary circular logo
  "jogger-logo.svg": svg(512, 512, primaryBody(COLORS.blue, COLORS.white), "Jogger"),
  // 2. Standalone white symbol, transparent background
  "jogger-symbol-white.svg": svg(512, 512, figure(COLORS.white), "Jogger symbol"),
  //    (blue symbol for light surfaces where the disc is not wanted)
  "jogger-symbol-blue.svg": svg(512, 512, figure(COLORS.blue), "Jogger symbol"),
  // 3. Blue circular app icon (rounded-square tile with the disc, as in the mockup)
  "jogger-app-icon.svg": svg(512, 512,
    `<rect width="512" height="512" rx="112" fill="${COLORS.white}"/>\n` +
    `<g transform="translate(56 56) scale(0.78125)">\n${primaryBody(COLORS.blue, COLORS.white)}\n</g>`,
    "Jogger"),
  //    Maskable PWA icon: full-bleed blue, figure inside the 80% safe zone
  "jogger-icon-maskable.svg": svg(512, 512,
    `<rect width="512" height="512" fill="${COLORS.blue}"/>\n${figureIn(COLORS.white, 0.7)}`, "Jogger"),
  // 4. Horizontal wordmark + lockups
  "jogger-wordmark.svg": wordmarkSvg(COLORS.blue, "jogger"),
  "jogger-wordmark-white.svg": wordmarkSvg(COLORS.white, "jogger"),
  "jogger-lockup-horizontal.svg": lockupSvg(COLORS.blue, COLORS.white, COLORS.blue, "jogger"),
  "jogger-lockup-horizontal-white.svg": lockupSvg(COLORS.white, COLORS.blue, COLORS.white, "jogger"),
  // 5. Monochrome variants (figure knocked out of the disc)
  "jogger-logo-mono-black.svg": svg(512, 512, monoBody(COLORS.ink, "jm-k"), "Jogger"),
  "jogger-logo-mono-white.svg": svg(512, 512, monoBody(COLORS.white, "jm-w"), "Jogger"),
  "jogger-wordmark-mono-black.svg": wordmarkSvg(COLORS.ink, "jogger"),
  // 6. Favicon (SVG; slightly heavier figure scale for tiny sizes)
  "favicon.svg": svg(32, 32,
    `<circle cx="256" cy="256" r="256" fill="${COLORS.blue}"/>\n${figureIn(COLORS.white, 1.1)}`,
    "Jogger", "0 0 512 512"),
};

for (const [name, content] of Object.entries(files)) {
  writeFileSync(join(OUT, name), content);
}
console.log(`wrote ${Object.keys(files).length} SVGs to ${OUT}`);

// ---------------------------------------------------------------------------
// Raster: favicon PNGs, apple-touch, PWA 192/512 (+maskable), ICO.
// ---------------------------------------------------------------------------
if (process.argv.includes("--png")) {
  const browser = [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/google-chrome", "/usr/bin/chromium",
  ].find(existsSync);
  if (!browser) throw new Error("No Chrome/Edge found for rasterizing");

  const TMP = join(ROOT, "tools", "brand", ".render");
  mkdirSync(TMP, { recursive: true });
  const jobs = [
    ["favicon.svg", "favicon-16.png", 16],
    ["favicon.svg", "favicon-32.png", 32],
    ["favicon.svg", "favicon-48.png", 48],
    ["jogger-icon-maskable.svg", "apple-touch-icon.png", 180],
    ["jogger-logo.svg", "pwa-192.png", 192],
    ["jogger-logo.svg", "pwa-512.png", 512],
    ["jogger-icon-maskable.svg", "pwa-maskable-192.png", 192],
    ["jogger-icon-maskable.svg", "pwa-maskable-512.png", 512],
    ["jogger-logo.svg", "jogger-logo-1024.png", 1024],
  ];
  for (const [src, dst, size] of jobs) {
    const page = join(TMP, `${dst}.html`);
    const svgText = readFileSync(join(OUT, src), "utf8")
      .replace(/width="\d+" height="\d+"/, `width="${size}" height="${size}"`);
    writeFileSync(page,
      `<!doctype html><html><head><style>html,body{margin:0;background:transparent}svg{display:block}</style></head><body>${svgText}</body></html>`);
    execFileSync(browser, [
      "--headless", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
      "--default-background-color=00000000", `--window-size=${size},${size}`,
      `--screenshot=${join(OUT, dst)}`, pathToFileURL(page).href,
    ], { stdio: "ignore" });
  }
  rmSync(TMP, { recursive: true, force: true });

  // favicon.ico with embedded PNG payloads (16/32/48).
  const pngs = [16, 32, 48].map((s) => [s, readFileSync(join(OUT, `favicon-${s}.png`))]);
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(([s, buf], i) => {
    const e = 6 + i * 16;
    header.writeUInt8(s % 256, e); header.writeUInt8(s % 256, e + 1);
    header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(buf.length, e + 8); header.writeUInt32LE(offset, e + 12);
    offset += buf.length;
  });
  writeFileSync(join(OUT, "favicon.ico"), Buffer.concat([header, ...pngs.map((p) => p[1])]));
  console.log(`rasterized ${jobs.length} PNGs + favicon.ico`);
}
