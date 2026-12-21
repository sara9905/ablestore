/* Ablestore barcode tools: UPC-A, EAN-13 and Code 128 encoders, generator, check digit and bulk labels.
   Encoders were checked bit for bit against python-barcode 0.16.1. Everything runs in the browser. */
// Barcode encoders: UPC-A, EAN-13 and Code 128 (set B). Returns module strings of 1 (bar) and 0 (space).
const L = ["0001101","0011001","0010011","0111101","0100011","0110001","0101111","0111011","0110111","0001011"];
const R = L.map(c => c.replace(/./g, b => b === "1" ? "0" : "1"));
const G = R.map(c => c.split("").reverse().join(""));
const PARITY = ["LLLLLL","LLGLGG","LLGGLG","LLGGGL","LGLLGG","LGGLLG","LGGGLL","LGLGLG","LGLGGL","LGGLGL"];

function checkDigit(body) {
  let s = 0;
  for (let i = body.length - 1, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) s += +body[i] * w;
  return (10 - s % 10) % 10;
}

function ean13Modules(d) {
  const p = PARITY[+d[0]];
  let m = "101";
  for (let i = 1; i <= 6; i++) m += (p[i - 1] === "L" ? L : G)[+d[i]];
  m += "01010";
  for (let i = 7; i <= 12; i++) m += R[+d[i]];
  return m + "101";
}

function upcaModules(d) { return ean13Modules("0" + d); }

const C128 = ["212222","222122","222221","121223","121322","131222","122213","122312","132212","221213",
"221312","231212","112232","122132","122231","113222","123122","123221","223211","221132",
"221231","213212","223112","312131","311222","321122","321221","312212","322112","322211",
"212123","212321","232121","111323","131123","131321","112313","132113","132311","211313",
"231113","231311","112133","112331","132131","113123","113321","133121","313121","211331",
"231131","213113","213311","213131","311123","311321","331121","312113","312311","332111",
"314111","221411","431111","111224","111422","121124","121421","141122","141221","112214",
"112412","122114","122411","142112","142211","241211","221114","413111","241112","134111",
"111242","121142","121241","114212","124112","124211","411212","421112","421211","212141",
"214121","412121","111143","111341","131141","114113","114311","411113","411311","113141",
"114131","311141","411131","211412","211214","211232","2331112"];

function widthsToModules(w) {
  let m = "";
  for (let i = 0; i < w.length; i++) m += (i % 2 ? "0" : "1").repeat(+w[i]);
  return m;
}

function code128Modules(text) {
  const vals = [104];
  for (const ch of text) vals.push(ch.charCodeAt(0) - 32);
  let sum = 104;
  for (let i = 1; i < vals.length; i++) sum += vals[i] * i;
  vals.push(sum % 103);
  return vals.map(v => widthsToModules(C128[v])).join("") + widthsToModules(C128[106]);
}


