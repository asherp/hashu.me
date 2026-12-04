// Renders the notification badges: the small monochrome icon Android shows in
// the status bar (and on the notification's header) for a web notification.
// Android uses only the alpha channel, so each badge is white on transparent,
// like a native app's small icon. Without one, Chrome shows its own icon.
//
//   node scripts/render-notification-badges.mjs
//
// Both land at icons/badge-96x96.png: the wallet's in public/ (the bare Hash
// cup) and Operator's in public-operator/ (the cup in its ring), which the
// operator build lays over public/. So code asks for one path in both apps.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PX = 96;
const WHITE = "#ffffff";

// Same cup as scripts/render-operator-icons.mjs (32-unit box).
const CUP =
  '<path d="M10.5 6V20A5.5 5.5 0 0 0 21.5 20V6" stroke-width="3"/>' +
  '<path d="M5 11.5H27M5 18H27" stroke-width="2.6"/>';
const cup = (s) => {
  const t = 16 - 16 * s;
  return `<g transform="translate(${t} ${t}) scale(${s})" stroke="${WHITE}" fill="none" stroke-linecap="round" stroke-linejoin="round">${CUP}</g>`;
};
const svg = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${PX}" height="${PX}" viewBox="0 0 32 32">${body}</svg>`;

// Wallet: the bare cup, filling the box with a small margin.
const bare = svg(cup(1));
// Operator: the ring as the border with the cup clear of it, as on its icon.
const ring = 2.4;
const circled = svg(
  `<circle cx="16" cy="16" r="${
    16 - ring / 2
  }" fill="none" stroke="${WHITE}" stroke-width="${ring}"/>` + cup(0.66)
);

const browser = await chromium.launch(
  process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}
);
const page = await browser.newPage();
async function render(markup) {
  await page.setViewportSize({ width: PX, height: PX });
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${markup}</body></html>`
  );
  return page.screenshot({
    omitBackground: true,
    clip: { x: 0, y: 0, width: PX, height: PX },
  });
}
function save(dir, buf) {
  const p = join(ROOT, dir, "icons", `badge-${PX}x${PX}.png`);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, buf);
}
save("public", await render(bare));
save("public-operator", await render(circled));
await browser.close();
console.log("Wrote notification badges");
