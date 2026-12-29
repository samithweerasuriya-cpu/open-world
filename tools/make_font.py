"""Cut a TrueType font down to the characters the game writes, and pack it as WOFF2. Needs only the `brotli` program.

Glyph numbers stay as they are and glyphs that are not needed become empty, so no other table has to be
rewritten. Kerning between the kept glyphs moves from GPOS to a small `kern` table; hinting is dropped.
The even figures (`tnum`) all get the same width, which the fonts we use only nearly have.

Usage: python tools/make_font.py <font.ttf> <out.woff2>
"""
import struct
import subprocess
import sys
from pathlib import Path

CHARACTERS = [*range(0x20, 0x7F), *range(0xA0, 0x100), 0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026, 0x2212]
KNOWN = "cmap head hhea hmtx maxp name OS/2 post cvt  fpgm glyf loca prep CFF  VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB"
TAGS = [KNOWN[i:i + 4] for i in range(0, len(KNOWN), 5)]
KERN_FROM = [*range(0x21, 0x7F)]


def u16(data, at): return struct.unpack_from(">H", data, at)[0]
def s16(data, at): return struct.unpack_from(">h", data, at)[0]
def u32(data, at): return struct.unpack_from(">I", data, at)[0]


def read_tables(data):
    tables = {}
    for i in range(u16(data, 4)):
        tag, _, offset, length = struct.unpack_from(">4sIII", data, 12 + 16 * i)
        tables[tag.decode()] = data[offset:offset + length]
    return tables


def read_cmap(cmap):
    """Character -> glyph, from the format 4 table every font has."""
    for i in range(u16(cmap, 2)):
        at = u32(cmap, 4 + 8 * i + 4)
        if u16(cmap, at) != 4: continue
        n = u16(cmap, at + 6)  # twice the number of segments
        ends, starts, deltas, ranges = at + 14, at + 16 + n, at + 16 + 2 * n, at + 16 + 3 * n
        found = {}
        for s in range(0, n, 2):
            for c in range(u16(cmap, starts + s), u16(cmap, ends + s) + 1):
                if c == 0xFFFF: continue
                jump = u16(cmap, ranges + s)
                g = c if not jump else u16(cmap, ranges + s + jump + 2 * (c - u16(cmap, starts + s)))
                if g: found[c] = (g + u16(cmap, deltas + s)) & 0xFFFF
        return found
    raise SystemExit("no format 4 cmap")


def write_cmap(chars):
    runs = []
    for c, g in sorted(chars.items()):
        if runs and c == runs[-1][1] + 1 and g - c == runs[-1][2]: runs[-1][1] = c
        else: runs.append([c, c, g - c])
    runs.append([0xFFFF, 0xFFFF, 1])
    n = len(runs)
    power = 1
    while power * 2 <= n: power *= 2
    body = struct.pack(">HHHH", n * 2, power * 2, power.bit_length() - 1, (n - power) * 2)
    body += b"".join(struct.pack(">H", r[1]) for r in runs) + b"\0\0"
    body += b"".join(struct.pack(">H", r[0]) for r in runs)
    body += b"".join(struct.pack(">H", r[2] & 0xFFFF) for r in runs) + b"\0\0" * n
    return struct.pack(">HHHHI", 0, 1, 3, 1, 12) + struct.pack(">HHH", 4, len(body) + 6, 0) + body


def coverage(t, at):
    count = u16(t, at + 2)
    if u16(t, at) == 1: return [u16(t, at + 4 + 2 * i) for i in range(count)]
    return [g for i in range(count) for g in range(u16(t, at + 4 + 6 * i), u16(t, at + 6 + 6 * i) + 1)]


def classes(t, at):
    if u16(t, at) == 1: return {u16(t, at + 2) + i: u16(t, at + 6 + 2 * i) for i in range(u16(t, at + 4))}
    return {g: u16(t, at + 8 + 6 * i) for i in range(u16(t, at + 2)) for g in range(u16(t, at + 4 + 6 * i), u16(t, at + 6 + 6 * i) + 1)}


