#!/usr/bin/env python3
"""Build the oddfox static site: wrap each page in src/pages with the shared
head, header and footer, add its JSON-LD, and write plain HTML to dist/.

No dependencies, no client framework. Run:  python3 build.py

Each page starts with one comment holding its settings as JSON:
  <!--page {"title": ..., "description": ..., "path": "/financing/term-loans",
            "crumbs": [["Financing", "/#products"]], "schema": {...}} -->
The FAQPage schema is generated from the page's visible FAQ, so the two
can never drift apart.
"""
import html
import json
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).parent
SRC = ROOT / "src"
DIST = ROOT / "dist"
SITE = "https://oddfox.ai"
UPDATED = "2026-11-30"
UPDATED_TEXT = "30 November 2026"

LOGO = (
    '<svg viewBox="0 0 32 32" aria-hidden="true">'
    '<path d="M3 3l8.5 7h9L29 3l-1.6 15.2L16 30 4.6 18.2z" fill="#ff5b14"/>'
    '<path d="M9.5 19.5L16 26.5l6.5-7L16 22.3z" fill="#fff4ea"/>'
    '<circle cx="11.6" cy="15.4" r="1.5" fill="#1a0d05"/>'
    '<circle cx="20.4" cy="15.4" r="1.5" fill="#1a0d05"/></svg>'
)
FAVICON = "data:image/svg+xml," + LOGO.replace('"', "'").replace("#", "%23").replace(
    ' aria-hidden=\'true\'', " xmlns='http://www.w3.org/2000/svg'")

NAV = [
    ("Revenue-based", "financing/revenue-based-financing"),
    ("Term loans", "financing/term-loans"),
    ("Lines of credit", "financing/line-of-credit"),
    ("Purchase financing", "financing/purchase-financing"),
    ("Restaurants", "industries/restaurants"),
    ("Home services", "industries/home-services"),
]

ORG = {
    "@type": "FinancialService",
    "@id": SITE + "/#org",
    "name": "oddfox",
    "url": SITE + "/",
    "logo": SITE + "/assets/logo.svg",
    "description": (
        "oddfox is a commercial financing broker for US small businesses. It matches "
        "one application to the right kind of financing (revenue-based financing, term "
        "loans, lines of credit or purchase financing) and then to a third-party funder. "
        "oddfox is not a lender."
    ),
    "areaServed": {"@type": "Country", "name": "United States"},
    "knowsAbout": [
        "revenue-based financing", "merchant cash advance", "small business term loans",
        "business lines of credit", "equipment financing",
    ],
}


def href(root, slug):
    """Mocks link to flat .html files; the live host serves the clean URL."""
    if slug.startswith("#"):
        return slug
    path, _, frag = slug.partition("#")
    page = (path or "index") + ".html"
    return root + page + ("#" + frag if frag else "")


def crumb_slug(path):
    slug = path.lstrip("/")
    return "index" + slug if slug.startswith("#") or not slug else slug


def header(root, current):
    links = "".join(
        f'<a href="{href(root, s)}"{" aria-current=page" if s == current else ""}>{t}</a>'
        for t, s in NAV
    )
    return f"""<div class="mock">Design mock · sample copy and illustrative numbers, not an offer of financing</div>
<header class="top"><div class="wrap">
<a class="logo" href="{href(root, 'index')}" aria-label="oddfox home">{LOGO}oddfox</a>
<nav class="nav" aria-label="Main">{links}</nav>
<a class="btn" href="{href(root, 'apply')}">Check your fit</a>
<details class="menu"><summary>Menu</summary><nav class="menu-list" aria-label="Mobile">{links}<a href="{href(root, 'apply')}">Check your fit →</a></nav></details>
</div></header>"""


def footer(root):
    def col(title, items):
        lis = "".join(f'<li><a href="{href(root, s)}">{t}</a></li>' for t, s in items)
        return f"<div><h4>{title}</h4><ul>{lis}</ul></div>"

    return f"""<footer class="foot band"><div class="wrap">
<div class="cols">
<div><a class="logo" href="{href(root, 'index')}">{LOGO}oddfox</a>
<p class="small" style="margin-top:14px;opacity:.8">A business financing broker. We pick the right kind of funding first, then the funder. We are paid by funders, never by you.</p></div>
{col("Financing", NAV[:4])}
{col("Industries", NAV[4:])}
{col("oddfox", [("How it works", "index#how"), ("How we're paid", "index#paid"), ("Check your fit", "apply"), ("Disclosures", "#legal")])}
</div>
<div class="legal" id="legal">
<p><b>oddfox is a commercial financing broker, not a lender.</b> We do not make credit decisions or fund loans or advances. Financing is provided by third-party funders, and the provider is named in your agreement. All financing is subject to the funder's review and approval. Rates, terms, amounts and availability vary by funder, state and business, and not every product is available in every state. Figures on this site are illustrative estimates, not offers.</p>
<p>Revenue-based financing and merchant cash advances are purchases of future receivables, not loans. A factor rate is not an interest rate or an APR. Estimated APRs shown here are calculated from an assumed payment schedule and will differ from any disclosure you receive.</p>
<p>Financing is for business purposes only and not for personal, family or household use. Where state law requires a commercial financing disclosure (for example California and New York), the funder or oddfox will give it to you before you sign. State licensing and registration details: [to be published before launch].</p>
<p>© 2026 oddfox. Nothing on this site is tax, legal or accounting advice.</p>
</div></div></footer>"""


