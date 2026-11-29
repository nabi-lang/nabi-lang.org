// Render an OG card HTML to a 1200x630 PNG with headless Chrome.
// {{release}} and {{install}} in the card are the release the home page
// offers (the newest in versions.nabion, else site.nabion's release, as
// src/main.nabi picks it) and the install command (SH in src/home.nabi).
// A line marked data-fit shrinks until it fits its box.
// usage: node og/render.ts [input.html=og/card.html] [output.png=static/og.png]
import puppeteer from "puppeteer-core";
import { pathToFileURL } from "node:url";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const root = join(dirname(new URL(import.meta.url).pathname), "..");
const input = process.argv[2] || join(root, "og", "card.html");
const output = process.argv[3] || join(root, "static", "og.png");

function chrome(): string {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const guesses = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
    "/snap/bin/chromium",
  ];
  for (const g of guesses) if (existsSync(g)) return g;
  throw new Error("no Chrome found; set CHROME_PATH");
}

// A .nabion file without its whole-line comments.
const nabion = (f: string): string => readFileSync(join(root, f), "utf8").replace(/^\s*\/\/.*$/gm, "");

function release(): string {
  const vs = nabion("versions.nabion");
  const newest = /released:\s*\[\s*"([^"]+)"/.exec(vs)?.[1];
  if (newest) {
    const esc = newest.replace(/\./g, "\\.");
    return new RegExp(`"${esc}"\\s*:\\s*"([^"]+)"`).exec(vs)?.[1] ?? newest;
  }
  const r = /release:\s*"([^"]+)"/.exec(nabion("site.nabion"))?.[1];
  if (!r) throw new Error("site.nabion: no release");
  return r;
}

function install(): string {
  const m = /const SH: str = "((?:[^"\\]|\\.)*)";/.exec(readFileSync(join(root, "src", "home.nabi"), "utf8"));
  if (!m?.[1]) throw new Error("src/home.nabi: no `const SH: str = \"...\";`");
  return m[1].replace(/\\(.)/g, "$1");
}

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const vals: Record<string, string> = { release: release(), install: install() };
const html = readFileSync(input, "utf8").replace(/\{\{(\w+)\}\}/g, (m, k: string) => (k in vals ? esc(vals[k] ?? "") : m));
// beside the input, so its relative links hold
const tmp = join(dirname(input), ".render.html");
writeFileSync(tmp, html);

const browser = await puppeteer.launch({
  executablePath: chrome(),
  headless: true,
  args: ["--no-sandbox", "--force-color-profile=srgb", "--hide-scrollbars"],
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1200, height: 630, deviceScaleFactor: 2 });
  await page.goto(pathToFileURL(tmp).href, { waitUntil: "networkidle0" });
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (const el of document.querySelectorAll<HTMLElement>("[data-fit]")) {
      let px = parseFloat(getComputedStyle(el).fontSize);
      while (el.scrollWidth > el.clientWidth && px > 12) el.style.fontSize = `${--px}px`;
    }
  });
  await page.screenshot({ path: output, clip: { x: 0, y: 0, width: 1200, height: 630 } });
} finally {
  await browser.close();
  rmSync(tmp, { force: true });
}
console.log("wrote", output, `(${vals.release})`);
