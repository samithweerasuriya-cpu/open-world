"""Put a version on every file address in index.html, so players never mix old and new files.

Each address gets `?v=<hash of the file>`: a changed file has a new address and is fetched again,
an unchanged one stays in the browser's cache. Modules need no change, because their relative
imports are looked up in the import map too. The list of sizes drives the loading bar.

Usage: python tools/stamp.py          rewrite index.html
       python tools/stamp.py --check  only report whether it is up to date
"""
import hashlib
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENTRY = "src/main.js"
BARE = {"three": "lib/three.module.js", "rapier": "lib/rapier.js"}
COMMENT = re.compile(r"/\*.*?\*/|(?<!:)//[^\n]*", re.S)
STATIC_IMPORT = re.compile(r"""(?:\bfrom\s*|(?<![-\w])import\s*)(["'])([^"'\n]+)\1""")
LIB_IMPORT = re.compile(r"""\bfrom\s*(["'])(\.[^"'\n]+)\1""")
GENERATED = re.compile(r"(<!-- stamp:(\w+) -->).*?(<!-- /stamp -->)", re.S)
VERSIONED = re.compile(r"""((?:src|href)="\./)([^"?]+\.(?:js|css))(?:\?v=\w*)?(")""")


def contents(name):
    """File bytes as Git stores them: Windows line endings must not change the hash."""
    data = (ROOT / name).read_bytes()
    return data if name.startswith("lib/") else data.replace(b"\r\n", b"\n")


def file_hash(name):
    return hashlib.sha256(contents(name)).hexdigest()[:8]


def game_files():
    """Every module the game loads, found by following static imports from the entry."""
    found, queue = set(), [ENTRY]
    while queue:
        name = queue.pop()
        if name in found:
            continue
        found.add(name)
        text = contents(name).decode("utf-8")
        refs = LIB_IMPORT.findall(text) if name.startswith("lib/") else STATIC_IMPORT.findall(COMMENT.sub("", text))
        for _, ref in refs:
            if ref.startswith("."):
                queue.append(os.path.normpath(os.path.join(os.path.dirname(name), ref)).replace("\\", "/"))
            else:
                queue.append(BARE[ref])
    return sorted(found)


def asset_files():
    """Files the game fetches by name: src/core/assets.js looks their versions up."""
    found = [f for folder in ("assets", "lib/three-addons/libs/basis") for f in (ROOT / folder).rglob("*")]
    return sorted(f.relative_to(ROOT).as_posix() for f in found if f.is_file() and f.suffix not in (".md", ".txt"))


def raw_hash(name):
    return hashlib.sha256((ROOT / name).read_bytes()).hexdigest()[:8]


def stamped(html):
    names = game_files()
    addresses = {name: f"./{name}?v={file_hash(name)}" for name in names}
    imports = {bare: addresses[name] for bare, name in BARE.items()}
    imports.update({f"./{name}": addresses[name] for name in names})
    sizes = {addresses[name]: len(contents(name)) for name in names}
    html = VERSIONED.sub(lambda m: f"{m[1]}{m[2]}?v={file_hash(m[2])}{m[3]}", html)
    version = re.search(r"GAME_VERSION = '([^']+)'", contents("src/config.js").decode("utf-8"))[1]
    assets = {name: raw_hash(name) for name in asset_files()}
    everything = json.dumps(imports) + json.dumps(assets) + "".join(file_hash(m[2]) for m in VERSIONED.finditer(html))
    build = hashlib.sha256(everything.encode()).hexdigest()[:7]
    parts = {
        "imports": '\n  <script type="importmap">\n' + json.dumps({"imports": imports}, indent=1) + "\n  </script>\n  ",
        "sizes": '\n  <script type="application/json" id="file-sizes">\n' + json.dumps(sizes, indent=1) + "\n  </script>\n  ",
        "assets": '\n  <script type="application/json" id="asset-versions">\n' + json.dumps(assets, indent=1) + "\n  </script>\n  ",
        "version": f"Version {version}, build {build}",
    }
    return GENERATED.sub(lambda m: m[1] + parts[m[2]] + m[3], html)


def is_current():
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    return stamped(html) == html


if __name__ == "__main__":
    if "--check" in sys.argv:
        current = is_current()
        print("index.html is up to date" if current else "index.html is out of date: run python tools/stamp.py")
        sys.exit(0 if current else 1)
    page = ROOT / "index.html"
    page.write_bytes(stamped(page.read_text(encoding="utf-8")).encode("utf-8"))
    print(f"index.html stamped: {len(game_files())} modules")
