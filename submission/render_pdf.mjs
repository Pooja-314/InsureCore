// Renders build/*.html to PDF with Chrome (Playwright): waits for Mermaid, adds header/footer page numbers.
import { createRequire } from "node:module";
import path from "node:path";
const require = createRequire(path.resolve("../apps/web/package.json"));
const { chromium } = require("@playwright/test");

const docs = [
  ["build/overview.html", "INSURECORE_PROJECT_OVERVIEW_AND_DEMONSTRATION_GUIDE.pdf", "Project Overview & Demonstration Guide"],
  ["build/architecture.html", "INSURECORE_SOFTWARE_ARCHITECTURE_AND_SYSTEM_DESIGN.pdf", "Software Architecture & System Design"],
];
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined, args: ["--allow-file-access-from-files"] });
for (const [src, out, title] of docs) {
  const page = await browser.newPage();
  await page.goto(`file://${path.resolve(src)}`);
  await page.waitForFunction(() => document.body.dataset.ready, null, { timeout: 60_000 });
  const state = await page.evaluate(() => document.body.dataset.ready);
  if (state !== "1") throw new Error(`${src}: mermaid failed: ${state}`);
  const broken = await page.evaluate(() => [...document.images].filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.src));
  if (broken.length) throw new Error(`${src}: broken images ${broken}`);
  const errs = await page.evaluate(() => document.querySelectorAll(".mermaid svg[aria-roledescription='error'], .error-icon").length);
  if (errs) throw new Error(`${src}: ${errs} mermaid syntax errors`);
  await page.pdf({
    path: out, format: "A4", printBackground: true, displayHeaderFooter: true,
    margin: { top: "22mm", bottom: "20mm", left: "16mm", right: "16mm" },
    headerTemplate: `<div style="font-size:7.5pt;color:#64748b;width:100%;padding:0 16mm;display:flex;justify-content:space-between"><span>InsureCore</span><span>${title}</span></div>`,
    footerTemplate: `<div style="font-size:7.5pt;color:#64748b;width:100%;padding:0 16mm;display:flex;justify-content:space-between"><span>Synthetic data · v1.0.0</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`,
  });
  console.log("wrote", out);
  await page.close();
}
await browser.close();
