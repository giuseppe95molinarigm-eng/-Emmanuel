"""Generate recipe photos with Replicate (FLUX 1.1 Pro).
Usage: python3 design/gen_photos.py <salad|paleo> [title ...]
The API key is injected by the network proxy; no key is read here.
Existing photos are skipped, so the script can be re-run safely."""
import json, os, re, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STYLE = {
    "salad": "on a light beige textured stone surface with a natural linen napkin, in a white rustic speckled handmade ceramic bowl",
    "paleo": "on a warm rustic wooden table with a natural linen napkin, in a cream speckled stoneware bowl or dish",
}
BASE = ("Professional editorial cookbook food photograph of {dish}, {style}. "
        "Soft natural window daylight from the side, shallow depth of field, three-quarter angle from slightly above, the dish centered in the frame, "
        "fresh appetizing realistic food, a few fresh herbs and ingredients scattered around, "
        "calm warm neutral color palette, high detail. No text, no people, no hands, no logos.")
API = "https://api.replicate.com/v1/models/black-forest-labs/flux-1.1-pro-ultra/predictions"
HDR = {"Authorization": "Bearer proxy-injected", "Content-Type": "application/json", "Prefer": "wait", "User-Agent": "cookbook-photo-builder/1.0"}

def slug(s):
    s = re.sub(r'["“”]', "", s.lower())
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")

def call(url, data=None):
    req = urllib.request.Request(url, data=json.dumps(data).encode() if data else None, headers=HDR)
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)

def gen(book, title, info, outdir):
    out = os.path.join(outdir, slug(title) + ".jpg")
    if os.path.exists(out):
        return f"skip {title}"
    prompt = BASE.format(dish=info["photo"], style=STYLE[book])
    for attempt in range(4):
        try:
            p = call(API, {"input": {"prompt": prompt, "aspect_ratio": "3:2", "output_format": "jpg",
                                     "safety_tolerance": 2, "raw": False}})
            while p["status"] not in ("succeeded", "failed", "canceled"):
                time.sleep(2)
                p = call(p["urls"]["get"])
            if p["status"] != "succeeded":
                raise RuntimeError(p.get("error"))
            url = p["output"] if isinstance(p["output"], str) else p["output"][0]
            req = urllib.request.Request(url, headers={"User-Agent": HDR["User-Agent"]})
            with urllib.request.urlopen(req, timeout=120) as r, open(out, "wb") as f:
                f.write(r.read())
            return f"ok {title}"
        except Exception as e:
            err = e
            time.sleep(5 * (attempt + 1))
    return f"FAIL {title}: {err}"

if __name__ == "__main__":
    book = sys.argv[1]
    data = json.load(open(os.path.join(ROOT, "design", f"{book}-recipes.json")))
    only = sys.argv[2:]
    outdir = os.path.join(ROOT, "design", "photos", book)
    os.makedirs(outdir, exist_ok=True)
    items = [(t, d) for t, d in data.items() if not only or t in only]
    with ThreadPoolExecutor(4) as ex:
        for r in ex.map(lambda x: gen(book, x[0], x[1], outdir), items):
            print(r, flush=True)