def subtables(t, feature):
    """(type, offset) of every subtable a feature uses, extensions followed."""
    features, lookups = u16(t, 6), u16(t, 8)
    wanted = sorted({u16(t, f + 4 + 2 * j) for i in range(u16(t, features)) if t[features + 2 + 6 * i:features + 6 + 6 * i] == feature
                     for f in [features + u16(t, features + 6 + 6 * i)] for j in range(u16(t, f + 2))})
    for index in wanted:
        lookup = lookups + u16(t, lookups + 2 + 2 * index)
        for k in range(u16(t, lookup + 4)):
            kind, at = u16(t, lookup), lookup + u16(t, lookup + 6 + 2 * k)
            if kind in (7, 9) and u16(t, at) == 1 and u16(t, at + 2) != kind: kind, at = u16(t, at + 2), at + u32(t, at + 4)
            yield kind, at


def kerning(gpos, glyphs):
    """(left, right) -> units, for pairs of the given glyphs. The first subtable that answers wins, as in GPOS."""
    pairs, answered = {}, set()
    for kind, at in subtables(gpos, b"kern"):
        if kind != 2 or u16(gpos, at + 4) != 4 or u16(gpos, at + 6) != 0: continue
        covered = coverage(gpos, at + u16(gpos, at + 2))
        if u16(gpos, at) == 1:
            for i, left in enumerate(covered):
                if left not in glyphs: continue
                pair_set = at + u16(gpos, at + 10 + 2 * i)
                for j in range(u16(gpos, pair_set)):
                    key = left, u16(gpos, pair_set + 2 + 4 * j)
                    if key[1] in glyphs and key not in answered: pairs[key] = s16(gpos, pair_set + 4 + 4 * j); answered.add(key)
        else:
            first, second = classes(gpos, at + u16(gpos, at + 8)), classes(gpos, at + u16(gpos, at + 10))
            width = u16(gpos, at + 14)
            for left in set(covered) & glyphs:
                for right in glyphs:
                    if (left, right) in answered: continue
                    pairs[left, right] = s16(gpos, at + 16 + 2 * (first.get(left, 0) * width + second.get(right, 0)))
                    answered.add((left, right))
    return {k: v for k, v in pairs.items() if v}


def write_kern(pairs):
    n = len(pairs)
    power = 1
    while power * 2 <= n: power *= 2
    body = struct.pack(">HHHH", n, power * 6, power.bit_length() - 1, (n - power) * 6)
    body += b"".join(struct.pack(">HHh", *k, v) for k, v in sorted(pairs.items()))
    return struct.pack(">HHHHH", 0, 1, 0, len(body) + 6, 1) + body


def alternates(gsub, feature):
    out = {}
    for kind, at in subtables(gsub, feature):
        if kind != 1: continue
        for i, g in enumerate(coverage(gsub, at + u16(gsub, at + 2))):
            out[g] = (g + s16(gsub, at + 4)) & 0xFFFF if u16(gsub, at) == 1 else u16(gsub, at + 6 + 2 * i)
    return out


def write_tnum(changes):
    """A GSUB table with one feature: figures of equal width."""
    froms = sorted(changes)
    cover = struct.pack(">HH", 1, len(froms)) + b"".join(struct.pack(">H", g) for g in froms)
    single = struct.pack(">HHH", 2, 6 + 2 * len(froms), len(froms)) + b"".join(struct.pack(">H", changes[g]) for g in froms) + cover
    language = struct.pack(">HHHH", 0, 0xFFFF, 1, 0)
    scripts = struct.pack(">H4sH4sH", 2, b"DFLT", 14, b"latn", 14) + struct.pack(">HH", 4, 0) + language
    features = struct.pack(">H4sHHHH", 1, b"tnum", 8, 0, 1, 0)
    lookups = struct.pack(">HH", 1, 4) + struct.pack(">HHHH", 1, 0, 1, 8) + single
    return struct.pack(">HHHHH", 1, 0, 10, 10 + len(scripts), 10 + len(scripts) + len(features)) + scripts + features + lookups


def simple_without_hints(glyph):
    at = 10 + 2 * s16(glyph, 0)
    return glyph[:at] + b"\0\0" + glyph[at + 2 + u16(glyph, at):]


def components(glyph):
    """Glyph numbers a composite is made of, and the glyph without its hints."""
    parts, at = [], 10
    out = bytearray(glyph)
    while True:
        flags = u16(glyph, at)
        parts.append(u16(glyph, at + 2))
        struct.pack_into(">H", out, at, flags & ~0x300)  # no hints, own width
        at += 4 + (4 if flags & 1 else 2) + (2 if flags & 8 else 4 if flags & 0x40 else 8 if flags & 0x80 else 0)
        if not flags & 0x20: return parts, bytes(out[:at])


