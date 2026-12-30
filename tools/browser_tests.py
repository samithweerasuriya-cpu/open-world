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


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("browser", choices=["chrome", "chromium", "firefox", "webkit"])
    parser.add_argument("--only", default="", help="names of test files, with commas")
    parser.add_argument("--version", default="", help="fail when the browser is another version")
    args = parser.parse_args()
    from playwright.sync_api import sync_playwright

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
            browser = getattr(p, args.browser).launch()
        print(args.browser, browser.version)
        if args.version and not browser.version.startswith(args.version + "."):
            print(f"FAIL expected version {args.version}")
            return 1
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.on("pageerror", lambda error: print("page:", error))
        only = f"&only={args.only}" if args.only else ""
        page.goto(f"http://{serve.HOST}:{PORT}/open-world/?test=1{only}")
        page.wait_for_function("window.testResults", timeout=MINUTES * 60_000)
        results = page.evaluate("window.testResults")
        browser.close()
    failed = [r for r in results if not r["ok"]]
    for r in failed:
        print("FAIL", r["name"], "\n", r["error"])
    print(f"{len(results) - len(failed)} of {len(results)} tests passed")
    return 1 if failed or not results else 0


if __name__ == "__main__":
    sys.exit(main())
