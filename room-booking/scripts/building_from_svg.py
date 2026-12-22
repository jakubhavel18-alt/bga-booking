"""Vytáhne z půdorysu (SVG export z CubiCasa) zdi, okna, dveře a schody pro 3D
model budovy a uloží je do lib/building.json. Spouští se jen po změně půdorysu:

    python3 scripts/building_from_svg.py
"""
import json
import os
import re
import xml.etree.ElementTree as ET

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SVG = os.path.join(ROOT, "public/floorplans/ground-floor.svg")
NS = "{http://www.w3.org/2000/svg}"
INK, WHITE = "#16233d", "#ffffff"
# Všechna patra jsou v jednom výkresu, viewBox vybírá patro.
VIEWS = [
    (187.49, 201.65, 194.36, 175.44),
    (187.49, 7.09, 194.36, 199.36),
    (398.16, 7.08, 194.36, 199.36),
]


def mul(m, n):
    a, b, c, d, e, f = m
    A, B, C, D, E, F = n
    return (a*A + c*B, b*A + d*B, a*C + c*D, b*C + d*D, a*E + c*F + e, b*E + d*F + f)


def polygons():
    out = []

    def walk(e, m, fill, stroke):
        tag = e.tag.replace(NS, "")
        if tag in ("defs", "marker", "pattern"):
            return
        t = re.match(r"matrix\(([^)]*)\)", e.get("transform") or "")
        if t:
            m = mul(m, [float(x) for x in re.split(r"[ ,]+", t.group(1).strip())])
        style = e.get("style") or ""

        def prop(name, inherited):
            hit = re.search(r"(?:^|[; ])" + name + r":\s*([^;]+)", style)
            return hit.group(1) if hit else e.get(name) or inherited

        fill, stroke = prop("fill", fill), prop("stroke", stroke)
        if tag == "polygon":
            v = [float(x) for x in re.split(r"[ ,]+", e.get("points").strip())]
            pts = [
                (m[0]*x + m[2]*y + m[4], m[1]*x + m[3]*y + m[5])
                for x, y in zip(v[::2], v[1::2])
            ]
            out.append((fill, stroke, pts))
        for child in e:
            walk(child, m, fill, stroke)

    walk(ET.parse(SVG).getroot(), (1, 0, 0, 1, 0, 0), None, None)
    return out


def box(pts):
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return [min(xs), min(ys), max(xs), max(ys)]


def split_wall(wall, openings):
    """Rozdělí zeď na plné kusy ("w"), okna ("g") a dveře ("d")."""
    axis = 0 if wall[2] - wall[0] > wall[3] - wall[1] else 1
    other = 1 - axis
    cuts = {}
    for kind, o in openings:
        same = abs(o[other] - wall[other]) < 0.6 and abs(o[other + 2] - wall[other + 2]) < 0.6
        if same and o[axis] >= wall[axis] - 0.1 and o[axis + 2] <= wall[axis + 2] + 0.1:
            key = (round(o[axis], 1), round(o[axis + 2], 1))
            # Dveře mají přednost: výkres kreslí stejný obdélník i pod nimi.
            if cuts.get(key) != "d":
                cuts[key] = kind
    doors = [k for k, v in cuts.items() if v == "d"]
    parts, at = [], wall[axis]

    def piece(a, b, kind):
        r = list(wall)
        r[axis], r[axis + 2] = a, b
        parts.append([round(v, 1) for v in r] + [kind])

    for (a, b), kind in sorted(cuts.items()):
        if kind == "g" and any(a < d1 - 0.2 and b > d0 + 0.2 for d0, d1 in doors):
            continue
        if a > at + 0.2:
            piece(at, a, "w")
        piece(a, b, kind)
        at = max(at, b)
    if wall[axis + 2] > at + 0.2:
        piece(at, wall[axis + 2], "w")
    return [p for p in parts if p[4] != "d"]


def main():
    polys, floors = polygons(), []
    for vx, vy, vw, vh in VIEWS:
        walls, openings, rooms, stairs = [], [], [], []
        for fill, stroke, pts in polys:
            cx, cy = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
            if not (vx <= cx <= vx + vw and vy <= cy <= vy + vh):
                continue
            pts = [(x - vx, y - vy) for x, y in pts]
            b = box(pts)
            thin = min(b[2] - b[0], b[3] - b[1]) < 3
            if fill == INK:
                walls.append(b)
            elif fill == "none" or (thin and fill == WHITE and stroke == WHITE):
                openings.append(("d", b))
            elif thin and fill == WHITE:
                openings.append(("g", b))
            elif fill == WHITE and stroke == WHITE:
                rooms.append([[round(x, 1), round(y, 1)] for x, y in pts])
            elif fill and fill.startswith("rgba") and not thin:
                stairs.append([round(v, 1) for v in b])
        floors.append({
            "size": [vw, vh],
            "walls": [p for w in walls for p in split_wall(w, openings)],
            "slabs": rooms,
            "stairs": stairs,
        })
    # Patra se zarovnají podle levé a spodní obvodové zdi.
    for f in floors:
        f["origin"] = [min(w[0] for w in f["walls"]), max(w[3] for w in f["walls"])]
    with open(os.path.join(ROOT, "lib/building.json"), "w") as out:
        json.dump(floors, out, separators=(",", ":"))
    return floors


if __name__ == "__main__":
    for i, f in enumerate(main()):
        kinds = [w[4] for w in f["walls"]]
        print(i, "zdi", kinds.count("w"), "okna", kinds.count("g"), "desky", len(f["slabs"]),
              "schody", f["stairs"], "počátek", f["origin"],
              "rozsah", [min(w[0] for w in f["walls"]), min(w[1] for w in f["walls"]),
                         max(w[2] for w in f["walls"]), max(w[3] for w in f["walls"])])
