"""Local server that mimics GitHub Pages: /open-world/ subpath, case-sensitive paths.

Listens on 127.0.0.1 only. Usage: python tools/serve.py [port]
"""
import functools
import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent.parent
HOST = "127.0.0.1"
PREFIX = "/open-world/"


def exact_case_exists(relative):
    """True when every path segment matches the name on disk, including case."""
    folder = ROOT
    for part in relative.split("/"):
        if not part:
            continue
        if part.startswith(".") or "\\" in part or ":" in part:
            return False
        if not folder.is_dir() or part not in os.listdir(folder):
            return False
        folder = folder / part
    return True


# A page asks for many files at once; the usual queue of 5 turns some of them away.
ThreadingHTTPServer.request_queue_size = 128


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".css": "text/css",
        ".html": "text/html",
        ".webmanifest": "application/manifest+json",
    }

    def send_head(self):
        parts = urlsplit(self.path)
        path = unquote(parts.path)
        if path in ("/", PREFIX.rstrip("/")):
            self.send_response(302)
            query = f"?{parts.query}" if parts.query else ""
            self.send_header("Location", PREFIX + query)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return None
        if path == "/favicon.ico":
            self.send_response(204)
            self.end_headers()
            return None
        if not path.startswith(PREFIX) or not exact_case_exists(path[len(PREFIX):]):
            self.send_error(404, "Not found (paths are case-sensitive, as on GitHub Pages)")
            return None
        self.path = "/" + self.path[len(PREFIX):]
        return super().send_head()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):
        if len(args) > 1 and str(args[1]).startswith(("4", "5")):
            super().log_message(fmt, *args)


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8123
    server = ThreadingHTTPServer((HOST, port), functools.partial(Handler, directory=str(ROOT)))
    print(f"Serving http://{HOST}:{port}{PREFIX}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