{
const $ = id => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";
const MOD_MM = 0.33;
const esc = s => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const clean = s => s.replace(/[\s-]/g, "");

function parse(type, raw) {
  if (type === "code128") {
    const t = raw.trim();
    if (!t) return { err: "Type a SKU or code." };
    if (t.length > 40) return { err: "Keep SKU barcodes to 40 characters so they stay scannable." };
    if (/[^\x20-\x7e]/.test(t)) return { err: "Use letters, numbers and common symbols only." };
    return { value: t };
  }
  const d = clean(raw), n = type === "upca" ? 12 : 13, name = type === "upca" ? "UPC-A" : "EAN-13";
  if (!/^\d*$/.test(d)) return { err: name + " uses digits only." };
  if (d.length === n - 1) { const c = checkDigit(d); return { value: d + c, note: "Check digit " + c + " added." }; }
  if (d.length === n) {
    const c = checkDigit(d.slice(0, -1));
    if (c !== +d[n - 1]) return { err: "The last digit should be " + c + ". Check the number for a typo." };
    return { value: d, note: "Check digit is correct." };
  }
  return { err: name + " needs " + (n - 1) + " or " + n + " digits. You have " + d.length + "." };
}

// Builds an SVG string. Units are modules; width and height are set in mm so prints come out at true size.
function svgFor(type, value, scale, showText) {
  let mods, quietL, quietR, texts = [], guards = null;
  const barH = 69, fs = 10, ext = 5;
  if (type === "code128") {
    mods = code128Modules(value); quietL = quietR = 10;
    if (showText) texts.push({ x: quietL + mods.length / 2, t: value });
  } else {
    const ean = type === "ean13" ? value : "0" + value;
    mods = ean13Modules(ean); quietL = 11; quietR = type === "upca" ? 11 : 7;
    guards = type === "upca" ? [[0, 10], [45, 50], [85, 95]] : [[0, 3], [45, 50], [92, 95]];
    if (showText) {
      if (type === "upca") {
        texts.push({ x: quietL - 4, t: value[0], small: 1 });
        for (let i = 1; i <= 5; i++) texts.push({ x: quietL + 10 + 7 * (i - 1) + 3.5, t: value[i] });
        for (let i = 6; i <= 10; i++) texts.push({ x: quietL + 50 + 7 * (i - 6) + 3.5, t: value[i] });
        texts.push({ x: quietL + 95 + 4, t: value[11], small: 1 });
      } else {
        texts.push({ x: quietL - 4, t: value[0] });
        for (let i = 1; i <= 6; i++) texts.push({ x: quietL + 3 + 7 * (i - 1) + 3.5, t: value[i] });
        for (let i = 7; i <= 12; i++) texts.push({ x: quietL + 50 + 7 * (i - 7) + 3.5, t: value[i] });
      }
    }
  }
  const W = quietL + mods.length + quietR;
  const H = barH + (guards ? ext : 0) + (showText ? (guards ? 6 : fs + 4) : 0) + 4;
  const isGuard = i => guards && guards.some(([a, b]) => i >= a && i < b);
  let rects = "";
  for (let i = 0; i < mods.length; i++) {
    if (mods[i] !== "1") continue;
    let j = i; while (mods[j + 1] === "1" && isGuard(j + 1) === isGuard(i)) j++;
    const h = barH + (isGuard(i) || !showText ? (guards ? ext : 0) : 0);
    rects += `<rect x="${quietL + i}" y="2" width="${j - i + 1}" height="${h}"/>`;
    i = j;
  }
  const ty = guards ? barH + ext + 4 : barH + fs + 3;
  const txt = texts.map(o => `<text x="${o.x}" y="${ty}" font-size="${o.small ? 7 : fs}" text-anchor="middle">${esc(o.t)}</text>`).join("");
  const label = (type === "upca" ? "UPC-A" : type === "ean13" ? "EAN-13" : "Code 128") + " barcode " + value;
  const wmm = (W * MOD_MM * scale).toFixed(2), hmm = (H * MOD_MM * scale).toFixed(2);
  return `<svg xmlns="${NS}" viewBox="0 0 ${W} ${H}" width="${wmm}mm" height="${hmm}mm" role="img" aria-label="${esc(label)}"><title>${esc(label)}</title><rect width="${W}" height="${H}" fill="#fff"/><g fill="#000">${rects}</g><g fill="#000" font-family="Arial, Helvetica, sans-serif">${txt}</g></svg>`;
}

const type = () => document.querySelector("input[name=type]:checked").value;
let current = null;

function draw() {
  const t = type(), r = parse(t, $("code").value);
  $("err").textContent = r.err || "";
  $("note").textContent = r.note || "";
  if (r.err) { $("out").innerHTML = ""; current = null; return; }
  const svg = svgFor(t, r.value, +$("size").value, $("showText").checked);
  $("out").innerHTML = svg;
  current = { svg, value: r.value, t };
  drawSheet();
}

function setLabel() {
  const t = type();
  $("codeLabel").textContent = t === "upca" ? "Product number (11 or 12 digits)" : t === "ean13" ? "Product number (12 or 13 digits)" : "SKU or code (letters and numbers)";
  $("code").inputMode = t === "code128" ? "text" : "numeric";
}

const say = m => { $("status").textContent = m; };
function download(name, blob) {
  try {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    say("Downloading " + name + ".");
  } catch (e) { say("Your browser blocked the download. Use Copy SVG code instead."); }
}

$("dlSvg").onclick = () => current && download(current.t + "-" + current.value.replace(/\W+/g, "_") + ".svg", new Blob([current.svg], { type: "image/svg+xml" }));
$("dlPng").onclick = () => {
  if (!current) return;
  const img = new Image(), url = URL.createObjectURL(new Blob([current.svg], { type: "image/svg+xml" }));
  img.onload = () => {
    const vb = current.svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/), s = +$("size").value;
    const px = MOD_MM / 25.4 * 300 * s; // pixels per module at 300 dpi
    const c = document.createElement("canvas");
    c.width = Math.round(vb[1] * px); c.height = Math.round(vb[2] * px);
    const g = c.getContext("2d"); g.imageSmoothingEnabled = false;
    g.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    c.toBlob(b => b ? download(current.t + "-" + current.value.replace(/\W+/g, "_") + ".png", b) : say("Couldn't make the PNG. Try the SVG."), "image/png");
  };
  img.onerror = () => say("Couldn't make the PNG. Try the SVG.");
  img.src = url;
};
async function copy(text, done) {
  try { await navigator.clipboard.writeText(text); say(done); }
  catch (e) { say("Copy was blocked. Select the code and copy it by hand."); }
}
$("copySvg").onclick = () => current && copy(current.svg, "SVG code copied.");

