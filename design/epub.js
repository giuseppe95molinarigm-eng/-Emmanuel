// Reflowable Kindle EPUB 3 with the same look as the print interior.
// Called from layout.js with --epub. Needs python3 + Pillow (image downsizing) and zip.
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

module.exports = function buildEpub(ctx) {
  const { B, bookKey, meta, chapters, recipeData, photoFor, slug, inline, ingredient, parseMeta, fancyTitle, ROOT } = ctx;
  const T = B.theme;
  const work = path.join(__dirname, `.epub-${bookKey}`);
  fs.rmSync(work, { recursive: true, force: true });
  const O = path.join(work, "OEBPS");
  fs.mkdirSync(path.join(O, "images"), { recursive: true });
  fs.mkdirSync(path.join(O, "fonts"), { recursive: true });
  fs.mkdirSync(path.join(work, "META-INF"), { recursive: true });
  fs.writeFileSync(path.join(work, "mimetype"), "application/epub+zip");
  fs.writeFileSync(path.join(work, "META-INF", "container.xml"),
    `<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`);

  // fonts: static instances are not needed, Kindle renders variable TTFs poorly, so use publisher fonts off by default
  const x = (s) => s.replace(/<br>/g, "<br/>").replace(/&nbsp;/g, "&#160;");
  const files = []; // {id, href, title}
  const images = [];
  function img(title) {
    const src = photoFor(title);
    if (!src) return null;
    const name = slug(title) + ".jpg";
    const dst = path.join(O, "images", name);
    if (!images.includes(name)) {
      images.push(name);
      execFileSync("python3", ["-I", "-c",
        "import sys;from PIL import Image;im=Image.open(sys.argv[1]).convert('RGB');im.thumbnail((1000,1000));im.save(sys.argv[2],quality=72,optimize=True,progressive=True)",
        src.replace("file://", ""), dst]);
    }
    return "images/" + name;
  }
  function page(id, title, body) {
    const href = id + ".xhtml";
    fs.writeFileSync(path.join(O, href), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en" lang="en">
<head><meta charset="UTF-8"/><title>${title}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>${x(body)}</body></html>`);
    files.push({ id, href, title });
    return href;
  }
  const strip = (h) => h.replace(/<[^>]+>/g, "");

  // title + copyright
  page("title", strip(inline(meta.TITLE)), `<section class="tp" epub:type="titlepage">
    <p class="kicker">${inline(meta.EDITION || "")}</p><h1 class="tp-title">${fancyTitle(meta.TITLE)}</h1>
    ${meta.SUBTITLE ? `<p class="tp-sub">${inline(meta.SUBTITLE)}</p>` : ""}<hr class="short"/><p class="tp-author">${inline(meta.AUTHOR)}</p></section>`);
  page("copyright", "Copyright", `<section class="cr" epub:type="copyright-page">
    <p>${inline(meta.COPYRIGHT)}</p>
    <p><b>ALL RIGHTS RESERVED.</b> No part of this book may be reproduced or transmitted in any form whatsoever, electronic or mechanical, including photocopying, recording, or by any informational storage or retrieval system, without express written, dated and signed permission from the publisher.</p>
    <p><b>Disclaimer.</b> Although the author and publisher have made every effort to ensure that the information in this book was correct at press time, the author and publisher do not assume and hereby disclaim any liability to any party for any loss, damage, or disruption caused by errors or omissions, whether such errors or omissions result from negligence, accident, or any other cause.</p>
    ${meta.DISCLAIMER ? `<p>${inline(meta.DISCLAIMER)}</p>` : ""}
    <p>Food photography is for illustration only; the dishes you make may look different.</p></section>`);
  const tocAt = files.length;

  function blocks(bs) {
    return bs.map((b) => {
      switch (b.type) {
        case "p": return `<p>${inline(b.text)}</p>`;
        case "h3": return `<h3>${inline(b.text)}</h3>`;
        case "h4": return `<h4>${inline(b.text)}</h4>`;
        case "quote": return `<blockquote><p>${inline(b.text)}</p></blockquote>`;
        case "ul": return `<ul>${b.items.map((t) => `<li>${inline(t)}</li>`).join("")}</ul>`;
        case "ol": return `<ol>${b.items.map((t) => `<li>${inline(t)}</li>`).join("")}</ol>`;
        default: return "";
      }
    }).join("\n");
  }

  const nav = []; // {title, href, kids:[]}
  let n = 0, ci = 0;
  for (const ch of chapters) {
    ci++;
    const isChapter = /^Chapter \d+/.test(ch.title);
    const short = ch.title.replace(/^Chapter \d+:\s*/, "");
    const chNum = (ch.title.match(/^Chapter (\d+)/) || [])[1];
    let bs = ch.blocks;
    if (/enjoy/i.test(ch.title)) bs = bs.map((b) => b.type === "p" && /^P\.S\./.test(b.text) ? { type: "p", text: "P.S. Just search for this book’s title on Amazon to find its page and leave your review." } : b);
    const id = "ch" + String(ci).padStart(2, "0");
    const opener = isChapter
      ? `<section class="opener" epub:type="chapter"><p class="kicker">Chapter ${chNum}</p><h1 id="${id}">${fancyTitle(short)}</h1><hr class="short"/>${blocks(bs)}</section>`
      : `<section epub:type="chapter"><h1 id="${id}">${inline(ch.title)}</h1><hr class="short"/>${blocks(bs)}</section>`;
    const href = page(id, strip(inline(ch.title)), opener);
    const entry = { title: strip(inline(ch.title)), href, kids: [] };
    nav.push(entry);
    for (const r of ch.recipes) {
      n++;
      const d = recipeData[r.title] || { tags: [] };
      let info = { week: null, cells: [] }, dek = "", ing = [], dir = [], tips = [], mode = null;
      for (const b of r.blocks) {
        if (b.type === "meta") { info = parseMeta(b.text); continue; }
        if (b.type === "h4") { mode = /ingredient/i.test(b.text) ? "ing" : "dir"; continue; }
        if (b.type === "h3") { ing.push(`<li class="sub3">${inline(b.text)}</li>`); dir.push(`<p class="dsub">${inline(b.text)}</p>`); mode = null; continue; }
        if (b.type === "p") {
          const tip = b.text.match(/^\*(Tip|Note):\*\s*(.*)$/);
          if (tip) { tips.push(`<div class="tip"><p class="tl">${tip[1]}</p><p>${inline(tip[2])}</p></div>`); continue; }
          const sub = b.text.match(/^\*(For .+?):\*$/);
          if (sub) { (mode === "dir" ? dir : ing).push(mode === "dir" ? `<p class="dsub">${inline(sub[1])}</p>` : `<li class="sub">${inline(sub[1])}</li>`); continue; }
          if (!mode && !ing.length) { dek += (dek ? " " : "") + b.text; continue; }
          if (mode === "ing") { ing.push(`<li class="sub">${inline(b.text.replace(/:$/, ""))}</li>`); continue; }
          tips.push(`<div class="tip"><p>${inline(b.text)}</p></div>`); continue;
        }
        if (b.type === "ul") { b.items.forEach((t) => ing.push(`<li>${ingredient(t)}</li>`)); continue; }
        if (b.type === "ol") { dir.push(`<ol>${b.items.map((t) => `<li>${inline(t)}</li>`).join("")}</ol>`); continue; }
      }
      // keep ordered list numbering continuous across sub-groups
      const num = String(B.badgeFromMeta ? info.week : n).padStart(2, "0");
      const pic = img(r.title);
      const rid = "r" + String(n).padStart(2, "0");
      const body = `<section class="recipe" epub:type="chapter">
  ${pic ? `<div class="hero"><img src="${pic}" alt="${strip(inline(r.title))}"/></div>` : ""}
  <p class="badge"><span class="bl">${B.badgeLabel}</span> <span class="bn">${num}</span></p>
  ${d.tags.length ? `<p class="tags">${d.tags.map((t) => inline(t)).join(" &#183; ")}</p>` : ""}
  <h2 id="${rid}">${fancyTitle(r.title)}</h2>
  ${dek ? `<p class="dek">${inline(dek)}</p>` : ""}
  <table class="bar"><tr>${info.cells.map(([l]) => `<th>${l}</th>`).join("")}</tr><tr>${info.cells.map(([, v, u]) => `<td>${v}${u ? ` <span>${u}</span>` : ""}</td>`).join("")}</tr></table>
  <div class="ing"><h4>Ingredients</h4><ul>${ing.join("")}</ul></div>
  <h4>Directions</h4>${dir.join("")}${tips.join("")}
</section>`;
      const rh = page(rid, strip(inline(r.title)), body);
      entry.kids.push({ title: strip(inline(r.title)), href: rh });
    }
  }

  // contents page + nav
  const tocList = nav.map((e) => `<li><a href="${e.href}">${e.title}</a>${e.kids.length ? `<ol>${e.kids.map((k) => `<li><a href="${k.href}">${k.title}</a></li>`).join("")}</ol>` : ""}</li>`).join("");
  const tocHref = "contents.xhtml";
  fs.writeFileSync(path.join(O, tocHref), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en" lang="en">
<head><meta charset="UTF-8"/><title>Contents</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body><nav epub:type="toc" id="toc"><h1>Contents</h1><ol class="toc">${tocList}</ol></nav>
<nav epub:type="landmarks" hidden=""><ol><li><a epub:type="toc" href="contents.xhtml">Contents</a></li><li><a epub:type="bodymatter" href="${nav[0].href}">Start</a></li></ol></nav></body></html>`);
  files.splice(tocAt, 0, { id: "contents", href: tocHref, title: "Contents", nav: true });

  fs.writeFileSync(path.join(O, "style.css"), `
body { font-family: serif; line-height: 1.45; margin: 0 4%; color: #2b2b28; }
p { margin: 0 0 0.6em; }
h1 { font-weight: normal; font-size: 1.9em; line-height: 1.15; color: ${T.ink}; margin: 1.2em 0 0.3em; }
h2 { font-weight: normal; font-size: 1.75em; line-height: 1.15; color: ${T.ink}; margin: 0.15em 0 0.3em; }
h3 { font-weight: normal; font-size: 1.25em; color: ${T.ink}; margin: 1.2em 0 0.4em; }
h4 { font-family: sans-serif; font-size: 0.72em; letter-spacing: 0.25em; text-transform: uppercase; color: ${T.ink}; border-bottom: 1px solid ${T.warm}; display: inline-block; padding-bottom: 0.3em; margin: 1.2em 0 0.7em; }
em.joint { color: ${T.accent}; }
hr.short { width: 15%; margin: 0.6em 0 1.4em; border: 0; border-top: 1px solid ${T.warm}; }
.kicker { font-family: sans-serif; font-size: 0.72em; letter-spacing: 0.3em; text-transform: uppercase; color: ${T.warm}; margin: 2em 0 0; }
.tp { text-align: center; margin-top: 25%; }
.tp hr.short { margin: 1.4em auto; }
.tp-title { font-size: 2.4em; margin-top: 0.5em; }
.tp-sub { font-style: italic; font-size: 1.1em; color: #55554e; }
.tp-author { font-family: sans-serif; letter-spacing: 0.3em; text-transform: uppercase; font-size: 0.85em; }
.cr p { font-size: 0.8em; color: #55554e; }
ol.toc { list-style: none; padding: 0; } ol.toc ol { list-style: none; padding-left: 1.2em; margin: 0.3em 0 0.8em; }
ol.toc a { text-decoration: none; color: ${T.ink}; } ol.toc > li { margin-top: 0.6em; font-weight: bold; } ol.toc ol li { font-weight: normal; }
.recipe { page-break-before: always; }
.hero { margin: 0 0 0.8em; text-align: center; } .hero img { width: 100%; height: auto; }
.badge { font-family: sans-serif; color: ${T.warm}; margin: 0; } .bl { font-size: 0.7em; letter-spacing: 0.3em; text-transform: uppercase; } .bn { font-size: 1.3em; }
.tags { font-family: sans-serif; font-size: 0.68em; letter-spacing: 0.22em; text-transform: uppercase; color: ${T.accent}; margin: 0.6em 0 0; }
.dek { font-style: italic; color: #55554e; }
table.bar { width: 100%; border-collapse: collapse; border-top: 1px solid ${T.rule}; border-bottom: 1px solid ${T.rule}; margin: 0.6em 0 0.4em; }
table.bar th { font-family: sans-serif; font-weight: normal; font-size: 0.6em; letter-spacing: 0.22em; text-transform: uppercase; color: #6b6b63; padding-top: 0.6em; }
table.bar td { text-align: center; padding-bottom: 0.5em; color: ${T.ink}; } table.bar td span { font-style: italic; font-size: 0.8em; color: #8c8c84; }
.ing { background-color: ${T.panel}; padding: 0.2em 1em 0.6em; margin: 1em 0; }
.ing ul { list-style: none; padding: 0; margin: 0; }
.ing li { font-family: sans-serif; font-size: 0.85em; padding: 0.3em 0; border-bottom: 1px dotted #c4c4b8; }
.ing li.sub { font-family: serif; font-style: italic; color: ${T.warm}; border-bottom: none; padding-top: 0.7em; }
.ing li.sub3 { font-weight: bold; text-transform: uppercase; letter-spacing: 0.15em; font-size: 0.7em; border-bottom: none; padding-top: 0.9em; }
.soft { color: #8c8c84; }
.recipe ol { padding-left: 1.6em; } .recipe ol li { margin-bottom: 0.5em; }
.dsub { font-family: sans-serif; font-weight: bold; font-size: 0.72em; letter-spacing: 0.18em; text-transform: uppercase; margin: 1em 0 0.4em; }
.tip { border-left: 2px solid ${T.warm}; padding-left: 0.9em; margin: 1.2em 0; }
.tip p { font-style: italic; color: #4d4d47; } .tip p.tl { font-family: sans-serif; font-style: normal; font-size: 0.65em; letter-spacing: 0.3em; text-transform: uppercase; color: ${T.warm}; margin: 0; }
blockquote { font-style: italic; margin: 1em 1.5em; }
`);

  // cover image if present
  const coverSrc = path.join(ROOT, "output", "covers", `${bookKey}-kindle-cover.jpg`);
  const hasCover = fs.existsSync(coverSrc);
  if (hasCover) fs.copyFileSync(coverSrc, path.join(O, "images", "cover.jpg"));
  const uid = "urn:uuid:" + require("crypto").createHash("md5").update(meta.TITLE + meta.AUTHOR).digest("hex").replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, "$1-$2-$3-$4-$5");
  const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const manifest = [
    `<item id="css" href="style.css" media-type="text/css"/>`,
    ...files.map((f) => `<item id="${f.id}" href="${f.href}" media-type="application/xhtml+xml"${f.nav ? ' properties="nav"' : ""}/>`),
    ...images.map((im, k) => `<item id="img${k}" href="images/${im}" media-type="image/jpeg"/>`),
    hasCover ? `<item id="cover" href="images/cover.jpg" media-type="image/jpeg" properties="cover-image"/>` : "",
  ].join("\n");
  fs.writeFileSync(path.join(O, "content.opf"), `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="en">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="uid">${uid}</dc:identifier>
<dc:title>${strip(inline(meta.TITLE))}${meta.SUBTITLE ? ": " + strip(inline(meta.SUBTITLE)) : ""}</dc:title>
<dc:creator>${strip(inline(meta.AUTHOR))}</dc:creator>
<dc:language>en</dc:language>
<meta property="dcterms:modified">${now}</meta>
${hasCover ? '<meta name="cover" content="cover"/>' : ""}
</metadata>
<manifest>
${manifest}
</manifest>
<spine>
${files.map((f) => `<itemref idref="${f.id}"/>`).join("\n")}
</spine>
</package>`);

  const out = path.join(ROOT, B.epub);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.rmSync(out, { force: true });
  execFileSync("zip", ["-X0q", out, "mimetype"], { cwd: work });
  execFileSync("zip", ["-Xr9Dq", out, "META-INF", "OEBPS"], { cwd: work });
  fs.rmSync(work, { recursive: true, force: true });
  console.log("wrote", out, (fs.statSync(out).size / 1048576).toFixed(1) + " MB", hasCover ? "(with cover)" : "(no cover yet)");
};
