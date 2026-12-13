#!/usr/bin/env python3
"""Generate faithful vector SVG textures (tilemap.svg, tilemap2.svg, background.svg)."""

import math
from pathlib import Path

OUT_DIR = Path(__file__).resolve().parents[1] / "src/web/svg"


def cell(t, body):
    col, row = t % 14, t // 14
    return (
        f'<svg x="{col * 33}" y="{row * 30}" width="33" height="30" '
        f'viewBox="0 0 33 30">{body}</svg>'
    )


def bevel(fill, hi, lo, inner="", border="#141414"):
    return (
        f'<rect width="33" height="30" fill="{fill}"/>'
        f'<path d="M0 0 H33 L30.5 2.5 H2.5 V27.5 L0 30 Z" fill="{hi}"/>'
        f'<path d="M33 0 V30 H0 L2.5 27.5 H30.5 V2.5 Z" fill="{lo}"/>'
        f'<rect x="2.5" y="2.5" width="28" height="25" fill="{fill}"/>'
        f'<rect x="0.3" y="0.3" width="32.4" height="29.4" fill="none" '
        f'stroke="{border}" stroke-width="0.6" opacity="0.5"/>'
        f"{inner}"
    )


def og_bevel(idx, tl, br, etl, ebr, inner=""):
    gid = f"tbg-{idx}"
    return (
        f'<defs><linearGradient id="{gid}" x1="0" y1="0" x2="1" y2="1">'
        f'<stop offset="0%" stop-color="{tl}"/><stop offset="100%" stop-color="{br}"/>'
        "</linearGradient></defs>"
        f'<rect width="33" height="30" fill="url(#{gid})"/>'
        f'<path d="M0.6 29.4 V0.6 H32.4" fill="none" stroke="{etl}" stroke-width="1.5"/>'
        f'<path d="M32.4 0.6 V29.4 H0.6" fill="none" stroke="{ebr}" stroke-width="1.5"/>'
        f"{inner}"
    )


def wood_tile(inner="", framed=False):
    # Approved wood_v8 style: rich darker solid 45° diagonal wood stripes + 2.5px beveled border
    palette = ["#5c3d22", "#785535", "#68482b", "#84603e", "#583a20", "#745232"]
    bands = "".join(
        f'<polygon points="{x0},30 {x0+5},30 {x0+35},0 {x0+30},0" fill="{palette[i % len(palette)]}"/>'
        for i, x0 in enumerate(range(-30, 40, 5))
    )
    lines = "".join(
        f'<line x1="{x0}" y1="30" x2="{x0+30}" y2="0" stroke="#3c2310" stroke-width="0.9"/>'
        for x0 in range(-25, 40, 5)
    )
    return (
        '<rect width="33" height="30" fill="#68482b"/>'
        '<polygon points="0,0 33,0 30.5,2.5 2.5,2.5" fill="#b48f6b"/>'
        '<polygon points="0,0 2.5,2.5 2.5,27.5 0,30" fill="#9a7552"/>'
        '<polygon points="33,0 33,30 30.5,27.5 30.5,2.5" fill="#462b14"/>'
        '<polygon points="0,30 2.5,27.5 30.5,27.5 33,30" fill="#321c0a"/>'
        f'<g clip-path="url(#wood-clip)">{bands}{lines}</g>'
        '<rect x="0.35" y="0.35" width="32.3" height="29.3" fill="none" stroke="#100802" stroke-width="0.7"/>'
        + inner
    )


def skull_face(tint="#ffffeb"):
    # Approved skull_blocks_v5 exact OG geometry: bold black outline, close-set eyes, triangular nose, 4 tooth slits
    return (
        f'<path d="M16.5 5.2 C10.5 5.2, 6.8 8.4, 6.8 13.2 C6.8 16.4, 8.6 18.6, 10.6 20 '
        f'L10.6 24 L22.4 24 L22.4 20 C24.4 18.6, 26.2 16.4, 26.2 13.2 C26.2 8.4, 22.5 5.2, 16.5 5.2 Z" '
        f'fill="{tint}" stroke="#000000" stroke-width="1.8" stroke-linejoin="round"/>'
        '<ellipse cx="12.6" cy="13.4" rx="2.75" ry="2.25" fill="#000000" transform="rotate(8 12.6 13.4)"/>'
        '<ellipse cx="20.4" cy="13.4" rx="2.75" ry="2.25" fill="#000000" transform="rotate(-8 20.4 13.4)"/>'
        '<polygon points="16.5,15.3 15.1,18.2 17.9,18.2" fill="#000000"/>'
        '<line x1="13.0" y1="21.2" x2="13.0" y2="24" stroke="#000000" stroke-width="1.15"/>'
        '<line x1="15.3" y1="21.2" x2="15.3" y2="24" stroke="#000000" stroke-width="1.15"/>'
        '<line x1="17.7" y1="21.2" x2="17.7" y2="24" stroke="#000000" stroke-width="1.15"/>'
        '<line x1="20.0" y1="21.2" x2="20.0" y2="24" stroke="#000000" stroke-width="1.15"/>'
    )


def star_poly(cx, cy, r_out, r_in, rot_deg=0):
    pts = []
    for i in range(10):
        ang = math.radians(-90 + rot_deg + i * 36)
        r = r_out if i % 2 == 0 else r_in
        pts.append(f"{cx + r * math.cos(ang):.1f},{cy + r * math.sin(ang):.1f}")
    return " ".join(pts)


def candy_body(edge=""):
    # Exact OG 1-band-per-tile seamless 45° rose/white diagonal stripes (period = 33x30!)
    # Drawn with explicit periodic diagonal polygons (no SVG linearGradient) so Direct2D/WebRender/Skia
    # all rasterize identical, mathematically seamless edges at x=0/33 and y=0/30.
    # Fractional intervals along [0, 1] of the 33px horizontal period (matching #56182a -> #f8e6ea -> #56182a):
    bands = [
        (0.00, 0.12, "#56182a"),
        (0.11, 0.21, "#6b2237"),
        (0.20, 0.30, "#802c44"),
        (0.29, 0.38, "#9e4f66"),
        (0.37, 0.46, "#bc7288"),
        (0.45, 0.52, "#daa8b8"),
        (0.51, 0.87, "#f8e6ea"),
        (0.86, 0.91, "#c8889c"),
        (0.90, 0.95, "#96425a"),
        (0.94, 1.01, "#722940"),
    ]
    polys = ['<rect width="33" height="30" fill="#56182a"/>']
    for u0, u1, col in bands:
        for k in (-1, 0, 1):
            x0 = (k + u0) * 33.0
            x1 = (k + u1) * 33.0
            polys.append(
                f'<polygon points="{x0:.2f},30 {x1:.2f},30 {x1+33:.2f},0 {x0+33:.2f},0" fill="{col}"/>'
            )
    stripes = "".join(polys)
    if edge == "T":
        stripes += '<rect x="0" y="0" width="33" height="2" fill="#0c0408"/>'
    elif edge == "B":
        stripes += '<rect x="0" y="28" width="33" height="2" fill="#0c0408"/>'
    elif edge == "L":
        stripes += '<rect x="0" y="0" width="2" height="30" fill="#0c0408"/>'
    elif edge == "R":
        stripes += '<rect x="31" y="0" width="2" height="30" fill="#0c0408"/>'
    return stripes


def grass_top(edge=""):
    # OG olive-gold grass crest with dark wavy underside over olive earth (seamless 33px period)
    b = (
        '<rect width="33" height="30" fill="#6b803e"/>'
        '<circle cx="6" cy="17" r="1.4" fill="#52642a"/><circle cx="20" cy="15" r="1.5" fill="#52642a"/>'
        '<circle cx="13" cy="24" r="1.5" fill="#7e964a"/><circle cx="27" cy="23" r="1.3" fill="#52642a"/>'
        '<path d="M0 7 Q4.125 11 8.25 7 Q12.375 11 16.5 7 Q20.625 11 24.75 7 Q28.875 11 33 7 '
        'L33 11 Q28.875 15 24.75 11 Q20.625 15 16.5 11 Q12.375 15 8.25 11 Q4.125 15 0 11 Z" fill="#1e240c" opacity="0.8"/>'
        '<path d="M0 0 H33 V7.5 Q28.875 10.5 24.75 7.5 Q20.625 10.5 16.5 7.5 Q12.375 10.5 8.25 7.5 Q4.125 10.5 0 7.5 Z" fill="#a8b458"/>'
        '<rect x="0" y="0" width="33" height="2.6" fill="#c6d074"/>'
        '<rect x="0" y="0" width="33" height="1" fill="#2c3214"/>'
    )
    if edge == "L":
        b += '<rect x="0" y="0" width="2" height="30" fill="#0c1006"/>'
    elif edge == "R":
        b += '<rect x="31" y="0" width="2" height="30" fill="#0c1006"/>'
    return b


def grass_fill(edge=""):
    b = (
        '<rect width="33" height="30" fill="#687a38"/>'
        '<circle cx="6" cy="6" r="1.5" fill="#4f5e28"/><circle cx="20" cy="10" r="1.4" fill="#7c9244"/>'
        '<circle cx="12" cy="20" r="1.5" fill="#4f5e28"/><circle cx="26" cy="24" r="1.4" fill="#7c9244"/>'
    )
    if edge == "L":
        b += '<rect x="0" y="0" width="2" height="30" fill="#0c1006"/>'
    elif edge == "R":
        b += '<rect x="31" y="0" width="2" height="30" fill="#0c1006"/>'
    return b


