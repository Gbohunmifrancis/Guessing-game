#!/usr/bin/env python3
"""
Build the photo rounds from manifests of Wikimedia Commons files.

A manifest is a JSON array of rows, one per photo round:
  {"letter": "B", "difficulty": "T", "prompt": "Which landmark is this?",
   "answer": "Borobudur", "funFact": "...",
   "page": "https://commons.wikimedia.org/wiki/File:...",
   "contentUrl": "https://upload.wikimedia.org/wikipedia/commons/8/8c/...",
   "width": 2816, "licence": "CC BY-SA 3.0", "author": "..."}
The Commons details come from scripts/commons-meta.py, which reads each
file page as scraped by Firecrawl.

    python3 scripts/build-photos.py check    manifest.json [more.json ...]
    python3 scripts/build-photos.py download manifest.json [more.json ...]
    python3 scripts/build-photos.py write    manifest.json [more.json ...]

check     validates the rows.
download  fetches each image to images/<letter>-<nn>.jpg, one at a time, with
          a pause between requests and backoff when Wikimedia says to slow down.
          Images already downloaded are skipped, so it can be re-run.
write     writes data/photos.js and images/CREDITS.md.
"""
import io
import json
import os
import re
import subprocess
import sys
import time
import urllib.parse

ROOT = os.path.join(os.path.dirname(__file__), "..")
# Wikimedia's robot policy asks every script to name a contact.
UA = "LetterTrivia/1.0 (https://github.com/gbohunmifrancis/guessing-game; offline party quiz photo fetch)"
FREE = re.compile(r"^(public domain|cc0|cc by(-sa)? \d\.\d)$", re.I)
MAX_W, MAX_H = 1400, 900
THUMB = 1280  # a standard Wikimedia thumbnail width


def load(paths):
    rows = []
    for p in paths:
        rows.extend(json.load(open(p)))
    rows.sort(key=lambda r: r["letter"])
    # Number the photos within each letter in manifest order.
    count = {}
    for r in rows:
        count[r["letter"]] = count.get(r["letter"], 0) + 1
        r["file"] = f"images/{r['letter']}-{count[r['letter']]:02d}.jpg"
    return rows


def fold(s):
    import unicodedata

    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn").lower()


def check(rows):
    problems = []
    seen = set()
    for r in rows:
        w = f"{r.get('letter')} {r.get('answer')}"
        for k in ("letter", "difficulty", "prompt", "answer", "funFact", "page", "contentUrl", "licence", "author"):
            if not str(r.get(k, "")).strip():
                problems.append(f"{w}: missing {k}")
        if r.get("difficulty") not in ("M", "T"):
            problems.append(f"{w}: difficulty must be M or T")
        a = fold(r.get("answer", ""))
        if not a.lstrip("'\"").startswith(r.get("letter", "?").lower()):
            problems.append(f"{w}: answer does not start with its letter")
        if a.startswith("the "):
            problems.append(f"{w}: answer starts with 'The'")
        if (r.get("letter"), a) in seen:
            problems.append(f"{w}: answer repeated")
        seen.add((r.get("letter"), a))
        words = [x for x in re.split(r"[^a-z0-9']+", a) if len(x) >= 4]
        if any(re.search(rf"\b{re.escape(x)}\b", fold(r.get("prompt", ""))) for x in words):
            problems.append(f"{w}: prompt gives the answer away")
        if not FREE.match(r.get("licence", "")):
            problems.append(f"{w}: licence not allowed ({r.get('licence')})")
        if not str(r.get("contentUrl", "")).startswith("https://upload.wikimedia.org/wikipedia/commons/"):
            problems.append(f"{w}: contentUrl is not a Commons file")
        if re.search(r"\.(tiff?|gif|webm|ogv|pdf|djvu)$", r.get("contentUrl", ""), re.I):
            problems.append(f"{w}: file type not usable")
        if len(r.get("funFact", "")) > 220:
            problems.append(f"{w}: fun fact over 220 characters")
    letters = {}
    for r in rows:
        letters[r["letter"]] = letters.get(r["letter"], 0) + 1
    for L, n in sorted(letters.items()):
        print(f"{L}: {n} photos")
    for p in problems:
        print("PROBLEM", p)
    print(f"{len(problems)} problem(s)" if problems else "OK")
    return not problems


