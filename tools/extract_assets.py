#!/usr/bin/env python3
"""Extract exact resource payloads from the supplied Frozen Fruits 1.4.1 or 2 installer, without executing it."""

from collections import deque
import argparse, hashlib, io, lzma, pathlib, struct as s, zlib
from PIL import Image
from installer import DEFAULT_INSTALLER, DEFAULT_INSTALLER2, ensure_installer


def _read_7z_num(b, p):
    v = b[p]
    p += 1
    mask = 0x80
    val = 0
    for i in range(8):
        if not (v & mask):
            return val | ((v & (mask - 1)) << (8 * i)), p
        val |= b[p] << (8 * i)
        p += 1
        mask >>= 1
    return val, p


def _decode_lzma1(comp, props, out_size):
    lc = props[0] % 9
    pb = (props[0] // 9) // 5
    lp = (props[0] // 9) % 5
    dict_sz = s.unpack_from("<I", props, 1)[0]
    dec = lzma.LZMADecompressor(
        lzma.FORMAT_RAW,
        filters=[
            {
                "id": lzma.FILTER_LZMA1,
                "lc": lc,
                "lp": lp,
                "pb": pb,
                "dict_size": dict_sz,
            }
        ],
    )
    return dec.decompress(comp, max_length=out_size)


def _decode_bcj2(main_s, call_s, jump_s, rc_s, out_size):
    probs = [0x400] * 258
    range_v = 0xFFFFFFFF
    code = s.unpack_from(">I", rc_s, 1)[0]
    rp = 5

    def rc_bit(idx):
        nonlocal range_v, code, rp
        if range_v < 0x1000000:
            range_v <<= 8
            code = ((code << 8) | rc_s[rp]) & 0xFFFFFFFF
            rp += 1
        prob = probs[idx]
        bound = (range_v >> 11) * prob
        if code < bound:
            range_v = bound
            probs[idx] = prob + ((0x800 - prob) >> 5)
            return 0
        range_v -= bound
        code = (code - bound) & 0xFFFFFFFF
        probs[idx] = prob - (prob >> 5)
        return 1

    out = bytearray(out_size)
    op = mp = cp = jp = 0
    prev = 0
    while op < out_size:
        b = main_s[mp]
        mp += 1
        out[op] = b
        op += 1
        if b in (0xE8, 0xE9) or (prev == 0x0F and (b & 0xF0) == 0x80):
            idx = prev if b == 0xE8 else (256 if b == 0xE9 else 257)
            if rc_bit(idx):
                if b == 0xE8:
                    val = s.unpack_from(">I", call_s, cp)[0]
                    cp += 4
                else:
                    val = s.unpack_from(">I", jump_s, jp)[0]
                    jp += 4
                val = (val - (op + 4)) & 0xFFFFFFFF
                s.pack_into("<I", out, op, val)
                op += 4
                prev = out[op - 1]
                continue
        prev = b
    return bytes(out)


def _unpack_fruits2_exe(raw):
    off = raw.find(b"7z\xbc\xaf\x27\x1c")
    assert off != -1, "Not a 7-Zip SFX Frozen Fruits 2 installer"
    next_off, next_sz, _ = s.unpack_from("<QQI", raw, off + 12)
    data_start = off + 32
    h = raw[data_start + next_off : data_start + next_off + next_sz]
    assert h[:2] == b"\x17\x06"
    p = 2
    pack_pos, p = _read_7z_num(h, p)
    num_pack, p = _read_7z_num(h, p)
    p += 1
    pack_sizes = []
    for _ in range(num_pack):
        sz, p = _read_7z_num(h, p)
        pack_sizes.append(sz)
    p += 3
    _, p = _read_7z_num(h, p)
    _, p = _read_7z_num(h, p)
    _, p = _read_7z_num(h, p)
    p += 1 + (h[p] & 0xF)
    psz, p = _read_7z_num(h, p)
    props = h[p : p + psz]
    p += psz
    p += 1
    hdr_usize, p = _read_7z_num(h, p)
    hdr = _decode_lzma1(
        raw[data_start + pack_pos : data_start + pack_pos + pack_sizes[0]],
        props,
        hdr_usize,
    )

    q = 3
    m_pack_pos, q = _read_7z_num(hdr, q)
    m_num_pack, q = _read_7z_num(hdr, q)
    q += 1
    m_pack_sizes = []
    for _ in range(m_num_pack):
        sz, q = _read_7z_num(hdr, q)
        m_pack_sizes.append(sz)
    while hdr[q] != 0x00:
        if hdr[q] == 0x0A:
            q += 2 + 4 * m_num_pack
        else:
            raise ValueError(f"Unexpected 7z header tag {hdr[q]:#x}")
    q += 3
    _, q = _read_7z_num(hdr, q)
    _, q = _read_7z_num(hdr, q)
    nc, q = _read_7z_num(hdr, q)
    coders = []
    for _ in range(nc):
        fl = hdr[q]
        q += 1
        csz = fl & 0xF
        q += csz
        in_st = out_st = 1
        if fl & 0x10:
            in_st, q = _read_7z_num(hdr, q)
            out_st, q = _read_7z_num(hdr, q)
        pr = b""
        if fl & 0x20:
            psz, q = _read_7z_num(hdr, q)
            pr = hdr[q : q + psz]
            q += psz
        coders.append((in_st, out_st, pr))
    tot_out = sum(c[1] for c in coders)
    for _ in range(tot_out - 1):
        _, q = _read_7z_num(hdr, q)
        _, q = _read_7z_num(hdr, q)
    for _ in range(m_num_pack):
        _, q = _read_7z_num(hdr, q)
    assert hdr[q] == 0x0C
    q += 1
    usizes = []
    for _ in range(tot_out):
        sz, q = _read_7z_num(hdr, q)
        usizes.append(sz)

    ppos = data_start + m_pack_pos
    ps = []
    for sz in m_pack_sizes:
        ps.append(raw[ppos : ppos + sz])
        ppos += sz
    solid = _decode_bcj2(
        _decode_lzma1(ps[0], coders[2][2], usizes[2]),
        _decode_lzma1(ps[2], coders[1][2], usizes[1]),
        _decode_lzma1(ps[3], coders[0][2], usizes[0]),
        ps[1],
        usizes[3],
    )
    bin_data = solid[6330 : 6330 + 2569245]
    assert bin_data.startswith(b"idska32\x1a")
    exe = zlib.decompress(bin_data[0x10220 + 4 :])
    assert exe[:2] == b"MZ" and len(exe) == 2478080, (
        "Not the expected Frozen Fruits 2 executable"
    )
    return exe


def _key_tilemap(path):
    # Key #FFFF00 transparency on the tilemap, preserving enclosed yellow pixels in stars and solid yellow tiles.
    im = Image.open(path).convert("RGB")
    rgba = im.convert("RGBA")
    key = lambda p: p[0] > 245 and p[1] > 245 and p[2] < 12
    rgba.putdata([(r, g, b, 0 if key((r, g, b)) else 255) for r, g, b in im.getdata()])
    boxes = [
        (i % 14 * 33, i // 14 * 30, i % 14 * 33 + 33, i // 14 * 30 + 30)
        for i in (*range(87, 95), 15, 21, 28, 81, 101, *range(104, 111))
    ] + [(10, 434, 30, 448)]
    for x, y, r, b in boxes:
        w, h = r - x, b - y
        q = deque(
            (u, v)
            for u in range(w)
            for v in range(h)
            if (u in (0, w - 1) or v in (0, h - 1)) and key(im.getpixel((x + u, y + v)))
        )
        seen = set(q)
        while q:
            u, v = q.popleft()
            for i, j in ((u + 1, v), (u - 1, v), (u, v + 1), (u, v - 1)):
                if (
                    0 <= i < w
                    and 0 <= j < h
                    and (i, j) not in seen
                    and key(im.getpixel((x + i, y + j)))
                ):
                    seen.add((i, j))
                    q.append((i, j))
        for u in range(w):
            for v in range(h):
                if (u, v) not in seen and key(im.getpixel((x + u, y + v))):
                    rgba.putpixel((x + u, y + v), (*im.getpixel((x + u, y + v)), 255))
    rgba.save(path)


def _key_namescreen(path):
    # Key #C4D7FF transparency on Frozen Fruits 2's map creator strip (DDSetColorKey 0x00ffd7c4).
    im = Image.open(path).convert("RGB")
    rgba = im.convert("RGBA")
    rgba.putdata(
        [
            (r, g, b, 0 if (r, g, b) == (196, 215, 255) else 255)
            for r, g, b in im.getdata()
        ]
    )
    rgba.save(path)


def extract_game(installer_path, out, game=1, offline=False):
    key = "installer" if game == 1 else "installer2"
    installer = ensure_installer(installer_path, offline, key=key)
    raw = installer.read_bytes()
    out = pathlib.Path(out)
    out.mkdir(parents=True, exist_ok=True)
    print(f"Installer {game} SHA-256:", hashlib.sha256(raw).hexdigest())
    if game == 1:
        b = zlib.decompress(raw[0x18313:])
        assert b[:2] == b"MZ" and len(b) == 2756608, (
            "Not the expected Frozen Fruits v1.4.1 installer"
        )
    else:
        b = _unpack_fruits2_exe(raw)
    base = 0x17000
    rva = 0x1E000

    def u16(p):
        return s.unpack_from("<H", b, p)[0]

    def name(v):
        if v >> 31:
            p = base + (v & 0x7FFFFFFF)
            return b[p + 2 : p + 2 + 2 * u16(p)].decode("utf-16le")
        return str(v)

    icons = {}
    icon_groups = []

    def walk(off, keys=()):
        p = base + off
        for i in range(u16(p + 12) + u16(p + 14)):
            n, v = s.unpack_from("<II", b, p + 16 + i * 8)
            k = keys + (name(n),)
            if v >> 31:
                walk(v & 0x7FFFFFFF, k)
                continue
            a, l = s.unpack_from("<II", b, base + v)
            data = b[base + a - rva : base + a - rva + l]
            t, n = k[:2]
            path = out / n.lower()
            if game == 2 and not (t in ("2", "3", "14") or t == "LVL"):
                continue
            if t == "2":
                hdr, w, h, planes, bpp, comp, sz, x, y, cl, imp = s.unpack_from(
                    "<IiiHHIIiiII", data
                )
                off_px = (
                    14
                    + hdr
                    + (cl or ((1 << bpp) if bpp <= 8 else 0)) * 4
                    + (12 if comp == 3 and hdr == 40 else 0)
                )
                bmp = b"BM" + s.pack("<IHHI", len(data) + 14, 0, 0, off_px) + data
                Image.open(io.BytesIO(bmp)).convert("RGB").save(
                    path.with_suffix(".png")
                )
            elif t == "3":
                icons[n] = data
            elif t == "14":
                icon_groups.append(data)
            elif t in ("LVL", "WAV", "MIDI"):
                path.with_suffix(
                    {"LVL": ".bin", "WAV": ".wav", "MIDI": ".mid"}[t]
                ).write_bytes(data)

    walk(0)
    assert icon_groups, "Missing icon group resource"
    grp = icon_groups[0]
    _, typ, count = s.unpack_from("<HHH", grp, 0)
    assert typ == 1 and count >= 1
    w, h, colors, resv, planes, bpp, _, iid = s.unpack_from("<BBBBHHIH", grp, 6)
    icon = icons[str(iid)]
    ico = (
        s.pack("<HHH", 0, 1, 1)
        + s.pack("<BBBBHHII", w, h, colors, resv, planes, bpp, len(icon), 22)
        + icon
    )
    Image.open(io.BytesIO(ico)).convert("RGBA").save(out / "favicon.png")
    _key_tilemap(out / "tilemap.png")
    if game == 2 and (out / "namescreen.png").is_file():
        _key_namescreen(out / "namescreen.png")
    assert (out / "levels.bin").stat().st_size == 39 * 481


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("installer", nargs="?", type=pathlib.Path, default=None)
    parser.add_argument("--game", type=int, choices=(1, 2), default=1)
    parser.add_argument(
        "--out",
        type=pathlib.Path,
        default=pathlib.Path(__file__).resolve().parents[1] / ".cache" / "extracted",
    )
    parser.add_argument("--offline", action="store_true")
    args = parser.parse_args()
    inst = args.installer or (
        DEFAULT_INSTALLER if args.game == 1 else DEFAULT_INSTALLER2
    )
    try:
        extract_game(inst, args.out, game=args.game, offline=args.offline)
    except (OSError, ValueError, AssertionError) as exc:
        parser.exit(1, f"Installer: {exc}\n")
    print(f"Extracted Frozen Fruits {args.game} resources to", args.out)
