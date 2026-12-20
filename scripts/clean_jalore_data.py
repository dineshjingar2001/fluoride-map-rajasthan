#!/usr/bin/env python3
"""
Clean and combine official public fluoride test data for Jalore district, Rajasthan.

Official sources processed:
1. Central Ground Water Board (CGWB) Ground Water Quality Data (2019-2024)
   https://cgwb.gov.in/en/ground-water-quality
   - Provides station-level groundwater quality across all BIS IS 10500 bands
     (<1.0, 1.0-1.5, >1.5 mg/L) with exact GPS coordinates.
2. Jal Jeevan Mission - Water Quality Management Information System (JJM-WQMIS)
   Format WQ6 / Format L1 (FY 2024-2025 and FY 2025-2026)
   https://ejalshakti.gov.in/WQMIS/Report/Contaminantwise
   - Provides village-level drinking water laboratory test results from
     District PHED Laboratory Jalore for samples exceeding BIS permissible limit (>1.5 mg/L).
   - Missing coordinates are geocoded via OpenStreetMap Nominatim/Overpass and
     explicitly flagged as "approximate location".

NO fluoride values are ever invented, estimated, or interpolated.
"""

import csv
import json
import os
import re
from collections import Counter, defaultdict
from datetime import datetime
import pdfplumber

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW_DIR = os.path.join(PROJECT_ROOT, "data", "raw")
DATA_DIR = os.path.join(PROJECT_ROOT, "data")

GEOCODE_CACHE_FILE = os.path.join(DATA_DIR, "osm_geocode_cache.json")

# Jalore district bounding box (including Sanchore/Chitalwana/Bagoda/Raniwara blocks)
LAT_MIN, LAT_MAX = 24.45, 25.68
LON_MIN, LON_MAX = 71.05, 73.12

# Verified OpenStreetMap coordinates for villages not matched on first-pass Nominatim query
# (each verified directly from OpenStreetMap Nominatim / Overpass API in Jalore district)
VERIFIED_OSM_FALLBACKS = {
    ("jaswantpura", "jaswantpura"): {
        "lat": 24.801968,
        "lon": 72.460692,
        "osm_name": "Jaswantpura, Jaswantpura Tehsil, Jalore, Rajasthan, India (OSM)",
        "match_type": "nominatim_village",
        "block": "Jaswantpura",
    },
    ("medauparla", "medauprela"): {
        "lat": 25.264025,
        "lon": 72.760069,
        "osm_name": "MedaUparla, Jalor Tehsil, Jalore, Rajasthan, India (OSM)",
        "match_type": "nominatim_village",
        "block": "Jalore",
    },
    ("medanichla", "medauprela"): {
        "lat": 25.191467,
        "lon": 72.774253,
        "osm_name": "Meda Nichla, Jalor Tehsil, Jalore, Rajasthan, India (OSM)",
        "match_type": "nominatim_village",
        "block": "Jalore",
    },
    ("doodsi", "doodasi"): {
        "lat": 25.173757,
        "lon": 72.623963,
        "osm_name": "Doodsu (name:hi=डूडसी), Jalor Tehsil, Jalore, Rajasthan, India (OSM)",
        "match_type": "nominatim_village",
        "block": "Jalore",
    },
}

# Block standardization mapping (matching Jalore's official blocks / tehsils)
BLOCK_MAP = {
    "ahore": "Ahore",
    "ahore tehsil": "Ahore",
    "bagoda": "Bagoda",
    "bagora": "Bagoda",
    "bagora tehsil": "Bagoda",
    "bhinmal": "Bhinmal",
    "bhinmal tehsil": "Bhinmal",
    "chitalwana": "Chitalwana",
    "chitalwana tehsil": "Chitalwana",
    "jalore": "Jalore",
    "jalor": "Jalore",
    "jalor tehsil": "Jalore",
    "jalore tehsil": "Jalore",
    "jaswantpura": "Jaswantpura",
    "jaswantpura tehsil": "Jaswantpura",
    "raniwara": "Raniwara",
    "raniwara tehsil": "Raniwara",
    "sanchore": "Sanchore",
    "sanchore tehsil": "Sanchore",
    "sarnau": "Sarnau",
    "sayla": "Sayla",
    "sayla tehsil": "Sayla",
}

