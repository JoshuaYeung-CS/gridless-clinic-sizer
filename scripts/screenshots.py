#!/usr/bin/env python3
"""Render the page headlessly and save screenshots to docs/img/.

Needs a Python with Playwright and its Chromium installed. No server is started: every request
to http://sizer.local/ is answered straight from the docs/ folder, so this also works where
binding a local port is not allowed.

    python3 scripts/screenshots.py
"""
from __future__ import annotations

import mimetypes
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
OUT = DOCS / "img"
BASE = "http://sizer.local/"


def serve(route):
    rel = route.request.url[len(BASE):].split("?")[0] or "index.html"
    path = (DOCS / rel).resolve()
    if DOCS not in path.parents and path != DOCS or not path.is_file():
        route.fulfill(status=404, body="not found")
        return
    ctype = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    if path.suffix == ".js":
        ctype = "text/javascript"
    route.fulfill(status=200, body=path.read_bytes(), headers={"content-type": ctype})


def shoot(browser, name, viewport, scheme="light", full=True, before=None):
    ctx = browser.new_context(viewport=viewport, device_scale_factor=2, color_scheme=scheme)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: m.type == "error" and errors.append(m.text))
    page.route(BASE + "**", serve)
    page.goto(BASE + "index.html")
    page.wait_for_function("document.querySelector('#status').textContent.includes('simulated days')", timeout=60000)
    if before:
        before(page)
    page.screenshot(path=str(OUT / name), full_page=full)
    status = page.text_content("#status")
    headline = page.inner_text("#headline")
    ctx.close()
    if errors:
        raise SystemExit(f"{name}: page errors: {errors}")
    print(f"{name}: {status}")
    return headline


def run_sweep(page):
    page.click("#sweep")
    page.wait_for_function(
        "document.querySelectorAll('#sweep-table tbody tr').length === 4"
        " && !document.querySelector('#sweep').disabled",
        timeout=120000,
    )


def main() -> int:
    OUT.mkdir(exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch()
        headline = shoot(b, "desktop.png", {"width": 1440, "height": 900}, before=run_sweep)
        shoot(b, "desktop-top.png", {"width": 1440, "height": 900}, full=False)
        shoot(b, "dark.png", {"width": 1440, "height": 900}, scheme="dark", full=False)
        shoot(b, "mobile.png", {"width": 390, "height": 844}, full=False)
        b.close()
    print("headline tiles:", " | ".join(headline.split("\n")))
    return 0


if __name__ == "__main__":
    sys.exit(main())
