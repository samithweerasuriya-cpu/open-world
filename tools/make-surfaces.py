"""Makes assets/surfaces/*.ktx2 out of photographed surfaces. Needed only when a surface is changed.

Usage: python -I tools/make-surfaces.py <folder with one unpacked folder for each surface> <ktx.exe> [only sizes, 1024,...]

Each source is a 2K-JPG package of ambientcg.com, unpacked into a folder with its name. ktx.exe is part of KTX-Software,
https://github.com/KhronosGroup/KTX-Software/releases. Neither belongs in the repo. Needs Pillow and numpy.

For each size one file holds the colours and one the relief of all surfaces, a layer for each, in the order below.
Colours are divided by their average, so the game's own colour of a wall or a road decides, and the photo only varies
it: MIDDLE stands for no change. Light that lies on a photo is taken out with it. Relief: normal in red and green,
roughness in blue.
"""
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

LAYERS = ["Asphalt031", "Asphalt026C", "Concrete042A", "Concrete034", "Bricks097", "Bricks074", "Metal022", "Grass004",
          "Ground103", "Gravel043", "Bark014"]
SIZES = (512, 1024, 2048)
MIDDLE = 0.3  # also in src/world/photo-surfaces.js
FLAT = {"Asphalt031", "Asphalt026C", "Concrete042A", "Concrete034", "Grass004", "Ground103", "Gravel043"}  # broad blotches would repeat visibly


def linear(a):
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def encoded(a):
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * np.maximum(a, 1e-6) ** (1 / 2.4) - 0.055)


def picture(folder, name, part):
    found = [f for f in folder.glob("*") if f.name.endswith(f"_{part}.jpg")]
    if not found:
        return None
    return np.asarray(Image.open(found[0]).convert("RGB").resize((2048, 2048), Image.LANCZOS), dtype=np.float32) / 255


def broad(a, keep):
    """The large blotches of a tiling picture, by leaving out all fine waves."""
    f = np.fft.rfft2(a, axes=(0, 1))
    y = np.minimum(np.arange(a.shape[0]), a.shape[0] - np.arange(a.shape[0]))[:, None]
    x = np.arange(f.shape[1])[None, :]
    return np.fft.irfft2(f * np.exp(-(x**2 + y**2) / (2 * keep**2))[..., None], a.shape[:2], axes=(0, 1))


def prepare(source, name):
    folder = source / name
    color = linear(picture(folder, name, "Color"))
    shade = picture(folder, name, "AmbientOcclusion")
    if shade is not None:
        color = color * shade[..., :1] ** 0.7
    mean = color.mean(axis=(0, 1))
    if name in FLAT:
        color = color * (mean / np.maximum(broad(color, 3), mean * 0.3)) ** 0.75
        mean = color.mean(axis=(0, 1))
    color = np.clip(color / mean * MIDDLE, 0, 1)
    normal = picture(folder, name, "NormalGL")
    rough = picture(folder, name, "Roughness")
    relief = np.dstack([normal[..., 0], normal[..., 1], rough[..., 0]])
    return encoded(color).astype(np.float32), relief


def save(a, size, where):
    Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).resize((size, size), Image.BOX if size < 2048 else Image.NEAREST).save(where)


def main():
    source, ktx = Path(sys.argv[1]), sys.argv[2]
    sizes = [int(s) for s in sys.argv[3].split(",")] if len(sys.argv) > 3 else SIZES
    out = Path(__file__).resolve().parent.parent / "assets" / "surfaces"
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as temp:
        made = {"color": [], "relief": []}
        for name in LAYERS:
            for part, picture_of in zip(("color", "relief"), prepare(source, name)):
                made[part].append((name, picture_of))
        for size in sizes:
            for part, kind in (("color", "R8G8B8_SRGB"), ("relief", "R8G8B8_UNORM")):
                files = []
                for name, a in made[part]:
                    files.append(str(Path(temp) / f"{name}-{part}-{size}.png"))
                    save(a, size, files[-1])
                target = out / f"{part}-{size}.ktx2"
                transfer = ["--assign-tf", "srgb" if part == "color" else "linear", "--assign-primaries", "bt709" if part == "color" else "none"]
                encode = ["--encode", "basis-lz", "--clevel", "3", "--qlevel", "150" if part == "color" else "200"]
                if part == "relief":
                    encode += ["--no-endpoint-rdo", "--no-selector-rdo"]
                subprocess.run([ktx, "create", "--format", kind, "--layers", str(len(files)), "--generate-mipmap", *transfer, *encode, *files, str(target)], check=True)
                print(target.name, round(target.stat().st_size / 1e6, 2), "MB", flush=True)


if __name__ == "__main__":
    main()