# Verified block mapping for CGWB 2023 stations whose PDF table omitted the Block column
# (verified via CGWB 2022/2024 tables and OpenStreetMap reverse-geocoding of exact GPS coords)
CGWB_2023_BLOCK_LOOKUP = {
    "dhaba at raniwara-sanchore": "Sanchore",
    "hotel kaushal int, sanchore highway": "Sanchore",
    "pradhan ki dhani": "Bhinmal",
    "sanchore (h/s)": "Sanchore",
}

CGWB_SPECS = [
    {
        "year": 2024,
        "file": "CGWB_GWQ_2024.pdf",
        "pages": [55, 141],
        "url": "https://cgwb.gov.in/sites/default/files/inline-files/CGWB_GWQ_2024.pdf",
        "format": "2024",
    },
    {
        "year": 2023,
        "file": "CGWB_GWQ_2023.pdf",
        "pages": [74, 75],
        "url": "https://cgwb.gov.in/sites/default/files/inline-files/final_nhs-wq_pre_2023_compressed.pdf",
        "format": "2023",
    },
    {
        "year": 2022,
        "file": "CGWB_GWQ_2022.pdf",
        "pages": [184, 190],
        "url": "https://cgwb.gov.in/sites/default/files/inline-files/final_nhs-wq_pre_2022_compressed.pdf",
        "format": "2022",
    },
    {
        "year": 2021,
        "file": "CGWB_GWQ_2021.pdf",
        "pages": [56, 88],
        "url": "https://cgwb.gov.in/cgwbpnm/public/uploads/documents/1686055122486176238file.pdf",
        "format": "2019_2021",
    },
    {
        "year": 2020,
        "file": "CGWB_GWQ_2020.pdf",
        "pages": [10],
        "url": "https://cgwb.gov.in/cgwbpnm/public/uploads/documents/16860552951664994501file.pdf",
        "format": "2019_2021",
    },
    {
        "year": 2019,
        "file": "CGWB_GWQ_2019.pdf",
        "pages": [6, 7],
        "url": "https://cgwb.gov.in/cgwbpnm/public/uploads/documents/16860545111615830419file.pdf",
        "format": "2019_2021",
    },
]

# Clean canonical names for CGWB stations that have minor spelling variations across PDFs
CGWB_CANONICAL_NAMES = {
    "BHAGALBHIM": "Bhagal Bhim",
    "Bhagal Bhim (H/S)": "Bhagal Bhim",
    "Bhagalbhim": "Bhagal Bhim",
    "BHINMAL1": "Bhinmal",
    "BHINMAL": "Bhinmal",
    "LATHERMAIL": "Ledarmer",
    "Ladermer": "Ledarmer",
    "Ledarmer": "Ledarmer",
    "Nimba (H/S)": "Nimla",
    "NIMLA": "Nimla",
    "Nimla": "Nimla",
    "GUDABALOTAN": "Guda Balotan",
    "KODI CHAMPAWAT": "Kodi Champawat",
    "KHOKAGAON": "Khokagaon",
    "PUNAK KALAN": "Punak Kalan",
    "Serena": "Serna",
    "JALORE": "Jalore",
    "Jalore (H/S)": "Jalore",
}


def clean_cell(val):
    if val is None:
        return ""
    return " ".join(str(val).replace("\n", " ").split()).strip()


def norm_key(s):
    s = (s or "").lower().strip()
    s = re.sub(r"\([^)]*\)", "", s)
    return re.sub(r"[^a-z0-9]+", "", s)


def std_block(b):
    if not b:
        return ""
    return BLOCK_MAP.get(b.strip().lower(), b.strip().title())


def title_village(name):
    if not name:
        return ""
    if name in CGWB_CANONICAL_NAMES:
        return CGWB_CANONICAL_NAMES[name]
    # Keep mixed case if already reasonable, else title-case ALL CAPS
    if name.isupper() or name.islower():
        words = name.split()
        out = []
        for w in words:
            if w.upper() in ("(H/S)", "H/S", "RO", "TW", "DFU"):
                out.append(w.upper())
            else:
                out.append(w.capitalize())
        return " ".join(out)
    return name.strip()


