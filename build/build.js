// Builds a KDP-ready 6x9 .docx from a simple markdown manuscript.
// Usage: node build.js <input.md> <output.docx>
const fs = require("fs");
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, PageBreak,
  Footer, PageNumber, LevelFormat, ExternalHyperlink, InternalHyperlink, Bookmark,
} = require("docx");

const [, , inFile, outFile] = process.argv;
const src = fs.readFileSync(inFile, "utf8").replace(/\r/g, "");
const FONT = "Garamond";

// ---------- inline parsing: **bold**, *italic*, [text](url) ----------
function inline(text, base = {}) {
  const out = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(new TextRun({ text: text.slice(last, m.index), ...base }));
    const t = m[0];
    if (t.startsWith("**")) out.push(new TextRun({ text: t.slice(2, -2), ...base, bold: true }));
    else if (t.startsWith("[")) {
      const mm = t.match(/\[([^\]]+)\]\(([^)]+)\)/);
      out.push(new ExternalHyperlink({ link: mm[2], children: [new TextRun({ text: mm[1], ...base, style: "Hyperlink" })] }));
    } else out.push(new TextRun({ text: t.slice(1, -1), ...base, italics: true }));
    last = m.index + t.length;
  }
  if (last < text.length) out.push(new TextRun({ text: text.slice(last), ...base }));
  return out;
}

// ---------- front matter ----------
const meta = {};
const lines = src.split("\n");
let i = 0;
while (i < lines.length && (lines[i].startsWith("%") || lines[i].trim() === "")) {
  const m = lines[i].match(/^%(\w+)\s+(.*)$/);
  if (m) meta[m[1]] = m[2];
  i++;
}

