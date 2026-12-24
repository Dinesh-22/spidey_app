"""Stage 1: OSM extracts -> projected, typed pickles in .cache/osm."""
import json, pickle, re, subprocess, sys
import numpy as np, shapely
from concurrent.futures import ThreadPoolExecutor
from shapely.geometry import LineString, Polygon, box, shape
from shapely.ops import linemerge, polygonize, unary_union
from common import *

D = CACHE / "osm"
CLASSES = {
    "roads": ["w/highway"],
    "area": ["wr/leisure=park,garden,pitch,playground,golf_course", "wr/landuse=grass,forest,cemetery,recreation_ground,meadow",
             "wr/natural=wood,grassland,scrub,wetland,beach,sand", "wr/natural=water", "wr/waterway=riverbank"],
    "coast": ["w/natural=coastline"],
    "nodes": ["n/natural=tree", "n/highway=traffic_signals,street_lamp,crossing"],
    "bldattr": ["wr/nycdoitt:bin"],
    "bridge": ["wr/man_made=bridge", "wr/building=bridge"],
}


def run(*a):
    subprocess.run([str(x) for x in a], check=True, stdout=subprocess.DEVNULL)


def extract():
    D.mkdir(parents=True, exist_ok=True)
    b = ",".join(map(str, WGS_BBOX))
    src = {"ny": RAW / "new-york-latest.osm.pbf", "nj": RAW / "data/raw/osm/new-jersey-latest.osm.pbf"}
    def one(k):
        if not (D / f"{k}.pbf").exists():
            run("osmium", "extract", "-s", "smart", "-b", b, src[k], "-o", D / f"{k}.pbf", "--overwrite")
    with ThreadPoolExecutor(2) as p: list(p.map(one, src))
    if not (D / "all.pbf").exists():
        run("osmium", "merge", D / "ny.pbf", D / "nj.pbf", "-o", D / "all.pbf", "--overwrite")
    def cls(k):
        if (D / f"{k}.jsonl").exists(): return
        run("osmium", "tags-filter", D / "all.pbf", *CLASSES[k], "-o", D / f"{k}.pbf", "--overwrite")
        geo = {"area": "polygon", "bridge": "polygon", "bldattr": "polygon", "nodes": "point"}.get(k, "linestring")
        run("osmium", "export", D / f"{k}.pbf", f"--geometry-types={geo}", "-f", "geojsonseq", "-x", "print_record_separator=false",
            "-u", "type_id", "-o", D / f"{k}.jsonl", "--overwrite")
    with ThreadPoolExecutor(3) as p: list(p.map(cls, CLASSES))


def feats(k):
    with open(D / f"{k}.jsonl") as f:
        for line in f:
            yield json.loads(line)


def proj(g):
    g = shape(g) if isinstance(g, dict) else g
    def t(c):
        x, z = lonlat_to_xz(c[:, 0], c[:, 1]); return np.column_stack([x, z])
    return shapely.transform(g, t)


WIDTH = {"motorway": 3.6, "trunk": 3.5, "primary": 3.4, "secondary": 3.3, "tertiary": 3.3, "residential": 3.0, "unclassified": 3.1}
LANES = {"motorway": 3, "trunk": 3, "primary": 4, "secondary": 4, "tertiary": 3, "residential": 2, "unclassified": 2}


def roads():
    drive, foot = [], []
    for f in feats("roads"):
        p = f["properties"]; h = p["highway"]; g = f["geometry"]["coordinates"]
        base = h.replace("_link", "")
        xz = np.column_stack(lonlat_to_xz(*np.array(g)[:, :2].T))
        if p.get("tunnel") in ("yes", "building_passage") or p.get("layer", "0").startswith("-"): continue
        if h in ("footway", "path", "pedestrian", "cycleway", "steps", "track"):
            if p.get("footway") in ("sidewalk", "crossing"): continue
            foot.append((xz, 8.0 if h == "pedestrian" else 3.0, h == "pedestrian")); continue
        if base not in WIDTH and h not in ("service", "living_street"): continue
        try: lanes = int(float(p.get("lanes", "").split(";")[0]))
        except ValueError: lanes = 1 if "_link" in h else LANES.get(base, 1)
        one = p.get("oneway") in ("yes", "1", "-1") or base == "motorway"
        if h == "service": w = 4.0; lanes = 1
        else:
            # Kerbside parking lanes are rarely mapped; most surface streets have them on both sides.
            park = 0 if base in ("motorway", "trunk") or "_link" in h or p.get("bridge") else 2.4 * 2
            w = lanes * WIDTH.get(base, 3.0) + park
        # Manhattan avenues have 100 ft rights-of-way; OSM lane counts omit turn, bus and bike lanes.
        if one and base in ("primary", "secondary") and "Avenue" in p.get("name", "") and "_link" not in h and not p.get("bridge"): w = max(w, 17.0); lanes = max(lanes, 4)
        if p.get("oneway") == "-1": xz = xz[::-1]
        drive.append(dict(xz=xz, w=float(min(w, 30)), lanes=lanes, oneway=one, cls=base if h != "service" else "service",
                          bridge=p.get("bridge") not in (None, "no"), name=p.get("name", ""), layer=p.get("layer", "0")))
    return drive, foot


