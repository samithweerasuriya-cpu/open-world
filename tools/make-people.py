"""Makes assets/people/ out of Microsoft Rocketbox characters and clips. Needed only when someone is swapped.

Usage: python tools/make-people.py <sources> <Three.js addons> <ktx.exe> [meshes|textures]

sources holds fbx/<name>.fbx, anim/<m or f>_<clip>.fbx and tex/<name>__<part>.tga from
https://github.com/microsoft/Microsoft-Rocketbox (MIT); the addons folder holds loaders/FBXLoader.js with what it imports, in
the version of lib/three.module.js. None of it belongs in the repo. Needs Pillow and Chrome.

To swap a person, change one line of PEOPLE and run it again.
"""
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT / "tools"), str(ROOT / "tools" / "people")]

PEOPLE = [  # name in the source, our name, skeleton. The first is the player.
    ("Male_Adult_07", "jacket", "m"),
    ("Female_Adult_05", "blazer", "f"),
    ("Male_Adult_03", "tweed", "m"),
    ("Female_Adult_09", "cardigan", "f"),
    ("Male_Adult_12", "denim", "m"),
    ("Female_Adult_11", "dress", "f"),
    ("Male_Adult_04", "hooded", "m"),
    ("Female_Adult_06", "linen", "f"),
    ("Male_Adult_14", "shirt", "m"),
]
TRIANGLES = [2600, 900]  # of the two simpler versions; the first keeps all, about 8000
SIZES = (256, 512, 1024)
PARTS = ("body", "head", "opacity")


def meshes(source, addons):
    import page
    from time_light import CHROME
    job = {"people": [{"source": s, "id": i, "sex": x} for s, i, x in PEOPLE], "levels": TRIANGLES}
    made = page.run(CHROME, ROOT, addons, source, job)
    out = ROOT / "assets" / "people"
    out.mkdir(parents=True, exist_ok=True)
    for name in ("people", "motion"):
        (out / f"{name}.bin").write_bytes(made[name])
        print(f"{name}.bin", round(len(made[name]) / 1e6, 2), "MB")
    print(made["log"].decode())


def textures(source, ktx, sizes=SIZES):
    from PIL import Image
    out = ROOT / "assets" / "people"
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as temp:
        def pack(target, size, files, kind, quality):
            transfer = "linear" if "relief" in target else "srgb"
            primaries = "none" if "relief" in target else "bt709"
            command = [ktx, "create", "--format", kind, "--layers", str(len(files)), "--generate-mipmap", "--assign-tf", transfer, "--assign-primaries", primaries,
                       "--encode", "basis-lz", "--clevel", "2", "--qlevel", str(quality), *files, str(out / target)]
            subprocess.run(command, check=True)
            print(target, round((out / target).stat().st_size / 1e6, 2), "MB", flush=True)

        def layer(name, part, size, mode, empty):
            file = Path(source) / "tex" / f"{name}__{part}.tga"
            picture = Image.open(file).convert(mode) if file.is_file() else Image.new(mode, (size, size), empty)
            target = Path(temp) / f"{name}-{part}-{size}.png"
            picture.resize((size, size), Image.LANCZOS).save(target)
            return str(target)

        for size in sizes:
            files = [layer(name, f"{part}_color", size, "RGBA", (0, 0, 0, 0)) for name, _, _ in PEOPLE for part in PARTS]
            pack(f"color-{size}.ktx2", size, files, "R8G8B8A8_SRGB", 160)
        files = [layer(name, f"{part}_normal", 512, "RGB", (128, 128, 255)) for name, _, _ in PEOPLE for part in PARTS[:2]]
        pack("relief-512.ktx2", 512, files, "R8G8B8_UNORM", 180)


if __name__ == "__main__":
    only = sys.argv[4] if len(sys.argv) > 4 else ""
    if only != "textures":
        meshes(sys.argv[1], sys.argv[2])
    if only != "meshes":
        textures(sys.argv[1], sys.argv[3])
