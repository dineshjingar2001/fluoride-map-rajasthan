# Data Notes — Jalore District Fluoride Map

This document records every official public data source checked during data collection for **Jalore district, Rajasthan, India**, what was accessible and usable, what could not be used (and why), and every cleaning and geocoding rule applied to produce [`data/jalore_fluoride.csv`](data/jalore_fluoride.csv).

**Core principle:** **No fluoride values were invented, estimated, interpolated, or filled in.** Every numeric fluoride value in the dataset comes verbatim from an official Government of India dataset or laboratory test record.

---

## 1. Official Data Sources Checked

### A. Central Ground Water Board (CGWB) — Ground Water Quality Data Compendiums (2019–2024) — **USED**
- **Portal:** https://cgwb.gov.in/en/ground-water-quality
- **Annual official PDF compendiums parsed:**
  - 2024: https://cgwb.gov.in/sites/default/files/inline-files/CGWB_GWQ_2024.pdf (6 Jalore records: 5 Pre-Monsoon, 1 Post-Monsoon)
  - 2023: https://cgwb.gov.in/sites/default/files/inline-files/final_nhs-wq_pre_2023_compressed.pdf (22 Jalore records)
  - 2022: https://cgwb.gov.in/sites/default/files/inline-files/final_nhs-wq_pre_2022_compressed.pdf (21 Jalore records)
  - 2021: https://cgwb.gov.in/cgwbpnm/public/uploads/documents/1686055122486176238file.pdf (5 Jalore records)
  - 2020: https://cgwb.gov.in/cgwbpnm/public/uploads/documents/16860552951664994501file.pdf (5 Jalore records)
  - 2019: https://cgwb.gov.in/cgwbpnm/public/uploads/documents/16860545111615830419file.pdf (9 Jalore records)
- **Also checked:** *Annual Ground Water Quality Report 2025* (`1762854375262680475file.pdf`, 116 pages) — narrative national summary only; contains no village/station-level annexures for Jalore.
- **What it provides:** Official CGWB groundwater monitoring well readings across **all three BIS IS 10500 bands** (`< 1.0 mg/L`, `1.0–1.5 mg/L`, and `> 1.5 mg/L`) together with exact GPS latitude/longitude coordinates (`location_accuracy = "exact"`).
- **Result after cleaning:** 68 raw records consolidated to **30 unique valid monitoring stations** (latest measurement kept per station; historical range preserved in `notes`).
- **One excluded record (corrupted official coordinate):** Row `6304` in `CGWB_GWQ_2023.pdf` (`Temple, Sanchore-Barmer Highway`, Fluoride `3.68 mg/L`) lists Latitude `25.7740`, Longitude `71.7800`. Latitude `25.7740°N` lies roughly 110 km north of Sanchore inside Barmer district (almost certainly a 1-degree typographical error for `24.7740°N`). Rather than guessing or altering official coordinates, this record was excluded from the map CSV and documented here.
- **Minor text/metadata fixes:**
  - Row `6302` in `CGWB_GWQ_2023.pdf` had PDF multi-line text overlap (`HHoigthewl Kaayushal Int, Sanchore Highway`), cleaned to `Hotel Kaushal Int, Sanchore Highway`.
  - The 2023 CGWB PDF table omitted the `Block` column; blocks for 2023 stations were filled from matching 2022/2024 CGWB records at identical coordinates, or via OpenStreetMap reverse-geocoding of the exact CGWB coordinates for the 4 stations unique to 2023 (`Sanchore` and `Bhinmal`).

