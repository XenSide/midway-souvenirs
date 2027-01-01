"""Rebuild data.js, souvenirs.webp, heroes.webp and gold.webp from an installed copy of Dota 2.

    python extract.py "C:/Program Files (x86)/Steam/steamapps/common/dota 2 beta"

Needs Pillow. The mode is called "dark_carnival" in the files and souvenirs are "relics".
"""
import io, json, re, struct, sys
from collections import Counter
from datetime import datetime
from pathlib import Path
from PIL import Image

HERE = Path(__file__).parent
GAME = Path(sys.argv[1]) / "game"
ADDON = GAME / "dota_addons/dark_carnival"
PRE = "item_dark_carnival_relic_"


class Vpk:
    def __init__(self, path):
        self.path, b = str(path), Path(path).read_bytes()
        magic, version, tree = struct.unpack_from("<III", b)
        assert magic == 0x55AA1234, "not a VPK"
        o = 28 if version == 2 else 12
        self.base, self.files = o + tree, {}

        def text():
            nonlocal o
            end = b.index(b"\0", o)
            s, o = b[o:end].decode("utf8", "replace"), end + 1
            return s

        while ext := text():
            while folder := text():
                while name := text():
                    _, pre, arc, off, size, _ = struct.unpack_from("<IHHIIH", b, o)
                    o += 18
                    self.files[f"{folder}/{name}.{ext}"] = arc, off, size, b[o:o + pre]
                    o += pre

    def read(self, key):
        arc, off, size, pre = self.files[key]
        own = arc == 0x7FFF
        with open(self.path if own else self.path.replace("_dir.vpk", f"_{arc:03}.vpk"), "rb") as f:
            f.seek(off + (self.base if own else 0))
            return pre + f.read(size)


def lz4(s, size):
    out, i = bytearray(), 0

    def more(n):
        nonlocal i
        if n == 15:
            while True:
                i += 1
                n += s[i - 1]
                if s[i - 1] != 255:
                    break
        return n

    while i < len(s):
        token, i = s[i], i + 1
        n = more(token >> 4)
        out += s[i:i + n]
        i += n
        if i >= len(s):
            break
        back, i = s[i] | s[i + 1] << 8, i + 2
        for _ in range(more(token & 15) + 4):
            out.append(out[-back])
    assert len(out) == size, "bad LZ4 block"
    return bytes(out)


def data_block(b):
    q = 8 + struct.unpack_from("<I", b, 8)[0]
    for _ in range(struct.unpack_from("<I", b, 12)[0]):
        off, size = struct.unpack_from("<II", b, q + 4)
        if b[q:q + 4] == b"DATA":
            return q + 4 + off, size
        q += 12
    raise ValueError("no DATA block")


