"""Build the public-use NHANES research extract from official CDC XPT files.

Run explicitly to refresh the checked-in, de-identified training extract. The
respondent identifier is used only for the three-file join and is never saved.
"""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import json
import sys

import pandas as pd
import requests

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / "data" / "source_cache"
OUTPUT = ROOT / "data" / "nhanes_cvd_2013_2018.csv.gz"
MANIFEST = ROOT / "data" / "nhanes_sources.json"
CYCLES = {"2013-2014": ("2013", "H"), "2015-2016": ("2015", "I"),
          "2017-2018": ("2017", "J")}
BASE = "https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/{year}/DataFiles/{name}_{suffix}.xpt"


def source_file(year, name, suffix):
    url = BASE.format(year=year, name=name, suffix=suffix)
    cache = CACHE / f"{name}_{suffix}.xpt"
    if not cache.exists():
        response = requests.get(url, timeout=90)
        response.raise_for_status()
        if not response.content.startswith(b"HEADER RECORD"):
            raise ValueError(f"Unexpected CDC file format at {url}")
        CACHE.mkdir(parents=True, exist_ok=True)
        cache.write_bytes(response.content)
    content = cache.read_bytes()
    if not content.startswith(b"HEADER RECORD"):
        raise ValueError(f"Corrupt CDC cache file {cache}")
    frame = pd.read_sas(BytesIO(content), format="xport")
    return frame, {"url": url, "sha256": sha256(content).hexdigest(), "bytes": len(content)}


def cycle_extract(year, suffix, cycle):
    demo, d_source = source_file(year, "DEMO", suffix)
    bpx, b_source = source_file(year, "BPX", suffix)
    mcq, m_source = source_file(year, "MCQ", suffix)
    joined = demo[["SEQN", "RIDAGEYR", "RIAGENDR", "WTMEC2YR"]].merge(
        bpx[["SEQN"] + [f"BPX{part}{i}" for i in (1, 2, 3)
                          for part in ("SY", "DI")]], on="SEQN", validate="one_to_one")
    joined = joined.merge(mcq[["SEQN", "MCQ160C", "MCQ160E"]],
                          on="SEQN", validate="one_to_one")
    systolic, diastolic = [], []
    for i in (1, 2, 3):
        sy = joined[f"BPXSY{i}"]
        di = joined[f"BPXDI{i}"]
        valid = sy.between(70, 250) & di.between(30, 150) & (sy > di)
        systolic.append(sy.where(valid))
        diastolic.append(di.where(valid))
    # A single recent home reading is the deployed input, so use the first
    # valid clinical reading. The two sources cannot be made fully equivalent.
    first_systolic = pd.concat(systolic, axis=1).bfill(axis=1).iloc[:, 0]
    first_diastolic = pd.concat(diastolic, axis=1).bfill(axis=1).iloc[:, 0]
    known = joined.MCQ160C.isin([1, 2]) & joined.MCQ160E.isin([1, 2])
    clean = pd.DataFrame({
        "cycle": cycle, "age_years": joined.RIDAGEYR,
        "systolic_mmhg": first_systolic, "diastolic_mmhg": first_diastolic,
        "sex_code": joined.RIAGENDR, "sample_weight": joined.WTMEC2YR,
        "reported_chd_or_mi": ((joined.MCQ160C == 1) | (joined.MCQ160E == 1)).astype(int),
    })
    clean = clean.loc[known & clean.age_years.between(20, 80)
                      & clean.sample_weight.gt(0)
                      & clean.sex_code.isin([1, 2])].dropna().copy()
    if not set(clean.reported_chd_or_mi) == {0, 1}:
        raise ValueError(f"Missing outcome classes for {cycle}")
    return clean, {"DEMO": d_source, "BPX": b_source, "MCQ": m_source}


def build():
    extracts, sources = [], {}
    for cycle, (year, suffix) in CYCLES.items():
        extract, source = cycle_extract(year, suffix, cycle)
        extracts.append(extract)
        sources[cycle] = source
    if MANIFEST.exists() and "--accept-source-changes" not in sys.argv:
        locked = json.loads(MANIFEST.read_text(encoding="utf8"))["sources"]
        for cycle, files in sources.items():
            for name, details in files.items():
                if details["sha256"] != locked[cycle][name]["sha256"]:
                    raise ValueError("CDC source changed. Review it before using --accept-source-changes")
    data = pd.concat(extracts, ignore_index=True)
    data.to_csv(OUTPUT, index=False, compression="gzip", float_format="%.6f")
    MANIFEST.write_text(json.dumps({"outcome": "Self-reported prior coronary heart disease or heart attack",
                                    "sources": sources, "rows": len(data),
                                    "cycles": data.groupby("cycle").size().to_dict()}, indent=2) + "\n")
    return {"rows": len(data), "cycles": data.groupby("cycle").size().to_dict(),
            "positives": int(data.reported_chd_or_mi.sum())}


if __name__ == "__main__":
    print(json.dumps(build(), indent=2))
