"""Shared constants and coordinate conventions for the world build.

World frame: metres, +X east, +Y up (NAVD88), +Z south. Horizontal plane is
EPSG:2263 (NY State Plane Long Island) converted from US survey feet.
"""
import json, os
from pathlib import Path
import numpy as np
from pyproj import Transformer

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data/raw/nyc"
CACHE = Path(__file__).resolve().parent / ".cache"
OUT = ROOT / "public/world"
FT = 1200.0 / 3937.0            # US survey foot
TILE = 256.0
FAR = 1024.0
ORIGIN_LONLAT = (-73.9855, 40.7580)   # Times Square
_fwd = Transformer.from_crs(4326, 2263, always_xy=True)
_e, _n = _fwd.transform(*ORIGIN_LONLAT)
E0, N0 = _e * FT, _n * FT
WGS_BBOX = (-74.27, 40.49, -73.68, 40.93)
VERSION = 1


def lonlat_to_xz(lon, lat):
    e, n = _fwd.transform(lon, lat)
    return np.asarray(e) * FT - E0, -(np.asarray(n) * FT - N0)


# Named build areas as lon/lat boxes. Tiles are emitted when their centre is inside.
AREAS = {
    "midtown": (-74.003, 40.744, -73.966, 40.772),
    "manhattan": (-74.022, 40.698, -73.905, 40.882),
    "nyc": (-74.262, 40.495, -73.698, 40.918),
}


def area_tiles(name):
    w, s, e, n = AREAS[name]
    xs, zs = lonlat_to_xz([w, e, w, e], [s, s, n, n])
    r = lambda v, f: int(f(v / TILE))
    return r(xs.min(), np.floor), r(zs.min(), np.floor), r(xs.max(), np.ceil), r(zs.max(), np.ceil)
