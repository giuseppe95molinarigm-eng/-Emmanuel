"""Build a KDP paperback interior PDF (8 x 10 in, no bleed) from a markdown manuscript.

Usage: python3 build/print_pdf.py <manuscript.md> <output.pdf>
Uses the same simple markdown format as build.js.
"""
import html
import re
import sys

from weasyprint import HTML

src_path, out_path = sys.argv[1], sys.argv[2]
lines = open(src_path, encoding="utf8").read().replace("\r", "").split("\n")

meta = {}
i = 0
while i < len(lines) and (lines[i].startswith("%") or not lines[i].strip()):
    m = re.match(r"^%(\w+)\s+(.*)$", lines[i])
    if m:
        meta[m.group(1)] = m.group(2)
    i += 1


def inline(text):
    text = html.escape(text, quote=False)
    # links: print has no hyperlinks, keep the text only
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    text = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", text)
    text = re.sub(r"\*([^*]+)\*", r"<em>\1</em>", text)
    return text


# ---------- body ----------
body = []
toc = []
para = []
list_kind = None  # "ul" | "ol"
list_items = []
in_recipe = False
chapter = ""
hid = 0


def flush_para():
    global para
    if para:
        text = " ".join(para)
        if text.startswith("P.S.") and "click here" in text:
            text = "P.S. Just search for this book's title on Amazon to find its page and leave your review."
        cls = ' class="intro"' if in_recipe and body and body[-1].startswith('<section class="recipe">') else ""
        body.append(f"<p{cls}>{inline(text)}</p>")
        para = []


def flush_list():
    global list_kind, list_items
    if list_kind:
        cls = ""
        if list_kind == "ul" and in_recipe and len(list_items) >= 7:
            cls = ' class="cols"'
        body.append(f"<{list_kind}{cls}>" + "".join(f"<li>{inline(t)}</li>" for t in list_items) + f"</{list_kind}>")
        list_kind, list_items = None, []


def flush():
    flush_para()
    flush_list()


def close_recipe():
    global in_recipe
    if in_recipe:
        body.append("</section>")
        in_recipe = False


k = i
while k < len(lines):
    line = lines[k]
    t = line.strip()
    k += 1
    if t == "%NOTOC":
        continue
    if not t:
        flush_para()
        continue
    m = re.match(r"^(#{1,4}) (.*)$", line)
    if m:
        flush()
        level, text = len(m.group(1)), m.group(2)
        if level == 1:
            close_recipe()
            chapter = text
            hid += 1
            notoc = k < len(lines) and lines[k].strip() == "%NOTOC" and not re.search("enjoy", text, re.I)
            if not notoc:
                toc.append((1, text, f"h{hid}"))
            short = re.sub(r"^Chapter \d+:\s*", "", text)
            body.append(f'<h1 id="h{hid}" data-run="{html.escape(short)}">{inline(text)}</h1>')
        elif level == 2:
            close_recipe()
            hid += 1
            if int(meta.get("TOCDEPTH", 1)) >= 2:
                toc.append((2, text, f"h{hid}"))
            in_recipe = True
            body.append(f'<section class="recipe"><h2 id="h{hid}">{inline(text)}</h2>')
        elif level == 3:
            body.append(f"<h3>{inline(text)}</h3>")
        else:
            body.append(f'<h4>{inline(text)}</h4>')
        continue
    m = re.match(r"^\^ (.*)$", line)
    if m:
        flush()
        body.append(f'<p class="meta">{inline(m.group(1))}</p>')
        continue
    m = re.match(r"^> (.*)$", line)
    if m:
        flush()
        body.append(f'<p class="quote">{inline(m.group(1))}</p>')
        continue
    m = re.match(r"^- (.*)$", line) or None
    n = re.match(r"^\d+\.\s(.*)$", t)
    if m or n:
        flush_para()
        kind = "ul" if m else "ol"
        if list_kind and list_kind != kind:
            flush_list()
        list_kind = kind
        txt = (m or n).group(1)
        while k < len(lines) and re.match(r"^ {2,}\S", lines[k]):
            txt += " " + lines[k].strip()
            k += 1
        list_items.append(txt)
        continue
    flush_list()
    para.append(t)
flush()
close_recipe()

# ---------- front matter ----------
def toc_html():
    rows = []
    for lvl, text, ref in toc:
        rows.append(f'<li class="l{lvl}"><a href="#{ref}">{inline(text)}</a></li>')
    return '<nav class="toc"><h1 class="toc-title">Contents</h1><ul>' + "".join(rows) + "</ul></nav>"


front = f"""
<section class="titlepage">
  <div class="t-title">{inline(meta['TITLE'])}</div>
  {f'<div class="t-sub">{inline(meta["SUBTITLE"])}</div>' if meta.get('SUBTITLE') else ''}
  <div class="t-rule"></div>
  <div class="t-author">{inline(meta['AUTHOR'])}</div>
  {f'<div class="t-ed">{inline(meta["EDITION"])}</div>' if meta.get('EDITION') else ''}
</section>
<section class="copyright">
  <p>{inline(meta['COPYRIGHT'])}</p>
  <p><strong>ALL RIGHTS RESERVED.</strong> No part of this book may be reproduced or transmitted in any form whatsoever, electronic or mechanical, including photocopying, recording, or by any informational storage or retrieval system, without express written, dated and signed permission from the publisher.</p>
  <p><strong>Disclaimer</strong></p>
  <p>Although the author and publisher have made every effort to ensure that the information in this book was correct at press time, the author and publisher do not assume and hereby disclaim any liability to any party for any loss, damage, or disruption caused by errors or omissions, whether such errors or omissions result from negligence, accident, or any other cause.</p>
  {f'<p>{inline(meta["DISCLAIMER"])}</p>' if meta.get('DISCLAIMER') else ''}
</section>
{toc_html()}
"""