def parse_cgwb_all():
    """Extract all Jalore district rows from CGWB 2019-2024 PDFs."""
    raw_rows = []
    for spec in CGWB_SPECS:
        pdf_path = os.path.join(RAW_DIR, spec["file"])
        if not os.path.exists(pdf_path):
            raise FileNotFoundError(f"Missing raw CGWB PDF: {pdf_path}")
        with pdfplumber.open(pdf_path) as pdf:
            for pi in spec["pages"]:
                for tbl in pdf.pages[pi].extract_tables():
                    for r in tbl:
                        if not r:
                            continue
                        fmt = spec["format"]
                        if fmt == "2024":
                            if len(r) <= 20 or clean_cell(r[4]).upper() != "JALORE":
                                continue
                            season = clean_cell(r[2])
                            sort_date = "2024-11-01" if "post" in season.lower() else "2024-05-01"
                            rec = {
                                "year": 2024,
                                "sample_date": f"2024 ({season})",
                                "sort_date": sort_date,
                                "block": std_block(clean_cell(r[5])),
                                "raw_name": clean_cell(r[6]),
                                "lon": float(clean_cell(r[7])),
                                "lat": float(clean_cell(r[8])),
                                "fluoride": float(clean_cell(r[20])),
                                "source_url": spec["url"],
                            }
                        elif fmt == "2023":
                            if len(r) <= 12 or clean_cell(r[2]).upper() != "JALORE":
                                continue
                            loc = clean_cell(r[3])
                            if loc.startswith("HHoigthewl"):
                                loc = "Hotel Kaushal Int, Sanchore Highway"
                            rec = {
                                "year": 2023,
                                "sample_date": "2023 (Pre-Monsoon)",
                                "sort_date": "2023-05-01",
                                "block": CGWB_2023_BLOCK_LOOKUP.get(loc.lower(), ""),
                                "raw_name": loc,
                                "lon": float(clean_cell(r[4])),
                                "lat": float(clean_cell(r[5])),
                                "fluoride": float(clean_cell(r[12])),
                                "source_url": spec["url"],
                            }
                        elif fmt == "2022":
                            if len(r) <= 22 or clean_cell(r[3]).upper() != "JALORE":
                                continue
                            rec = {
                                "year": 2022,
                                "sample_date": "2022 (Pre-Monsoon)",
                                "sort_date": "2022-05-01",
                                "block": std_block(clean_cell(r[4])),
                                "raw_name": clean_cell(r[5]),
                                "lon": float(clean_cell(r[6])),
                                "lat": float(clean_cell(r[7])),
                                "fluoride": float(clean_cell(r[22])),
                                "source_url": spec["url"],
                            }
                        else:  # 2019-2021
                            if len(r) <= 22 or clean_cell(r[3]).upper() != "JALORE":
                                continue
                            yr = spec["year"]
                            rec = {
                                "year": yr,
                                "sample_date": f"{yr} (Pre-Monsoon)",
                                "sort_date": f"{yr}-05-01",
                                "block": std_block(clean_cell(r[4])),
                                "raw_name": clean_cell(r[5]),
                                "lat": float(clean_cell(r[6])),
                                "lon": float(clean_cell(r[7])),
                                "fluoride": float(clean_cell(r[22])),
                                "source_url": spec["url"],
                            }
                        raw_rows.append(rec)

    # Group by station location (~1 km grid) so multi-year tests at the same well are consolidated
    clusters = defaultdict(list)
    excluded = []
    for rec in raw_rows:
        if not (LAT_MIN <= rec["lat"] <= LAT_MAX and LON_MIN <= rec["lon"] <= LON_MAX):
            excluded.append(rec)
            continue
        key = (round(rec["lat"], 2), round(rec["lon"], 2))
        clusters[key].append(rec)

    cleaned_cgwb = []
    for key, items in clusters.items():
        # Sort: latest date first, then highest precautionary fluoride value if same date
        items.sort(key=lambda x: (x["sort_date"], x["fluoride"]), reverse=True)
        latest = items[0]
        # Inherit block from any year in the same station cluster if missing in 2023
        block = latest["block"]
        if not block:
            for it in items:
                if it["block"]:
                    block = it["block"]
                    break
        name = title_village(latest["raw_name"])
        years = sorted(set(i["year"] for i in items))
        f_vals = [i["fluoride"] for i in items]
        if len(items) > 1:
            note = (
                f"CGWB groundwater monitoring station; latest of {len(items)} official tests "
                f"({min(years)}-{max(years)}, fluoride range {min(f_vals):.2f}-{max(f_vals):.2f} mg/L)."
            )
        else:
            note = "CGWB groundwater monitoring station (single official test in 2019-2024 compendiums)."

        cleaned_cgwb.append({
            "district": "Jalore",
            "block": block,
            "village_habitation": name,
            "gram_panchayat": "",
            "source_type": "Groundwater Monitoring Well (CGWB)",
            "fluoride_mg_l": round(latest["fluoride"], 3),
            "sample_date": latest["sample_date"],
            "sort_date": latest["sort_date"],
            "latitude": round(latest["lat"], 6),
            "longitude": round(latest["lon"], 6),
            "location_accuracy": "exact",
            "source_agency": "CGWB",
            "source_url": latest["source_url"],
            "notes": note,
        })

    return cleaned_cgwb, raw_rows, excluded


