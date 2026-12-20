# Fluoride Map Rajasthan (Pilot: Jalore District)

An open-source, interactive village-level web map showing fluoride concentrations in drinking water and groundwater sources across **Jalore district, Rajasthan, India**, alongside clear, non-commercial guidance for residents in **English and Hindi**.

**Live Map:** https://dineshjingar2001.github.io/fluoride-map-rajasthan/

---

## Why This Exists

Western Rajasthan—including Jalore district—experiences widespread natural (geogenic) fluoride in groundwater. Long-term consumption of water above the **Bureau of Indian Standards (BIS) IS 10500:2012** limits increases the risk of dental and skeletal fluorosis.

Official water-quality records are spread across separate PDF compendiums and multi-step government portals that are hard for residents to check on a phone. This project cleans official public test data into a single open CSV and puts it on a fast, mobile-friendly map with plain-language English and Hindi guidance.

---

## Features

- **No build step:** Plain HTML, CSS, and vanilla JavaScript using [Leaflet](https://leafletjs.com/) and [OpenStreetMap](https://www.openstreetmap.org/) tiles.
- **BIS IS 10500 colour coding:**
  - **Green (`< 1.0 mg/L`)**: Acceptable limit
  - **Yellow (`1.0 – 1.5 mg/L`)**: Permissible only in the absence of an alternate source
  - **Red (`> 1.5 mg/L`)**: Unsafe (above BIS limit)
- **Resident tools:** Instant village search with autocomplete, Block filter, Data Source filter, clickable BIS band summary cards, and a full browsable/downloadable CSV table.
- **Transparent locations:** Exact GPS coordinates from CGWB use solid rings; OpenStreetMap-geocoded JJM-WQMIS villages use dashed rings and are explicitly labeled `approximate location`. Un-geocoded villages are listed without guessed pins.
- **Bilingual English & Hindi guidance ("What can I do? / मैं क्या कर सकता हूँ?"):** Explains clearly why **boiling does not remove fluoride**, briefly outlines known removal methods (Reverse Osmosis, Activated Alumina, and the CSIR-NEERI Nalgonda technique) with zero brand recommendations, and links to official government water testing laboratories.
- **Mobile-first & Light/Dark mode.**

---

## Official Data Sources

Every fluoride number in this repository comes verbatim from official Government of India sources (**no fluoride values were invented, estimated, or interpolated**). See [`DATA_NOTES.md`](DATA_NOTES.md) for the full audit of all four portals checked (CGWB, JJM-WQMIS, India-WRIS/NWDP, and data.gov.in).

1. **Central Ground Water Board (CGWB) — Ground Water Quality Data Compendiums (2019–2024)**
   - Portal: https://cgwb.gov.in/en/ground-water-quality
   - Provides station-level groundwater measurements across all three BIS bands (`< 1.0`, `1.0–1.5`, `> 1.5 mg/L`) with exact GPS coordinates.
   - Consolidated from 68 raw Jalore records to **30 unique valid monitoring stations** (1 record with a corrupted out-of-district latitude in the 2023 PDF was excluded and documented in `DATA_NOTES.md`).
2. **Jal Jeevan Mission — Water Quality Management Information System (JJM-WQMIS, Format WQ6 & Format L1, FY 2024–2026)**
   - Portal: https://ejalshakti.gov.in/WQMIS/Report/Contaminantwise
   - Provides village-level drinking water laboratory test results from **District PHED Laboratory Jalore** (Deep Tubewells, PWS, Handpumps, Schools, Anganwadis, DFUs) with exact testing dates.
   - Consolidated from **528 individual lab samples** across 94 village-year entries into **92 unique villages** (full 528-sample archive preserved in [`data/jalore_wqmis_all_samples.csv`](data/jalore_wqmis_all_samples.csv)).
   - *Important sampling note:* Public WQMIS Format WQ6 only lists samples exceeding `1.5 mg/L`; safe/permissible readings on this map therefore come from CGWB monitoring stations.

---

## How the Data Was Cleaned

The entire data pipeline lives in [`scripts/clean_jalore_data.py`](scripts/clean_jalore_data.py):

1. **Extract CGWB tables (`pdfplumber`):** Parses Jalore rows from the 2019–2024 CGWB Ground Water Quality PDFs, validates coordinates against Jalore district's geographic bounding box (`24.45°N–25.68°N, 71.05°E–73.12°E`), consolidates repeated annual tests at the same station to the most recent test (retaining the multi-year fluoride range in `notes`), and fills missing 2023 Block names from matching 2022/2024 CGWB records or OSM reverse-geocoding.
2. **Merge JJM-WQMIS samples:** Combines FY 2024–2025 (90 villages, 508 samples) and FY 2025–2026 (4 villages, 20 samples), parses exact `DD/MM/YYYY` test dates into ISO `YYYY-MM-DD`, categorizes source types (`Deep Tubewell (PWS)`, `School Water Supply`, `Open Well`, etc.), keeps the most recent lab test per village (using the highest reading on ties as a precautionary measure), and stores sample count and range in `notes`.
3. **Geocode missing coordinates via OpenStreetMap:** JJM-WQMIS does not publish coordinates. Village and Gram Panchayat names were geocoded via **OpenStreetMap Nominatim** (bounded to Jalore district) and OSM Overpass tags (including Hindi village names). All 89 geocoded villages are explicitly labeled `approximate location`; 3 villages absent from OpenStreetMap remain unmapped (`not geocoded`) rather than guessed.
4. **Output schema (`data/jalore_fluoride.csv`):**
   `district`, `block`, `village_habitation`, `gram_panchayat`, `source_type`, `fluoride_mg_l`, `sample_date`, `latitude`, `longitude`, `location_accuracy`, `source_agency`, `source_url`, `notes`.

### Reproducing Locally

```bash
# Serve the web map locally (no build step required)
python -m http.server 8000
# Open http://localhost:8000 in your browser

# Re-run the data cleaning pipeline (requires pdfplumber and raw files in data/raw/)
pip install pdfplumber
python scripts/clean_jalore_data.py
```

---

## How to Add More Districts

This pilot is designed to scale easily across Rajasthan (e.g., Nagaur, Barmer, Pali, Jodhpur, Sirohi, Ajmer, Tonk):

1. **Collect official data for the new district:**
   - Download the annual CGWB Ground Water Quality PDFs from https://cgwb.gov.in/en/ground-water-quality and filter by the target `District`.
   - Collect Format WQ6 / Format L1 village lab samples for the target district from https://ejalshakti.gov.in/WQMIS/Report/Contaminantwise.
2. **Clean & geocode into the same CSV schema:**
   - Copy or parameterize `scripts/clean_jalore_data.py` with the target district name, bounding box, and block mapping.
   - Geocode any records missing coordinates with OpenStreetMap Nominatim (respecting the 1 req/sec policy) and set `location_accuracy` to `"approximate location"`.
   - Never estimate or invent fluoride values; document any unreachable or unparsed sources in `DATA_NOTES.md`.
3. **Append to the CSV (or add a district selector):**
   - Either append rows to a multi-district CSV (the `district` column is already included!) and add a `<select id="district-filter">` dropdown in `index.html` / `js/app.js`, or save per-district CSVs under `data/<district>_fluoride.csv` and let users choose their district.
4. **Open a Pull Request** with your cleaned CSV, cleaning script updates, and source citations in `DATA_NOTES.md`.

---

## Repository Structure

```text
fluoride-map-rajasthan/
├── index.html                      # Interactive web map + English/Hindi resident guidance
├── css/styles.css                  # Responsive light/dark theme stylesheet
├── js/app.js                       # Leaflet map, CSV parser, search, filters, i18n
├── data/
│   ├── jalore_fluoride.csv         # Cleaned village/station dataset (122 rows)
│   ├── jalore_wqmis_all_samples.csv# Full 528-sample JJM-WQMIS lab archive
│   └── osm_geocode_cache.json      # Cached OpenStreetMap Nominatim coordinates
├── scripts/
│   └── clean_jalore_data.py        # Reproducible Python data-cleaning pipeline
├── DATA_NOTES.md                   # Detailed audit of sources, quirks, and caveats
├── README.md
└── LICENSE                         # MIT License (code only)
```

---

## License

- **Code (HTML, CSS, JavaScript, Python scripts):** Licensed under the [MIT License](LICENSE).
- **Government Data:** Official fluoride measurements remain under the original copyright and open-data terms of their respective Government of India publishers (**Central Ground Water Board (CGWB)** and **Department of Drinking Water & Sanitation / Jal Jeevan Mission, Ministry of Jal Shakti**, Government of India).
- **Map Tiles & Geocoding:** Map tiles and geocoded village coordinates are &copy; [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL).