def image_url(r):
    url = r["contentUrl"].split("?")[0]
    name = url.rsplit("/", 1)[1]
    is_svg = name.lower().endswith(".svg")
    if is_svg or int(r.get("width") or 0) > THUMB:
        thumb = url.replace("/wikipedia/commons/", "/wikipedia/commons/thumb/", 1)
        return f"{thumb}/{THUMB}px-{name}" + (".png" if is_svg else "")
    return url


def fetch(url):
    """Download politely: back off when Wikimedia answers 429."""
    for attempt in range(6):
        out = subprocess.run(
            ["curl", "-sL", "--max-time", "90", "-A", UA, "-w", "\n%{http_code} %{content_type}", url],
            capture_output=True,
        )
        body, _, status = out.stdout.rpartition(b"\n")
        code, _, ctype = status.decode().partition(" ")
        if code == "200" and ctype.startswith("image/"):
            return body
        wait = 30 * (attempt + 1)
        print(f"  HTTP {code} ({ctype}); waiting {wait}s", flush=True)
        time.sleep(wait)
    raise RuntimeError(f"gave up on {url}")


def download(rows):
    from PIL import Image

    failed = []
    for r in rows:
        out = os.path.join(ROOT, r["file"])
        if os.path.exists(out):
            continue
        url = image_url(r)
        print(f"{r['file']}  {r['answer']}", flush=True)
        try:
            raw = fetch(url)
            img = Image.open(io.BytesIO(raw))
            if img.mode in ("RGBA", "LA", "P"):
                img = img.convert("RGBA")
                bg = Image.new("RGBA", img.size, (255, 255, 255, 255))
                img = Image.alpha_composite(bg, img)
            img = img.convert("RGB")
            img.thumbnail((MAX_W, MAX_H), Image.LANCZOS)
            os.makedirs(os.path.dirname(out), exist_ok=True)
            img.save(out, "JPEG", quality=80, optimize=True, progressive=True)
        except Exception as e:  # keep going; report at the end
            print(f"  FAILED: {e}", flush=True)
            failed.append(r["file"])
        time.sleep(4)
    print(f"{len(failed)} failed: {failed}" if failed else "All downloaded.")


def credit(r):
    lic = r["licence"]
    return f"{r['author']}, {lic}, Wikimedia Commons"


def js(s):
    return json.dumps(s, ensure_ascii=False)


def write(rows):
    missing = [r["file"] for r in rows if not os.path.exists(os.path.join(ROOT, r["file"]))]
    if missing:
        raise SystemExit(f"not downloaded yet: {missing}")
    lines = [
        "// Photo rounds: freely licensed photos from Wikimedia Commons, saved in images/.",
        "// Built by scripts/build-photos.py. Row format: [difficulty, image, prompt, answer, funFact, credit]",
    ]
    by_letter = {}
    for r in rows:
        by_letter.setdefault(r["letter"], []).append(r)
    for L in sorted(by_letter):
        lines.append(f"LT_addPhotos({js(L)}, [")
        items = [
            "  [" + ", ".join(js(x) for x in (r["difficulty"], r["file"], r["prompt"], r["answer"], r["funFact"], credit(r))) + "]"
            for r in by_letter[L]
        ]
        lines.append(",\n".join(items))
        lines.append("]);")
    open(os.path.join(ROOT, "data/photos.js"), "w").write("\n".join(lines) + "\n")

    md = [
        "# Photo credits",
        "",
        "Every photo round uses a freely licensed image from Wikimedia Commons, resized",
        "and saved here so the game works offline. Each is credited on screen after the",
        "answer is revealed. CC BY and CC BY-SA images are used under those licences;",
        "the resized copies are shared under the same licence as the original.",
        "",
        "| Image | Shows | Author | Licence | Source |",
        "| --- | --- | --- | --- | --- |",
    ]
    for r in rows:
        md.append(
            f"| {os.path.basename(r['file'])} | {r['answer']} | {r['author'].replace('|', '/')} | {r['licence']} | {r['page']} |"
        )
    open(os.path.join(ROOT, "images/CREDITS.md"), "w").write("\n".join(md) + "\n")
    print(f"Wrote data/photos.js and images/CREDITS.md ({len(rows)} photos).")


def main():
    if len(sys.argv) < 3 or sys.argv[1] not in ("check", "download", "write"):
        raise SystemExit(__doc__)
    rows = load(sys.argv[2:])
    if sys.argv[1] == "check":
        sys.exit(0 if check(rows) else 1)
    if not check(rows):
        raise SystemExit("fix the problems first")
    download(rows) if sys.argv[1] == "download" else write(rows)


if __name__ == "__main__":
    main()