def classify_wqmis_source(raw_source):
    s = (raw_source or "").strip()
    sl = s.lower()
    m = re.search(r"source\s*type\s*:\s*([^\]]+)", s, re.I)
    if m:
        st = m.group(1).strip()
        if "deep tubewell" in st.lower():
            return "Deep Tubewell (PWS)"
        if "open well" in st.lower():
            return "Open Well"
        if "handpump" in st.lower() or "hand pump" in st.lower():
            return "Handpump"
        if "rooftop" in st.lower():
            return "Community Rainwater Harvesting"
        if "tubewell" in st.lower():
            return "Tubewell / Borewell"
        return st
    if sl.startswith("school name"):
        return "School Water Supply"
    if sl.startswith("anganwadi"):
        return "Anganwadi Water Supply"
    if "dfu" in sl:
        return "Defluoridation Unit (DFU)"
    if "glr" in sl or "esr" in sl or "ohsr" in sl or "tank" in sl:
        return "Piped Water Storage (GLR/Tank)"
    if re.search(r"\btw\b|tubewell|tube well|borewell|bore well", sl):
        return "Tubewell / Borewell"
    if re.search(r"\bhp\b|handpump|hand pump", sl):
        return "Handpump"
    if "phed" in sl or "pws" in sl or "rwss" in sl or "wss" in sl or "buster" in sl or "booster" in sl:
        return "Piped Water Supply (PWS)"
    if "well" in sl or "kua" in sl or "bavdi" in sl:
        return "Open Well"
    return "Village Drinking Water Source"


def parse_wqmis_date(date_str):
    ds = (date_str or "").strip()
    for fmt in ("%d/%m/%Y %H:%M:%S", "%d-%m-%Y %H:%M:%S", "%d/%m/%Y", "%d-%m-%Y"):
        try:
            dt = datetime.strptime(ds, fmt)
            return dt.strftime("%Y-%m-%d")
        except ValueError:
            continue
    raise ValueError(f"Unrecognized WQMIS date format: {date_str!r}")


def load_geocode_lookup():
    """Load cached OpenStreetMap Nominatim coordinates from data/osm_geocode_cache.json."""
    if not os.path.exists(GEOCODE_CACHE_FILE):
        raise FileNotFoundError(
            f"Geocode cache not found at {GEOCODE_CACHE_FILE}. "
            "Provide OpenStreetMap Nominatim results in data/osm_geocode_cache.json."
        )
    portable = json.load(open(GEOCODE_CACHE_FILE, encoding="utf-8"))
    lookup = {tuple(k.split("||")): v for k, v in portable.items()}
    for k, v in VERIFIED_OSM_FALLBACKS.items():
        lookup.setdefault(
            k,
            {
                "lat": v["lat"],
                "lon": v["lon"],
                "osm_name": v["osm_name"],
                "match_type": v["match_type"],
                "county": v["block"],
            },
        )
    return lookup


