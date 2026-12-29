"""Check that every module, script and stylesheet path matches the exact file name case.

GitHub Pages is case-sensitive and Windows is not. Also rejects root-absolute and remote
paths, files that Git tracks under a different case, and file versions in index.html that are
out of date (tools/stamp.py). Exits 1 on any problem.
"""
import json
import os
import re
import subprocess
import sys
from pathlib import Path

import stamp

ROOT = Path(__file__).resolve().parent.parent
COMMENT = re.compile(r"/\*.*?\*/|(?<!:)//[^\n]*", re.S)
JS_IMPORT = re.compile(
    r"""(?:\bfrom\s*|(?<![-\w])import\s*\(\s*|(?<![-\w])import\s*|\bnew\s+URL\s*\(\s*)(["'])([^"'\n]+)\1"""
)
HTML_REF = re.compile(r"""\b(?:src|href)\s*=\s*(["'])([^"']+)\1""")
IMPORT_MAP = re.compile(r"""<script[^>]*type=["']importmap["'][^>]*>(.*?)</script>""", re.S)
OUTSIDE_LINK = re.compile(r'<a href="https://[^"]+"')
CSS_REF = re.compile(r"""url\(\s*["']?([^"')]+)["']?\s*\)""")


def case_problem(target):
    """Return a message when target is missing or its case differs from disk."""
    try:
        parts = target.relative_to(ROOT).parts
    except ValueError:
        return "points outside the repo"
    folder = ROOT
    for part in parts:
        names = os.listdir(folder) if folder.is_dir() else []
        if part not in names:
            near = next((n for n in names if n.lower() == part.lower()), None)
            return f"case mismatch: '{part}' is '{near}' on disk" if near else f"missing: '{part}'"
        folder = folder / part
    return None


def check(root=ROOT):
    problems, checked = [], 0
    index = (root / "index.html").read_text(encoding="utf-8")
    bare = {}
    for block in IMPORT_MAP.findall(index):
        bare = json.loads(block)["imports"]

    def check_ref(source, ref):
        nonlocal checked
        checked += 1
        where = source.relative_to(root).as_posix()
        if ref.startswith(("/", "http:", "https:")):
            problems.append(f"{where}: '{ref}' must be a relative path")
            return
        path = ref.split("?")[0].split("#")[0]
        if not path:
            return
        message = case_problem(Path(os.path.normpath(source.parent / path)))
        if message:
            problems.append(f"{where}: '{ref}' {message}")

    # The light test has its own page with its own map. The game must not use its names.
    light = root / "tests" / "light"
    light_bare = {}
    pages = [(root / "index.html", index, bare)]
    if (light / "index.html").is_file():
        html = (light / "index.html").read_text(encoding="utf-8")
        for block in IMPORT_MAP.findall(html):
            light_bare = json.loads(block)["imports"]
        pages.append((light / "index.html", html, light_bare))
    # The listening page needs no map: it uses only modules that import by path.
    sounds = root / "tests" / "sounds" / "index.html"
    if sounds.is_file():
        pages.append((sounds, sounds.read_text(encoding="utf-8"), {}))

    for page, html, names in pages:
        for ref in names.values():
            check_ref(page, ref)
        html = OUTSIDE_LINK.sub("<a", html)  # a link the player may follow; nothing is loaded from there
        for _, ref in HTML_REF.findall(html):
            if not ref.startswith("data:"):
                check_ref(page, ref)
    for css in root.glob("*.css"):
        for ref in CSS_REF.findall(css.read_text(encoding="utf-8")):
            if not ref.startswith("data:"):
                check_ref(css, ref)
    for folder in ("src", "tests", "lib"):
        for js in (root / folder).rglob("*.js"):
            text = js.read_text(encoding="utf-8")
            if folder == "lib":
                refs = re.findall(r"""\bfrom\s*(["'])(\.[^"'\n]+)\1""", text)
            else:
                refs = JS_IMPORT.findall(COMMENT.sub("", text))
            known = light_bare if light in js.parents else bare
            for _, ref in refs:
                if ref.startswith((".", "/", "http:", "https:")):
                    check_ref(js, ref)
                elif ref in known:
                    checked += 1
                else:
                    problems.append(f"{js.relative_to(root).as_posix()}: '{ref}' is not in the import map")

    try:
        if not stamp.is_current():
            problems.append("index.html: file versions are out of date, run python tools/stamp.py")
    except (OSError, KeyError) as error:
        problems.append(f"tools/stamp.py could not follow the imports: {error!r}")

    tracked = subprocess.run(
        ["git", "ls-files", "-z"], cwd=root, capture_output=True, text=True, encoding="utf-8"
    ).stdout.split("\0")
    for name in filter(None, tracked):
        message = case_problem(root / name)
        if message and message.startswith("case"):
            problems.append(f"git tracks '{name}' but {message}")
    return checked, problems


if __name__ == "__main__":
    count, found = check()
    for line in found:
        print("FAIL", line)
    print(f"{count} references checked, {len(found)} problems")
    sys.exit(1 if found else 0)
