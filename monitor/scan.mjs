// Ablestore Monitor: scans each client's key pages with axe-core in headless Chromium,
// compares with the previous run, writes results/ and an alerts.md summary.
// Usage: node scan.mjs clients.json results/   (clients.json: [{"id":"acme","pages":["https://..."],"email":"..."}])
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const AXE = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const TAGS = ["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa"];
const [,, clientsFile = "clients.json", outDir = "results"] = process.argv;
const clients = JSON.parse(fs.readFileSync(clientsFile, "utf8"));
const today = new Date().toISOString().slice(0, 10);
const browser = await chromium.launch();
const alerts = [];
for (const c of clients) {
  const dir = path.join(outDir, c.id); fs.mkdirSync(dir, { recursive: true });
  const prevFile = path.join(dir, "latest.json");
  const prev = fs.existsSync(prevFile) ? JSON.parse(fs.readFileSync(prevFile, "utf8")) : null;
  const run = { client: c.id, date: today, pages: {} };
  for (const url of c.pages) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, userAgent: "AblestoreMonitor/1.0 (+https://getablestore.com)" });
    try {
      await page.goto(url, { waitUntil: "load", timeout: 45000 });
      await page.waitForTimeout(1500);
      await page.addScriptTag({ content: AXE });
      const r = await page.evaluate(t => axe.run(document, { runOnly: { type: "tag", values: t }, resultTypes: ["violations"] }), TAGS);
      run.pages[url] = r.violations.map(v => ({ id: v.id, impact: v.impact, n: v.nodes.length, help: v.help, targets: v.nodes.slice(0, 5).map(n => n.target.join(" ")) }));
    } catch (e) { run.pages[url] = { error: String(e.message).slice(0, 200) }; }
    await page.close();
  }
  // Regression = a rule that is new on a page, or whose element count went up.
  const regress = [];
  for (const [url, v] of Object.entries(run.pages)) {
    if (!Array.isArray(v)) { regress.push(`- ${url}: page could not be scanned (${v.error})`); continue; }
    const before = prev && Array.isArray(prev.pages[url]) ? Object.fromEntries(prev.pages[url].map(x => [x.id, x.n])) : null;
    for (const x of v) {
      if (!before) continue;
      if (!(x.id in before)) regress.push(`- ${url}: NEW [${x.impact}] ${x.help} (${x.id}, ${x.n} elements)`);
      else if (x.n > before[x.id]) regress.push(`- ${url}: MORE [${x.impact}] ${x.help} (${x.id}, ${before[x.id]} → ${x.n})`);
    }
  }
  fs.writeFileSync(path.join(dir, `${today}.json`), JSON.stringify(run, null, 2));
  fs.writeFileSync(prevFile, JSON.stringify(run, null, 2));
  const total = Object.values(run.pages).reduce((a, v) => a + (Array.isArray(v) ? v.reduce((s, x) => s + x.n, 0) : 0), 0);
  alerts.push(`## ${c.id} (${today}) — ${total} flagged elements${prev ? "" : " (baseline)"}\n${regress.length ? regress.join("\n") : "No regressions since last run."}\n`);
}
await browser.close();
fs.writeFileSync(path.join(outDir, "alerts.md"), alerts.join("\n"));
console.log(alerts.join("\n"));