const SIMPLE = !!meta.SIMPLE;
const front = [];
if (SIMPLE) {
  front.push(new Paragraph({ style: "BookSubtitle", children: [new TextRun(meta.TITLE)] }));
  if (meta.SUBTITLE) front.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 360 }, children: [new TextRun({ text: meta.SUBTITLE, italics: true })] }));
} else {
front.push(new Paragraph({ spacing: { before: 2400 }, children: [] }));
front.push(new Paragraph({ style: "BookTitle", children: [new TextRun(meta.TITLE)] }));
if (meta.SUBTITLE) front.push(new Paragraph({ style: "BookSubtitle", children: [new TextRun(meta.SUBTITLE)] }));
front.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 600 }, children: [new TextRun({ text: meta.AUTHOR, size: 28 })] }));
if (meta.EDITION) front.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 240 }, children: [new TextRun({ text: meta.EDITION, italics: true, size: 22 })] }));
// copyright page
const small = { size: 18 };
front.push(new Paragraph({ children: [new PageBreak()] }));
front.push(new Paragraph({ spacing: { before: 3000, after: 160 }, children: [new TextRun({ text: meta.COPYRIGHT, ...small })] }));
front.push(new Paragraph({ spacing: { after: 160 }, children: [new TextRun({ text: "ALL RIGHTS RESERVED. ", bold: true, ...small }), new TextRun({ text: "No part of this book may be reproduced or transmitted in any form whatsoever, electronic or mechanical, including photocopying, recording, or by any informational storage or retrieval system, without express written, dated and signed permission from the publisher.", ...small })] }));
front.push(new Paragraph({ spacing: { after: 80 }, children: [new TextRun({ text: "Disclaimer", bold: true, ...small })] }));
front.push(new Paragraph({ spacing: { after: 160 }, children: [new TextRun({ text: "Although the author and publisher have made every effort to ensure that the information in this book was correct at press time, the author and publisher do not assume and hereby disclaim any liability to any party for any loss, damage, or disruption caused by errors or omissions, whether such errors or omissions result from negligence, accident, or any other cause.", ...small })] }));
if (meta.DISCLAIMER) front.push(new Paragraph({ spacing: { after: 160 }, children: [new TextRun({ text: meta.DISCLAIMER, ...small })] }));
// TOC
front.push(new Paragraph({ children: [new PageBreak()] }));
front.push(new Paragraph({ style: "TocHeading", children: [new TextRun("Contents")] }));
}
const tocDepth = Number(meta.TOCDEPTH || 1);
let bm = 0;
const slug = () => "_h" + (++bm);
const tocEntries = [];
for (let k = i; k < lines.length; k++) {
  const mm = lines[k].match(/^(#{1,2}) (.*)$/);
  if (!mm) continue;
  const lvl = mm[1].length;
  if (lvl === 1 && (lines[k + 1] || "").trim() === "%NOTOC" && !/enjoy/i.test(mm[2])) continue;
  if (lvl <= tocDepth) tocEntries.push({ k, lvl, text: mm[2].replace(/\*/g, ""), id: slug() });
}
const idForLine = Object.fromEntries(tocEntries.map((e) => [e.k, e.id]));
if (!SIMPLE) for (const e of tocEntries) {
  front.push(new Paragraph({ style: e.lvl === 1 ? "TocEntry1" : "TocEntry2",
    children: [new InternalHyperlink({ anchor: e.id, children: [new TextRun({ text: e.text })] })] }));
}

// ---------- body ----------
const body = [];
let numInstance = 0, inNumbered = false, para = [];
const RECIPEBREAK = !!meta.RECIPEBREAK;
let afterChapter = false;
function flush() {
  if (para.length) {
    body.push(new Paragraph({ style: "Body", children: inline(para.join(" ")) }));
    para = [];
  }
}
for (; i < lines.length; i++) {
  const line = lines[i];
  const t = line.trim();
  if (!/^\d+\.\s/.test(t)) inNumbered = inNumbered && t === "" ? inNumbered : false;
  if (t === "") { flush(); continue; }
  if (t === "%NOTOC") continue;
  let m;
  if ((m = line.match(/^# (.*)$/))) {
    flush();
    const notoc = (lines[i + 1] || "").trim() === "%NOTOC";
    if (body.length && !SIMPLE) body.push(new Paragraph({ children: [new PageBreak()] }));
    const kids = idForLine[i] ? [new Bookmark({ id: idForLine[i], children: [new TextRun(m[1])] })] : [new TextRun(m[1])];
    afterChapter = true;
    body.push(new Paragraph(notoc
      ? { style: "ChapterNoToc", children: kids }
      : { heading: HeadingLevel.HEADING_1, children: kids }));
    continue;
  }
  if ((m = line.match(/^## (.*)$/))) { flush(); const pb = RECIPEBREAK && !afterChapter; afterChapter = false; body.push(new Paragraph({ heading: HeadingLevel.HEADING_2, pageBreakBefore: pb, children: idForLine[i] ? [new Bookmark({ id: idForLine[i], children: inline(m[1]) })] : inline(m[1]) })); continue; }
  afterChapter = false;
  if ((m = line.match(/^### (.*)$/))) { flush(); body.push(new Paragraph({ heading: HeadingLevel.HEADING_3, children: inline(m[1]) })); continue; }
  if ((m = line.match(/^#### (.*)$/))) { flush(); body.push(new Paragraph({ style: "Label", children: inline(m[1]) })); continue; }
  if ((m = line.match(/^\^ (.*)$/))) { flush(); body.push(new Paragraph({ style: "Meta", children: inline(m[1]) })); continue; }
  if ((m = line.match(/^> (.*)$/))) { flush(); body.push(new Paragraph({ style: "Quote", children: inline(m[1], { italics: true }) })); continue; }
  if ((m = line.match(/^- (.*)$/))) {
    flush();
    let txt = m[1];
    while (lines[i + 1] && /^ {2,}\S/.test(lines[i + 1])) txt += " " + lines[++i].trim();
    body.push(new Paragraph({ style: "ListItem", numbering: { reference: "bullets", level: 0 }, children: inline(txt) }));
    continue;
  }
  if ((m = t.match(/^\d+\.\s(.*)$/))) {
    flush();
    if (!inNumbered) { numInstance++; inNumbered = true; }
    let txt = m[1];
    while (lines[i + 1] && /^ {2,}\S/.test(lines[i + 1])) txt += " " + lines[++i].trim();
    body.push(new Paragraph({ style: "ListItem", numbering: { reference: "steps", level: 0, instance: numInstance }, children: inline(txt) }));
    continue;
  }
  para.push(t);
}
flush();

const doc = new Document({
  creator: meta.AUTHOR, title: meta.TITLE, description: meta.SUBTITLE || "",
  styles: {
    default: { document: { run: { font: FONT, size: 24 }, paragraph: { spacing: { line: 288 } } } },
    paragraphStyles: [
      { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Body", quickFormat: true,
        run: { font: FONT, size: 36, bold: true, smallCaps: true },
        paragraph: { alignment: AlignmentType.CENTER, spacing: { before: 720, after: 480, line: 300, lineRule: "auto" }, keepNext: true, outlineLevel: 0 } },
      { id: "ChapterNoToc", name: "Chapter (no TOC)", basedOn: "Normal", next: "Body",
        run: { font: FONT, size: 36, bold: true, smallCaps: true },
        paragraph: { alignment: AlignmentType.CENTER, spacing: { before: 720, after: 480, line: 300, lineRule: "auto" }, keepNext: true } },
      { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Body", quickFormat: true,
        run: { font: FONT, size: 28, bold: true, smallCaps: true },
        paragraph: { alignment: AlignmentType.CENTER, spacing: { before: 480, after: 200 }, keepNext: true, keepLines: true, outlineLevel: 1 } },
      { id: "Heading3", name: "Heading 3", basedOn: "Normal", next: "Body", quickFormat: true,
        run: { font: FONT, size: 24, bold: true, italics: true },
        paragraph: { spacing: { before: 280, after: 120 }, keepNext: true, outlineLevel: 2 } },
      { id: "Label", name: "Recipe Label", basedOn: "Normal", next: "ListItem",
        run: { font: FONT, size: 24, bold: true },
        paragraph: { spacing: { before: 200, after: 80 }, keepNext: true } },
      { id: "Meta", name: "Recipe Meta", basedOn: "Normal", next: "Label",
        run: { font: FONT, size: 20, italics: true },
        paragraph: { alignment: AlignmentType.CENTER, spacing: { before: 0, after: 160 }, keepNext: true } },
      { id: "Body", name: "Body Text Book", basedOn: "Normal", quickFormat: true,
        run: { font: FONT, size: 24 }, paragraph: { spacing: { before: 0, after: 160, line: 288 } } },
      { id: "ListItem", name: "List Item Book", basedOn: "Normal",
        run: { font: FONT, size: 24 }, paragraph: { spacing: { before: 0, after: 100, line: 276 } } },
      { id: "Quote", name: "Quote Book", basedOn: "Normal",
        run: { font: FONT, size: 24, italics: true },
        paragraph: { alignment: AlignmentType.CENTER, spacing: { before: 120, after: 240 }, indent: { left: 360, right: 360 } } },
      { id: "BookTitle", name: "Book Title", basedOn: "Normal",
        run: { font: FONT, size: 56, bold: true }, paragraph: { alignment: AlignmentType.CENTER, spacing: { after: 360, line: 336, lineRule: "auto" } } },
      { id: "BookSubtitle", name: "Book Subtitle", basedOn: "Normal",
        run: { font: FONT, size: 36, bold: true }, paragraph: { alignment: AlignmentType.CENTER, spacing: { after: 240, line: 312, lineRule: "auto" } } },
      { id: "TocEntry1", name: "TOC Entry 1 Book", basedOn: "Normal",
        run: { font: FONT, size: 24, smallCaps: true, bold: true }, paragraph: { spacing: { before: 120, after: 60 } } },
      { id: "TocEntry2", name: "TOC Entry 2 Book", basedOn: "Normal",
        run: { font: FONT, size: 22 }, paragraph: { indent: { left: 360 }, spacing: { before: 0, after: 30 } } },
      { id: "TocHeading", name: "TOC Heading Book", basedOn: "Normal",
        run: { font: FONT, size: 36, smallCaps: true, bold: true }, paragraph: { alignment: AlignmentType.CENTER, spacing: { after: 360 } } },
    ],
  },
  numbering: {
    config: [
      { reference: "bullets", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 270 } } } }] },
      { reference: "steps", levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 360 } } } }] },
    ],
  },
  sections: SIMPLE ? [
    { properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } },
      children: [...front, ...body] },
  ] : [
    { properties: { page: { size: { width: 8641, height: 12962 }, margin: { top: 1077, bottom: 1077, left: 1077, right: 1077, gutter: 170, header: 720, footer: 720 } } },
      children: front },
    { properties: { page: { size: { width: 8641, height: 12962 }, margin: { top: 1077, bottom: 1077, left: 1077, right: 1077, gutter: 170, header: 720, footer: 720 }, pageNumbers: { start: 1 } } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], size: 20 })] })] }) },
      children: body },
  ],
});

Packer.toBuffer(doc).then((b) => { fs.writeFileSync(outFile, b); console.log("wrote", outFile); });
