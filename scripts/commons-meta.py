#!/usr/bin/env python3
"""
Read a Wikimedia Commons file page, as scraped by Firecrawl (the saved JSON
result with "markdown" and "metadata"), and print what a photo round needs:

    python3 scripts/commons-meta.py <firecrawl-result.json>

Prints one line of JSON: the original image URL, its size, the licence (short
name and URL), the author, and whether the licence is free enough to use
(public domain, CC0, CC BY or CC BY-SA).
"""
import json
import re
import sys


def short_licence(url, markdown):
    """The licence the page's own text states. The page's structured data
    often says "public domain" for files that are really CC licensed, so the
    visible licence text wins and the structured data is only a last resort."""
    md = re.sub(r"[*_]", "", markdown or "")  # licence text is often in bold
    m = re.search(r"creativecommons\.org/licenses/(by(?:-sa)?)/(\d\.\d)", md, re.I)
    if m:
        return f"CC {m.group(1).upper()} {m.group(2)}"
    if re.search(r"creativecommons\.org/publicdomain/zero", md, re.I):
        return "CC0"
    if re.search(r"(is|are) in the public domain|released into the public domain|public domain (in|because|worldwide)", md, re.I):
        return "Public domain"
    if re.search(r"creativecommons\.org/licenses/", md, re.I):
        return "Other CC (not allowed)"
    u = (url or "").lower()
    m = re.search(r"creativecommons\.org/licenses/(by(?:-sa)?)/(\d\.\d)", u)
    if m:
        return f"CC {m.group(1).upper()} {m.group(2)}"
    return ""


def plain(s):
    s = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", s)  # images
    s = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", s)  # links
    s = re.sub(r"[*_`\\]", "", s)
    return re.sub(r"\s+", " ", s).strip(" |")


def main():
    data = json.load(open(sys.argv[1]))
    md = data.get("markdown", "")
    meta = data.get("metadata", {})
    ld = meta.get("jsonLd") or []
    if isinstance(ld, dict):
        ld = [ld]
    obj = next((x for x in ld if x.get("@type") == "ImageObject"), {})
    content = (obj.get("contentUrl") or "").split("?")[0]
    author = ""
    m = re.search(r"\|\s*Author\s*\|([^\n]*)", md)
    if m:
        author = plain(m.group(1))
    if len(author) > 80:
        author = author[:77].rstrip() + "..."
    licence = short_licence(obj.get("license"), md)
    free = bool(re.match(r"^(public domain|cc0|cc by(-sa)? )", licence.lower()))

    def px(v):
        m = re.match(r"(\d+)", str(v or ""))
        return int(m.group(1)) if m else 0

    print(
        json.dumps(
            {
                "page": meta.get("sourceURL") or meta.get("url"),
                "contentUrl": content,
                "width": px(obj.get("width")),
                "height": px(obj.get("height")),
                "licence": licence,
                "licenceUrl": obj.get("license"),
                "author": author or "Unknown author",
                "free": free,
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