### B. Jal Jeevan Mission — Water Quality Management Information System (JJM-WQMIS) — **USED**
- **Portal:** https://ejalshakti.gov.in/WQMIS/Report/Contaminantwise (Format WQ6: *Contaminant-wise details of villages* -> `Contaminantwisesamplelist` -> Format L1: *List of samples where Fluoride found contaminated*)
- **Also checked:** Format WQ4 (*Parameter-wise Lab Testing*, `/WQMIS/Report/Report_p`) — lists counts and school/village entity names for all tested Fluoride samples (including safe ones), but does **not** expose individual mg/L fluoride concentrations or safe/contaminated values publicly.
- **Portal quirk noted:** On Format WQ6, selecting `District = Jalore` directly returns an HTTP 500 server error (`Invalid object name #sampledata`). Selecting `State = Rajasthan` with `District = --Select--` loads all 41 Rajasthan districts cleanly, allowing access to Jalore's village drill-down table.
- **What it provides:** Village-level laboratory test results conducted by **District PHED Laboratory Jalore** on drinking water sources (Deep Tubewells, PWS, Handpumps, Open Wells, Defluoridation Units, Schools, Anganwadis) with exact sample testing dates and exact Fluoride (`mg/L`) readings for FY **2025–2026** (4 villages, 20 samples) and FY **2024–2025** (90 villages, 508 samples).
- **Critical sampling caveat (selection bias):** Public Format WQ6 / Format L1 **only publishes samples that exceeded the BIS permissible limit (> 1.5 mg/L)**. Villages whose drinking water tested safe (`< 1.0 mg/L`) or permissible (`1.0–1.5 mg/L`) are not published with numeric values on WQMIS. Therefore, the high share of red markers on this map reflects **what JJM-WQMIS publicly discloses**, not an unbiased random sample of all Jalore villages.
- **Result after cleaning:** 94 village-year entries (528 individual laboratory samples, archived in [`data/jalore_wqmis_all_samples.csv`](data/jalore_wqmis_all_samples.csv)) consolidated to **92 unique `(village, gram_panchayat)` records** (keeping the most recent testing date per village; where multiple contaminated samples were tested on the same latest date, the highest fluoride value is shown as the precautionary reading, and the full count and range are recorded in `notes`).
- **Missing Block names on WQMIS:** 20 rows in the 2024–2025 WQMIS table had an empty `Block` cell. Each was verified against OpenStreetMap administrative boundaries (Tehsil/Block) and cross-checked with village/Gram Panchayat records (`Bhinmal`, `Jaswantpura`, and `Bagoda`).

### C. India Water Resources Information System (India-WRIS) & NWIC National Water Data Portal (NWDP) — **CHECKED, NO FLUORIDE VALUES AVAILABLE**
- **India-WRIS WebGIS (`https://indiawris.gov.in/wris/#/GWQuality`):**
  - The dashboard's `Parameter Wise Station Count` tracks only 5 parameters (`pH`, `EC`, `SAR`, `Nitrate`, `TDS`) — there is **no Fluoride (`F`) filter or station-level table** in the UI.
  - Selecting `State = Rajasthan` in the sidebar threw a portal JSON parsing error from `arc.indiawris.gov.in`.
  - The `Data / Report Download` modal requires submitting personal Name and Email Address, and does not allow selecting Fluoride.
  - The public Swagger API (`https://indiawris.gov.in/v3/api-docs`) lists endpoints for `Ground Water Level`, rainfall, river level, etc., but exposes **no Ground Water Quality endpoint**.
- **National Water Data Portal (`https://nwdp.nwic.gov.in`, NWIC / India-WRIS open data CKAN portal):**
  - Downloaded the official CGWB Rajasthan Chemical Parameters CSV (`gwq_chemical_parameter_manual_cgwb_rj_1961_2025.csv`, 12,350 rows across Rajasthan, including 181 rows for Jalore) and the 2026–2030 file (`gwq_chemical_parameter_manual_cgwb_rj_2026_2030.csv`, empty).
  - **Finding:** Although the CSV includes a `Fluoride (mg/L)` header column, **all 12,350 rows across the entire Rajasthan file have an empty `Fluoride (mg/L)` value (`0` non-empty entries)**. Consequently, NWDP CSV exports could not be used for fluoride values, and official CGWB PDFs from `cgwb.gov.in` were used instead.
  - Rajasthan Ground Water Department (`rajasthan-gw`) on NWDP currently publishes only Groundwater Level datasets, not Groundwater Quality.