def faq_schema(body):
    sec = re.search(r'<section[^>]*class="[^"]*\bfaq\b[^"]*"[^>]*>(.*?)</section>', body, re.S)
    if not sec:
        return None
    items = []
    for q, a in re.findall(r"<summary>(.*?)</summary>(.*?)</details>", sec.group(1), re.S):
        text = lambda s: html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", s))).strip()
        items.append({"@type": "Question", "name": text(q),
                      "acceptedAnswer": {"@type": "Answer", "text": text(a)}})
    return {"@type": "FAQPage", "mainEntity": items} if items else None


def build_page(src):
    raw = src.read_text()
    m = re.match(r"\s*<!--page\s+(\{.*?\})\s*-->\s*", raw, re.S)
    meta = json.loads(m.group(1))
    body = raw[m.end():]
    rel = src.relative_to(SRC / "pages")
    depth = len(rel.parts) - 1
    root = "../" * depth
    slug = str(rel.with_suffix(""))
    path = meta["path"]
    url = SITE + path

    graph = [ORG, {
        "@type": "WebPage", "@id": url, "url": url, "name": meta["title"],
        "description": meta["description"], "dateModified": UPDATED,
        "publisher": {"@id": SITE + "/#org"}, "inLanguage": "en-US",
    }]
    if meta.get("crumbs") is not None:
        trail = [["Home", "/"]] + meta["crumbs"] + [[meta["h1"], path]]
        graph.append({"@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": i + 1, "name": n, "item": SITE + p}
            for i, (n, p) in enumerate(trail)]})
    if meta.get("schema"):
        s = dict(meta["schema"])
        s.setdefault("url", url)
        s.setdefault("provider", {"@id": SITE + "/#org"})
        graph.append(s)
    faq = faq_schema(body)
    if faq:
        graph.append(faq)
    ld = json.dumps({"@context": "https://schema.org", "@graph": graph}, indent=1)

    crumbs = ""
    if meta.get("crumbs") is not None:
        parts = [f'<a href="{href(root, "index")}">Home</a>'] + [
            f'<a href="{href(root, crumb_slug(p))}">{n}</a>' for n, p in meta["crumbs"]]
        crumbs = f'<nav class="crumbs" aria-label="Breadcrumb">{" / ".join(parts)}</nav>'

    body = (body.replace("{{root}}", root).replace("{{crumbs}}", crumbs)
            .replace("{{updated}}", UPDATED_TEXT))
    body = re.sub(r'(href|action)="@([a-z0-9/#-]*)"',
                  lambda mm: f'{mm.group(1)}="{href(root, mm.group(2))}"', body)

    title = html.escape(meta["title"])
    desc = html.escape(meta["description"])
    out = f"""<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title>
<meta name="description" content="{desc}">
<link rel="canonical" href="{url}">
<meta property="og:type" content="website"><meta property="og:site_name" content="oddfox">
<meta property="og:title" content="{title}"><meta property="og:description" content="{desc}"><meta property="og:url" content="{url}">
<meta name="twitter:card" content="summary">
<meta name="theme-color" content="#ff5b14">
<link rel="icon" href="{FAVICON}">
<link rel="stylesheet" href="{root}assets/site.css">
<script type="application/ld+json">
{ld}
</script>
</head><body>
{header(root, slug)}
<main id="main">
{body.strip()}
</main>
{footer(root)}
</body></html>
"""
    dest = DIST / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(out)
    return dest


def main():
    if DIST.exists():
        shutil.rmtree(DIST)
    shutil.copytree(SRC / "assets", DIST / "assets")
    (DIST / "assets" / "logo.svg").write_text(
        LOGO.replace(' aria-hidden="true"', ' xmlns="http://www.w3.org/2000/svg"'))
    for src in sorted((SRC / "pages").rglob("*.html")):
        print("built", build_page(src).relative_to(ROOT))


if __name__ == "__main__":
    main()
