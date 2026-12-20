#!/usr/bin/env python3
"""
Turn Firecrawl screenshots of Wikimedia Commons' full-screen viewer into
photo-round images.

    python3 scripts/crop-screenshot.py <firecrawl job export.json> [more.json ...]

Wikimedia rate-limits direct downloads from cloud machines, so each photo is
opened in Commons' own viewer (File:<name>#/media/File:<name>) and Firecrawl
returns a 1920x1080 screenshot of it. This script downloads each screenshot,
finds the photo inside the black viewer frame (above the caption bar), trims
the strip at the right where the viewer's buttons sit, and saves
images/<tag>.jpg at most 1400x900. Each op's tag is the image name, e.g. "B-03".
"""
import io
import json
import os
import subprocess
import sys

from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), "..")
MAX_W, MAX_H = 1400, 900
BUTTONS = 100  # px at the right edge where the viewer draws its buttons
LEFT_ARROW = 72  # px at the left edge where it draws the "previous" arrow


def frac(values, test):
    n = 0
    for v in values:
        if test(v):
            n += 1
    return n / max(1, len(values))


def crop(img):
    img = img.convert("RGB")
    W, H = img.size
    small = img.resize((W // 4, H // 4))  # profile on a quarter-size copy for speed
    w, h = small.size
    px = small.load()
    rows = [[px[x, y] for x in range(w)] for y in range(h)]

    def white(p):
        return min(p) >= 240

    def dark(p):
        return max(p) <= 30

    # The caption panel at the bottom is white across the full width. Find
    # its top on the full-size image: blurred caption text on the small copy
    # stops a scan from the bottom too early and lets the caption in.
    full = img.load()

    def white_row(y):
        n = sum(1 for x in range(0, W, 4) if min(full[x, y]) >= 240)
        return n / len(range(0, W, 4)) > 0.95

    bar = next((y for y in range(H // 2, H - 3) if all(white_row(y + k) for k in range(3))), H)
    bottom = max(1, (bar - 6) // 4)  # a few px above, past the panel's grey edge
    # Rows and columns that are mostly not the black frame.
    keep_w = w - BUTTONS // 4
    ys = [y for y in range(bottom) if frac(rows[y][:keep_w], lambda p: not dark(p)) > 0.2]
    if not ys:
        raise ValueError("no photo found in the screenshot")
    top, bot = ys[0], ys[-1] + 1
    xs = [x for x in range(w) if frac([rows[y][x] for y in range(top, bot)], lambda p: not dark(p)) > 0.2]
    left, right = xs[0], xs[-1] + 1
    right = min(right, keep_w)
    left = max(left, LEFT_ARROW // 4)
    box = (left * 4 + 2, top * 4 + 2, right * 4 - 2, bot * 4 - 2)
    return img.crop(box)


def main():
    done, failed = 0, []
    for path in sys.argv[1:]:
        data = json.load(open(path))
        if "export" in data:  # the tool's wrapper around the export file
            data = json.loads(data["export"]["content"])
        # job_status gives ops + data in step; an export gives rows whose
        # content is the scrape result as a JSON string
        rows = data.get("rows")
        if rows is not None:
            pairs = []
            for r in rows:
                try:
                    res = json.loads(r.get("content") or "{}")
                except ValueError:
                    res = {}
                pairs.append(({"tag": r.get("tag"), "status": r.get("status"), "error": r.get("error")}, res))
        else:
            results = data.get("data") or []
            pairs = [(op, results[i] if i < len(results) else {}) for i, op in enumerate(data.get("ops") or [])]
        for op, res in pairs:
            tag = op.get("tag")
            shot = (res or {}).get("screenshot")
            if not tag or not shot:
                failed.append(f"{tag}: no screenshot ({op.get('status')}, {op.get('error')})")
                continue
            out = os.path.join(ROOT, "images", f"{tag}.jpg")
            if os.path.exists(out):
                continue
            raw = subprocess.run(["curl", "-sfL", "--max-time", "60", shot], capture_output=True).stdout
            try:
                img = crop(Image.open(io.BytesIO(raw)))
                img.thumbnail((MAX_W, MAX_H), Image.LANCZOS)
                img.save(out, "JPEG", quality=82, optimize=True, progressive=True)
                done += 1
                print(f"{tag} {img.size[0]}x{img.size[1]}", flush=True)
            except Exception as e:
                failed.append(f"{tag}: {e}")
    print(f"saved {done}; {len(failed)} failed")
    for f in failed:
        print("FAILED", f)


if __name__ == "__main__":
    main()
