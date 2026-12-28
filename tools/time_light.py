"""Round L: time the light test in a visible Chrome window of its own, one page load after another.

Usage: python tools/time_light.py <result.json> [--only effects,combos,capacity,memory]
       [--loads 3] [--weather clear,rain-night] [--bits 8]
--bits 8 compares with today's picture (8 bits, straight to the screen) instead of the 16-bit one.
Leave the laptop alone and the window in front while it runs. Results are added to the file, with
the power state at the end of every load.
"""
import argparse
import ctypes
import functools
import json
import subprocess
import tempfile
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

import serve

CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
PAGE = "/open-world/tests/light/"
MEMORY_COMBOS = ("basic", "middle", "all good, SMAA")


class PowerStatus(ctypes.Structure):
    _fields_ = [("ac", ctypes.c_ubyte), ("flag", ctypes.c_ubyte), ("percent", ctypes.c_ubyte),
                ("saver", ctypes.c_ubyte), ("left", ctypes.c_ulong), ("full", ctypes.c_ulong)]


def power():
    status = PowerStatus()
    ctypes.windll.kernel32.GetSystemPowerStatus(ctypes.byref(status))
    return {"plugged_in": status.ac == 1, "percent": status.percent, "saver": status.saver == 1}


def keep_screen_on():
    """Until this script ends. On battery Windows may turn the screen off after a few minutes."""
    continuous, system, display = 0x80000000, 0x1, 0x2
    if not ctypes.windll.kernel32.SetThreadExecutionState(ctypes.c_uint(continuous | system | display)):
        print("Could not keep the screen on: Windows refused")


def raise_window(process):
    """Put this Chrome's window on top. Started from the background it opens behind the others, and
    Chrome draws nothing while its window is covered."""
    user32 = ctypes.windll.user32
    user32.SetWindowPos.argtypes = [ctypes.c_void_p, ctypes.c_void_p] + [ctypes.c_int] * 4 + [ctypes.c_uint]
    found = []

    @ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
    def look(window, _):
        owner = ctypes.c_ulong()
        user32.GetWindowThreadProcessId(ctypes.c_void_p(window), ctypes.byref(owner))
        if owner.value == process.pid and user32.IsWindowVisible(ctypes.c_void_p(window)):
            found.append(window)
        return True

    user32.EnumWindows(look, None)
    keep_size_and_place = 0x1 | 0x2 | 0x10
    for window in found:
        for order in (-1, -2):  # always on top, then not: that raises it without holding it there
            user32.SetWindowPos(window, order, 0, 0, 0, 0, keep_size_and_place)
    return bool(found)


def graphics_memory(profile):
    """MB of graphics memory held by this Chrome's own graphics process, as Windows counts it."""
    script = (
        "$p = Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | Where-Object { "
        f"$_.CommandLine -like '*{Path(profile).name}*' -and $_.CommandLine -like '*--type=gpu-process*' }};"
        "$s = (Get-Counter '\\GPU Process Memory(*)\\Total Committed').CounterSamples | "
        "Where-Object { $_.InstanceName -like \"pid_$($p.ProcessId)_*\" };"
        "($s | Measure-Object CookedValue -Sum).Sum")
    out = subprocess.run(["powershell", "-NoProfile", "-Command", script], capture_output=True, text=True)
    try:
        return round(float(out.stdout.strip().replace(",", ".")) / 1e6, 1)
    except ValueError:
        return None


def plan(kinds, loads, weathers, bits):
    """Everything once, then again: a slow spell hits all states alike."""
    for load in range(1, loads + 1):
        for kind in kinds:
            if kind == "memory":
                if load == 1:
                    for combo in MEMORY_COMBOS:
                        yield dict(time=kind, weather="rain-night", combo=combo, load=load)
                continue
            if kind == "capacity" and load > 1:
                continue
            for weather in weathers:
                yield dict(time=kind, weather=weather, bits=bits, load=load)
            if kind == "capacity" and bits != "8":
                yield dict(time=kind, weather=weathers[-1], bits="8", load=load)


def address(page):
    from urllib.parse import urlencode
    return f"{PAGE}?{urlencode({**page, 'size': '1920x1080', 'panel': '0', 'still': '1'})}"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("out", type=Path)
    parser.add_argument("--only", default="effects,combos,capacity,memory")
    parser.add_argument("--loads", type=int, default=3)
    parser.add_argument("--weather", default="clear,rain-night")
    parser.add_argument("--bits", choices=("16", "8"), default="16")
    parser.add_argument("--port", type=int, default=8131)
    options = parser.parse_args()
    pages = list(plan(options.only.split(","), options.loads, options.weather.split(","),
                      options.bits))
    results = json.loads(options.out.read_text("utf8")) if options.out.exists() else []
    position = 0
    finished = threading.Event()
    alive = threading.Event()

    class Handler(serve.Handler):
        def do_POST(self):
            nonlocal position
            report = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            report["power"] = power()
            if report["kind"] == "memory":
                report["gpuMemoryMB"] = graphics_memory(profile)
            results.append(report)
            options.out.write_text(json.dumps(results, indent=1), "utf8")
            position += 1
            alive.set()
            print(f"{position}/{len(pages)} {report['kind']} {report['version']} {report.get('error', '')}", flush=True)
            following = address(pages[position]) if position < len(pages) else ""
            self.send_response(200)
            self.send_header("Content-Length", str(len(following)))
            self.end_headers()
            self.wfile.write(following.encode())
            if not following:
                finished.set()

        def log_message(self, *args):
            pass

    keep_screen_on()
    server = ThreadingHTTPServer((serve.HOST, options.port), functools.partial(Handler, directory=str(serve.ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with tempfile.TemporaryDirectory(prefix="light-timing-", ignore_cleanup_errors=True) as profile:
        chrome = subprocess.Popen([
            CHROME, f"--user-data-dir={profile}", "--no-first-run", "--no-default-browser-check",
            "--start-maximized", "--new-window", f"http://{serve.HOST}:{options.port}{address(pages[0])}"])
        raised = False
        silent = 0
        while not finished.wait(1):
            raised = raised or raise_window(chrome)
            silent = 0 if alive.is_set() else silent + 1
            alive.clear()
            if silent == 150:
                print("No result for 150 seconds: is the window covered?", flush=True)
            if chrome.poll() is not None:
                print("Chrome was closed")
                break
        chrome.terminate()
        chrome.wait()
    server.shutdown()


if __name__ == "__main__":
    main()
