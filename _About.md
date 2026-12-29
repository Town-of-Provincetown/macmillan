# Digital Twin: data sources and limits

See the [README](README.md) for what the tool does and how to build it.

## Authoritative Data Sources, Attributions & Model Limitations

- **Canonical Coordinate Frame:** Massachusetts State Plane Mainland US Survey Feet (`EPSG:2249`), origin `(E0 = 1013485.78, 0.0 ft NAVD88, N0 = 2846356.57)`. Pier straight shaft bearing `S 50°47'51" E` (`129.2025°`), `R = 1,200 ft` horizontal curve (`PC 1+98.18`, `PT 4+37.81`, `Δ = 11°26'30"`).
- **Vertical Datums:** `NAVD88 = 0.0 ft` canonical internally, with NOAA Station `8446121` & BCE tidal offsets (`MLW = NAVD88 + 4.95'`, `MLLW = NAVD88 + 5.462'`, `MHW +9.30' MLW`, `MHHW +9.75' MLW`, `HTL +11.60' MLW`, `100-Yr Storm Surge +18.95' MLW`).
- **MacMillan Pier & Harbor Survey Sources:** 2003 FST As-Built Plans (`TP-090`), 2018 BCE/GEI Marina & Wave Attenuator Drawings (`33925-01`), 2025 CCS 50cm Harbor Bathymetry, Eelgrass & Sonar Surveys, 2026 Town West Float Marking Plan (`1W–10W`), 2016 BCE / 2022 GEI / 2023–2026 Foth inspection reports, and Foth *MacMillan Pier Enhancement Program — Phase 1*.
- **Town & Regional Open-Data GIS Sources:** USGS 3DEP 1m LiDAR (`MA_CentralEastern_2021_B21`), NOAA CUDEM 1/9 & 1/3 arc-sec topobathy, MassGIS 2023 Orthoimagery, MassGIS Building Structures (`3,282`) & Standardized Assessors' Parcels, MassDOT Roads & OSM trails, MA CZM MC-FRM (`2030/2050/2070`), FEMA NFHL Flood Hazard Zones (`VE/AE/AO`), MassDEP Eelgrass (`592.85 acres`), NOAA CO-OPS `8446121` / `PVHM3` / `KPVC` METAR / Open-Meteo feeds, and USCG Light List Aids to Navigation.
- **Recorded vs. Modeled vs. Simulated Boundaries:**
  - *Flood grids:* Priority-Flood connected surge, rainfall ponding, and MC-FRM sample at **31.25 ft** (core) / **62.5 ft** (outer town) grid cell centers rather than surveyed first-floor elevations. Assessed totals count each affected matched parcel once (`9` baseline buildings lack parcel matches) and cannot predict damage or financial savings. Two- and three-project combinations approximate the maximum of individual reach thresholds; single projects and the 4-project **All** run use dedicated grids. **MC-FRM** layers depict 1% probability extents and exclude adaptation barriers. Coastal path traces are omitted for MC-FRM, rain-only, and approximated combinations.
  - *Pier cutaway & inspection:* Zone condition ratings (`Inspect zone`) summarize public engineering reports and never imply individual pile/component inspections; Conceptual Foth Phase 1 geometries (`Proposed`) are visual massing envelopes only.
  - *Harbor visuals:* Night window lighting, sky haze, and water foam are illustrative. Guided ferry sequences, vessel models, vessel wakes, and vessel tracks are excluded (**zero vessel layers**).
  - *Waves:* See [how the waves are estimated](docs/waves.md). No wave measurements in the harbor have checked them yet.
