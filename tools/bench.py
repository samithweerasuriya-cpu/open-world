"""Times the game's own benchmark in a visible Chrome window and checks it against the limits in CLAUDE.md.

Usage: python tools/bench.py [result.json] [--levels low,medium,high,ultra] [--runs plain,load,night,moon,fast]
       [--loads 3] [--size 1920x1080 | --size window] [--seconds 20] [--port 8131] [--headless]

plain: normal route, once. load: with load=1, --loads times, judged by the median.
night: the same at 22:00 in a storm. moon: at 22:00 under a clear sky, with shadows. fast: route=fast, once.
chase, chasenight: as load and night with the police after the player at the highest level; only when asked for.
Every run is a fresh page, one after another, levels in turn. --size window renders what a player with a
maximised window gets, display scaling included; the limits are for 1920x1080, so nothing is judged then.
Leave the laptop alone while it runs: it stops when the window is covered or the power changes.
An earlier result at the same path is kept as *.previous.json, and draw calls and triangles are compared
with it. --seconds other than 20 and --headless only tries the script out: its times mean nothing and are not judged.
Exit code: 0 all passed, 1 a limit missed, 2 stopped early.
"""
import argparse
import json
import statistics
import subprocess
import sys
import tempfile
import threading
import time
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

import serve
from time_light import CHROME, keep_screen_on, power, raise_window

LEVELS = ("phone", "low", "medium", "high", "ultra")
RUNS = {"plain": "", "load": "&load=1", "night": "&load=1&time=22&weather=storm", "moon": "&load=1&time=22&weather=clear", "chase": "&load=1&chase=1", "chasenight": "&load=1&chase=1&time=22&weather=storm", "fast": "&route=fast"}
FULL_RATE = 59.5  # fps that count as 60
LOADED = ("load", "night", "moon", "chase", "chasenight")
COUNTS = ("maxDrawCalls", "maxTriangles")
COUNT_CHANGE = 0.05  # share that is worth a warning
SETTLE = 15  # seconds on an empty page first: Chrome is still busy with its own start and drops frames
SILENCE = 120  # seconds without a result before giving up

JOB = b"""<script type="module">
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const send = (data) => fetch('/open-world/_result', { method: 'POST', body: JSON.stringify(data) });
try {
  const end = performance.now() + 60000;
  while (!window.openWorld?.world) { if (performance.now() > end) throw new Error('game did not start'); await wait(200); }
  const last = performance.now() + 120000;
  const text = () => document.querySelector('#overlay .panel pre')?.textContent ?? '';
  while (!text().startsWith('{')) { if (performance.now() > last) throw new Error('benchmark did not end'); await wait(500); }
  const bench = JSON.parse(text()).results[0];
  let frames = 0; const from = performance.now();
  while (performance.now() - from < 1000) { await new Promise(requestAnimationFrame); frames++; }
  const info = document.createElement('canvas').getContext('webgl2');
  const name = info.getExtension('WEBGL_debug_renderer_info');
  await send({ bench, frames, gpu: name && info.getParameter(name.UNMASKED_RENDERER_WEBGL),
    window: [innerWidth, innerHeight], pixelRatio: devicePixelRatio });
} catch (e) { await send({ error: String(e?.stack ?? e) }); }
const next = await (await fetch('/open-world/_next')).text();
if (next) location.href = '/open-world/' + next;
</script></body>"""


def address(quality, kind, size="1920x1080", seconds=20):
    fixed = "" if size == "window" else f"&size={size}"
    return f"?debug=1&bench=1&quality={quality}{fixed}&seconds={seconds}{RUNS[kind]}"


def plan(levels, kinds, loads, size, seconds=20):
    """Every second round backwards, so a slow drift hits all levels alike."""
    jobs = []
    for kind in kinds:
        for i in range(loads if kind in LOADED else 1):
            for level in levels if i % 2 == 0 else levels[::-1]:
                jobs.append({"level": level, "kind": kind, "query": address(level, kind, size, seconds)})
    return jobs


def line(result):
    if "error" in result:
        return result["error"]
    b = result["bench"]
    return (f"{b['render']}  {b['fps']} fps, worst frame {b['worstFrameMs']} ms, over 20 ms: {b['framesOver20Ms']}, "
            f"GPU p95 {b['gpuMs']['p95']}, CPU p95 {b['cpuMs']['p95']}")


