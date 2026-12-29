// Full-color cookbook interior for KDP paperback (8 x 10 in trim, with bleed).
// Usage: node design/layout.js <salad|paleo> [--html-only | --epub]
// Reads manuscripts/<book>.md, design/<book>-recipes.json and photos from design/photos/<book>/.
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const ROOT = path.join(__dirname, "..");
const BOOKS = {
  salad: {
    md: "manuscripts/salad-of-the-week.md",
    data: "design/salad-recipes.json",
    out: "output/print/Salad of the Week - Paperback Interior 8x10 Color.pdf",
    epub: "output/kindle/Salad of the Week - Kindle.epub",
    runTitle: "Salad of the Week",
    badgeLabel: "Week",
    badgeFromMeta: true,
    theme: { ink: "#1f3326", accent: "#8a9a5b", warm: "#b5532f", panel: "#eef0e7", rule: "#cfd4c4", paper: "#ffffff" },
  },
  paleo: {
    md: "manuscripts/paleo-slow-cooker-chicken.md",
    data: "design/paleo-recipes.json",
    out: "output/print/41 Amazing Paleo Slow Cooker Chicken Recipes - Paperback Interior 8x10 Color.pdf",
    epub: "output/kindle/41 Amazing Paleo Slow Cooker Chicken Recipes - Kindle.epub",
    runTitle: "Paleo Slow Cooker Chicken",
    badgeLabel: "Recipe",
    badgeFromMeta: false,
    theme: { ink: "#3a2a1f", accent: "#a0703c", warm: "#b5532f", panel: "#f4ede2", rule: "#dccfbd", paper: "#ffffff" },
  },
};

const bookKey = process.argv[2];
const htmlOnly = process.argv.includes("--html-only");
const B = BOOKS[bookKey];
if (!B) throw new Error("usage: node design/layout.js <salad|paleo>");
const recipeData = JSON.parse(fs.readFileSync(path.join(ROOT, B.data), "utf8"));
const photoDir = path.join(__dirname, "photos", bookKey);

// ---------------- parse manuscript ----------------
const lines = fs.readFileSync(path.join(ROOT, B.md), "utf8").replace(/\r/g, "").split("\n");
const meta = {};
let i = 0;
while (i < lines.length && (lines[i].startsWith("%") || !lines[i].trim())) {
  const m = lines[i].match(/^%(\w+)\s+(.*)$/);
  if (m) meta[m[1]] = m[2];
  i++;
}