def brick_tile():
    # Seamless 2-row chunky stone bricks (15px tall per row), flush to all 4 edges with zero black outer border!
    def one_brick(x, y, w, h, left_bevel=True, right_bevel=True):
        b = 2.0
        parts = [f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="#7c806a"/>']
        # Top highlight
        lx = x + b if left_bevel else x
        rx = x + w - b if right_bevel else x + w
        parts.append(
            f'<polygon points="{x},{y} {x+w},{y} {rx},{y+b} {lx},{y+b}" fill="#b8bca4"/>'
        )
        # Bottom shadow
        parts.append(
            f'<polygon points="{x},{y+h} {lx},{y+h-b} {rx},{y+h-b} {x+w},{y+h}" fill="#4c5044"/>'
        )
        # Left highlight
        if left_bevel:
            parts.append(
                f'<polygon points="{x},{y} {x+b},{y+b} {x+b},{y+h-b} {x},{y+h}" fill="#b8bca4"/>'
            )
        # Right shadow
        if right_bevel:
            parts.append(
                f'<polygon points="{x+w},{y} {x+w},{y+h} {x+w-b},{y+h-b} {x+w-b},{y+b}" fill="#4c5044"/>'
            )
        return "".join(parts)

    return (
        '<rect width="33" height="30" fill="#4c5044"/>'
        # Row 0 (y=0..14.5): left half-brick (no left bevel) + right half-brick (no right bevel)
        + one_brick(0, 0, 16, 14.5, left_bevel=False, right_bevel=True)
        + one_brick(17, 0, 16, 14.5, left_bevel=True, right_bevel=False)
        # Row 1 (y=15.5..30): 1 full 33px wide brick flush to x=0..33 and y=30
        + one_brick(0, 15.5, 33, 14.5, left_bevel=True, right_bevel=True)
    )


def build_tilemap(game_num: int) -> str:
    # Menu background fills: solid rich colors in FF1, dark scanlines in FF2
    def menu_bg_tile(t, solid_hex):
        if game_num == 1:
            return cell(t, f'<rect width="33" height="30" fill="{solid_hex}"/>')
        return cell(t, f'<rect width="33" height="30" fill="url(#stripe-{t})"/>')

    parts = [
        '<svg xmlns="http://www.w3.org/2000/svg" width="463" height="449" viewBox="0 0 463 449">',
        "<defs>",
        '<clipPath id="wood-clip"><rect x="2.5" y="2.5" width="28" height="25"/></clipPath>',
        '<linearGradient id="candy-band" x1="0" y1="0" x2="1" y2="1">'
        '<stop offset="0%" stop-color="#56182a"/><stop offset="11%" stop-color="#802c44"/>'
        '<stop offset="22%" stop-color="#bc7288"/><stop offset="26%" stop-color="#f8e6ea"/>'
        '<stop offset="43%" stop-color="#f8e6ea"/><stop offset="46.5%" stop-color="#96425a"/>'
        '<stop offset="50%" stop-color="#56182a"/><stop offset="61%" stop-color="#802c44"/>'
        '<stop offset="72%" stop-color="#bc7288"/><stop offset="76%" stop-color="#f8e6ea"/>'
        '<stop offset="93%" stop-color="#f8e6ea"/><stop offset="96.5%" stop-color="#96425a"/>'
        '<stop offset="100%" stop-color="#56182a"/></linearGradient>',
        '<linearGradient id="rainbow" x1="0" y1="0" x2="0" y2="1">'
        '<stop offset="0%" stop-color="#fff048"/><stop offset="22%" stop-color="#ff80c8"/>'
        '<stop offset="45%" stop-color="#b878ff"/><stop offset="70%" stop-color="#58dcff"/>'
        '<stop offset="100%" stop-color="#58f088"/></linearGradient>',
        '<linearGradient id="ice" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f0fcff"/><stop offset="48%" stop-color="#98e0ff"/><stop offset="100%" stop-color="#d8f4ff"/></linearGradient>',
        '<linearGradient id="pipe" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#003800"/><stop offset="12%" stop-color="#009c00"/><stop offset="28%" stop-color="#48ff48"/><stop offset="40%" stop-color="#c8ffc8"/><stop offset="52%" stop-color="#18e018"/><stop offset="76%" stop-color="#009000"/><stop offset="90%" stop-color="#005000"/><stop offset="100%" stop-color="#002800"/></linearGradient>',
        '<linearGradient id="star-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fff868"/><stop offset="55%" stop-color="#ffd000"/><stop offset="100%" stop-color="#d88800"/></linearGradient>',
        '<linearGradient id="font-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ffaa18"/><stop offset="60%" stop-color="#ff7400"/><stop offset="100%" stop-color="#e85800"/></linearGradient>',
        '<linearGradient id="logo-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fff020"/><stop offset="36%" stop-color="#ff30c0"/><stop offset="72%" stop-color="#58e8ff"/><stop offset="100%" stop-color="#3060ff"/></linearGradient>',
        '<radialGradient id="apple-g" cx="35%" cy="30%" r="68%"><stop offset="0%" stop-color="#ff6048"/><stop offset="42%" stop-color="#c82018"/><stop offset="85%" stop-color="#780c08"/><stop offset="100%" stop-color="#4c0604"/></radialGradient>',
        '<radialGradient id="lem-peel" cx="35%" cy="30%" r="70%"><stop offset="0%" stop-color="#fff050"/><stop offset="65%" stop-color="#e8b804"/><stop offset="100%" stop-color="#a87400"/></radialGradient>',
        '<radialGradient id="lem-flesh" cx="40%" cy="35%" r="65%"><stop offset="0%" stop-color="#ffff88"/><stop offset="55%" stop-color="#ffe420"/><stop offset="100%" stop-color="#dca600"/></radialGradient>',
        '<radialGradient id="eggp-g" cx="32%" cy="28%" r="72%"><stop offset="0%" stop-color="#a864a8"/><stop offset="42%" stop-color="#4e164e"/><stop offset="85%" stop-color="#220624"/><stop offset="100%" stop-color="#100212"/></radialGradient>',
        '<pattern id="stripe-122" width="1" height="2" patternUnits="userSpaceOnUse"><rect width="1" height="1" fill="#001031"/><rect y="1" width="1" height="1" fill="#000810"/></pattern>',
        '<pattern id="stripe-123" width="1" height="2" patternUnits="userSpaceOnUse"><rect width="1" height="1" fill="#5a5a08"/><rect y="1" width="1" height="1" fill="#464604"/></pattern>',
        '<pattern id="stripe-124" width="1" height="2" patternUnits="userSpaceOnUse"><rect width="1" height="1" fill="#187b08"/><rect y="1" width="1" height="1" fill="#106004"/></pattern>',
        '<pattern id="stripe-125" width="1" height="2" patternUnits="userSpaceOnUse"><rect width="1" height="1" fill="#08639c"/><rect y="1" width="1" height="1" fill="#044c7a"/></pattern>',
        '<pattern id="stripe-135" width="1" height="2" patternUnits="userSpaceOnUse"><rect width="1" height="1" fill="#731008"/><rect y="1" width="1" height="1" fill="#580a04"/></pattern>',
        '<pattern id="stripe-136" width="1" height="2" patternUnits="userSpaceOnUse"><rect width="1" height="1" fill="#5a1852"/><rect y="1" width="1" height="1" fill="#44103e"/></pattern>',
        '<pattern id="stripe-137" width="1" height="2" patternUnits="userSpaceOnUse"><rect width="1" height="1" fill="#08105a"/><rect y="1" width="1" height="1" fill="#040844"/></pattern>',
        "</defs>",
    ]

    # Row 0 (0..13)
    parts.append(cell(0, grass_top()))
    parts.append(cell(1, grass_fill()))
    parts.append(cell(2, grass_top("L")))
    parts.append(cell(3, grass_top("R")))
    parts.append(cell(4, grass_fill("L")))
    parts.append(cell(5, grass_fill("R")))
    parts.append(
        cell(
            6,
            '<rect width="33" height="30" fill="#7bd673"/>'
            '<polygon points="16.5,0 33,15 16.5,30 0,15" fill="#6bc66b"/>'
            # Wide opposing leaf pairs (x=1.5..31.5) filling the 33x30 solid hitbox like OG
            '<path d="M15.5 23 C9 25 2 22 1.8 17.5 C6 15.5 12 16.5 15.5 20.5 Z" fill="#18e018" stroke="#063c06" stroke-width="1.3" stroke-linejoin="round"/>'
            '<path d="M17.5 23 C24 25 31 22 31.2 17.5 C27 15.5 21 16.5 17.5 20.5 Z" fill="#18e018" stroke="#063c06" stroke-width="1.3" stroke-linejoin="round"/>'
            '<path d="M15.5 9.5 C9 11.5 2 8.5 1.8 4 C6 2 12 3 15.5 7 Z" fill="#18e018" stroke="#063c06" stroke-width="1.3" stroke-linejoin="round"/>'
            '<path d="M17.5 9.5 C24 11.5 31 8.5 31.2 4 C27 2 21 3 17.5 7 Z" fill="#18e018" stroke="#063c06" stroke-width="1.3" stroke-linejoin="round"/>'
            # Subtle leaf vein highlights
            '<path d="M14 21.5 Q8.5 21 4.2 18.4 M19 21.5 Q24.5 21 28.8 18.4 M14 8 Q8.5 7.5 4.2 4.9 M19 8 Q24.5 7.5 28.8 4.9" fill="none" stroke="#80ff78" stroke-width="1.0" stroke-linecap="round" opacity="0.7"/>'
            # Thick continuous stem centered at x=16.5 extending past y=0/30 so stacked tiles connect seamlessly
            '<path d="M16.5 -2 C16.5 5 15.6 10 16.5 15 C17.4 20 16.5 25 16.5 32" fill="none" stroke="#063c06" stroke-width="6.4"/>'
            '<path d="M16.5 -2 C16.5 5 15.6 10 16.5 15 C17.4 20 16.5 25 16.5 32" fill="none" stroke="#10d810" stroke-width="3.8"/>'
            '<path d="M16.0 -2 C16.0 5 15.1 10 16.0 15 C16.9 20 16.0 25 16.0 32" fill="none" stroke="#80ff78" stroke-width="1.1" opacity="0.65"/>',
        )
    )
    parts.append(cell(7, brick_tile()))
    parts.append(cell(8, candy_body("T")))
    parts.append(cell(9, candy_body("")))
    parts.append(cell(10, candy_body("L")))
    parts.append(cell(11, candy_body("R")))
    parts.append(cell(12, candy_body("B")))
    parts.append(cell(13, wood_tile()))

    # Row 1: Exact OG-faithful Skull Blocks (14..20), OG-beveled Vector Fruits (21..26), Rainbow block (27)
    parts.append(cell(14, wood_tile(skull_face("#e8e4dc"))))
    og_colors = [
        (15, "#fff739", "#f77b18", "#ffff9c", "#de7321", "#ffffeb"),
        (16, "#a5ff29", "#39bd18", "#b5de6b", "#108c29", "#f0ffeb"),
        (17, "#73f7ff", "#1894a5", "#adffe7", "#007b8c", "#ebffff"),
        (18, "#ff8473", "#ce3129", "#ef9ca5", "#a52110", "#ffefef"),
        (19, "#e794ef", "#a539b5", "#ffb5de", "#8410a5", "#ffebff"),
        (20, "#84bdff", "#5242ff", "#d6ceff", "#180084", "#eff3ff"),
    ]
    for t, tl, br, etl, ebr, tint in og_colors:
        parts.append(cell(t, og_bevel(t, tl, br, etl, ebr, skull_face(tint))))

    # 21: Approved true ROUND cut-in-half lemon on exact OG yellow gradient tile!
    lem_segs = []
    for i in range(8):
        a1 = math.radians(i * 45 + 6)
        a2 = math.radians((i + 1) * 45 - 6)
        r = 8.4
        x1, y1 = 16.5 + r * math.cos(a1), 15 + r * math.sin(a1)
        x2, y2 = 16.5 + r * math.cos(a2), 15 + r * math.sin(a2)
        lem_segs.append(
            f'<path d="M16.5 15 L{x1:.2f} {y1:.2f} A{r} {r} 0 0 1 {x2:.2f} {y2:.2f} Z" fill="url(#lem-flesh)"/>'
        )
        am = math.radians(i * 45 + 22.5)
        hx, hy = 16.5 + 5.6 * math.cos(am), 15 + 5.6 * math.sin(am)
        lem_segs.append(f'<circle cx="{hx:.2f}" cy="{hy:.2f}" r="0.9" fill="#ffffff" opacity="0.45"/>')
    parts.append(
        cell(
            21,
            og_bevel(
                21,
                "#fff739",
                "#f77b18",
                "#ffff9c",
                "#de7321",
                '<circle cx="17.1" cy="15.7" r="10.8" fill="#804000" opacity="0.28"/>'
                '<circle cx="16.5" cy="15" r="10.8" fill="url(#lem-peel)" stroke="#744e00" stroke-width="0.9"/>'
                '<circle cx="16.5" cy="15" r="9.3" fill="#fffce2"/>'
                + "".join(lem_segs)
                + '<circle cx="16.5" cy="15" r="1.6" fill="#fffce2"/>'
                + '<ellipse cx="13" cy="11.2" rx="3.3" ry="1.7" fill="#ffffff" opacity="0.5" transform="rotate(-25 13 11.2)"/>',
            ),
        )
    )
    # 22: Crisp detailed sliced kiwi on exact OG green gradient tile
    parts.append(
        cell(
            22,
            og_bevel(
                22,
                "#a5ff29",
                "#39bd18",
                "#b5de6b",
                "#108c29",
                '<ellipse cx="16.5" cy="15" rx="11.5" ry="10" fill="#6a481c" stroke="#382208" stroke-width="0.9"/>'
                '<ellipse cx="16.5" cy="15" rx="9.8" ry="8.4" fill="#78cc20"/>'
                '<ellipse cx="16.5" cy="15" rx="7.2" ry="6" fill="#9ae038" opacity="0.6"/>'
                '<ellipse cx="16.5" cy="15" rx="3.9" ry="2.7" fill="#eef8b8"/>'
                '<g stroke="#d8f088" stroke-width="0.6" opacity="0.65">'
                '<line x1="16.5" y1="15" x2="16.5" y2="7.5"/><line x1="16.5" y1="15" x2="23" y2="10"/>'
                '<line x1="16.5" y1="15" x2="25" y2="15"/><line x1="16.5" y1="15" x2="23" y2="20"/>'
                '<line x1="16.5" y1="15" x2="16.5" y2="22.5"/><line x1="16.5" y1="15" x2="10" y2="20"/>'
                '<line x1="16.5" y1="15" x2="8" y2="15"/><line x1="16.5" y1="15" x2="10" y2="10"/>'
                "</g>"
                '<g fill="#162008">'
                '<circle cx="16.5" cy="9.4" r="0.85"/><circle cx="20.6" cy="10.8" r="0.85"/>'
                '<circle cx="22.8" cy="15" r="0.85"/><circle cx="20.6" cy="19.2" r="0.85"/>'
                '<circle cx="16.5" cy="20.6" r="0.85"/><circle cx="12.4" cy="19.2" r="0.85"/>'
                '<circle cx="10.2" cy="15" r="0.85"/><circle cx="12.4" cy="10.8" r="0.85"/>'
                "</g>",
            ),
        )
    )
    # 23: Glossy ruby twin cherries on exact OG cyan gradient tile
    parts.append(
        cell(
            23,
            og_bevel(
                23,
                "#73f7ff",
                "#1894a5",
                "#adffe7",
                "#007b8c",
                '<path d="M18.5 4.2 Q13.5 9.5 11 16.5 M18.5 4.2 Q20.5 11 22 17.5" stroke="#1e5c0e" stroke-width="1.7" fill="none" stroke-linecap="round"/>'
                '<path d="M18.5 4.5 Q24 3.5 26 7 Q21.5 9.2 18.5 6 Z" fill="#2cc020" stroke="#105808" stroke-width="0.6"/>'
                '<circle cx="10.8" cy="19.5" r="5.5" fill="url(#apple-g)" stroke="#4c0606" stroke-width="0.8"/>'
                '<circle cx="22" cy="20.2" r="5.5" fill="url(#apple-g)" stroke="#4c0606" stroke-width="0.8"/>'
                '<ellipse cx="8.8" cy="17.4" rx="1.8" ry="1.1" fill="#ffffff" opacity="0.8" transform="rotate(-28 8.8 17.4)"/>'
                '<ellipse cx="20" cy="18.1" rx="1.8" ry="1.1" fill="#ffffff" opacity="0.8" transform="rotate(-28 20 18.1)"/>',
            ),
        )
    )
    # 24: Glossy 3D crimson apple on exact OG red gradient tile
    parts.append(
        cell(
            24,
            og_bevel(
                24,
                "#ff8473",
                "#ce3129",
                "#ef9ca5",
                "#a52110",
                '<path d="M16.5 8 Q17.5 4.2 19.5 3.6" stroke="#3c2008" stroke-width="1.6" fill="none" stroke-linecap="round"/>'
                '<path d="M17.5 5.8 Q22 4 23.5 6.8 Q20 8.5 17.5 6 Z" fill="#2ec020" stroke="#105408" stroke-width="0.5"/>'
                '<path d="M16.5 7.8 C10 5.5 5.8 11.2 7.4 19.2 C8.8 24.8 13.2 26.2 16.5 24.6 '
                'C19.8 26.2 24.2 24.8 25.6 19.2 C27.2 11.2 23 5.5 16.5 7.8 Z" fill="url(#apple-g)" stroke="#4c0604" stroke-width="0.8"/>'
                '<path d="M14 9 Q16.5 10.8 19 9" fill="none" stroke="#600806" stroke-width="1" opacity="0.7"/>'
                '<ellipse cx="11.5" cy="12.5" rx="2.4" ry="4" fill="#ffd0c4" opacity="0.65" transform="rotate(-20 11.5 12.5)"/>'
                '<ellipse cx="10.8" cy="11.2" rx="1" ry="1.8" fill="#ffffff" opacity="0.8" transform="rotate(-20 10.8 11.2)"/>',
            ),
        )
    )
    # 25: Sleek glossy eggplant on exact OG pink gradient tile
    parts.append(
        cell(
            25,
            og_bevel(
                25,
                "#e794ef",
                "#a539b5",
                "#ffb5de",
                "#8410a5",
                '<path d="M13 7.5 C9 12.5 11.2 25.2 19.5 25.2 C24.8 25.2 24.5 15.8 17 7.5 Z" fill="url(#eggp-g)" stroke="#160218" stroke-width="0.8"/>'
                '<path d="M10.5 7.8 L14 3.8 L16.2 6 L19 7.8 L16.2 9.5 L13.8 8.2 L12.2 10.2 Z" fill="#28a420" stroke="#104c0c" stroke-width="0.7" stroke-linejoin="round"/>'
                '<path d="M14.2 11.8 C13.4 15.8 15 20.2 18 22.2" fill="none" stroke="#f0c8f8" stroke-width="2" stroke-linecap="round" opacity="0.72"/>'
                '<ellipse cx="14.2" cy="13.5" rx="0.9" ry="2.2" fill="#ffffff" opacity="0.75" transform="rotate(-10 14.2 13.5)"/>',
            ),
        )
    )
    # 26: Detailed cluster of glossy purple grapes on exact OG blue gradient tile
    grape_pts = [
        (11.8, 10.6), (16.5, 10.6), (21.2, 10.6),
        (9.8, 15.2), (14.2, 15.2), (18.8, 15.2), (23.2, 15.2),
        (12.2, 19.8), (16.8, 19.8), (21.0, 19.8),
        (16.5, 23.8),
    ]
    grapes = "".join(
        f'<circle cx="{gx}" cy="{gy}" r="3.6" fill="url(#eggp-g)" stroke="#180420" stroke-width="0.65"/>'
        f'<circle cx="{gx-1.1:.1f}" cy="{gy-1.1:.1f}" r="0.9" fill="#e8c0f8" opacity="0.75"/>'
        for gx, gy in grape_pts
    )
    parts.append(
        cell(
            26,
            og_bevel(
                26,
                "#84bdff",
                "#5242ff",
                "#d6ceff",
                "#180084",
                '<path d="M16.5 4.2 L16.5 8.5 M16.5 6 L20 5" stroke="#227014" stroke-width="1.8" stroke-linecap="round"/>'
                + grapes,
            ),
        )
    )
    # 27: Crisp 5-stripe horizontal pastel rainbow block matching OG lines + thin bevel
    parts.append(
        cell(
            27,
            '<rect x="0" y="0" width="33" height="6" fill="#fff484"/>'
            '<rect x="0" y="6" width="33" height="6" fill="#ffc4b4"/>'
            '<rect x="0" y="12" width="33" height="6" fill="#c8dcfc"/>'
            '<rect x="0" y="18" width="33" height="6" fill="#f2c0fc"/>'
            '<rect x="0" y="24" width="33" height="6" fill="#9eeaf8"/>'
            '<path d="M0.75 29.25 V0.75 H32.25" fill="none" stroke="#ffffff" stroke-width="1.5" opacity="0.88"/>'
            '<path d="M32.25 0.75 V29.25 H0.75" fill="none" stroke="#18c6ef" stroke-width="1.5" opacity="0.85"/>',
        )
    )

    # Row 2: Matte radial diamond color switches (28..33, centered S3-A with richer centers on R/M/B)
    for t, c_lt, c_mid, c_lo, c_dk in [
        (28, "#fff880", "#f4d810", "#b88200", "#583c00"),
        (29, "#90ff88", "#1cd81c", "#088008", "#044004"),
        (30, "#98f8ff", "#1cd8f0", "#088098", "#044050"),
        (31, "#ff4838", "#dc1814", "#8c0808", "#480404"),
        (32, "#f84cf8", "#d418d4", "#800880", "#440444"),
        (33, "#4868ff", "#2040e4", "#0e1c8c", "#08104c"),
    ]:
        gid = f"sw-{t}"
        parts.append(
            cell(
                t,
                f'<defs><radialGradient id="{gid}" cx="50%" cy="50%" r="56%">'
                f'<stop offset="0%" stop-color="{c_lt}"/>'
                f'<stop offset="52%" stop-color="{c_mid}"/>'
                f'<stop offset="100%" stop-color="{c_lo}"/>'
                f"</radialGradient></defs>"
                + wood_tile(
                    f'<polygon points="16.5,5.8 25.2,15 16.5,24.2 7.8,15" '
                    f'fill="url(#{gid})" stroke="{c_dk}" stroke-width="1.3" stroke-linejoin="round"/>',
                    framed=True,
                ),
            )
        )

    for t, c1, c2 in [
        (35, "#ffe838", "#d87800"),
        (36, "#58ff48", "#108808"),
        (37, "#64f4ff", "#1088a8"),
        (38, "#ff6050", "#a8140c"),
        (39, "#f870f8", "#901890"),
        (40, "#6484ff", "#1424a8"),
        (41, "#ffffff", "#78b8e0"),
    ]:
        gid = f"ball-{t}"
        parts.append(
            cell(
                t,
                f'<defs><radialGradient id="{gid}" cx="34%" cy="30%" r="68%">'
                f'<stop offset="0%" stop-color="#ffffff"/><stop offset="36%" stop-color="{c1}"/>'
                f'<stop offset="100%" stop-color="{c2}"/></radialGradient></defs>'
                f'<circle cx="10" cy="10" r="7.45" fill="url(#{gid})" stroke="#0c0c0c" stroke-width="1.1"/>'
                '<ellipse cx="7.5" cy="7.1" rx="2.0" ry="1.25" fill="#ffffff" opacity="0.7" transform="rotate(-25 7.5 7.1)"/>',
            )
        )

    # Row 3: 44px-wide Green Zeppelins (42+43 facing RIGHT, 44+45 facing LEFT), Starbursts (46..50), Portals (51..55)
    # 42+43: Zeppelin facing RIGHT (x=0..44, y=90..120)
    parts.append(
        '<svg x="0" y="90" width="44" height="30" viewBox="0 0 44 30">'
        '<g transform="translate(44,0) scale(-1,1)">'
        '<ellipse cx="22" cy="14" rx="18" ry="10.5" fill="#18e018" stroke="#083808" stroke-width="1.3"/>'
        '<ellipse cx="20" cy="10" rx="12" ry="4" fill="#90ff88" opacity="0.55"/>'
        '<path d="M4.5 14 H39.5 M8 9 H36 M8 19 H36" stroke="#0c780c" stroke-width="1"/>'
        '<rect x="15" y="24" width="14" height="4.5" rx="1.2" fill="#f4ec38" stroke="#101010" stroke-width="1.1"/>'
        '<polygon points="36,8 43,4 40,14 43,24 36,20" fill="#f4ec38" stroke="#101010" stroke-width="1"/>'
        '<polygon points="5,11 1,14 5,17" fill="#f4ec38" stroke="#101010" stroke-width="0.9"/>'
        "</g></svg>"
    )
    # 44+45: Zeppelin facing LEFT (x=66..110, y=90..120)
    parts.append(
        '<svg x="66" y="90" width="44" height="30" viewBox="0 0 44 30">'
        '<ellipse cx="22" cy="14" rx="18" ry="10.5" fill="#18e018" stroke="#083808" stroke-width="1.3"/>'
        '<ellipse cx="20" cy="10" rx="12" ry="4" fill="#90ff88" opacity="0.55"/>'
        '<path d="M4.5 14 H39.5 M8 9 H36 M8 19 H36" stroke="#0c780c" stroke-width="1"/>'
        '<rect x="15" y="24" width="14" height="4.5" rx="1.2" fill="#f4ec38" stroke="#101010" stroke-width="1.1"/>'
        '<polygon points="36,8 43,4 40,14 43,24 36,20" fill="#f4ec38" stroke="#101010" stroke-width="1"/>'
        '<polygon points="5,11 1,14 5,17" fill="#f4ec38" stroke="#101010" stroke-width="0.9"/>'
        "</svg>"
    )

    # 46..50: Starburst frame 1; 60..64: Starburst frame 2
    for base_t, pts in [
        (46, ((8, 6), (20, 5), (27, 11), (14, 13), (6, 21), (18, 22), (27, 25), (10, 26))),
        (60, ((6, 9), (17, 6), (26, 8), (11, 16), (22, 17), (7, 25), (19, 25), (28, 22))),
    ]:
        for offset, col in enumerate(("#f42020", "#20e420", "#f420f4", "#3454fc", "#fc9810")):
            stars = "".join(
                f'<polygon points="{star_poly(cx, cy, 4.2, 1.8, offset * 9)}" fill="{col}" stroke="#141414" stroke-width="0.6"/>'
                for cx, cy in pts
            )
            parts.append(cell(base_t + offset, stars))

    # 51..55: 5 Portal / Vortex tiles (Red, Green, Magenta, Blue, Gold — approved P5 OG swirl + 4-point sparkles)
    def portal_arm(r_in, r_out, a0, turns, w_in, w_out, steps=22):
        pts_a, pts_b = [], []
        for s in range(steps + 1):
            u = s / steps
            r = r_in + (r_out - r_in) * (u ** 0.92)
            ang = a0 + turns * 2 * math.pi * u
            w = (w_in + (w_out - w_in) * math.sin(u * math.pi)) * (1.0 - 0.12 * u)
            nx, ny = math.cos(ang), math.sin(ang)
            pts_a.append((16.5 + (r + w * 0.5) * nx, 15.0 + (r + w * 0.5) * ny * 0.90))
            pts_b.append((16.5 + max(0.2, r - w * 0.5) * nx, 15.0 + max(0.2, r - w * 0.5) * ny * 0.90))
        pts = pts_a + list(reversed(pts_b))
        return "M" + " L".join(f"{x:.2f} {y:.2f}" for x, y in pts) + " Z"

    def sparkle4(cx, cy, r, col, op=0.88):
        ri = r * 0.34
        pts = [
            (cx, cy - r), (cx + ri, cy - ri),
            (cx + r, cy), (cx + ri, cy + ri),
            (cx, cy + r), (cx - ri, cy + ri),
            (cx - r, cy), (cx - ri, cy - ri),
        ]
        return f'<polygon points="{" ".join(f"{x:.1f},{y:.1f}" for x, y in pts)}" fill="{col}" opacity="{op}"/>'

    for t, dk, base, mid, fg, hi in [
        (51, "#4a0000", "#630000", "#840800", "#b80c04", "#dc1808"),
        (52, "#004200", "#006300", "#088004", "#0cb40c", "#18e718"),
        (53, "#4a004a", "#630063", "#841484", "#bc08b4", "#f018f0"),
        (54, "#182142", "#222c60", "#323c84", "#4c5ec0", "#6c7ef8"),
        (55, "#4a3100", "#5e4408", "#885e08", "#bc880c", "#f4b014"),
    ]:
        gid = f"portal-{t}"
        arms = []
        for k in range(4):
            a0 = k * math.pi / 2 + 0.3
            arms.append(f'<path d="{portal_arm(1.5, 13.2, a0 + 0.35, 0.52, 1.0, 2.6)}" fill="{dk}" opacity="0.65"/>')
            arms.append(f'<path d="{portal_arm(1.4, 12.8, a0, 0.52, 1.0, 3.0)}" fill="{fg}" opacity="0.9"/>')
            arms.append(f'<path d="{portal_arm(1.2, 10.4, a0 + 0.08, 0.48, 0.45, 1.2)}" fill="{hi}" opacity="0.68"/>')
        stars = "".join([
            sparkle4(5.4, 5.2, 2.5, hi, 0.88),
            sparkle4(27.6, 5.2, 2.5, hi, 0.88),
            sparkle4(5.4, 24.8, 2.5, hi, 0.88),
            sparkle4(27.6, 24.8, 2.5, hi, 0.88),
            sparkle4(16.5, 15.0, 2.6, hi, 0.95),
        ])
        parts.append(
            cell(
                t,
                f'<defs><radialGradient id="{gid}" cx="50%" cy="50%" r="56%">'
                f'<stop offset="0%" stop-color="{mid}"/>'
                f'<stop offset="60%" stop-color="{base}"/>'
                f'<stop offset="100%" stop-color="{dk}"/>'
                f"</radialGradient></defs>"
                f'<rect width="33" height="30" fill="url(#{gid})"/>'
                + "".join(arms)
                + stars,
            )
        )

    # Row 4: Bomb (56), Ice (57), Archway (58), Blue swirl (59), Blue devil (65..72)
    parts.append(
        cell(
            56,
            wood_tile(
                '<circle cx="15" cy="17.5" r="8.5" fill="#3a3e44" stroke="#101214" stroke-width="1.2"/>'
                '<circle cx="12" cy="14" r="2.4" fill="#98a0a8"/>'
                '<path d="M19 10.5 Q23 6 26.5 7.5" fill="none" stroke="#d4b068" stroke-width="2" stroke-linecap="round"/>'
                f'<polygon points="{star_poly(27, 7.5, 3.8, 1.5)}" fill="#ffe820" stroke="#ff3010" stroke-width="0.8"/>',
                framed=True,
            ),
        )
    )
    parts.append(
        cell(
            57,
            '<rect width="33" height="30" fill="url(#ice)"/>'
            '<path d="M0 0 H33 L30 3 H3 V27 L0 30 Z" fill="#ffffff" opacity="0.7"/>'
            '<path d="M33 0 V30 H0 L3 27 H30 V3 Z" fill="#60b8e8" opacity="0.6"/>'
            '<path d="M5 11 L13 5 M16 25 L28 15 M8 22 L15 16" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round" opacity="0.8"/>',
        )
    )
    parts.append(
        cell(
            58,
            '<rect width="33" height="30" fill="#70140c" stroke="#280402" stroke-width="1.5"/>'
            '<path d="M6.5 28.5 V14 A10 10 0 0 1 26.5 14 V28.5 Z" fill="#0a0a0c" stroke="#d09c84" stroke-width="2"/>',
        )
    )
    parts.append(
        cell(
            59,
            '<rect width="33" height="30" fill="#2c4cc4"/>'
            '<path d="M16.5 15 m-10 0 a10 10 0 1 1 20 0 a6.5 6.5 0 1 1 -13 0" fill="none" stroke="#84a8ff" stroke-width="2.6" stroke-linecap="round"/>',
        )
    )
    # 65..72: Animated 8-frame 360° rotating Blue Devil / Gargoyle
    devil_frames = [
        # 65: Front view (symmetric)
        '<path d="M7 10 C7 4,26 4,26 10 L25 22 L21 28 L12 28 L8 22 Z" fill="#1850e8" stroke="#061244" stroke-width="1.3"/>'
        '<polygon points="6,4 11,9 6,12" fill="#e8ecff" stroke="#061244" stroke-width="0.9"/>'
        '<polygon points="27,4 22,9 27,12" fill="#e8ecff" stroke="#061244" stroke-width="0.9"/>'
        '<ellipse cx="12.5" cy="15" rx="2.3" ry="1.8" fill="#ff2018"/><ellipse cx="20.5" cy="15" rx="2.3" ry="1.8" fill="#ff2018"/>'
        '<path d="M11 22 H22 L20.5 25 L19 22.5 L14 22.5 L12.5 25 Z" fill="#ffffff"/>',
        # 66: Slight turn left
        '<path d="M6.5 10 C6.5 4,25.5 4,26 10 L24.5 22 L19.5 28 L11 28 L7.5 22 Z" fill="#1850e8" stroke="#061244" stroke-width="1.3"/>'
        '<polygon points="6,4 10,9 5.5,11.5" fill="#e8ecff" stroke="#061244" stroke-width="0.9"/>'
        '<polygon points="25,4 21,9 26,11.5" fill="#e8ecff" stroke="#061244" stroke-width="0.9"/>'
        '<ellipse cx="11" cy="15" rx="2.1" ry="1.8" fill="#ff2018"/><ellipse cx="18.5" cy="15" rx="2.2" ry="1.8" fill="#ff2018"/>'
        '<path d="M9.5 22 H19.5 L18 25 L16.5 22.5 L12 22.5 L11 25 Z" fill="#ffffff"/>',
        # 67: Left profile (facing left)
        '<path d="M6 12 C6 5,24 4,26 12 C27 18,22 25,15 28 L10 26 L7 20 Z" fill="#1850e8" stroke="#061244" stroke-width="1.3"/>'
        '<polygon points="10,4 15,10 10,11" fill="#e8ecff" stroke="#061244" stroke-width="0.9"/>'
        '<ellipse cx="9.5" cy="15" rx="2" ry="1.8" fill="#ff2018"/>'
        '<path d="M7.5 21.5 L14 22 L12.5 24.5 L8.5 23.5 Z" fill="#ffffff"/>',
        # 68: Rear 3/4 left
        '<path d="M7 11 C7 4,25 4,26 11 C27 19,22 27,16 28 C10 27,6 19,7 11 Z" fill="#1444cc" stroke="#061244" stroke-width="1.3"/>'
        '<ellipse cx="18" cy="12" rx="6" ry="5" fill="#3070ff" opacity="0.45"/>'
        '<polygon points="6,5 10,9 6,11" fill="#dce2f8" stroke="#061244" stroke-width="0.9"/>',
        # 69: Back view (symmetric)
        '<path d="M7 11 C7 4,26 4,26 11 C26 19,22 27,16.5 28 C11 27,7 19,7 11 Z" fill="#123ec0" stroke="#061244" stroke-width="1.3"/>'
        '<ellipse cx="16.5" cy="12" rx="7" ry="5.5" fill="#3070ff" opacity="0.4"/>'
        '<polygon points="6,5 9.5,9 6.5,11" fill="#dce2f8" stroke="#061244" stroke-width="0.9"/>'
        '<polygon points="27,5 23.5,9 26.5,11" fill="#dce2f8" stroke="#061244" stroke-width="0.9"/>',
        # 70: Rear 3/4 right
        '<path d="M7 11 C8 4,26 4,26 11 C27 19,23 27,17 28 C11 27,6 19,7 11 Z" fill="#1444cc" stroke="#061244" stroke-width="1.3"/>'
        '<ellipse cx="15" cy="12" rx="6" ry="5" fill="#3070ff" opacity="0.45"/>'
        '<polygon points="27,5 23,9 27,11" fill="#dce2f8" stroke="#061244" stroke-width="0.9"/>',
        # 71: Right profile (facing right)
        '<path d="M27 12 C27 5,9 4,7 12 C6 18,11 25,18 28 L23 26 L26 20 Z" fill="#1850e8" stroke="#061244" stroke-width="1.3"/>'
        '<polygon points="23,4 18,10 23,11" fill="#e8ecff" stroke="#061244" stroke-width="0.9"/>'
        '<ellipse cx="23.5" cy="15" rx="2" ry="1.8" fill="#ff2018"/>'
        '<path d="M25.5 21.5 L19 22 L20.5 24.5 L24.5 23.5 Z" fill="#ffffff"/>',
        # 72: Slight turn right
        '<path d="M7 10 C7.5 4,26.5 4,26.5 10 L25.5 22 L22 28 L13.5 28 L8.5 22 Z" fill="#1850e8" stroke="#061244" stroke-width="1.3"/>'
        '<polygon points="8,4 12,9 7,11.5" fill="#e8ecff" stroke="#061244" stroke-width="0.9"/>'
        '<polygon points="27,4 23,9 27.5,11.5" fill="#e8ecff" stroke="#061244" stroke-width="0.9"/>'
        '<ellipse cx="14.5" cy="15" rx="2.2" ry="1.8" fill="#ff2018"/><ellipse cx="22" cy="15" rx="2.1" ry="1.8" fill="#ff2018"/>'
        '<path d="M13.5 22 H23.5 L22 25 L21 22.5 L16.5 22.5 L15 25 Z" fill="#ffffff"/>',
    ]
    for idx, body in enumerate(devil_frames):
        parts.append(
            cell(
                65 + idx,
                f'<g transform="translate(16.5,15) scale(1.38,1.15) translate(-16.5,-16)">{body}</g>',
            )
        )

    # Row 5: Crackling electric energy orbs (73..80, no heavy outer black border!), arrows (81..82), hub diamonds (83..84)
    for idx, t in enumerate(range(73, 81)):
        col = "#38f4ff" if idx % 2 == 0 else "#ff3898"
        core = "#ffe838" if idx % 2 == 0 else "#fff060"
        rays = []
        for i in range(10):
            ang = math.radians(idx * 18 + i * 36)
            r1 = 13.5 if i % 2 == 0 else 11.2
            x1, y1 = 16.5 + r1 * math.cos(ang), 15 + r1 * math.sin(ang)
            xm, ym = 16.5 + 7.5 * math.cos(ang + 0.14), 15 + 7.5 * math.sin(ang + 0.14)
            rays.append(f'<path d="M16.5 15 L{xm:.1f} {ym:.1f} L{x1:.1f} {y1:.1f}" fill="none" stroke="{col}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>')
        parts.append(
            cell(
                t,
                "".join(rays)
                + f'<circle cx="16.5" cy="15" r="7" fill="#080c10" stroke="{col}" stroke-width="1.6"/>'
                + f'<circle cx="16.5" cy="15" r="3" fill="{core}"/>',
            )
        )

    # 81..82: Subtle flat OG-style Up/Down arrows on clean light-grey square (no heavy bevel frame)
    parts.append(
        cell(
            81,
            '<rect width="33" height="30" fill="#cfd4d0"/>'
            '<polygon points="16.5,4 27.5,15.5 21.5,15.5 21.5,26 11.5,26 11.5,15.5 5.5,15.5" '
            'fill="url(#star-g)" stroke="#685008" stroke-width="0.9" stroke-linejoin="round"/>',
        )
    )
    parts.append(
        cell(
            82,
            '<rect width="33" height="30" fill="#cfd4d0"/>'
            '<polygon points="16.5,26 27.5,14.5 21.5,14.5 21.5,4 11.5,4 11.5,14.5 5.5,14.5" '
            'fill="url(#star-g)" stroke="#685008" stroke-width="0.9" stroke-linejoin="round"/>',
        )
    )
    parts.append(
        cell(
            83,
            '<rect width="33" height="30" fill="#7bd673"/><polygon points="16.5,0 33,15 16.5,30 0,15" fill="#6bc66b"/>',
        )
    )
    parts.append(
        cell(
            84,
            '<rect width="33" height="30" fill="#52dc44"/><polygon points="16.5,0 33,15 16.5,30 0,15" fill="#3cc430"/>',
        )
    )

    # Row 6: scribble (85), cursor (86), 8 rotating stars (87..94), 95 (95), pastel (96..97)
    parts.append(cell(85, '<path d="M5 10 L15 22 L24 8 M8 22 L26 14" stroke="#e83020" stroke-width="1.5" fill="none"/>'))
    parts.append(cell(86, '<polygon points="4,4 16,10 11,13 15,19 12,21 8,15 4,18" fill="#f88020" stroke="#181818" stroke-width="1.2"/>'))
    for i, t in enumerate(range(87, 95)):
        parts.append(
            cell(
                t,
                f'<polygon points="{star_poly(16.5, 15, 10.5, 4.4, i * 11)}" fill="url(#star-g)" stroke="#181818" stroke-width="1.2"/>',
            )
        )
    parts.append(cell(95, '<rect width="33" height="30" fill="#fff8d0"/><text x="4" y="18" font-family="sans-serif" font-weight="bold" font-size="11" fill="#1880e0">95</text>'))
    parts.append(cell(96, '<rect width="33" height="30" fill="#d8f8d0"/>'))
    parts.append(cell(97, '<rect width="33" height="30" fill="#d0f8f8"/>'))

    # Row 7: Pastel (98..99), 100 (100), Full-width 33px Pipes (101..103), Star-lock gates (104..110), green orb (111)
    parts.append(cell(98, '<rect width="33" height="30" fill="#f8d8d8"/>'))
    parts.append(cell(99, '<rect width="33" height="30" fill="#f0d8f8"/>'))
    parts.append(cell(100, '<rect width="33" height="30" fill="#d8d8f8"/><text x="14" y="20" font-family="sans-serif" font-weight="bold" font-size="10" fill="#2878e0">100</text>'))
    # Pipes (101 = shaft top + wide bottom collar + star, 102 = shaft top + wide bottom collar NO star, 103 = straight shaft)
    # Only vertical side outlines on shafts so stacked pipe tiles connect seamlessly with zero horizontal seam!
    pipe_top_shaft = (
        '<rect x="3" y="0" width="27" height="12.5" fill="url(#pipe)"/>'
        '<line x1="3" y1="0" x2="3" y2="12" stroke="#001800" stroke-width="1.4"/>'
        '<line x1="30" y1="0" x2="30" y2="12" stroke="#001800" stroke-width="1.4"/>'
        '<rect x="0.7" y="11.8" width="31.6" height="17.5" fill="url(#pipe)" stroke="#001800" stroke-width="1.5"/>'
        '<line x1="1.5" y1="13.2" x2="31.5" y2="13.2" stroke="#90ff90" stroke-width="0.9" opacity="0.75"/>'
    )
    parts.append(
        cell(
            101,
            pipe_top_shaft
            + f'<polygon points="{star_poly(16.5, 16, 8.8, 3.9)}" fill="#fff020" stroke="#101010" stroke-width="1.2"/>',
        )
    )
    parts.append(cell(102, pipe_top_shaft))
    parts.append(
        cell(
            103,
            '<rect x="3" y="0" width="27" height="30" fill="url(#pipe)"/>'
            '<line x1="3" y1="0" x2="3" y2="30" stroke="#001800" stroke-width="1.4"/>'
            '<line x1="30" y1="0" x2="30" y2="30" stroke="#001800" stroke-width="1.4"/>',
        )
    )
    for t, num in zip(range(104, 111), (3, 5, 10, 18, 24, 32, 35)):
        parts.append(
            cell(
                t,
                wood_tile(
                    f'<polygon points="{star_poly(16.5, 15, 13.8, 6)}" fill="url(#star-g)" stroke="#101010" stroke-width="1.2"/>'
                    f'<text x="16.5" y="19.5" text-anchor="middle" font-family="Arial,sans-serif" font-weight="900" font-size="11.5" fill="#0c0c0c">{num}</text>',
                    framed=True,
                ),
            )
        )
    parts.append(cell(111, '<circle cx="8" cy="8" r="7" fill="#50e840" stroke="#104808" stroke-width="1.2"/><circle cx="6" cy="6" r="2" fill="#d8ffd8"/>'))

    # Row 8: Shrinking orbs (112..116), "push SPACE or SHIFT !", menu bg tiles (122..125)
    for idx, t in enumerate(range(112, 117)):
        r = max(2.5, 6.5 - idx * 0.9)
        parts.append(cell(t, f'<circle cx="{r+1:.1f}" cy="{r+1:.1f}" r="{r:.1f}" fill="#50e840" stroke="#104808" stroke-width="1"/>'))
    parts.append('<text x="246" y="258" text-anchor="middle" font-family="Arial,sans-serif" font-weight="900" font-size="13" fill="#e82808">push SPACE or SHIFT !</text>')
    parts.append(cell(122, '<rect width="33" height="30" fill="url(#stripe-122)"/>'))
    parts.append(menu_bg_tile(123, "#5a5a08"))
    parts.append(menu_bg_tile(124, "#187b08"))
    parts.append(menu_bg_tile(125, "#08639c"))

    # Row 9..10: Tall condensed logo with crisp offset drop shadow + menu bg tiles (135..139)
    if game_num == 1:
        parts.append(
            '<svg x="0" y="270" width="296" height="53" viewBox="0 0 296 53">'
            '<g transform="translate(150,47) scale(0.73,1.42)">'
            '<text x="0" y="0" text-anchor="middle" font-family="Impact,\'Arial Narrow\',Arial,sans-serif" font-weight="900" font-size="35" fill="#060c44">FROZEN FRUIT FRENZY</text>'
            "</g>"
            '<g transform="translate(148,45) scale(0.73,1.42)">'
            '<text x="0" y="0" text-anchor="middle" font-family="Impact,\'Arial Narrow\',Arial,sans-serif" font-weight="900" font-size="35" fill="url(#logo-g)" stroke="#081468" stroke-width="1.2" paint-order="stroke">FROZEN FRUIT FRENZY</text>'
            "</g></svg>"
        )
    else:
        parts.append(
            '<svg x="0" y="270" width="296" height="53" viewBox="0 0 296 53">'
            '<g transform="translate(120,47) scale(0.76,1.42)">'
            '<text x="0" y="0" text-anchor="middle" font-family="Impact,\'Arial Narrow\',Arial,sans-serif" font-weight="900" font-size="36" fill="#060c44">FROZEN FRUITS</text>'
            "</g>"
            '<g transform="translate(118,45) scale(0.76,1.42)">'
            '<text x="0" y="0" text-anchor="middle" font-family="Impact,\'Arial Narrow\',Arial,sans-serif" font-weight="900" font-size="36" fill="url(#logo-g)" stroke="#081468" stroke-width="1.2" paint-order="stroke">FROZEN FRUITS</text>'
            "</g>"
            '<text x="256" y="45" text-anchor="middle" font-family="Impact,Arial,sans-serif" font-weight="900" font-size="44" fill="#ff20a8" stroke="#480428" stroke-width="1.5" paint-order="stroke" transform="rotate(14 256 30)">2</text>'
            "</svg>"
        )
    parts.append(menu_bg_tile(135, "#731008"))
    parts.append(menu_bg_tile(136, "#5a1852"))
    parts.append(menu_bg_tile(137, "#08105a"))
    for t in (138, 139, 149, 150, 151, 152, 153):
        parts.append(cell(t, '<rect width="33" height="30" fill="url(#stripe-122)"/>'))

    # Row 11..13: Footer tiles 154..173 and 174..193
    for t in range(154, 194):
        if game_num == 1:
            parts.append(cell(t, grass_top() if t < 174 else grass_fill()))
        else:
            parts.append(cell(t, '<rect width="33" height="30" fill="url(#stripe-122)"/>'))

    if game_num == 1:
        parts.append('<text x="238" y="378" font-family="Arial,sans-serif" font-weight="700" font-size="13" fill="#fff030">Sequel to Frozen Fruits out now!</text>')
        parts.append('<text x="132" y="408" font-family="Arial,sans-serif" font-weight="700" font-size="13" fill="#fff030">Visit www.blueskied.com for info</text>')

    # Smooth bold vector font matching OG chunky #ef7300 weight & exact y=0..10 baseline alignment
    glyph_order = "abcdefghijklmnopqrstuvwxyz0123456789-.,%()MW"
    for i, ch in enumerate(glyph_order):
        gx = i * 10
        if ch == "-":
            parts.append(
                f'<svg x="{gx}" y="420" width="10" height="14" viewBox="0 0 10 14">'
                '<rect x="1.8" y="4.3" width="6.4" height="2.4" rx="0.4" fill="#ef7300"/>'
                "</svg>"
            )
        elif ch == "%":
            parts.append(
                f'<svg x="{gx}" y="420" width="10" height="14" viewBox="0 0 10 14">'
                '<circle cx="2.8" cy="3.2" r="1.45" fill="none" stroke="#ef7300" stroke-width="1.55"/>'
                '<circle cx="7.2" cy="8.8" r="1.45" fill="none" stroke="#ef7300" stroke-width="1.55"/>'
                '<line x1="7.7" y1="1.7" x2="2.3" y2="10.3" stroke="#ef7300" stroke-width="1.65" stroke-linecap="round"/>'
                "</svg>"
            )
        elif ch in ("m", "w"):
            parts.append(
                f'<svg x="{gx}" y="420" width="10" height="14" viewBox="0 0 10 14">'
                f'<text x="0.3" y="9.8" font-family="Verdana,Arial,sans-serif" font-weight="900" font-size="12.0" fill="#ef7300" stroke="#ef7300" stroke-width="0.45" paint-order="stroke" textLength="14" lengthAdjust="spacingAndGlyphs">{ch}</text>'
                "</svg>"
            )
        elif ch in ("M", "W"):
            lc = ch.lower()
            parts.append(
                f'<svg x="{gx}" y="420" width="10" height="14" viewBox="0 0 10 14">'
                f'<text x="-9.7" y="9.8" font-family="Verdana,Arial,sans-serif" font-weight="900" font-size="12.0" fill="#ef7300" stroke="#ef7300" stroke-width="0.45" paint-order="stroke" textLength="14" lengthAdjust="spacingAndGlyphs">{lc}</text>'
                "</svg>"
            )
        else:
            parts.append(
                f'<svg x="{gx}" y="420" width="10" height="14" viewBox="0 0 10 14">'
                f'<text x="5" y="9.8" text-anchor="middle" font-family="Verdana,Arial,sans-serif" font-weight="900" font-size="12.0" fill="#ef7300" stroke="#ef7300" stroke-width="0.45" paint-order="stroke">{ch}</text>'
                "</svg>"
            )
    # Bar tiles B (440,420) and C (450,420)
    parts.append('<rect x="440" y="420" width="10" height="14" fill="#31217b"/>')
    parts.append('<rect x="450" y="420" width="10" height="14" fill="#395a18"/>')

    # Row y=434: B (0..10), HUD star (10..30, 20x14 — vertically centered inside the 16px HUD bar)
    parts.append('<rect x="0" y="434" width="10" height="14" fill="url(#stripe-122)"/>')
    parts.append(
        f'<svg x="10" y="434" width="20" height="14" viewBox="0 0 20 14">'
        f'<polygon points="{star_poly(10, 8.2, 5.9, 2.55)}" fill="url(#star-g)" stroke="#101010" stroke-width="1" stroke-linejoin="round"/>'
        "</svg>"
    )
    parts.append("</svg>")
    return "\n".join(parts) + "\n"


def build_background() -> str:
    def tile_wrap(svg_inner, w=99, h=90):
        return "".join(
            f'<g transform="translate({dx},{dy})">{svg_inner}</g>'
            for dx in (-w, 0, w)
            for dy in (-h, 0, h)
        )

    defs = """
    <filter id="f-cloud" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.065 0.085" numOctaves="4" seed="2" stitchTiles="stitch" result="n"/>
      <feColorMatrix type="matrix" values="0 0 0 0 0.85  0 0 0 0 0.96  0 0 0 0 1  0 0 0 1.4 -0.45"/>
    </filter>
    <filter id="f-marble" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.055" numOctaves="4" seed="7" stitchTiles="stitch"/>
      <feColorMatrix type="matrix" values="0.35 0 0 0 0.14  0.25 0 0 0 0.09  0.18 0 0 0 0.06  0 0 0 0 1"/>
    </filter>
    <filter id="f-sand" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.07" numOctaves="4" seed="11" stitchTiles="stitch"/>
      <feColorMatrix type="matrix" values="0.32 0 0 0 0.68  0.26 0 0 0 0.56  0.20 0 0 0 0.40  0 0 0 0 1"/>
    </filter>
    <filter id="f-pink" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.11" numOctaves="3" seed="15" stitchTiles="stitch"/>
      <feColorMatrix type="matrix" values="0.16 0 0 0 0.88  0.14 0 0 0 0.70  0.16 0 0 0 0.78  0 0 0 0 1"/>
    </filter>
    <filter id="f-coral" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="turbulence" baseFrequency="0.45" numOctaves="2" seed="19" stitchTiles="stitch"/>
      <feColorMatrix type="matrix" values="0.42 0 0 0 0.72  0.34 0 0 0 0.28  0.34 0 0 0 0.28  0 0 0 0 1"/>
    </filter>
    <filter id="f-granite" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="turbulence" baseFrequency="0.35" numOctaves="3" seed="23" stitchTiles="stitch"/>
      <feColorMatrix type="matrix" values="0.32 0 0 0 0.32  0.26 0 0 0 0.24  0.28 0 0 0 0.27  0 0 0 0 1"/>
    </filter>
    <filter id="f-moss" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.095" numOctaves="4" seed="29" stitchTiles="stitch"/>
      <feColorMatrix type="matrix" values="0.28 0.14 0 0 0.48  0.18 0.34 0 0 0.50  0.18 0.14 0.16 0 0.50  0 0 0 0 1"/>
    </filter>
    <filter id="f-plaster" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.12" numOctaves="4" seed="31" stitchTiles="stitch"/>
      <feColorMatrix type="matrix" values="0.32 0 0 0 0.44  0.33 0 0 0 0.45  0.24 0 0 0 0.32  0 0 0 0 1"/>
    </filter>
    <radialGradient id="b0c" cx="45%" cy="40%" r="55%">
      <stop offset="0%" stop-color="#221022"/><stop offset="45%" stop-color="#483644"/>
      <stop offset="76%" stop-color="#6c5864"/><stop offset="100%" stop-color="#2a1628"/>
    </radialGradient>
    <radialGradient id="b3g">
      <stop offset="0%" stop-color="#c4d8ff" stop-opacity="0.85"/><stop offset="60%" stop-color="#84a4ff" stop-opacity="0.4"/>
      <stop offset="100%" stop-color="#6484f4" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="b10-fan" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#ff6e20"/>
      <stop offset="32%" stop-color="#dc4a10"/>
      <stop offset="46%" stop-color="#ff7828"/>
      <stop offset="68%" stop-color="#da480e"/>
      <stop offset="82%" stop-color="#ff7c2e"/>
      <stop offset="100%" stop-color="#e45214" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="b13g">
      <stop offset="0%" stop-color="#eef488" stop-opacity="0.85"/><stop offset="55%" stop-color="#b8c474" stop-opacity="0.4"/>
      <stop offset="100%" stop-color="#8a9276" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="b14c"><stop offset="0%" stop-color="#b8f0ff" stop-opacity="0.55"/><stop offset="100%" stop-color="#eef2f6" stop-opacity="0"/></radialGradient>
    <radialGradient id="b14p"><stop offset="0%" stop-color="#ffd0ec" stop-opacity="0.55"/><stop offset="100%" stop-color="#eef2f6" stop-opacity="0"/></radialGradient>
    <radialGradient id="b14y"><stop offset="0%" stop-color="#f4f8b8" stop-opacity="0.55"/><stop offset="100%" stop-color="#eef2f6" stop-opacity="0"/></radialGradient>
    """

    tiles = []

    def add_tile(n, content):
        x, y = (n % 4) * 99, (n // 4) * 90
        tiles.append(f'<svg x="{x}" y="{y}" width="99" height="90" viewBox="0 0 99 90">{content}</svg>')

    # 0: Cellular purple-brown stone
    b0 = '<ellipse cx="22" cy="20" rx="25" ry="19" fill="url(#b0c)"/><ellipse cx="74" cy="18" rx="27" ry="21" fill="url(#b0c)"/><ellipse cx="48" cy="54" rx="27" ry="21" fill="url(#b0c)"/><ellipse cx="10" cy="76" rx="24" ry="18" fill="url(#b0c)"/>'
    add_tile(0, '<rect width="99" height="90" fill="#241424"/>' + tile_wrap(b0))
    # 1: Sky & organic stitched clouds
    add_tile(1, '<rect width="99" height="90" fill="#58b8ff"/><rect width="99" height="90" filter="url(#f-cloud)"/>')
    # 2: Dark brown stitched marble
    add_tile(2, '<rect width="99" height="90" filter="url(#f-marble)"/>')
    # 3: Periwinkle blue soft dunes
    b3 = '<ellipse cx="28" cy="24" rx="36" ry="26" fill="url(#b3g)"/><ellipse cx="76" cy="64" rx="38" ry="28" fill="url(#b3g)"/>'
    add_tile(3, '<rect width="99" height="90" fill="#7090fa"/>' + tile_wrap(b3))
    # 4: Lavender brushed ice (extended past y=0/90 so diagonal strokes wrap with zero seam)
    b4 = []
    for k in range(-6, 11):
        x0 = k * 16.5
        b4.append(f'<line x1="{x0-49.5}" y1="-45" x2="{x0+148.5}" y2="135" stroke="#cfc0e8" stroke-width="2.5" opacity="0.45"/>')
        b4.append(f'<line x1="{x0-43.5}" y1="-45" x2="{x0+154.5}" y2="135" stroke="#ffffff" stroke-width="2" opacity="0.6"/>')
    add_tile(4, '<rect width="99" height="90" fill="#eee8f8"/>' + "".join(b4))
    # 5: Warm tan sandstone
    add_tile(5, '<rect width="99" height="90" filter="url(#f-sand)"/>')
    # 6: Pastel pink mottled
    add_tile(6, '<rect width="99" height="90" filter="url(#f-pink)"/>')
    # 7: Coral-red fine granite
    add_tile(7, '<rect width="99" height="90" filter="url(#f-coral)"/>')
    # 8: Mauve-grey fine granite
    add_tile(8, '<rect width="99" height="90" filter="url(#f-granite)"/>')
    # 9: Misty sage-green & lavender foliage (stitched organic fractalNoise!)
    add_tile(9, '<rect width="99" height="90" filter="url(#f-moss)"/>')
    # 10: Soft feathered orange sunburst waves (NO hard borders!)
    fans = []
    for row_y in (-45, 0, 45, 90, 135):
        off_x = 0 if (row_y // 45) % 2 == 0 else 49.5
        for col_x in (-49.5, 0, 49.5, 99, 148.5):
            cx = col_x + off_x
            fans.append(f'<ellipse cx="{cx}" cy="{row_y}" rx="54" ry="48" fill="url(#b10-fan)"/>')
    add_tile(10, '<rect width="99" height="90" fill="#e85818"/>' + "".join(fans))
    # 11: Deep crimson silk folds (periodic 33px horizontal, extended past y=0/90 so curves connect seamlessly)
    b11 = []
    for k in range(-4, 6):
        x0 = k * 33
        for off, col, sw, op in [(0, "#c02816", 12, 0.5), (14, "#480604", 10, 0.55)]:
            x = x0 + off
            b11.append(
                f'<path d="M{x-99} -90 Q{x-75} -67.5 {x-49.5} -45 T{x} 0 T{x+49.5} 45 T{x+99} 90 T{x+148.5} 135 T{x+198} 180" '
                f'fill="none" stroke="{col}" stroke-width="{sw}" opacity="{op}"/>'
            )
    add_tile(11, '<rect width="99" height="90" fill="#841208"/>' + "".join(b11))
    # 12: Olive-grey rough plaster
    add_tile(12, '<rect width="99" height="90" filter="url(#f-plaster)"/>')
    # 13: Soft yellow-green bokeh
    b13 = '<circle cx="24" cy="24" r="28" fill="url(#b13g)"/><circle cx="74" cy="18" r="26" fill="url(#b13g)"/><circle cx="52" cy="58" r="30" fill="url(#b13g)"/><circle cx="18" cy="76" r="24" fill="url(#b13g)"/>'
    add_tile(13, '<rect width="99" height="90" fill="#8c9476"/>' + tile_wrap(b13))
    # 14: Iridescent pearl
    b14 = '<circle cx="28" cy="26" r="34" fill="url(#b14c)"/><circle cx="72" cy="52" r="34" fill="url(#b14p)"/><circle cx="42" cy="74" r="32" fill="url(#b14y)"/>'
    add_tile(14, '<rect width="99" height="90" fill="#eef2f6"/>' + tile_wrap(b14))
    # 15: Warm taupe mosaic blocks
    shades = [
        "#c8a898", "#927262", "#d4b4a4", "#9e7e6e",
        "#886858", "#cfaea0", "#9c7c6c", "#c6a696",
        "#d2b2a2", "#8c6c5c", "#c0a090", "#907060",
        "#967666", "#c8a898", "#886858", "#d0b0a0",
    ]
    xs, ys = [0, 25, 50, 75, 99], [0, 22, 45, 67, 90]
    b15 = "".join(
        f'<rect x="{xs[c]}" y="{ys[r]}" width="{xs[c+1]-xs[c]}" height="{ys[r+1]-ys[r]}" fill="{shades[r*4+c]}"/>'
        for r in range(4)
        for c in range(4)
    )
    add_tile(15, b15)

    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="396" height="360" viewBox="0 0 396 360">'
        f"<defs>{defs}</defs>\n" + "\n".join(tiles) + "\n</svg>\n"
    )


def build_namescreen2():
    # Frozen Fruits 2 map creator strips (290x272 = 16 rows of 290x17).
    # Uses true 50% opacity #d2dcff backing (native alpha equivalent of OG's 1x1 checkerboard) behind crisp vector text.
    rows = [
        (0, 0, 3, 284, "Albion Gruber &amp; the kids"),
        (1, 103, 106, 181, "Anthony Gibrick"),
        (2, 64, 67, 220, "Brandon Whitehead"),
        (3, 166, 170, 117, "Iced Viper"),
        (4, 143, 147, 140, "J.T. Schiavo"),
        (5, 94, 98, 189, "Kostas Seferidis"),
        (6, 62, 66, 221, "Michael E. Burlison"),
        (7, 114, 118, 169, "Patrick Somath"),
        (8, 0, 2, 285, "Scott McAllister &amp; family"),
        (9, 184, 187, 100, "Skip Bell"),
        (10, 103, 106, 181, "Stephen Briston"),
        (11, 43, 47, 65, "T-Man"),
        (12, 141, 145, 142, "Travis Drake"),
        (13, 113, 116, 171, "X2 \u00a5 HaVoK \u00a5"),
        (14, 101, 105, 182, "Yagnesh Jadavji"),
        (15, 127, 131, 156, "Yossi Hakmon"),
    ]
    parts = [
        '<svg xmlns="http://www.w3.org/2000/svg" width="290" height="272" viewBox="0 0 290 272">',
    ]
    for idx, bx, tx, tw, text in rows:
        y = idx * 17
        parts.append(
            f'<rect x="{bx}" y="{y}" width="{290 - bx}" height="17" fill="#d2dcff" fill-opacity="0.5"/>'
        )
        parts.append(
            f'<text x="{tx}" y="{y + 13.4}" textLength="{tw}" lengthAdjust="spacing" '
            f'font-family="Arial, Helvetica, sans-serif" font-size="14.4" font-weight="600" '
            f'fill="#000000">{text}</text>'
        )
        if idx == 11:
            parts.append(
                f'<text x="121" y="{y + 13.0}" textLength="166" lengthAdjust="spacing" '
                f'font-family="Arial, Helvetica, sans-serif" font-size="12.2" font-weight="400" '
                f'fill="#000000">( sk8ter1517@aol.com )</text>'
            )
    parts.append("</svg>\n")
    return "\n".join(parts)


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "tilemap.svg").write_text(build_tilemap(1), encoding="utf-8")
    (OUT_DIR / "tilemap2.svg").write_text(build_tilemap(2), encoding="utf-8")
    (OUT_DIR / "background.svg").write_text(build_background(), encoding="utf-8")
    (OUT_DIR / "namescreen2.svg").write_text(build_namescreen2(), encoding="utf-8")
    print(
        "Generated faithful tilemap.svg, tilemap2.svg, background.svg, and namescreen2.svg"
    )


if __name__ == "__main__":
    main()