def land():
    """Land polygons from coastline ways (OSM convention: land on the left)."""
    lines = [LineString(f["geometry"]["coordinates"]) for f in feats("coast")]
    bb = box(*WGS_BBOX)
    clipped = [l.intersection(bb) for l in lines]
    polys = list(polygonize(unary_union([g for g in clipped if not g.is_empty] + [bb.boundary])))
    score = np.zeros(len(polys)); eps = 2e-6; M, D_, N = [], [], []
    for l in lines:
        c = np.array(l.coords); d = c[1:] - c[:-1]; n = np.hypot(*d.T); ok = n > 1e-9
        M.append(((c[:-1] + c[1:]) / 2)[ok]); D_.append(d[ok]); N.append(n[ok])
    m, d, n = np.concatenate(M), np.concatenate(D_), np.concatenate(N)
    left = np.column_stack([-d[:, 1], d[:, 0]]) / n[:, None] * eps
    # Prepared, vectorised containment: STRtree 'within' is quadratic on these 20k-vertex rings.
    shapely.prepare(polys)
    for j, p in enumerate(polys):
        for s, pts in ((1, m + left), (-1, m - left)):
            score[j] += s * n[shapely.contains_xy(p, pts)].sum()
    return unary_union([proj(p) for p, s in zip(polys, score) if s > 0]).buffer(0)


def main():
    extract()
    drive, foot = roads()
    greens, water = [], []
    for f in feats("area"):
        p = f["properties"]; g = proj(f["geometry"])
        if not g.is_valid: g = g.buffer(0)
        if g.is_empty or g.area < 20: continue
        if p.get("natural") == "water" or p.get("waterway"): water.append(g)
        elif p.get("leisure") in ("pitch", "playground") and p.get("surface") not in ("grass", None): continue
        elif p.get("leisure") == "playground": continue
        else: greens.append((g, "wood" if p.get("natural") == "wood" or p.get("landuse") == "forest" else "park", p.get("name", "")))
    nodes = {"tree": [], "traffic_signals": [], "street_lamp": [], "crossing": []}
    for f in feats("nodes"):
        p = f["properties"]; k = "tree" if p.get("natural") == "tree" else p.get("highway")
        if k in nodes: nodes[k].append(f["geometry"]["coordinates"][:2])
    nodes = {k: np.column_stack(lonlat_to_xz(*np.array(v).T)) for k, v in nodes.items()}
    attr = {}
    for f in feats("bldattr"):
        p = f["properties"]
        if "nycdoitt:bin" not in p: continue
        for b in str(p["nycdoitt:bin"]).split(";"):
            attr[b.strip()] = {k: p[k] for k in ("building", "building:material", "building:colour", "building:levels", "start_date", "name", "height") if k in p}
    ld = land()
    bridges = [(proj(f["geometry"]), f["properties"].get("name", "")) for f in feats("bridge")]
    with open(D / "osm.pkl", "wb") as f:
        pickle.dump(dict(drive=drive, foot=foot, greens=greens, water=water, nodes=nodes, attr=attr, land=ld, bridges=bridges), f, protocol=5)
    print(f"roads {len(drive)} foot {len(foot)} greens {len(greens)} water {len(water)} nodes", {k: len(v) for k, v in nodes.items()},
          f"attr {len(attr)} land {ld.area / 1e6:.0f} km2 bridges {len(bridges)}")


if __name__ == "__main__":
    main()