def parse_wqmis_all(geo_lookup):
    wq_path = os.path.join(RAW_DIR, "wqmis_jalore_fluoride_2024_2026.json")
    wq = json.load(open(wq_path, encoding="utf-8"))
    source_url = "https://ejalshakti.gov.in/WQMIS/Report/Contaminantwise"

    # Merge by normalized (village, gram_panchayat) across FY 2024-2025 & FY 2025-2026
    grouped = defaultdict(lambda: {"block": "", "gp": "", "village": "", "fys": set(), "samples": []})
    all_flat_samples = []

    for v in wq.get("villages", []):
        vill = clean_cell(v.get("village"))
        gp = clean_cell(v.get("gram_panchayat"))
        blk = std_block(clean_cell(v.get("block")))
        fy = clean_cell(v.get("financial_year"))
        key = (norm_key(vill), norm_key(gp))

        g = grouped[key]
        if not g["village"]:
            g["village"] = title_village(vill)
        if not g["gp"]:
            g["gp"] = title_village(gp)
        if blk and not g["block"]:
            g["block"] = blk
        g["fys"].add(fy)

        for s in v.get("format_l1_samples", []):
            pv = clean_cell(s.get("parameter_value"))
            m = re.search(r"([0-9]+(?:\.[0-9]+)?)", pv)
            if not m:
                continue
            f_val = float(m.group(1))
            iso_date = parse_wqmis_date(s.get("sample_testing_date"))
            raw_src = clean_cell(s.get("sample_source"))
            src_type = classify_wqmis_source(raw_src)
            sample_rec = {
                "financial_year": fy,
                "sample_id": clean_cell(s.get("sample_id")),
                "sample_date": iso_date,
                "fluoride_mg_l": round(f_val, 3),
                "source_type": src_type,
                "raw_source": raw_src,
                "lab_name": clean_cell(s.get("lab_name")),
            }
            g["samples"].append(sample_rec)

    cleaned_wqmis = []
    unmatched_geo = []

    for key, g in grouped.items():
        geo = geo_lookup.get(key)
        block = g["block"]
        if not block and geo and geo.get("county"):
            block = std_block(geo["county"])
        # Special check: Jogau belongs to Thobau GP (Bagoda block)
        if key == ("jogau", "thobau") and not g["block"]:
            block = "Bagoda"

        # Deduplicate exact same sample_id if repeated across years
        seen_ids = set()
        uniq_samples = []
        for s in g["samples"]:
            sid = s["sample_id"] or (s["sample_date"], s["fluoride_mg_l"], s["raw_source"])
            if sid not in seen_ids:
                seen_ids.add(sid)
                uniq_samples.append(s)

        # Pick most recent test date; if multiple samples on latest date, pick highest fluoride (precautionary)
        uniq_samples.sort(key=lambda x: (x["sample_date"], x["fluoride_mg_l"]), reverse=True)
        latest = uniq_samples[0]
        f_vals = [s["fluoride_mg_l"] for s in uniq_samples]
        fys_str = ", ".join(sorted(g["fys"]))

        if geo:
            lat, lon = geo["lat"], geo["lon"]
            acc = "approximate location"
            if geo.get("match_type") == "nominatim_gp":
                geo_note = f"Geocoded to Gram Panchayat ({g['gp']}) via OpenStreetMap Nominatim."
            else:
                geo_note = "Geocoded via OpenStreetMap Nominatim."
        else:
            lat, lon = "", ""
            acc = "not geocoded"
            geo_note = "Coordinates not found in OpenStreetMap."
            unmatched_geo.append((block, g["village"], g["gp"], latest["fluoride_mg_l"], latest["sample_date"]))

        if len(uniq_samples) > 1:
            sample_note = (
                f"Latest of {len(uniq_samples)} contaminated lab samples in FY {fys_str} "
                f"(range {min(f_vals):.2f}-{max(f_vals):.2f} mg/L); Lab: {latest['lab_name']}."
            )
        else:
            sample_note = f"1 contaminated lab sample in FY {fys_str}; Lab: {latest['lab_name']}."

        if not g["block"]:
            sample_note += f" Block ({block}) resolved from OpenStreetMap Tehsil because WQMIS left Block blank."

        cleaned_wqmis.append({
            "district": "Jalore",
            "block": block,
            "village_habitation": g["village"],
            "gram_panchayat": g["gp"],
            "source_type": latest["source_type"],
            "fluoride_mg_l": latest["fluoride_mg_l"],
            "sample_date": latest["sample_date"],
            "sort_date": latest["sample_date"],
            "latitude": lat,
            "longitude": lon,
            "location_accuracy": acc,
            "source_agency": "JJM-WQMIS (PHED Jalore)",
            "source_url": source_url,
            "notes": f"{sample_note} {geo_note}".strip(),
        })

        # Add every unique sample to full samples archive
        for s in uniq_samples:
            all_flat_samples.append({
                "district": "Jalore",
                "block": block,
                "gram_panchayat": g["gp"],
                "village_habitation": g["village"],
                "financial_year": s["financial_year"],
                "sample_id": s["sample_id"],
                "source_type": s["source_type"],
                "sample_source_raw": s["raw_source"],
                "fluoride_mg_l": s["fluoride_mg_l"],
                "sample_date": s["sample_date"],
                "lab_name": s["lab_name"],
                "latitude": lat,
                "longitude": lon,
                "location_accuracy": acc,
                "source_url": source_url,
            })

    return cleaned_wqmis, all_flat_samples, unmatched_geo


