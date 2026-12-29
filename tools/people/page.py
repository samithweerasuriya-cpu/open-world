"""Runs convert.js in headless Chrome. page.run(repo, addons, source, job) returns what the job's module answers."""
import json
import subprocess
import tempfile
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ThreadingHTTPServer.request_queue_size = 64
PAGE = """<!doctype html><script type="importmap">{"imports": {"three": "/repo/lib/three.module.js", "addons/": "/addons/"}}</script>
<script type="module">
const send = (name, body) => fetch('/answer/' + name, { method: 'POST', body });
try { const job = await import('/repo/tools/people/job.js'); await job.default(send, JOB); await send('done', 'ok'); }
catch (e) { await send('done', String(e?.stack ?? e)); }
</script>"""


def run(chrome, repo, addons, source, job, wait=600):
    answers, done = {}, threading.Event()
    roots = {"repo": Path(repo), "addons": Path(addons), "source": Path(source)}

    class Handler(SimpleHTTPRequestHandler):
        extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript"}

        def log_message(self, *_):
            pass

        def do_GET(self):
            parts = unquote(urlsplit(self.path).path).strip("/").split("/", 1)
            if parts[0] in roots and len(parts) == 2:
                file = (roots[parts[0]] / parts[1]).resolve()
                if roots[parts[0]].resolve() in file.parents and file.is_file():
                    data, kind = file.read_bytes(), self.guess_type(str(file))
                else:
                    return self.send_error(404)
            elif parts == [""]:
                data, kind = PAGE.replace("JOB", json.dumps(job)).encode(), "text/html"
            else:
                return self.send_error(404)
            self.send_response(200)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_POST(self):
            answers[self.path.removeprefix("/answer/")] = self.rfile.read(int(self.headers["Content-Length"]))
            self.send_response(204)
            self.end_headers()
            if self.path == "/answer/done":
                done.set()

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
        page = subprocess.Popen([chrome, "--headless=new", f"--user-data-dir={profile}", "--no-first-run", f"http://127.0.0.1:{server.server_port}/"],
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        done.wait(wait)
        page.terminate()
        page.wait()
    server.shutdown()
    if answers.get("done") != b"ok":
        raise SystemExit(f"convert.js: {answers.get('done', b'no answer').decode()}")
    return answers
