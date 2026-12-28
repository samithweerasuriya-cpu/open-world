"""Round L: save pictures of the light test, and of the game as it looks today.

Usage: python tools/light_pictures.py <folder> [--only webgl,game] [--port 8132]
`game` is all four quality levels; `game-low` is one. Each runs in a Chrome of its own, without a window. Says nothing about speed: use time_light.py for that.
"""
import argparse
import functools
import json
import re
import subprocess
import tempfile
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import serve
from time_light import CHROME, PAGE

LEVELS = ("low", "medium", "high", "ultra")


def file_name(name):
    """`webgl/clear/all good, SMAA` becomes `webgl/clear/all-good-smaa.jpg`."""
    return "/".join(re.sub(r"[^a-z0-9]+", "-", part.lower()).strip("-") for part in name.split("/")) + ".jpg"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("out", type=Path)
    parser.add_argument("--only", default="webgl,game")
    parser.add_argument("--port", type=int, default=8132)
    options = parser.parse_args()
    finished = threading.Semaphore(0)

    class Handler(serve.Handler):
        # Reuse connections: one per file, for several pages at once, is more than Windows accepts.
        protocol_version = "HTTP/1.1"

        def do_POST(self):
            body = self.rfile.read(int(self.headers["Content-Length"]))
            url = urlsplit(self.path)
            if url.path.endswith("/picture"):
                target = options.out / file_name(parse_qs(url.query)["name"][0])
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(body)
            else:
                report = json.loads(body)
                print(report["version"], report.get("backend"), report.get("chip"), report.get("error", ""))
                for p in report.get("pictures", []):
                    print(" ", "ok      " if p["steady"] else "UNSTEADY", p["name"], p["size"],
                          "mean", p["mean"], "apart", p["apart"], "tries", p["tries"], flush=True)
                finished.release()
            self.send_response(200)
            self.send_header("Content-Length", "0")
            self.end_headers()

        def handle(self):
            try:
                super().handle()
            except ConnectionResetError:
                pass  # the browser closed a connection it no longer needed

        def log_message(self, *args):
            pass

    ThreadingHTTPServer.request_queue_size = 128  # may wait for an answer; usually 5
    server = ThreadingHTTPServer((serve.HOST, options.port), functools.partial(Handler, directory=str(serve.ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    versions = [v for name in options.only.split(",") for v in ([f"game-{level}" for level in LEVELS] if name == "game" else [name])]
    with tempfile.TemporaryDirectory(prefix="light-pictures-", ignore_cleanup_errors=True) as profiles:
        # All at once: pictures do not depend on speed, and each waits until two recordings agree.
        browsers = []
        for version in versions:
            query = f"pictures={version}" if version.startswith("game") else "pictures=corner&size=1920x1080&still=1"
            browsers.append(subprocess.Popen([
                CHROME, "--headless=new", f"--user-data-dir={Path(profiles) / version}", "--no-first-run",
                "--window-size=1920,1080", "--force-device-scale-factor=1",
                f"http://{serve.HOST}:{options.port}{PAGE}?{query}&panel=0"],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
        for _ in versions:
            if not finished.acquire(timeout=300):
                print("A version gave no answer in 5 minutes")
                break
        for chrome in browsers:
            chrome.terminate()
            chrome.wait()
    server.shutdown()


if __name__ == "__main__":
    main()