def kv3(b):
    """Binary KV3 v5, LZ4. shortcut: only the value types the item pool and mode settings use, any other raises."""
    o, size = data_block(b)
    d = b[o:o + size]
    u = lambda at: struct.unpack_from("<I", d, at)[0]
    assert d[0] == 5 and u(20) == 1, "expected KV3 v5 with LZ4"
    a = lz4(d[120:120 + u(76)], u(72))
    m = lz4(d[120 + u(76):120 + u(76) + u(84)], u(80))
    up = lambda n, to: -(-n // to) * to
    aux4 = up(u(28), 4)
    strings = a.split(b"\0")[:struct.unpack_from("<i", a, aux4)[0]]
    ints_at = up(u(108) * 4 + u(88), 4)
    types_at = ints_at + u(96) * 4
    doubles_at = up(types_at, 8)
    if u(100):
        types_at = doubles_at + u(100) * 8
    lens = iter(struct.unpack_from(f"<{u(108)}i", m))
    small = iter(m[u(108) * 4:])
    ints = iter(struct.unpack_from(f"<{u(96)}i", m, ints_at))
    doubles = iter(struct.unpack_from(f"<{u(100)}d", m, doubles_at) if u(100) else ())
    types = iter(m[types_at:])
    main = small, ints, doubles
    aux = (iter(a[sum(len(s) + 1 for s in strings):]), iter(struct.unpack_from(f"<{u(32) - 1}i", a, aux4 + 4)),
           iter(struct.unpack_from(f"<{u(36)}d", a, up(aux4 + u(32) * 4, 8)) if u(36) else ()))
    string = lambda n: "" if n < 0 else strings[n].decode()

    def kind():
        t = next(types)
        if t & 0x80:
            next(types)
            t &= 0x3F
        return t

    def value(t, source=main):
        small, ints, doubles = source
        if t in (13, 14):
            return t == 13
        if t in (15, 16, 17, 18):
            return (t + 1) % 2
        if t == 5:
            return next(doubles)
        if t == 11:
            return next(ints)
        if t == 19:
            return struct.unpack("<f", struct.pack("<i", next(ints)))[0]
        if t in (2, 23):
            return next(small)
        if t == 6:
            return string(next(ints))
        if t == 9:
            return {string(next(ints)): value(kind()) for _ in range(next(lens))}
        if t == 8:
            return [value(kind()) for _ in range(next(ints))]
        if t in (10, 24, 25):
            n, item = next(ints) if t == 10 else next(small), kind()
            return [value(item, aux if t == 25 else source) for _ in range(n)]
        raise ValueError(f"KV3 type {t}")

    return value(kind())


def keyvalues(path):
    s = re.sub(r'(?m)^((?:[^"\n]|"[^"\n]*")*?)//.*$', r"\1", path.read_text("utf-8-sig"))
    tokens = iter(re.findall(r'"([^"]*)"|([{}])', s))

    def block():
        out = {}
        for key, brace in tokens:
            if brace == "}":
                break
            val, brace = next(tokens)
            out[key] = block() if brace else val
        return out

    return next(iter(block().values()))


def texture(b):
    o, size = data_block(b)
    w, h, _, fmt, mips = struct.unpack_from("<HHHBB", b, o + 20)
    assert mips == 1, "expected a single mip"
    raw = b[o + size:]
    if fmt == 16:
        return Image.open(io.BytesIO(raw)).convert("RGBA")
    if fmt == 28:
        return Image.frombytes("RGBA", (w, h), raw[-w * h * 4:], "raw", "BGRA")
    assert fmt == 2, f"texture format {fmt}"
    im = Image.frombytes("RGBA", (w, h), raw[-((w + 3) // 4) * ((h + 3) // 4) * 16:], "bcn", 3)
    if im.getchannel("B").getextrema()[1] > 32:
        return im
    # YCoCg packed into DXT5: chroma in R and G, its scale in B (0, 8 or 24), brightness in A
    px = [(y + (r - 128) / k - (g - 128) / k, y + (g - 128) / k, y - (r - 128) / k - (g - 128) / k)
          for r, g, b, y in im.getdata() for k in [b / 8 + 1]]
    out = Image.new("RGBA", (w, h))
    out.putdata([tuple(max(0, min(255, round(c))) for c in p) + (255,) for p in px])
    return out


def sheet(images, w, h, cols, out):
    s = Image.new("RGBA", (w * cols, h * -(-len(images) // cols)))
    for i, im in enumerate(images):
        im = im.resize((w, h), Image.LANCZOS)
        s.paste(im, (i % cols * w, i // cols * h))
    s.convert("RGB").save(HERE / out, quality=82, method=6)


pak = Vpk(GAME / "dota/pak01_dir.vpk")
strings = {k.lower(): v for k, v in re.findall(r'(?m)^\s*"([^"]+)"\s+"([^"]*)"', (ADDON / "resource/addon_english.txt").read_text("utf-8-sig"))}
hero_names = dict(re.findall(r'"(npc_dota_hero_\w+):n"\s+"([^"]+)"', pak.read("resource/localization/abilities_english.txt").decode("utf-8-sig", "replace")))
pool = {k: v for k, v in kv3(pak.read("scripts/dark_carnival_game_mode_item_pool.vdata_c")).items() if isinstance(v, dict)}
defs = keyvalues(ADDON / "scripts/npc/npc_items_relics.txt")
live = {k: v for k, v in defs.items() if v.get("RelicDisabled") != "1"}
# A souvenir is only sold as a Limited Time Offer. server.dll takes the same percentage off on every difficulty.
discount = kv3(pak.read("scripts/dark_carnival_game_mode.vdata_c"))["dark_carnival_act2"]["m_flLimitedTimeOfferPriceDiscount"]
playable = set(re.findall(r'"(npc_dota_hero_\w+)"\s+"1"', (ADDON / "scripts/npc/herolist.txt").read_text("utf-8-sig")))
assert {h["m_sHeroName"] for h in pool.values()} == playable, "hero list and item pool disagree"

heroes, blocked = [], []
for key, h in sorted(pool.items(), key=lambda kv: hero_names[kv[1]["m_sHeroName"]]):
    unit = h["m_sHeroName"]
    attack = re.search(r'"AttackCapabilities"\s+"DOTA_UNIT_CAP_(\w+)_ATTACK"', pak.read(f"scripts/npc/heroes/{unit}.txt").decode())[1]
    lists = []
    for field in ("m_Souvenirs", "m_FlexSouvenirPool"):
        names = h[field]["m_vecItemNames"]
        # server.dll skips a melee-only or ranged-only souvenir on the wrong hero, Troll Warlord excepted
        bad = [n for n in names if live[n].get("RelicRestriction", attack).upper() != attack and key != "troll_warlord"]
        blocked += [[key, n[len(PRE):]] for n in bad]
        lists.append([n[len(PRE):] for n in names if n not in bad])
    heroes.append({"id": key, "name": hero_names[unit], "main": lists[0], "extra": lists[1]})


def describe(key, d):
    values = {k.lower(): v for k, v in {**d, **d.get("AbilityValues", {})}.items()}

    def fill(m):
        if not m[1]:
            return "%"
        v = values[m[1].lower()]
        return v["value"] if isinstance(v, dict) else v

    text = re.sub(r"%(\w*)%", fill, strings[f"dota_tooltip_ability_{key}_description"])
    lines = [s.strip() for s in re.split(r"<br>|\\n", text) if s.strip()]
    assert not re.search(r"[<>]", text.replace("<br>", "")), f"markup in {key}"
    return lines


owner = {s: i for i, h in enumerate(heroes) for s in h["main"] + h["extra"]}
count = Counter(s for h in heroes for s in h["main"] + h["extra"])
assert set(count) == {k[len(PRE):] for k in live}, "a live souvenir is in no pool, or the reverse"
ids = sorted(count, key=lambda s: (count[s] > 1, owner[s] if count[s] == 1 else 0, strings[f"dota_tooltip_ability_{PRE}{s}"]))
by_unit = {h["m_sHeroName"]: k for k, h in pool.items()}
souvenirs, icons = [], []
for s in ids:
    d = live[PRE + s]
    item = {"id": s, "name": strings[f"dota_tooltip_ability_{PRE}{s}"], "text": describe(PRE + s, d),
            "price": round(int(d["ItemCost"]) * (100 - discount) / 100)}
    if d.get("RelicHero") in by_unit:
        item["notWith"] = by_unit[d["RelicHero"]]
    if d.get("RelicExcludeFromDoorPrize") == "1":
        item["noDoorPrize"] = True
    souvenirs.append(item)
    tex = d["AbilityTextureName"]
    tex = tex.replace("file://{images}/", "").removesuffix(".png") if ":" in tex else f"items/{tex.removeprefix('item_')}"
    icons.append(texture(pak.read(f"panorama/images/{tex}_png.vtex_c")))

version = dict(line.split("=", 1) for line in (GAME / "dota/steam.inf").read_text().split("\n") if "=" in line)
data = {
    "date": datetime.strptime(" ".join(version["VersionDate"].split()), "%b %d %Y").strftime("%Y-%m-%d"),
    "build": version["ClientVersion"].strip(),
    "discount": discount,
    "disabled": [strings[f"dota_tooltip_ability_{k}"] for k in defs if k not in live],
    "blocked": blocked, "heroes": heroes, "souvenirs": souvenirs,
}
(HERE / "data.js").write_text("const DATA = " + json.dumps(data, ensure_ascii=False, indent=1) + ";\n", "utf-8", newline="\n")
sheet(icons, 96, 96, 16, "souvenirs.webp")
sheet([texture(pak.read(f"panorama/images/heroes/npc_dota_hero_{h['id']}_png.vtex_c")) for h in heroes], 128, 72, 8, "heroes.webp")
gold = texture(pak.read("panorama/images/hud/icon_gold_psd.vtex_c"))
gold = gold.crop(gold.getchannel("A").point(lambda a: a > 8 and 255).getbbox())  # only the coins, so the page can centre them
gold.resize((60, 39), Image.LANCZOS).save(HERE / "gold.webp", lossless=True)
print(len(souvenirs), "souvenirs,", sum(c == 1 for c in count.values()), "exclusive,", len(heroes), "heroes, blocked:", blocked)