### D. Open Government Data Platform India (`data.gov.in`) — **CHECKED, AGGREGATE ONLY**
- Queried the public catalog API (`https://www.data.gov.in/backend/dmspublic/v1/resources`) for `fluoride`, `jalore`, `WQMIS`, `fluoride rajasthan`, and `ground water quality rajasthan`.
- **Finding:** `data.gov.in` currently hosts only state/UT-level aggregate counts and parliamentary question tables (e.g. state-wise counts of fluoride-affected habitations), with **zero village- or habitation-level datasets for Jalore district**.

---

## 2. Administrative Note on Jalore & Sanchore Blocks

In August 2023, the Government of Rajasthan carved out Sanchore (covering Sanchore, Chitalwana, Bagoda, and Raniwara) as a separate district, and later reviewed/reversed several newly formed districts in December 2024. Across **both** CGWB 2024 data and JJM-WQMIS FY 2024–2026 reports, all blocks (`Ahore`, `Bagoda`, `Bhinmal`, `Chitalwana`, `Jalore`, `Jaswantpura`, `Raniwara`, `Sanchore`, `Sarnau`, `Sayla`) remain grouped under **Jalore** district. This dataset follows the official district grouping used in CGWB and JJM-WQMIS.

---

## 3. Geocoding & Coordinate Accuracy

- **CGWB records (30 stations):** Coordinates come directly from the official CGWB PDFs and are labeled `location_accuracy = "exact"`.
- **JJM-WQMIS records (92 villages):** JJM-WQMIS Format WQ6 / L1 does not include latitude/longitude. Village names were geocoded using **OpenStreetMap Nominatim** (bounded to Jalore district `24.45°N–25.68°N, 71.05°E–73.12°E`) and OpenStreetMap Overpass place tags (including Hindi name verification, e.g. `Doodsu` tagged `name:hi = डूडसी` for `Doodsi`):
  - **89 of 92 villages (96.7%)** were geocoded and explicitly marked `location_accuracy = "approximate location"`.
  - Four smaller villages not individually present in OpenStreetMap were matched to their official Gram Panchayat centroid (`Ruchiyar` → `Sarthala`, `Ambatri` → `Chandoor`, `Tatol` → `Warka Goga`, `Sajanpura` → `Teja Ki Beri`), noted explicitly in the `notes` column.
  - **3 of 92 villages could not be found in OpenStreetMap** and were **not** assigned guessed coordinates (`location_accuracy = "not geocoded"`, blank `latitude`/`longitude`). They remain searchable in [`data/jalore_fluoride.csv`](data/jalore_fluoride.csv) and in the website's unmapped villages list:
    1. **Barwan** (Block: Ahore, GP: Ghana) — `1.88 mg/L` (2024-04-08)
    2. **Basra Dhanji** (Block: Jaswantpura, GP: Basra Dhanji) — `3.42 mg/L` (2024-12-18)
    3. **Siwna** (Block: Jalore, GP: Sivna) — `3.74 mg/L` (2024-10-22)

---

## 4. Dataset Summary (`data/jalore_fluoride.csv`)

| Metric | Count |
|---|---:|
| Total records in `data/jalore_fluoride.csv` | **122** |
| Mapped points (valid coordinates) | **119** (30 exact CGWB + 89 approximate OSM) |
| Unmapped villages (no OSM coordinates) | **3** |
| Acceptable (`< 1.0 mg/L`, Green) | **6** |
| Permissible only if no alternative (`1.0–1.5 mg/L`, Yellow) | **6** |
| Unsafe (`> 1.5 mg/L`, Red) | **110** (107 mapped + 3 unmapped) |
| Individual JJM-WQMIS lab samples archived (`data/jalore_wqmis_all_samples.csv`) | **528** |
| Observed Fluoride range | **0.018 – 13.800 mg/L** |
| Sample date span | **2019 – Dec 2025** |
