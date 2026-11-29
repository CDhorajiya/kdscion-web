#!/usr/bin/env python3
"""Rebuild sitemap.xml from the public HTML pages in the repo root.

Run after adding or removing pages:  python3 tools/build_sitemap.py
lastmod is each file's last git commit date (today for uncommitted files).
"""
import datetime, os, re, subprocess, urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = "https://kdscion.com/"

# Internal tools, tests, backups and pages kept out of search.
EXCLUDE = re.compile(
    r"^(admin-dashboard|order-brief|checkout|index-1|test-.*|.*-copy|.*backup.*|"
    r".*studio.*|skin-palette-all)\.html$")
INFO = {"bespokeboutique.html": 0.9, "foundermessage.html": 0.8,
        "contacthouse.html": 0.6, "queryforum.html": 0.6}

def tracked_html():
    out = subprocess.run(["git", "ls-files", "-z", "*.html"], cwd=ROOT,
                         capture_output=True, text=True, check=True).stdout
    return sorted(f for f in out.split("\0") if f and "/" not in f)

def lastmod(f):
    d = subprocess.run(["git", "log", "-1", "--format=%cs", "--", f], cwd=ROOT,
                       capture_output=True, text=True).stdout.strip()
    return d or datetime.date.today().isoformat()

def priority(f):
    if f == "index.html": return 1.0
    if f in INFO: return INFO[f]
    if f.startswith("pool-of-designs") or re.search(r"-(woman|men|girl)\.html$", f): return 0.8
    if "design variations" in f: return 0.5
    return 0.7  # product pages and the rest

def main():
    pages = [f for f in tracked_html()
             if os.path.exists(os.path.join(ROOT, f)) and not EXCLUDE.match(f)
             and "noindex" not in open(os.path.join(ROOT, f), errors="ignore").read(4000)]
    rows = []
    for f in sorted(pages, key=lambda f: (-priority(f), f)):
        loc = BASE if f == "index.html" else BASE + urllib.parse.quote(f)
        rows.append(f"  <url>\n    <loc>{loc}</loc>\n    <lastmod>{lastmod(f)}</lastmod>\n"
                    f"    <priority>{priority(f):.1f}</priority>\n  </url>")
    xml = ('<?xml version="1.0" encoding="UTF-8"?>\n'
           '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
           + "\n".join(rows) + "\n</urlset>\n")
    open(os.path.join(ROOT, "sitemap.xml"), "w").write(xml)
    print(f"sitemap.xml: {len(rows)} URLs")

if __name__ == "__main__":
    main()
