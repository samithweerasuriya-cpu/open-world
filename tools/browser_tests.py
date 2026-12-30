"""Runs the in-browser tests with Playwright, as the workflow in .github does. Not needed to play or to develop.

    python tools/browser_tests.py chrome|chromium|firefox|webkit [--only world,roads] [--version 138]
"""
import argparse
import functools
import sys
import threading
from http.server import ThreadingHTTPServer

import serve

PORT = 8124
MINUTES = 30
BEGIN = 3  # minutes for the tests to begin; a browser without 3D graphics never does


def tell(text):
    """A line that GitHub shows on the page of the run, where nobody has to log in to read it."""
    print("::error::" + text.replace("%", "%25").replace("\r", "").replace("\n", "%0A"))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("browser", choices=["chrome", "chromium", "firefox", "webkit"])
    parser.add_argument("--only", default="", help="names of test files, with commas")
    parser.add_argument("--version", default="", help="fail when the browser is another version")
    args = parser.parse_args()
    from playwright.sync_api import TimeoutError as Late, sync_playwright

    server = ThreadingHTTPServer((serve.HOST, PORT), functools.partial(serve.Handler, directory=str(serve.ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as p:
        if args.browser in ("chrome", "chromium"):
            # No graphics chip there: draw in software.
            options = {"args": ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required"]}
            if args.browser == "chrome":
                options["channel"] = "chrome"
            browser = p.chromium.launch(**options)
        else:
            options = {}
            if args.browser == "firefox":
                # Without a window Firefox finds no WebGL 2 on a machine without a graphics chip, so it gets one, on a screen
                # in memory (xvfb-run in the workflow), and may draw in software.
                options = {"headless": False, "firefox_user_prefs": {"webgl.force-enabled": True, "webgl.disabled": False, "webgl.forbid-software": False}}
            browser = getattr(p, args.browser).launch(**options)
        print(args.browser, browser.version)
        if args.version and not browser.version.startswith(args.version + "."):
            print(f"FAIL expected version {args.version}")
            return 1
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.on("pageerror", lambda error: print("page:", error))
        only = f"&only={args.only}" if args.only else ""
        page.goto(f"http://{serve.HOST}:{PORT}/open-world/?test=1{only}")
        stuck = ""
        try:
            page.wait_for_function("window.testProgress || window.testResults", timeout=BEGIN * 60_000)
            page.wait_for_function("window.testResults", timeout=MINUTES * 60_000)
        except Late:
            stuck = page.evaluate("window.testProgress?.now ?? 'the tests never began: ' + document.body.innerText.slice(0, 300)")
        results = page.evaluate("window.testResults ?? window.testProgress?.results ?? []")
        browser.close()
    failed = [r for r in results if not r["ok"]]
    for r in failed:
        print("FAIL", r["name"], "\n", r["error"])
        tell(f"{r['name']}: {r['error'].splitlines()[0]}")
    skipped = [r for r in results if r.get("skipped")]
    for r in skipped:
        print("skipped", r["name"], "-", r["skipped"])
    for r in sorted(results, key=lambda r: -r["ms"])[:10]:
        print(f"{r['ms'] / 1000:7.1f} s  {r['name']}")
    if stuck:
        tell(f"not finished in time, after {len(results)} tests, at: {stuck}")
    print(f"{len(results) - len(failed) - len(skipped)} of {len(results)} tests passed, {len(skipped)} skipped")
    return 1 if failed or stuck or not results else 0


if __name__ == "__main__":
    sys.exit(main())