TITLE_RUN = html.escape(meta["TITLE"])

css = f"""
@page {{
  size: 8in 10in;
  margin: 0.8in 0.65in 0.8in 0.65in;
  @bottom-center {{ content: none; }}
}}
@page :left {{
  margin-left: 0.65in; margin-right: 0.85in;
  @top-left {{ content: "{TITLE_RUN}"; font: italic 9pt "EB Garamond"; color: #555; vertical-align: bottom; padding-bottom: 0.18in; }}
  @bottom-left {{ content: counter(page); font: 10pt "EB Garamond"; vertical-align: top; padding-top: 0.2in; }}
}}
@page :right {{
  margin-left: 0.85in; margin-right: 0.65in;
  @top-right {{ content: string(chapter); font: italic 9pt "EB Garamond"; color: #555; vertical-align: bottom; padding-bottom: 0.18in; }}
  @bottom-right {{ content: counter(page); font: 10pt "EB Garamond"; vertical-align: top; padding-top: 0.2in; }}
}}
@page front {{
  @top-left {{ content: none; }} @top-right {{ content: none; }}
  @bottom-left {{ content: none; }} @bottom-right {{ content: none; }}
}}
@page chapteropen {{
  @top-left {{ content: none; }} @top-right {{ content: none; }}
}}
@page :blank {{
  @top-left {{ content: none; }} @top-right {{ content: none; }}
  @bottom-left {{ content: none; }} @bottom-right {{ content: none; }}
}}

html {{ font-family: "EB Garamond", serif; font-size: 12pt; line-height: 1.42; color: #111;
        font-variant-numeric: lining-nums proportional-nums; hyphens: auto; }}
body {{ margin: 0; }}

.titlepage, .copyright, nav.toc {{ page: front; }}
.titlepage {{ text-align: center; padding-top: 2.2in; break-after: page; }}
.t-title {{ font-size: 34pt; font-weight: 600; line-height: 1.15; }}
.t-sub {{ font-size: 16pt; font-style: italic; margin-top: 0.25in; line-height: 1.3; }}
.t-rule {{ width: 1.2in; border-top: 0.75pt solid #111; margin: 0.45in auto 0.35in; }}
.t-author {{ font-size: 15pt; letter-spacing: 0.06em; font-variant: small-caps; }}
.t-ed {{ font-size: 11pt; font-style: italic; margin-top: 0.15in; }}

.copyright {{ font-size: 8.5pt; line-height: 1.35; padding-top: 5.2in; break-after: right; }}
.copyright p {{ margin: 0 0 0.09in; text-align: left; }}

nav.toc {{ break-after: right; }}
nav.toc .toc-title {{ string-set: none; }}
nav.toc ul {{ list-style: none; padding: 0; margin: 0; }}
nav.toc li {{ margin: 0; }}
nav.toc li.l1 {{ font-variant: small-caps; font-weight: 600; font-size: 12pt; margin-top: 0.14in; }}
nav.toc li.l2 {{ font-size: 10.5pt; padding-left: 0.25in; line-height: 1.3; }}
nav.toc a {{ color: inherit; text-decoration: none; }}
nav.toc a::after {{ content: leader(".") target-counter(attr(href), page); }}

h1 {{ page: chapteropen; break-before: right; string-set: chapter attr(data-run);
      font-weight: 600; font-size: 24pt; font-variant: small-caps; letter-spacing: 0.02em;
      text-align: center; margin: 1.2in 0 0.45in; line-height: 1.2; }}
h1::after {{ content: ""; display: block; width: 0.9in; border-top: 0.75pt solid #111; margin: 0.22in auto 0; }}
nav.toc h1 {{ page: front; margin-top: 0.4in; break-before: auto; }}

section.recipe {{ break-before: page; }}
h1 + section.recipe {{ break-before: auto; }}
h2 {{ font-weight: 600; font-size: 18pt; text-align: center; margin: 0.1in 0 0.06in; line-height: 1.2;
      break-after: avoid; }}
p.meta {{ text-align: center; font-style: italic; font-size: 10pt; color: #333; margin: 0 0 0.18in;
          padding-bottom: 0.12in; border-bottom: 0.5pt solid #999; break-after: avoid; }}
h3 {{ font-size: 13pt; font-weight: 600; font-style: italic; margin: 0.22in 0 0.06in; break-after: avoid; }}
h4 {{ font-size: 11pt; font-weight: 700; font-variant: small-caps; letter-spacing: 0.06em; font-size: 12pt;
      margin: 0.16in 0 0.05in; break-after: avoid; }}
p {{ margin: 0 0 0.1in; text-align: justify; orphans: 2; widows: 2; }}
section.recipe p {{ text-align: left; }}
section.recipe p.meta {{ text-align: center; }}
section.recipe p.intro {{ text-align: center; font-style: italic; margin: 0.04in 0.3in 0.08in; }}
p.quote {{ text-align: center; font-style: italic; margin: 0.1in 0.4in 0.2in; }}
ul, ol {{ margin: 0 0 0.12in; padding-left: 0.28in; }}
li {{ margin: 0 0 0.035in; }}
ol li {{ margin-bottom: 0.06in; }}
ul.cols {{ columns: 2; column-gap: 0.35in; }}
ul.cols li {{ break-inside: avoid; }}
"""

doc = f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>{TITLE_RUN}</title>
<style>{css}</style></head><body>{front}<main>{''.join(body)}</main></body></html>"""

HTML(string=doc).write_pdf(out_path)
print("wrote", out_path)