def bis_band(val):
    if val < 1.0:
        return "acceptable (<1.0)"
    elif val <= 1.5:
        return "permissible (1.0-1.5)"
    else:
        return "unsafe (>1.5)"


def main():
    geo_lookup = load_geocode_lookup()
    cgwb_clean, cgwb_raw, cgwb_excluded = parse_cgwb_all()
    wqmis_clean, wqmis_all_samples, wqmis_unmatched = parse_wqmis_all(geo_lookup)

    combined = cgwb_clean + wqmis_clean
    # Sort cleanly by block, village, agency
    combined.sort(key=lambda r: (r["block"], r["village_habitation"].lower(), r["source_agency"]))

    # Write main unified CSV
    out_csv = os.path.join(DATA_DIR, "jalore_fluoride.csv")
    fields = [
        "district",
        "block",
        "village_habitation",
        "gram_panchayat",
        "source_type",
        "fluoride_mg_l",
        "sample_date",
        "latitude",
        "longitude",
        "location_accuracy",
        "source_agency",
        "source_url",
        "notes",
    ]
    with open(out_csv, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields, extrasaction="ignore")
        w.writeheader()
        w.writerows(combined)

    # Write full 528-sample WQMIS archive CSV
    out_all = os.path.join(DATA_DIR, "jalore_wqmis_all_samples.csv")
    all_fields = [
        "district", "block", "gram_panchayat", "village_habitation",
        "financial_year", "sample_id", "source_type", "sample_source_raw",
        "fluoride_mg_l", "sample_date", "lab_name", "latitude", "longitude",
        "location_accuracy", "source_url",
    ]
    wqmis_all_samples.sort(key=lambda r: (r["block"], r["village_habitation"].lower(), r["sample_date"]), reverse=False)
    with open(out_all, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=all_fields)
        w.writeheader()
        w.writerows(wqmis_all_samples)

    # Print full verification summary
    mapped = [r for r in combined if r["latitude"] != "" and r["longitude"] != ""]
    print(f"Wrote {len(combined)} rows to {out_csv} ({len(mapped)} mapped, {len(combined)-len(mapped)} unmapped)")
    print(f"Wrote {len(wqmis_all_samples)} individual lab samples to {out_all}")
    print(f"CGWB raw rows: {len(cgwb_raw)} -> {len(cgwb_clean)} unique stations ({len(cgwb_excluded)} excluded out-of-bbox)")
    for ex in cgwb_excluded:
        print("  EXCLUDED CGWB:", ex["raw_name"], ex["lat"], ex["lon"], ex["fluoride"], ex["sample_date"])
    print(f"WQMIS villages: {len(wqmis_clean)} ({len(wqmis_unmatched)} not geocoded in OSM):")
    for um in wqmis_unmatched:
        print("  NOT GEOCODED WQMIS:", um)

    print("\n--- BIS 10500 Band Breakdown (ALL rows) ---")
    print(Counter(bis_band(r["fluoride_mg_l"]) for r in combined))
    print("--- BIS 10500 Band Breakdown (MAPPED rows) ---")
    print(Counter(bis_band(r["fluoride_mg_l"]) for r in mapped))
    print("--- Block Breakdown (ALL rows) ---")
    print(Counter(r["block"] for r in combined))
    print("--- Location Accuracy ---")
    print(Counter(r["location_accuracy"] for r in combined))
    print("--- Source Types ---")
    print(Counter(r["source_type"] for r in combined))
    print("--- Fluoride min / max ---")
    fvals = [r["fluoride_mg_l"] for r in combined]
    print(f"min={min(fvals)} mg/L, max={max(fvals)} mg/L")

    # Check for exact duplicate coordinates among mapped rows
    coord_counts = Counter((r["latitude"], r["longitude"]) for r in mapped)
    dups = {k: v for k, v in coord_counts.items() if v > 1}
    print(f"--- Duplicate exact coordinates among mapped rows: {len(dups)} ---")
    for coord, cnt in dups.items():
        names = [(r["village_habitation"], r["block"], r["source_agency"], r["fluoride_mg_l"]) for r in mapped if (r["latitude"], r["longitude"]) == coord]
        print(" ", coord, "->", names)


if __name__ == "__main__":
    main()