def run(jobs, port=8131, headless=False, save=lambda results: None):
    """Runs every job on a fresh page. A job is a dict with `query`; `files` may replace served files
    by path. Returns the results so far, and why it stopped early or None."""
    results, state = [], {"at": 0, "stop": None}
    finished, alive = threading.Event(), threading.Event()
    plugged = power()["plugged_in"]

    class Handler(serve.Handler):
        def reply(self, body, kind="text/plain"):
            self.send_response(200)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            path = urlsplit(self.path).path
            over = finished.is_set() or state["at"] >= len(jobs)
            if path == serve.PREFIX + "_start":
                go = f"<script>setTimeout(() => location.replace('{serve.PREFIX}{jobs[0]['query']}'), {SETTLE * 1000})</script>"
                return self.reply(go.encode(), "text/html")
            if path == serve.PREFIX + "_next":
                return self.reply(b"" if over else jobs[state["at"]]["query"].encode())
            if over:
                return self.reply(b"<p>Finished.</p>", "text/html")
            files = jobs[state["at"]].get("files", {})
            name = path[len(serve.PREFIX):]
            if name in files:
                return self.reply(files[name], self.guess_type(name))
            if name == "":
                page = (serve.ROOT / "index.html").read_bytes()
                return self.reply(page.replace(b"</body>", JOB), "text/html")
            super().do_GET()

        def do_POST(self):
            result = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            job = {k: v for k, v in jobs[state["at"]].items() if k != "files"}
            result.update(job, power=power())
            results.append(result)
            save(results)
            state["at"] += 1
            alive.set()
            print(f"{state['at']}/{len(jobs)} {job['level']} {job['kind']} {job.get('version', '')}: {line(result)}", flush=True)
            if "error" in result:
                state["stop"] = "the page reported an error"
            elif result["bench"]["interruptions"] or (result["frames"] < 50 and not headless):
                state["stop"] = "the window was covered, or Chrome was not drawing at full rate"
            elif result["power"]["plugged_in"] != plugged:
                state["stop"] = "the power state changed"
            if state["stop"] or state["at"] >= len(jobs):
                finished.set()
            self.reply(b"")

        def handle(self):
            try:
                super().handle()
            except (ConnectionResetError, ConnectionAbortedError):
                pass

    keep_screen_on()
    ThreadingHTTPServer.request_queue_size = 128
    server = ThreadingHTTPServer((serve.HOST, port), lambda *a: Handler(*a, directory=str(serve.ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with tempfile.TemporaryDirectory(prefix="open-world-bench-", ignore_cleanup_errors=True) as profile:
        view = ["--headless=new", "--window-size=1920,1080"] if headless else ["--start-maximized", "--new-window"]
        chrome = subprocess.Popen(
            [CHROME, *view, f"--user-data-dir={profile}", "--no-first-run", "--no-default-browser-check",
             "--autoplay-policy=no-user-gesture-required",  # the benchmark starts without a click, and sound must be in it
             f"http://{serve.HOST}:{port}{serve.PREFIX}_start"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        raised, heard = headless, time.monotonic()
        while not finished.wait(1):
            raised = raised or raise_window(chrome)
            if alive.is_set():
                alive.clear()
                heard = time.monotonic()
            if chrome.poll() is not None:
                state["stop"] = "Chrome was closed"
                break
            if time.monotonic() - heard > SILENCE:
                state["stop"] = f"no result for {SILENCE} seconds: window covered?"
                break
        chrome.terminate()
        chrome.wait()
    server.shutdown()
    server.server_close()
    return results, state["stop"]


def checks(level, kind, runs, plugged):
    """(name, value, limit, passed) for each limit that applies. CLAUDE.md holds the limits."""
    mid = lambda part: round(statistics.median(b[part]["p95"] for b in runs), 2)
    slowest = min(b["fps"] for b in runs)
    worst = max(b["worstFrameMs"] for b in runs)
    if not plugged:
        return [("fps", slowest, FULL_RATE, slowest >= FULL_RATE)] if level == "low" and kind != "fast" else []
    if level == "ultra":
        found = [("worst frame", worst, 40, worst <= 40)]
        return [("GPU p95", mid("gpuMs"), 25, mid("gpuMs") < 25), *found] if kind in LOADED else found
    if kind == "fast":
        return [("worst frame", worst, 25, worst <= 25)]
    found = [("worst frame", worst, 20, worst <= 20)]
    if kind in LOADED:
        return [("GPU p95", mid("gpuMs"), 11.3, mid("gpuMs") <= 11.3), ("CPU p95", mid("cpuMs"), 11, mid("cpuMs") <= 11), *found]
    return [("fps", slowest, FULL_RATE, slowest >= FULL_RATE), ("CPU p95", mid("cpuMs"), 7.5, mid("cpuMs") <= 7.5), *found]


def judge(results, judged):
    """Prints a verdict for each level and run. True when nothing failed."""
    good = True
    groups = {}
    for r in results:
        if "bench" in r:
            groups.setdefault((r["level"], r["kind"]), []).append(r)
    for (level, kind), runs in groups.items():
        benches = [r["bench"] for r in runs]
        gpu, cpu = [b["gpuMs"]["p95"] for b in benches], [b["cpuMs"]["p95"] for b in benches]
        print(f"\n{level}, {kind}: GPU p95 {gpu}, CPU p95 {cpu}, fps {[b['fps'] for b in benches]}, "
              f"worst frame {[b['worstFrameMs'] for b in benches]}")
        for b in benches:
            for slow in b["slow"]:
                print(f"  slow frame at {slow['at']} s: {slow['frames'][-1]}")
        if not judged:
            continue
        found = checks(level, kind, benches, runs[0]["power"]["plugged_in"])
        for name, value, limit, passed in found:
            good = good and passed
            word = "pass" if passed else "FAIL"
            print(f"  {name} {value} (limit {limit}): {word}")
        if not found:
            print("  no limit applies: recorded only")
    return good


def compare_counts(results, before):
    """Warnings only: more to draw is a hint, time is the limit."""
    def most(rows):
        found = {}
        for r in rows:
            for count in COUNTS if "bench" in r else ():
                key = (r["level"], r["kind"], r["bench"]["render"], count)
                found[key] = max(found.get(key, 0), r["bench"][count])
        return found
    old = most(before)
    for key, value in most(results).items():
        if old.get(key) and abs(value / old[key] - 1) > COUNT_CHANGE:
            print(f"Warning: {key[0]}, {key[1]}: {key[3]} {old[key]} -> {value}")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("out", type=Path, nargs="?", default=serve.ROOT / "bench-last.json")
    parser.add_argument("--levels", default=",".join(LEVELS[1:]))
    parser.add_argument("--runs", default="plain,load,night,moon,fast")
    parser.add_argument("--loads", type=int, default=3)
    parser.add_argument("--size", default="1920x1080")
    parser.add_argument("--seconds", type=int, default=20)
    parser.add_argument("--port", type=int, default=8131)
    parser.add_argument("--headless", action="store_true")
    options = parser.parse_args()
    levels, kinds = options.levels.split(","), options.runs.split(",")
    if set(levels) - set(LEVELS) or set(kinds) - set(RUNS) or options.loads < 1:
        parser.error(f"levels are {', '.join(LEVELS)}; runs are {', '.join(RUNS)}; loads is 1 or more")

    before = []
    if options.out.exists():
        before = json.loads(options.out.read_text("utf8"))
        options.out.replace(options.out.with_suffix(".previous.json"))
    print(f"Power: {power()}", flush=True)
    results, stopped = run(plan(levels, kinds, options.loads, options.size, options.seconds), options.port, options.headless,
                           lambda rows: options.out.write_text(json.dumps(rows, indent=1), "utf8"))
    judged = not options.headless and options.seconds == 20 and options.size == "1920x1080" and not stopped
    good = judge(results, judged)
    compare_counts(results, before)
    if stopped:
        print(f"\nStopped early: {stopped}. Nothing is judged.")
        sys.exit(2)
    if judged:
        print("\nPassed." if good else "\nA limit was missed.")
    sys.exit(0 if good else 1)


if __name__ == "__main__":
    main()
