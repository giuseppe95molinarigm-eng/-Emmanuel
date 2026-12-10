"""Renumber bookmark ids sequentially (docx-js emits duplicate ids)."""
import re, sys, zipfile, shutil, os, tempfile

def fix(path):
    tmp = tempfile.mktemp(suffix=".docx")
    with zipfile.ZipFile(path) as zin, zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename == "word/document.xml":
                xml = data.decode("utf8")
                n = [0]
                def start(m):
                    n[0] += 1
                    return re.sub(r'w:id="\d+"', f'w:id="{n[0]}"', m.group(0))
                xml = re.sub(r"<w:bookmarkStart\b[^>]*/>", start, xml)
                e = [0]
                def end(m):
                    e[0] += 1
                    return f'<w:bookmarkEnd w:id="{e[0]}"/>'
                xml = re.sub(r"<w:bookmarkEnd\b[^>]*/>", end, xml)
                assert n[0] == e[0], (n, e)
                data = xml.encode("utf8")
            if not item.filename.endswith("/"):
                zout.writestr(item, data)
    shutil.move(tmp, path)

for p in sys.argv[1:]:
    fix(p)
    print("fixed", p)