def base128(value):
    out = [value & 127]
    while value > 127:
        value >>= 7
        out.insert(0, value & 127 | 128)
    return bytes(out)


def make(source, target):
    tables = read_tables(Path(source).read_bytes())
    all_chars = read_cmap(tables["cmap"])
    chars = {c: all_chars[c] for c in CHARACTERS if c in all_chars}
    figures = {chars[c] for c in range(0x30, 0x3A)} | {chars[ord(c)] for c in ".,:"}
    tabular = {a: b for a, b in alternates(tables["GSUB"], b"tnum").items() if a in figures}
    keep, queue = {0}, [*chars.values(), *tabular.values()]
    count, long = u16(tables["maxp"], 4), u16(tables["head"], 50)
    where = [u32(tables["loca"], 4 * i) if long else 2 * u16(tables["loca"], 2 * i) for i in range(count + 1)]
    while queue:
        g = queue.pop()
        if g in keep: continue
        keep.add(g)
        glyph = tables["glyf"][where[g]:where[g + 1]]
        if glyph and s16(glyph, 0) < 0: queue += components(glyph)[0]
    glyf, loca = b"", []
    for g in range(count):
        loca.append(len(glyf))
        glyph = tables["glyf"][where[g]:where[g + 1]] if g in keep else b""
        if not glyph: continue
        glyph = components(glyph)[1] if s16(glyph, 0) < 0 else simple_without_hints(glyph)
        glyf += glyph + b"\0" * (-len(glyph) % 4)
    loca.append(len(glyf))
    head = bytearray(tables["head"])
    struct.pack_into(">H", head, 16, u16(head, 16) | 0x800)  # packed without loss of meaning, as WOFF2 asks
    struct.pack_into(">H", head, 50, 0)
    # Widths of dropped glyphs become zero, which packs to nothing.
    wide = u16(tables["hhea"], 34)
    hmtx = b"".join((tables["hmtx"][4 * g:4 * g + 4] if g in keep else b"\0" * 4) for g in range(wide)) + tables["hmtx"][4 * wide:]
    # The font's own even figures differ a little in width: give all of them the widest, and centre them.
    hmtx = bytearray(hmtx)
    widest = max((u16(hmtx, 4 * g) for g in tabular.values()), default=0)
    for g in tabular.values():
        width, side = u16(hmtx, 4 * g), s16(hmtx, 4 * g + 2)
        struct.pack_into(">Hh", hmtx, 4 * g, widest, side + (widest - width) // 2)
    pairs = kerning(tables["GPOS"], {chars[c] for c in KERN_FROM})
    out = {
        "GSUB": write_tnum(tabular) if tabular else None, "OS/2": tables["OS/2"], "cmap": write_cmap(chars), "glyf": glyf,
        "head": bytes(head), "hhea": tables["hhea"], "hmtx": bytes(hmtx), "kern": write_kern(pairs),
        "loca": b"".join(struct.pack(">H", at // 2) for at in loca), "maxp": tables["maxp"], "name": tables["name"],
        "post": struct.pack(">I", 0x30000) + tables["post"][4:32],
    }
    out = {tag: data for tag, data in out.items() if data}
    directory, body, plain = b"", b"", 12 + 16 * len(out)
    order = [t for t in out if t != "loca"]
    order.insert(order.index("glyf") + 1, "loca")
    for tag in order:
        directory += bytes([TAGS.index(tag) | (0xC0 if tag in ("glyf", "loca") else 0)]) + base128(len(out[tag]))
        body += out[tag]
        plain += len(out[tag]) + 3 & ~3
    packed = subprocess.run(["brotli", "-q", "11", "-c"], input=body, capture_output=True, check=True).stdout
    length = 48 + len(directory) + len(packed)
    header = struct.pack(">4sIIHHIIHHIIIII", b"wOF2", 0x00010000, length + -length % 4, len(out), 0, plain, len(packed), 1, 0, 0, 0, 0, 0, 0)
    Path(target).write_bytes(header + directory + packed + b"\0" * (-length % 4))
    print(f"{target}: {length} bytes, {len(chars)} characters, {len(pairs)} kerning pairs, {len(tabular)} even figures")


if __name__ == "__main__":
    make(sys.argv[1], sys.argv[2])