// blocks: {type:'chapter'|'recipe'|'h3'|'p'|'ul'|'ol'|'quote'|'notoc'}
const chapters = []; // {title, notoc, blocks:[], recipes:[]}
let cur = null, recipe = null, para = [], list = null;
function pushBlock(b) {
  if (recipe) recipe.blocks.push(b);
  else cur.blocks.push(b);
}
function flushPara() { if (para.length) { pushBlock({ type: "p", text: para.join(" ") }); para = []; } }
function flushList() { if (list) { pushBlock(list); list = null; } }
function flush() { flushPara(); flushList(); }
for (; i < lines.length; i++) {
  const line = lines[i], t = line.trim();
  if (t === "%NOTOC") { cur.notoc = true; continue; }
  if (!t) { flushPara(); continue; }
  let m;
  if ((m = line.match(/^# (.*)$/))) { flush(); recipe = null; cur = { title: m[1], blocks: [], recipes: [] }; chapters.push(cur); continue; }
  if ((m = line.match(/^## (.*)$/))) { flush(); recipe = { title: m[1], blocks: [] }; cur.recipes.push(recipe); continue; }
  if ((m = line.match(/^(#{3,4}) (.*)$/))) { flush(); pushBlock({ type: m[1].length === 3 ? "h3" : "h4", text: m[2] }); continue; }
  if ((m = line.match(/^\^ (.*)$/))) { flush(); pushBlock({ type: "meta", text: m[1] }); continue; }
  if ((m = line.match(/^> (.*)$/))) { flush(); pushBlock({ type: "quote", text: m[1] }); continue; }
  const ul = line.match(/^- (.*)$/), ol = t.match(/^\d+\.\s(.*)$/);
  if (ul || ol) {
    flushPara();
    const kind = ul ? "ul" : "ol";
    if (list && list.type !== kind) flushList();
    if (!list) list = { type: kind, items: [] };
    let txt = (ul || ol)[1];
    while (lines[i + 1] && /^ {2,}\S/.test(lines[i + 1])) txt += " " + lines[++i].trim();
    list.items.push(txt);
    continue;
  }
  flushList();
  para.push(t);
}
flush();

// ---------------- helpers ----------------
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function inline(s) {
  s = esc(s).replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/\*([^*]+)\*/g, "<em>$1</em>");
  return s.replace(/"([^"]*)"/g, "“$1”").replace(/'/g, "’");
}
const slug = (s) => s.toLowerCase().replace(/["“”]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
function photoFor(title) {
  for (const ext of [".jpg", ".jpeg", ".png", ".webp"]) {
    const p = path.join(photoDir, slug(title) + ext);
    if (fs.existsSync(p)) return "file://" + p;
  }
  return null;
}
function fancyTitle(t) {
  // small connecting words set in accent italic, as in the approved sample
  return inline(t).replace(/ (and|with|in|of|&amp;) /g, ' <em class="joint">$1</em> ');
}

const UNITS = "c\\.|Tbsp\\.|tsp\\.|oz\\.|lb\\.|lbs\\.|pint|quarts?|small bunch|bunch|heads?|cans?|block|package|packages|bags?|pkgs?\\.|cloves?|slices?|leaves|stalks?|ribs?|sprigs?|piece|inch";
const QTY = new RegExp(`^((?:about\\s)?[0-9½¼¾⅓⅔⅛⅜⅝⅞][0-9½¼¾⅓⅔⅛⅜⅝⅞./\\s–-]*(?:\\s?\\([^)]*\\))?(?:\\s?(?:${UNITS}))?(?:\\s?\\([^)]*\\))?)(\\s|$)`);
function ingredient(txt) {
  let h = inline(txt);
  const m = txt.match(QTY);
  if (m) h = `<b>${inline(m[1].trim())}</b> ` + inline(txt.slice(m[0].length));
  h = h.replace(/\(([^)]*)\)/g, '<span class="soft">($1)</span>');
  h = h.replace(/, (to taste|optional|for serving|for garnish|for the wraps|divided)$/i, ', <span class="soft">$1</span>');
  return h;
}

function parseMeta(text) {
  const parts = text.split(" · ").map((s) => s.trim());
  const out = { week: null, cells: [] };
  for (const p of parts) {
    let m;
    if ((m = p.match(/^Week (\d+)$/))) { out.week = m[1]; continue; }
    if ((m = p.match(/^Serves (.+)$/))) { out.cells.push(["Serves", inline(m[1]), ""]); continue; }
    if ((m = p.match(/^(Prep|Cook|Chill|Rest): (.+)$/))) {
      let [, label, v] = m;
      const low = v.match(/^(.+?) hours? on LOW or (.+?) hours? on HIGH$/);
      if (low) { out.cells.push(["Low", inline(low[1]), "hours"]); out.cells.push(["High", inline(low[2]), "hours"]); continue; }
      const lowOnly = v.match(/^(.+?) hours? on (LOW|HIGH)$/);
      if (lowOnly) { out.cells.push([lowOnly[2] === "LOW" ? "Low" : "High", inline(lowOnly[1]), "hours"]); continue; }
      let note = "";
      const par = v.match(/^(.*?)\s*\((.*)\)$/);
      if (par) { v = par[1]; note = par[2].replace(/^for (the )?/, ""); }
      v = v.replace(/ plus overnight marinating$/, (x) => { note = "+ overnight"; return ""; });
      let unit = "";
      const mm = v.match(/^(.+?) (minutes?|hours?)$/);
      if (mm) { v = mm[1]; unit = mm[2].startsWith("min") ? "min" : (mm[1] === "1" ? "hour" : "hours"); }
      if (/overnight/.test(v) && !unit) { v = v.replace(/ or overnight/, ""); if (/hours?/.test(v)) { const q = v.match(/^(.+?) (hours?)/); v = q[1]; unit = q[2]; } note = note || "or overnight"; }
      if (v === "overnight") { v = "Overnight"; }
      out.cells.push([label, inline(v), [unit, note].filter(Boolean).join(" · ")]);
      continue;
    }
  }
  return out;
}

// ---------------- page builders ----------------
const pages = []; // {kind, html, side, chapterTitle, id}
function addPage(kind, html, opts = {}) { pages.push({ kind, html, ...opts }); }

function recipeHTML(r, n, chapterTitle) {
  const d = recipeData[r.title] || { tags: [] };
  let metaInfo = { week: null, cells: [] };
  let dek = "";
  const ing = [], dir = [], tips = [];
  let mode = null;
  for (const b of r.blocks) {
    if (b.type === "meta") { metaInfo = parseMeta(b.text); continue; }
    if (b.type === "h4") { mode = /ingredient/i.test(b.text) ? "ing" : "dir"; continue; }
    if (b.type === "h3") { // a sub-recipe inside a recipe (e.g. cream base): start a new group
      ing.push({ sub: b.text, sub3: true }); dir.push({ sub: b.text }); mode = null; continue;
    }
    if (b.type === "p") {
      const tip = b.text.match(/^\*(Tip|Note):\*\s*(.*)$/);
      if (tip) { tips.push([tip[1], tip[2]]); continue; }
      const sub = b.text.match(/^\*(For .+?):\*$/);
      if (sub) { (mode === "dir" ? dir : ing).push({ sub: sub[1] }); continue; }
      if (!mode) { if (!ing.length) dek += (dek ? " " : "") + b.text; else tips.push(["", b.text]); continue; }
      if (mode === "dir") { tips.push(["", b.text]); continue; }
      ing.push({ sub: b.text });
      continue;
    }
    if (b.type === "ul") { for (const it of b.items) ing.push({ text: it }); continue; }
    if (b.type === "ol") { const group = []; for (const it of b.items) group.push(it); dir.push({ steps: group }); continue; }
  }
  const num = B.badgeFromMeta ? metaInfo.week : String(n);
  const badgeNum = String(num).padStart(2, "0");
  const photo = photoFor(r.title);
  const cells = metaInfo.cells.map(([l, v, u]) => `<div class="cell"><div class="cl">${l}</div><div class="cv">${v}${u ? ` <span>${u}</span>` : ""}</div></div>`).join("");
  const ingHTML = ing.map((x) => x.sub ? `<li class="sub${x.sub3 ? " sub3" : ""}">${inline(x.sub.replace(/:$/, ""))}</li>` : `<li>${ingredient(x.text)}</li>`).join("");
  let stepNo = 0;
  const dirHTML = dir.map((x) => {
    if (x.sub) { stepNo = 0; return `<div class="dsub">${inline(x.sub.replace(/:$/, ""))}</div>`; }
    return x.steps.map((s) => `<div class="step"><span class="sn">${++stepNo}</span><p>${inline(s)}</p></div>`).join("");
  }).join("");
  const tipHTML = tips.map(([k, t]) => `<div class="tip">${k ? `<div class="tl">${k}</div>` : ""}<p>${inline(t)}</p></div>`).join("");
  return `
  <div class="hero">${photo ? `<img src="${photo}">` : `<div class="ph"><span>PHOTO · ${esc(r.title)}</span></div>`}</div>
  <div class="badge"><div class="bl">${B.badgeLabel}</div><div class="bn">${badgeNum}</div></div>
  <div class="rbody">
    <div class="tags">${d.tags.map(esc).join('<span class="dot">·</span>')}</div>
    <h2 class="rt" id="${slug(r.title)}">${fancyTitle(r.title)}</h2>
    ${dek ? `<p class="dek">${inline(dek)}</p>` : ""}
    <div class="bar">${cells}</div>
    <div class="cols">
      <div class="ing"><div class="lab">Ingredients</div><ul>${ingHTML}</ul></div>
      <div class="dir"><div class="lab">Directions</div>${dirHTML}${tipHTML}</div>
    </div>
  </div>`;
}

function blockHTML(b) {
  switch (b.type) {
    case "p": return `<p>${inline(b.text)}</p>`;
    case "h3": return `<h3>${inline(b.text)}</h3>`;
    case "h4": return `<h4>${inline(b.text)}</h4>`;
    case "quote": return `<p class="quote">${inline(b.text)}</p>`;
    case "ul": return `<ul>${b.items.map((x) => `<li>${inline(x)}</li>`).join("")}</ul>`;
    case "ol": return `<ol>${b.items.map((x) => `<li>${inline(x)}</li>`).join("")}</ol>`;
    default: return "";
  }
}

// front matter
addPage("title", `
  <div class="tp">
    <div class="tp-kicker">${esc(meta.EDITION || "")}</div>
    <h1 class="tp-title">${fancyTitle(meta.TITLE)}</h1>
    ${meta.SUBTITLE ? `<div class="tp-sub">${inline(meta.SUBTITLE)}</div>` : ""}
    <div class="tp-rule"></div>
    <div class="tp-author">${esc(meta.AUTHOR)}</div>
  </div>`);
addPage("copyright", `
  <div class="cr">
    <p>${inline(meta.COPYRIGHT)}</p>
    <p><b>ALL RIGHTS RESERVED.</b> No part of this book may be reproduced or transmitted in any form whatsoever, electronic or mechanical, including photocopying, recording, or by any informational storage or retrieval system, without express written, dated and signed permission from the publisher.</p>
    <p><b>Disclaimer.</b> Although the author and publisher have made every effort to ensure that the information in this book was correct at press time, the author and publisher do not assume and hereby disclaim any liability to any party for any loss, damage, or disruption caused by errors or omissions, whether such errors or omissions result from negligence, accident, or any other cause.</p>
    ${meta.DISCLAIMER ? `<p>${inline(meta.DISCLAIMER)}</p>` : ""}
    <p>Food photography is for illustration only; the dishes you make may look different.</p>
  </div>`);
const tocIndex = pages.length;
addPage("toc", "", { toc: true });

let recipeN = 0;
for (const ch of chapters) {
  if (/enjoy/i.test(ch.title)) {
    const blocks = ch.blocks.map((b) => b.type === "p" && /^P\.S\./.test(b.text) ? { type: "p", text: "P.S. Just search for this book’s title on Amazon to find its page and leave your review." } : b);
    addPage("text", `<h1 class="ct small" id="${slug(ch.title)}">${inline(ch.title)}</h1>` + blocks.map(blockHTML).join(""), { flow: true, chapterTitle: ch.title, startRight: false, id: slug(ch.title), noRun: true });
    continue;
  }
  const isChapter = /^Chapter \d+/.test(ch.title);
  const short = ch.title.replace(/^Chapter \d+:\s*/, "");
  const chNum = (ch.title.match(/^Chapter (\d+)/) || [])[1];
  if (isChapter) {
    const sample = ch.recipes.slice(0, 3).map((r) => photoFor(r.title));
    addPage("opener", `
      <div class="op-photos">${sample.map((p, k) => p ? `<img src="${p}">` : `<div class="ph"></div>`).join("")}</div>
      <div class="op">
        <div class="op-k">Chapter ${chNum}</div>
        <h1 class="ct" id="${slug(ch.title)}">${fancyTitle(short)}</h1>
        <div class="op-rule"></div>
        ${ch.blocks.length ? `<div class="op-intro">${ch.blocks.filter((b) => b.type === "p").slice(0, 2).map(blockHTML).join("")}</div>` : `<div class="op-count">${ch.recipes.length} recipes</div>`}
      </div>`, { chapterTitle: ch.title, startRight: true, id: slug(ch.title), toc: false });
    // any non-paragraph chapter material (how-to lists) goes on a text page before the recipes
    const rest = ch.blocks.filter((b, k) => !(b.type === "p" && ch.blocks.filter((x) => x.type === "p").indexOf(b) < 2));
    if (rest.length) addPage("text", rest.map(blockHTML).join(""), { flow: true, chapterTitle: ch.title, runLabel: short });
  } else {
    addPage("text", `<h1 class="ct" id="${slug(ch.title)}">${inline(ch.title)}</h1><div class="ct-rule"></div>` + ch.blocks.map(blockHTML).join(""), { flow: true, chapterTitle: ch.title, startRight: true, id: slug(ch.title), runLabel: ch.title });
  }
  for (const r of ch.recipes) {
    recipeN++;
    addPage("recipe", recipeHTML(r, recipeN, ch.title), { chapterTitle: ch.title, recipeTitle: r.title, id: slug(r.title), runLabel: short });
  }
}

// TOC entries
const tocEntries = [];
for (const ch of chapters) {
  if (ch.notoc && !/enjoy/i.test(ch.title)) continue;
  tocEntries.push({ lvl: 1, text: ch.title, id: slug(ch.title) });
  if (Number(meta.TOCDEPTH || 1) >= 2) for (const r of ch.recipes) tocEntries.push({ lvl: 2, text: r.title, id: slug(r.title) });
}

// ---------------- CSS ----------------
const T = B.theme;
const css = `
@page { size: 8.125in 10.25in; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: "Source Serif 4", serif; color: #2b2b28; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.sheet { width: 8.125in; height: 10.25in; position: relative; overflow: hidden; page-break-after: always; background: ${T.paper}; }
/* trim box: bleed is 0.125in on top, bottom and the outside edge */
.trim { position: absolute; top: 0.125in; width: 8in; height: 10in; }
.sheet.right .trim { left: 0; }
.sheet.left .trim { left: 0.125in; }
.safe { position: absolute; top: 0.7in; bottom: 0.85in; }
.sheet.right .safe { left: 0.75in; right: 0.6in; }
.sheet.left .safe { left: 0.6in; right: 0.75in; }

.folio { position: absolute; bottom: 0.42in; font: 500 7.5pt/1 "Jost"; letter-spacing: 0.24em; text-transform: uppercase; color: #6b6b63; display: flex; align-items: center; gap: 0.16in; }
.folio .pn { font: 400 10pt/1 "Source Serif 4"; letter-spacing: 0; color: #2b2b28; }
.folio .ln { width: 0.45in; height: 0.5pt; background: #b9b9b0; }
.sheet.left .folio { left: 0.6in; }
.sheet.right .folio { right: 0.6in; flex-direction: row-reverse; }

/* ---- recipe page ---- */
.hero { position: absolute; top: -0.125in; height: 4.125in; }
.sheet.right .hero { left: 0; right: -0.125in; }
.sheet.left .hero { left: -0.125in; right: 0; }
.hero img, .hero .ph { width: 100%; height: 100%; object-fit: cover; display: block; }
.ph { background: linear-gradient(135deg, #e9e4da, #d6cfc2); display: flex; align-items: center; justify-content: center; }
.ph span { font: 500 9pt "Jost"; letter-spacing: 0.2em; color: #8d8577; }
.badge { position: absolute; top: 3.45in; width: 1.15in; height: 1.15in; border-radius: 50%; background: #fff; box-shadow: 0 0 0 0.5pt #e2ded5; text-align: center; padding-top: 0.25in; }
.sheet.left .badge { left: 0.55in; }
.sheet.right .badge { right: 0.55in; }
.bl { font: 500 6.5pt/1 "Jost"; letter-spacing: 0.3em; text-transform: uppercase; color: ${T.warm}; }
.bn { font: 300 30pt/1.05 "Fraunces"; color: ${T.warm}; margin-top: 0.04in; }
.rbody { position: absolute; top: 4.3in; bottom: 0.85in; }
.sheet.left .rbody { left: 0.6in; right: 0.75in; }
.sheet.right .rbody { left: 0.75in; right: 0.6in; }
.sheet.left .rbody .tags, .sheet.left .rbody .rt, .sheet.left .rbody .dek { margin-left: 1.3in; }
.sheet.right .rbody .tags, .sheet.right .rbody .rt, .sheet.right .rbody .dek { margin-right: 1.3in; }
.tags { font: 500 7pt/1 "Jost"; letter-spacing: 0.26em; text-transform: uppercase; color: ${T.accent}; filter: brightness(0.82); }
.tags .dot { margin: 0 0.12in; }
.rt { font: 400 27pt/1.08 "Fraunces"; color: ${T.ink}; margin: 0.09in 0 0.05in; letter-spacing: -0.01em; font-variation-settings: "opsz" 72; }
.rt .joint, .tp-title .joint, .ct .joint { font-style: italic; font-weight: 300; color: ${T.accent}; }
.dek { font: italic 400 9.5pt/1.4 "Source Serif 4"; color: #55554e; margin: 0 0 0.04in; }
.bar { display: flex; border-top: 0.6pt solid ${T.rule}; border-bottom: 0.6pt solid ${T.rule}; margin: 0.12in 0 0.2in; }
.cell { flex: 1; text-align: center; padding: 0.07in 0 0.07in; border-left: 0.6pt solid ${T.rule}; }
.cell:first-child { border-left: none; }
.cl { font: 500 6.3pt/1 "Jost"; letter-spacing: 0.26em; text-transform: uppercase; color: #6b6b63; }
.cv { font: 400 12pt/1.25 "Fraunces"; color: ${T.ink}; margin-top: 0.05in; }
.cv span { font: italic 300 8.5pt "Fraunces"; color: #8c8c84; }
.cols { display: flex; gap: 0.32in; align-items: flex-start; }
.ing { width: 2.5in; flex: none; background: ${T.panel}; padding: 0.17in 0.18in 0.12in; }
.lab { font: 600 7.3pt/1 "Jost"; letter-spacing: 0.3em; text-transform: uppercase; color: ${T.ink}; padding-bottom: 0.08in; margin-bottom: 0.1in; border-bottom: 0.8pt solid ${T.warm}; display: inline-block; }
.ing ul { list-style: none; margin: 0; padding: 0; }
.ing li { font: 400 8.4pt/1.32 "Jost"; color: #2f2f2b; padding: 0.045in 0; border-bottom: 0.5pt dotted #c4c4b8; }
.ing li:last-child { border-bottom: none; }
.ing li b { font-weight: 600; }
.ing li .soft { color: #8c8c84; font-weight: 300; }
.ing li.sub { font: italic 400 8.6pt/1.2 "Source Serif 4"; color: ${T.warm}; border-bottom: none; padding-top: 0.1in; }
.ing li.sub3 { font: 600 7pt/1.2 "Jost"; letter-spacing: 0.2em; text-transform: uppercase; color: ${T.ink}; padding-top: 0.16in; }
.dir { flex: 1; min-width: 0; padding-top: 0.17in; }
.step { display: flex; gap: 0.16in; margin-bottom: 0.11in; }
.sn { font: italic 300 17pt/1 "Fraunces"; color: ${T.warm}; width: 0.22in; flex: none; text-align: left; margin-top: -0.02in; }
.step p { margin: 0; font: 400 9.6pt/1.45 "Source Serif 4"; color: #2b2b28; }
.dsub { font: 600 7pt/1.2 "Jost"; letter-spacing: 0.2em; text-transform: uppercase; color: ${T.ink}; margin: 0.14in 0 0.08in; }
.tip { border-left: 0.8pt solid ${T.warm}; padding: 0.03in 0 0.03in 0.14in; margin: 0.16in 0 0.08in; }
.tl { font: 600 6.5pt/1 "Jost"; letter-spacing: 0.3em; text-transform: uppercase; color: ${T.warm}; margin-bottom: 0.06in; }
.tip p { margin: 0; font: italic 400 8.8pt/1.45 "Source Serif 4"; color: #4d4d47; }

/* compact variants applied automatically when a recipe does not fit */
.sheet.c1 .hero { height: 3.525in; } .sheet.c1 .badge { top: 2.85in; } .sheet.c1 .rbody { top: 3.7in; }
.sheet.c2 .hero { height: 2.925in; } .sheet.c2 .badge { top: 2.25in; } .sheet.c2 .rbody { top: 3.1in; }
.sheet.c3 .step p { font-size: 9pt; line-height: 1.38; } .sheet.c3 .ing li { font-size: 8pt; padding: 0.035in 0; } .sheet.c3 .step { margin-bottom: 0.08in; }
.sheet.c3 .rt { font-size: 24pt; } .sheet.c3 .bar { margin: 0.08in 0 0.14in; }
.sheet.c4 .hero { height: 2.425in; } .sheet.c4 .badge { top: 1.75in; } .sheet.c4 .rbody { top: 2.6in; }
.sheet.c5 .step p { font-size: 8.6pt; line-height: 1.34; } .sheet.c5 .ing li { font-size: 7.7pt; line-height: 1.25; padding: 0.028in 0; } .sheet.c5 .tip p { font-size: 8.2pt; }

/* ---- text pages ---- */
.flow { font: 400 10.4pt/1.5 "Source Serif 4"; color: #2b2b28; }
.flow p { margin: 0 0 0.12in; text-align: justify; hyphens: auto; }
.flow h3 { font: 400 15pt/1.2 "Fraunces"; color: ${T.ink}; margin: 0.26in 0 0.09in; }
.flow h4 { font: 600 7.3pt/1 "Jost"; letter-spacing: 0.3em; text-transform: uppercase; color: ${T.ink}; margin: 0.2in 0 0.08in; }
.flow ul, .flow ol { margin: 0 0 0.14in; padding-left: 0.22in; }
.flow li { margin: 0 0 0.06in; }
.flow ul li::marker { color: ${T.warm}; }
.flow ol li::marker { color: ${T.warm}; font-family: "Fraunces"; font-style: italic; }
.flow strong { font-weight: 600; color: ${T.ink}; }
.ct { font: 300 32pt/1.1 "Fraunces"; color: ${T.ink}; margin: 0.5in 0 0.16in; letter-spacing: -0.01em; }
.ct.small { font-size: 26pt; }
.ct-rule { width: 0.7in; height: 0.8pt; background: ${T.warm}; margin: 0 0 0.35in; }
.runhead { position: absolute; top: 0.42in; font: 500 7pt/1 "Jost"; letter-spacing: 0.26em; text-transform: uppercase; color: #8c8c84; }
.sheet.left .runhead { left: 0.6in; } .sheet.right .runhead { right: 0.6in; }

/* ---- title, copyright, toc, opener ---- */
.tp { position: absolute; left: 0.9in; right: 0.9in; top: 2.6in; text-align: center; }
.tp-kicker { font: 500 7.5pt "Jost"; letter-spacing: 0.32em; text-transform: uppercase; color: ${T.warm}; margin-bottom: 0.3in; }
.tp-title { font: 300 44pt/1.05 "Fraunces"; color: ${T.ink}; margin: 0; letter-spacing: -0.015em; }
.tp-sub { font: italic 300 15pt/1.35 "Fraunces"; color: #55554e; margin-top: 0.25in; }
.tp-rule { width: 0.8in; height: 0.8pt; background: ${T.warm}; margin: 0.45in auto 0.3in; }
.tp-author { font: 500 10pt "Jost"; letter-spacing: 0.34em; text-transform: uppercase; color: ${T.ink}; }
.cr { position: absolute; bottom: 0.9in; font: 400 7.6pt/1.45 "Source Serif 4"; color: #55554e; }
.sheet.left .cr { left: 0.6in; right: 1.4in; } .sheet.right .cr { left: 0.75in; right: 1.2in; }
.cr p { margin: 0 0 0.08in; }
.toc h1 { font: 300 30pt/1 "Fraunces"; color: ${T.ink}; margin: 0.2in 0 0.3in; }
.toc .e { display: flex; align-items: baseline; gap: 0.08in; }
.toc .e .tx { flex: none; max-width: 85%; }
.toc .e .dots { flex: 1; border-bottom: 0.6pt dotted #b6b6ab; transform: translateY(-0.04in); }
.toc .e .pg { flex: none; font-variant-numeric: lining-nums; }
.toc .l1 { font: 500 7.6pt/1.2 "Jost"; letter-spacing: 0.22em; text-transform: uppercase; color: ${T.ink}; margin: 0.15in 0 0.06in; }
.toc .l1 .pg { font: 400 9.5pt "Source Serif 4"; letter-spacing: 0; }
.toc .l2 { font: 400 9.4pt/1.55 "Source Serif 4"; color: #3a3a35; padding-left: 0.18in; }
.toc .l2 .pg { color: ${T.warm}; }
.op-photos { position: absolute; top: -0.125in; height: 5.2in; display: flex; gap: 0.06in; }
.sheet.right .op-photos { left: 0; right: -0.125in; } .sheet.left .op-photos { left: -0.125in; right: 0; }
.op-photos img, .op-photos .ph { flex: 1; height: 100%; object-fit: cover; min-width: 0; }
.op { position: absolute; top: 5.65in; }
.sheet.right .op { left: 0.75in; right: 0.6in; } .sheet.left .op { left: 0.6in; right: 0.75in; }
.op-k { font: 500 8pt "Jost"; letter-spacing: 0.34em; text-transform: uppercase; color: ${T.warm}; }
.op .ct { margin: 0.1in 0 0.16in; font-size: 34pt; }
.op-rule { width: 0.7in; height: 0.8pt; background: ${T.warm}; margin-bottom: 0.2in; }
.op-intro p { font: 400 10.2pt/1.55 "Source Serif 4"; margin: 0 0 0.1in; color: #3a3a35; }
.op-count { font: italic 300 13pt "Fraunces"; color: #55554e; }
`;

if (process.argv.includes("--epub")) {
  require("./epub")({ B, bookKey, meta, chapters, recipeData, photoFor, slug, inline, ingredient, parseMeta, fancyTitle, ROOT });
  return;
}

// ---------------- render ----------------
function sheet(p, side, inner) {
  return `<section class="sheet ${side} k-${p.kind}" data-kind="${p.kind}">
    <div class="trim">${inner}</div></section>`;
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 1500 } });
  // Build the HTML shell and let the browser paginate flow pages and fit recipes.
  const payload = pages.map((p) => ({ kind: p.kind, html: p.html, flow: !!p.flow, startRight: !!p.startRight, id: p.id || null, runLabel: p.runLabel || "", noRun: !!p.noRun, recipeTitle: p.recipeTitle || null }));
  const shell = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${css}</style></head><body></body></html>`;
  const shellPath = path.join(__dirname, `.${bookKey}-shell.html`);
  fs.writeFileSync(shellPath, shell);
  await page.goto("file://" + shellPath, { waitUntil: "load" });
  const report = await page.evaluate(async ({ payload, tocEntries, runTitle }) => {
    await document.fonts.ready;
    const body = document.body;
    const out = [];
    let pn = 0;
    const issues = [];
    function newSheet(kind) {
      pn++;
      const side = pn % 2 === 1 ? "right" : "left";
      const s = document.createElement("section");
      s.className = `sheet ${side} k-${kind}`;
      s.dataset.pn = pn;
      const trim = document.createElement("div");
      trim.className = "trim";
      s.appendChild(trim);
      body.appendChild(s);
      return { s, trim, side, pn };
    }
    function blank() { newSheet("blank"); }
    function folio(trim, label) {
      const f = document.createElement("div");
      f.className = "folio";
      f.innerHTML = `<span class="pn">${pn}</span><span class="ln"></span><span>${label}</span>`;
      trim.appendChild(f);
    }
    const ids = {};
    let tocSheets = [];
    for (const p of payload) {
      if (p.kind === "toc") {
        // render TOC across as many pages as needed (numbers filled at the end)
        const items = tocEntries.map((e) => `<div class="e l${e.lvl}" data-ref="${e.id}"><span class="tx">${e.text}</span><span class="dots"></span><span class="pg">00</span></div>`);
        let first = true, k = 0;
        while (k < items.length) {
          const { s, trim } = newSheet("toc");
          const safe = document.createElement("div");
          safe.className = "safe toc";
          safe.innerHTML = first ? "<h1>Contents</h1>" : "";
          trim.appendChild(safe);
          first = false;
          while (k < items.length) {
            safe.insertAdjacentHTML("beforeend", items[k]);
            if (safe.scrollHeight > safe.clientHeight) { safe.lastElementChild.remove(); break; }
            k++;
          }
          tocSheets.push(s);
        }
        continue;
      }
      // chapters start on the next page (no forced recto), so no blank pages are added
      if (!p.flow) {
        const { s, trim } = newSheet(p.kind);
        trim.insertAdjacentHTML("beforeend", p.html);
        if (p.id) ids[p.id] = pn;
        s.querySelectorAll("[id]").forEach((el) => { ids[el.id] = pn; });
        if (p.kind === "recipe") {
          folio(trim, runTitle);
          const rb = trim.querySelector(".rbody");
          const cols = rb.querySelector(".cols");
          const fits = () => {
            const limit = rb.getBoundingClientRect().bottom;
            const ing = rb.querySelector(".ing").getBoundingClientRect().bottom;
            const dir = rb.querySelector(".dir").getBoundingClientRect().bottom;
            return Math.max(ing, dir) <= limit + 0.5;
          };
          const steps = [["c1"], ["c2"], ["c2", "c3"], ["c4", "c3"], ["c4", "c3", "c5"]];
          let level = 0;
          while (!fits() && level < steps.length) {
            s.classList.remove("c1", "c2", "c3", "c4", "c5");
            steps[level].forEach((c) => s.classList.add(c));
            level++;
          }
          if (!fits()) issues.push(`OVERFLOW: ${p.recipeTitle} (page ${pn})`);
          else if (level) issues.push(`compact ${level}: ${p.recipeTitle}`);
        } else if (p.kind === "opener") {
          folio(trim, runTitle);
        }
        continue;
      }
      // flow text: fill pages block by block, splitting lists by item
      const src = document.createElement("div");
      src.innerHTML = p.html;
      const queue = Array.from(src.children);
      let firstPage = true;
      while (queue.length) {
        const { s, trim } = newSheet("text");
        const safe = document.createElement("div");
        safe.className = "safe flow";
        trim.appendChild(safe);
        if (!(p.noRun) && !firstPage) {
          const rh = document.createElement("div"); rh.className = "runhead"; rh.textContent = p.runLabel; trim.appendChild(rh);
        }
        if (firstPage && p.id) ids[p.id] = pn;
        folio(trim, runTitle);
        firstPage = false;
        let placed = 0;
        while (queue.length) {
          const el = queue[0];
          safe.appendChild(el);
          if (safe.scrollHeight <= safe.clientHeight + 1) { queue.shift(); placed++; continue; }
          // overflow
          if ((el.tagName === "UL" || el.tagName === "OL") && el.children.length > 1) {
            const rest = el.cloneNode(false);
            if (el.tagName === "OL") rest.setAttribute("start", String((Number(el.getAttribute("start") || 1)) + el.children.length));
            while (el.children.length > 1 && safe.scrollHeight > safe.clientHeight + 1) rest.insertBefore(el.lastElementChild, rest.firstChild);
            if (el.tagName === "OL") rest.setAttribute("start", String(Number(el.getAttribute("start") || 1) + el.children.length));
            if (safe.scrollHeight <= safe.clientHeight + 1) { queue.shift(); queue.unshift(rest); placed++; break; }
            // even one item does not fit: move whole list
            while (rest.firstChild) el.appendChild(rest.firstChild);
          }
          safe.removeChild(el);
          // keep headings with what follows
          const last = safe.lastElementChild;
          if (last && /^H[1-4]$/.test(last.tagName) && !last.classList.contains("ct")) { queue.unshift(last); safe.removeChild(last); }
          if (!placed && !safe.children.length) { safe.appendChild(el); queue.shift(); issues.push("TOO TALL block on page " + pn); }
          break;
        }
      }
    }
    // fill TOC page numbers
    for (const s of tocSheets) s.querySelectorAll(".e").forEach((e) => { e.querySelector(".pg").textContent = ids[e.dataset.ref] || "?"; });
    // folios: none on title, copyright, toc and blank pages
    return { pages: pn, issues };
  }, { payload, tocEntries, runTitle: B.runTitle });
  await page.evaluate(() => Promise.all(Array.from(document.images).map((im) => im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r; }))));
  const broken = await page.evaluate(() => Array.from(document.images).filter((im) => !im.naturalWidth).map((im) => im.src));
  if (broken.length) console.log("BROKEN IMAGES:", broken.length, broken[0]);
  fs.unlinkSync(shellPath);
  console.log("pages:", report.pages);
  report.issues.forEach((x) => console.log(x));
  const htmlPath = path.join(ROOT, "design", `${bookKey}-interior.html`);
  fs.writeFileSync(htmlPath, await page.content());
  if (!htmlOnly) {
    const out = path.join(ROOT, B.out);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    await page.pdf({ path: out, width: "8.125in", height: "10.25in", printBackground: true, preferCSSPageSize: true });
    console.log("wrote", out);
  }
  await browser.close();
})();