// Check digit calculator
function cdDraw() {
  const d = clean($("cd").value);
  const box = $("cdDigits");
  if (!/^\d{11,12}$/.test(d)) {
    $("cdOut").textContent = "?";
    $("cdText").textContent = /\D/.test(d) ? "Use digits only." : "Type 11 digits for a UPC or 12 for an EAN. You have " + d.length + ".";
    box.innerHTML = d.replace(/\D/g, "").split("").map(x => `<span>${x}</span>`).join("");
    return;
  }
  const c = checkDigit(d), n = d.length;
  $("cdOut").textContent = c;
  $("cdText").textContent = "Full " + (n === 11 ? "UPC-A" : "EAN-13") + ": " + d + c;
  box.innerHTML = d.split("").map((x, i) => `<span class="${(n - 1 - i) % 2 === 0 ? "w3" : ""}">${x}</span>`).join("") + `<span class="c">${c}</span>`;
}

// Bulk sheet
let sheetSvgs = [];
function drawSheet() {
  const t = type(), bad = [];
  sheetSvgs = [];
  const html = $("list").value.split("\n").map(l => l.trim()).filter(Boolean).map((line, i) => {
    const k = line.indexOf(","), code = k < 0 ? line : line.slice(0, k), name = k < 0 ? "" : line.slice(k + 1).trim();
    const r = parse(t, code);
    if (r.err) { bad.push("Line " + (i + 1) + ": " + r.err); return ""; }
    const svg = svgFor(t, r.value, 1, true);
    sheetSvgs.push(svg);
    return `<div class="lab">${name ? `<b>${esc(name)}</b>` : ""}${svg}</div>`;
  }).join("");
  $("sheet").innerHTML = html;
  $("bad").textContent = bad.length ? bad.length + (bad.length === 1 ? " line was" : " lines were") + " skipped. " + bad.join(" ") : "";
}
$("print").onclick = () => { try { window.print(); } catch (e) {} };
$("copyAll").onclick = () => sheetSvgs.length && copy(sheetSvgs.join("\n"), "All label SVGs copied.");

document.querySelectorAll("input[name=type]").forEach(r => r.addEventListener("change", () => { setLabel(); draw(); }));
["code", "size", "showText"].forEach(id => $(id).addEventListener("input", draw));
$("showText").addEventListener("change", draw);
$("list").addEventListener("input", drawSheet);
$("cd").addEventListener("input", cdDraw);
$("form").addEventListener("submit", e => e.preventDefault());

setLabel(); draw(); cdDraw();
}
