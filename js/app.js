/* ============================================================
   Jalore Drinking Water Fluoride Map — Interactive Application
   Plain vanilla JS + Leaflet + OpenStreetMap tiles (no build step)
   ============================================================ */

(function () {
  "use strict";

  const DATA_URL = "data/jalore_fluoride.csv";
  const JALORE_CENTER = [25.08, 72.28];
  const JALORE_ZOOM = 9;

  // BIS IS 10500:2012 colour palette
  const BAND_STYLE = {
    green: {
      fill: "#22c55e",
      stroke: "#14532d",
      labelEn: "Acceptable (< 1.0 mg/L)",
      labelHi: "स्वीकार्य (< 1.0 mg/L)",
      pillClass: "pill-green",
    },
    yellow: {
      fill: "#eab308",
      stroke: "#713f12",
      labelEn: "Permissible only if no alternative (1.0–1.5 mg/L)",
      labelHi: "विकल्प न होने पर ही अनुमेय (1.0–1.5 mg/L)",
      pillClass: "pill-yellow",
    },
    red: {
      fill: "#ef4444",
      stroke: "#7f1d1d",
      labelEn: "Unsafe (> 1.5 mg/L)",
      labelHi: "असुरक्षित (> 1.5 mg/L)",
      pillClass: "pill-red",
    },
  };

  // Application state
  const state = {
    allRows: [],
    filteredRows: [],
    markersById: new Map(),
    searchQuery: "",
    selectedBlock: "ALL",
    selectedAgency: "ALL",
    selectedBand: null, // "green" | "yellow" | "red" | null
    lang: "en",
  };

  let map = null;
  let markersLayer = null;

  // DOM references
  const els = {
    mapStatus: document.getElementById("map-status"),
    villageSearch: document.getElementById("village-search"),
    clearSearch: document.getElementById("clear-search"),
    suggestions: document.getElementById("search-suggestions"),
    blockFilter: document.getElementById("block-filter"),
    agencyFilter: document.getElementById("agency-filter"),
    resetBtn: document.getElementById("reset-filters"),
    totalCount: document.getElementById("total-count"),
    totalCountHi: document.getElementById("total-count-hi"),
    countGreen: document.getElementById("count-green"),
    countYellow: document.getElementById("count-yellow"),
    countRed: document.getElementById("count-red"),
    bandCards: Array.from(document.querySelectorAll(".band-card")),
    unmappedCard: document.getElementById("unmapped-card"),
    unmappedList: document.getElementById("unmapped-list"),
    tableCount: document.getElementById("table-count"),
    tableCountHi: document.getElementById("table-count-hi"),
    tableBody: document.getElementById("village-table-body"),
    themeToggle: document.getElementById("theme-toggle"),
    langBtns: Array.from(document.querySelectorAll(".lang-btn")),
    guidanceTabs: Array.from(document.querySelectorAll(".gtab")),
    bilingualGrids: Array.from(document.querySelectorAll(".bilingual-grid")),
  };

  // ---------- Utility: BIS Band ----------
  function getBisBand(fluoride) {
    if (fluoride < 1.0) return "green";
    if (fluoride <= 1.5) return "yellow";
    return "red";
  }

  // ---------- Utility: HTML Escaping ----------
  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // ---------- Utility: RFC-4180 CSV Parser ----------
  function parseCSV(text) {
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;

    // Strip UTF-8 BOM if present
    if (text.charCodeAt(0) === 0xfeff) {
      text = text.slice(1);
    }

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ",") {
          row.push(field);
          field = "";
        } else if (ch === "\n") {
          row.push(field);
          rows.push(row);
          row = [];
          field = "";
        } else if (ch !== "\r") {
          field += ch;
        }
      }
    }
    if (field.length > 0 || row.length > 0) {
      row.push(field);
      rows.push(row);
    }

    if (rows.length === 0) return [];
    const headers = rows[0].map((h) => h.trim());
    const out = [];
    for (let r = 1; r < rows.length; r++) {
      if (rows[r].length === 1 && rows[r][0].trim() === "") continue;
      const obj = {};
      for (let c = 0; c < headers.length; c++) {
        obj[headers[c]] = (rows[r][c] || "").trim();
      }
      out.push(obj);
    }
    return out;
  }

  // ---------- Theme (Light / Dark Mode) ----------
  function initTheme() {
    const saved = localStorage.getItem("fluoride-map-theme");
    const prefersDark =
      window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    const theme = saved || (prefersDark ? "dark" : "light");
    applyTheme(theme);

    els.themeToggle.addEventListener("click", () => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      applyTheme(next);
      localStorage.setItem("fluoride-map-theme", next);
    });
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    els.themeToggle.setAttribute(
      "aria-label",
      theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
    );
  }

  // ---------- Language Toggle (EN / Hindi) ----------
  function initLanguage() {
    const saved = localStorage.getItem("fluoride-map-lang") || "en";
    applyLang(saved);

    els.langBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const lang = btn.dataset.lang;
        applyLang(lang);
        localStorage.setItem("fluoride-map-lang", lang);
      });
    });

    // Guidance section Both / EN / HI tabs
    els.guidanceTabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        const view = tab.dataset.gview;
        els.guidanceTabs.forEach((t) => {
          const active = t === tab;
          t.classList.toggle("active", active);
          t.setAttribute("aria-selected", String(active));
        });
        els.bilingualGrids.forEach((grid) => {
          grid.setAttribute("data-view", view);
        });
      });
    });
  }

  function applyLang(lang) {
    state.lang = lang;
    document.documentElement.setAttribute("data-lang", lang);
    els.langBtns.forEach((b) => {
      const active = b.dataset.lang === lang;
      b.classList.toggle("active", active);
      b.setAttribute("aria-pressed", String(active));
    });
    els.villageSearch.placeholder =
      lang === "hi"
        ? "गाँव खोजें (जैसे Bhinmal)"
        : "Search village (e.g. Bhinmal)";

    // Translate default select options
    const allBlockOpt = els.blockFilter.querySelector('option[value="ALL"]');
    if (allBlockOpt) {
      allBlockOpt.textContent =
        lang === "hi" ? "सभी ब्लॉक (जालोर जिला)" : "All Blocks (Jalore District)";
    }
    const allAgencyOpt = els.agencyFilter.querySelector('option[value="ALL"]');
    if (allAgencyOpt) {
      allAgencyOpt.textContent =
        lang === "hi" ? "सभी आधिकारिक स्रोत" : "All Official Sources";
    }
    const cgwbOpt = els.agencyFilter.querySelector('option[value="CGWB"]');
    if (cgwbOpt) {
      cgwbOpt.textContent =
        lang === "hi" ? "CGWB (2019–2024, सटीक GPS)" : "CGWB (2019–2024, exact GPS)";
    }
    const wqmisOpt = els.agencyFilter.querySelector('option[value="JJM-WQMIS"]');
    if (wqmisOpt) {
      wqmisOpt.textContent =
        lang === "hi" ? "JJM-WQMIS (2024–2026, प्रयोगशाला)" : "JJM-WQMIS (2024–2026, lab tests)";
    }

    // Re-render open popups / table labels if loaded
    if (state.allRows.length > 0) {
      renderAll();
    }
  }

  // ---------- Initialize Leaflet Map ----------
  function initMap() {
    map = L.map("map", {
      center: JALORE_CENTER,
      zoom: JALORE_ZOOM,
      scrollWheelZoom: true,
    });

    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
    }).addTo(map);

    markersLayer = L.layerGroup().addTo(map);
  }

  // ---------- Popup HTML Builder ----------
  function buildPopupHTML(rec) {
    const style = BAND_STYLE[rec.band];
    const bandLabel = state.lang === "hi" ? style.labelHi : style.labelEn;
    const isApprox = rec.location_accuracy === "approximate location";
    const locBadge = isApprox
      ? `<span class="approx-badge">${
          state.lang === "hi" ? "अनुमानित स्थान (OpenStreetMap)" : "Approximate location (OSM)"
        }</span>`
      : `<span class="exact-badge">${
          state.lang === "hi" ? "सटीक GPS (CGWB)" : "Exact GPS (CGWB)"
        }</span>`;

    const gpPart =
      rec.gram_panchayat && rec.gram_panchayat.toLowerCase() !== rec.village_habitation.toLowerCase()
        ? `GP: ${esc(rec.gram_panchayat)} &middot; `
        : "";

    return `
      <div class="popup-head">
        <h3 class="popup-title">${esc(rec.village_habitation)}</h3>
        <div class="popup-loc">${gpPart}${esc(rec.block)} Block, ${esc(rec.district)}</div>
      </div>
      <div class="popup-value-pill ${style.pillClass}">
        <span>${rec.fluoride.toFixed(2)} mg/L</span>
        <span>&middot;</span>
        <span>${esc(bandLabel)}</span>
      </div>
      <div class="popup-grid">
        <span class="popup-key">${state.lang === "hi" ? "जाँच तारीख:" : "Sample date:"}</span>
        <span class="popup-val">${esc(rec.sample_date)}</span>

        <span class="popup-key">${state.lang === "hi" ? "स्रोत:" : "Source type:"}</span>
        <span class="popup-val">${esc(rec.source_type)}</span>

        <span class="popup-key">${state.lang === "hi" ? "एजेंसी:" : "Agency:"}</span>
        <span class="popup-val">${esc(rec.source_agency)}</span>

        <span class="popup-key">${state.lang === "hi" ? "स्थान:" : "Location:"}</span>
        <span class="popup-val">${locBadge}</span>
      </div>
      ${rec.notes ? `<div class="popup-notes">${esc(rec.notes)}</div>` : ""}
      <a class="popup-link" href="${esc(rec.source_url)}" target="_blank" rel="noopener noreferrer">
        ${state.lang === "hi" ? "आधिकारिक सरकारी स्रोत देखें ↗" : "View official government source ↗"}
      </a>
    `;
  }

  // ---------- Visual Offset ONLY for Exact-Duplicate Coordinates ----------
  // Preserves exact CSV coordinates in data/popups while preventing stacked markers from hiding each other
  function computeDisplayCoords(rows) {
    const buckets = new Map();
    rows.forEach((r) => {
      if (!r.hasCoords) return;
      const key = `${r.lat.toFixed(5)},${r.lon.toFixed(5)}`;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(r);
    });

    const displayCoords = new Map();
    buckets.forEach((list) => {
      if (list.length === 1) {
        displayCoords.set(list[0].id, [list[0].lat, list[0].lon]);
      } else {
        const radius = 0.0028; // ~300 m subtle visual separation
        list.forEach((r, idx) => {
          const angle = (2 * Math.PI * idx) / list.length;
          displayCoords.set(r.id, [
            r.lat + radius * Math.sin(angle),
            r.lon + radius * Math.cos(angle),
          ]);
        });
      }
    });
    return displayCoords;
  }

  // ---------- Filtering Logic ----------
  function getBaseFilteredRows() {
    const q = state.searchQuery.trim().toLowerCase();
    return state.allRows.filter((r) => {
      if (state.selectedBlock !== "ALL" && r.block !== state.selectedBlock) return false;
      if (state.selectedAgency !== "ALL") {
        if (state.selectedAgency === "CGWB" && r.source_agency !== "CGWB") return false;
        if (state.selectedAgency === "JJM-WQMIS" && !r.source_agency.startsWith("JJM-WQMIS")) {
          return false;
        }
      }
      if (q) {
        const hay = `${r.village_habitation} ${r.gram_panchayat} ${r.block}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderAll(fitToSelection = false) {
    const baseRows = getBaseFilteredRows();

    // Update BIS band summary counts based on Block + Agency + Search
    let nGreen = 0;
    let nYellow = 0;
    let nRed = 0;
    baseRows.forEach((r) => {
      if (r.band === "green") nGreen++;
      else if (r.band === "yellow") nYellow++;
      else nRed++;
    });

    els.countGreen.textContent = String(nGreen);
    els.countYellow.textContent = String(nYellow);
    els.countRed.textContent = String(nRed);

    // Apply optional band card click filter
    const visibleRows = state.selectedBand
      ? baseRows.filter((r) => r.band === state.selectedBand)
      : baseRows;
    state.filteredRows = visibleRows;

    els.totalCount.textContent = String(visibleRows.length);
    els.totalCountHi.textContent = String(visibleRows.length);
    els.tableCount.textContent = String(visibleRows.length);
    els.tableCountHi.textContent = String(visibleRows.length);

    // Update band card highlight states
    els.bandCards.forEach((card) => {
      const b = card.dataset.band;
      const isSelected = state.selectedBand === b;
      card.classList.toggle("selected", isSelected);
      card.classList.toggle("dimmed", state.selectedBand !== null && !isSelected);
      card.setAttribute("aria-pressed", String(isSelected));
    });

    // Render markers on Leaflet map
    markersLayer.clearLayers();
    state.markersById.clear();

    const mappedRows = visibleRows.filter((r) => r.hasCoords);
    const unmappedRows = visibleRows.filter((r) => !r.hasCoords);
    const displayCoords = computeDisplayCoords(mappedRows);

    // Draw red first, then yellow, then green on top so rare safe/permissible points stay visible
    const drawOrder = { red: 0, yellow: 1, green: 2 };
    const sortedForDraw = [...mappedRows].sort((a, b) => drawOrder[a.band] - drawOrder[b.band]);

    const bounds = [];
    sortedForDraw.forEach((rec) => {
      const style = BAND_STYLE[rec.band];
      const isApprox = rec.location_accuracy === "approximate location";
      const coords = displayCoords.get(rec.id) || [rec.lat, rec.lon];
      bounds.push(coords);

      const radius = rec.band === "red" ? (rec.fluoride >= 4.0 ? 8.5 : 7) : 8;
      const marker = L.circleMarker(coords, {
        radius,
        fillColor: style.fill,
        color: style.stroke,
        weight: isApprox ? 1.8 : 2.4,
        dashArray: isApprox ? "3 2" : null,
        opacity: 0.95,
        fillOpacity: 0.86,
      });

      marker.bindTooltip(
        `<strong>${esc(rec.village_habitation)}</strong> (${rec.fluoride.toFixed(2)} mg/L)`,
        { direction: "top", offset: [0, -6] }
      );
      const isMobile = window.innerWidth <= 640;
      marker.bindPopup(() => buildPopupHTML(rec), {
        maxWidth: isMobile ? 225 : 275,
        minWidth: isMobile ? 190 : 220,
        maxHeight: 360,
        autoPan: true,
        keepInView: true,
        autoPanPadding: L.point(12, 12),
      });
      marker.addTo(markersLayer);
      state.markersById.set(rec.id, marker);
    });

    if (fitToSelection && bounds.length > 0) {
      if (bounds.length === 1) {
        map.setView(bounds[0], 13, { animate: true });
      } else {
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 12 });
      }
    }

    // Render unmapped villages notice
    if (unmappedRows.length > 0) {
      els.unmappedCard.classList.remove("hidden");
      els.unmappedList.innerHTML = unmappedRows
        .map((r) => {
          const st = BAND_STYLE[r.band];
          return `
            <div class="unmapped-item">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
                <strong>${esc(r.village_habitation)}</strong>
                <span class="val-chip ${st.pillClass}">${r.fluoride.toFixed(2)} mg/L</span>
              </div>
              <div style="color:var(--text-muted);font-size:0.8rem;">
                ${esc(r.block)} Block ${r.gram_panchayat ? `&middot; GP: ${esc(r.gram_panchayat)}` : ""}<br/>
                ${esc(r.source_type)} &middot; ${esc(r.sample_date)}<br/>
                <a href="${esc(r.source_url)}" target="_blank" rel="noopener noreferrer">Official source ↗</a>
              </div>
            </div>
          `;
        })
        .join("");
    } else {
      els.unmappedCard.classList.add("hidden");
      els.unmappedList.innerHTML = "";
    }

    // Render sortable/clickable village table (sorted by fluoride descending)
    const tableRows = [...visibleRows].sort((a, b) => b.fluoride - a.fluoride);
    els.tableBody.innerHTML = tableRows
      .map((r) => {
        const st = BAND_STYLE[r.band];
        const accLabel =
          r.location_accuracy === "exact"
            ? "Exact (CGWB)"
            : r.location_accuracy === "approximate location"
            ? "Approximate (OSM)"
            : "Not geocoded";
        return `
          <tr data-id="${r.id}">
            <td><strong>${esc(r.village_habitation)}</strong></td>
            <td>${esc(r.block)}</td>
            <td><span class="val-chip ${st.pillClass}">${r.fluoride.toFixed(2)}</span></td>
            <td>${esc(r.source_type)}</td>
            <td>${esc(r.sample_date)}</td>
            <td>${esc(accLabel)}</td>
            <td><a href="${esc(r.source_url)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">${esc(
          r.source_agency === "CGWB" ? "CGWB PDF ↗" : "WQMIS ↗"
        )}</a></td>
          </tr>
        `;
      })
      .join("");
  }

  // ---------- Focus & Open Village Popup ----------
  function focusVillage(rec) {
    if (!rec.hasCoords) {
      els.unmappedCard.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const marker = state.markersById.get(rec.id);
    if (!marker) return;
    const latlng = marker.getLatLng();
    document.getElementById("map-section").scrollIntoView({ behavior: "smooth", block: "center" });
    const dist = map.getCenter().distanceTo(latlng);
    if (dist < 100 && map.getZoom() >= 12) {
      marker.openPopup();
    } else {
      map.once("moveend", () => {
        marker.openPopup();
      });
      map.flyTo(latlng, 13, { duration: 0.55 });
    }
  }

  // ---------- Search Autocomplete ----------
  function renderSuggestions() {
    const q = state.searchQuery.trim().toLowerCase();
    els.clearSearch.classList.toggle("hidden", q.length === 0);

    if (q.length < 1) {
      els.suggestions.classList.add("hidden");
      els.suggestions.innerHTML = "";
      return;
    }

    const matches = state.allRows
      .filter((r) => {
        const hay = `${r.village_habitation} ${r.gram_panchayat} ${r.block}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 10);

    if (matches.length === 0) {
      els.suggestions.innerHTML = `<li class="suggestion-item" style="cursor:default;color:var(--text-soft)">No matching village in dataset</li>`;
      els.suggestions.classList.remove("hidden");
      return;
    }

    els.suggestions.innerHTML = matches
      .map((r) => {
        const st = BAND_STYLE[r.band];
        return `
          <li class="suggestion-item" role="option" data-id="${r.id}">
            <div>
              <strong>${esc(r.village_habitation)}</strong>
              <div class="suggestion-meta">${esc(r.block)} Block &middot; ${esc(r.source_agency)}${
          !r.hasCoords ? " &middot; No map pin" : ""
        }</div>
            </div>
            <span class="val-chip ${st.pillClass}">${r.fluoride.toFixed(2)} mg/L</span>
          </li>
        `;
      })
      .join("");
    els.suggestions.classList.remove("hidden");
  }

  // ---------- Populate Block Dropdown ----------
  function populateBlocks(rows) {
    const counts = new Map();
    rows.forEach((r) => {
      counts.set(r.block, (counts.get(r.block) || 0) + 1);
    });
    const sortedBlocks = Array.from(counts.keys()).sort();
    sortedBlocks.forEach((blk) => {
      const opt = document.createElement("option");
      opt.value = blk;
      opt.textContent = `${blk} (${counts.get(blk)})`;
      els.blockFilter.appendChild(opt);
    });
  }

  // ---------- Bind Events ----------
  function bindEvents() {
    els.villageSearch.addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      renderSuggestions();
      renderAll(false);
    });

    els.villageSearch.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        els.suggestions.classList.add("hidden");
      } else if (e.key === "Enter") {
        const first = els.suggestions.querySelector(".suggestion-item[data-id]");
        if (first) {
          e.preventDefault();
          const rec = state.allRows.find((r) => String(r.id) === first.dataset.id);
          if (rec) {
            selectSuggestion(rec);
          }
        }
      }
    });

    els.suggestions.addEventListener("click", (e) => {
      const item = e.target.closest(".suggestion-item[data-id]");
      if (!item) return;
      const rec = state.allRows.find((r) => String(r.id) === item.dataset.id);
      if (rec) selectSuggestion(rec);
    });

    document.addEventListener("click", (e) => {
      if (!e.target.closest(".search-wrap")) {
        els.suggestions.classList.add("hidden");
      }
    });

    els.clearSearch.addEventListener("click", () => {
      state.searchQuery = "";
      els.villageSearch.value = "";
      els.clearSearch.classList.add("hidden");
      els.suggestions.classList.add("hidden");
      renderAll(true);
    });

    els.blockFilter.addEventListener("change", (e) => {
      state.selectedBlock = e.target.value;
      renderAll(true);
    });

    els.agencyFilter.addEventListener("change", (e) => {
      state.selectedAgency = e.target.value;
      renderAll(true);
    });

    els.bandCards.forEach((card) => {
      card.addEventListener("click", () => {
        const b = card.dataset.band;
        state.selectedBand = state.selectedBand === b ? null : b;
        renderAll(false);
      });
    });

    els.resetBtn.addEventListener("click", () => {
      state.searchQuery = "";
      state.selectedBlock = "ALL";
      state.selectedAgency = "ALL";
      state.selectedBand = null;
      els.villageSearch.value = "";
      els.blockFilter.value = "ALL";
      els.agencyFilter.value = "ALL";
      els.clearSearch.classList.add("hidden");
      els.suggestions.classList.add("hidden");
      renderAll(false);
      map.setView(JALORE_CENTER, JALORE_ZOOM, { animate: true });
    });

    els.tableBody.addEventListener("click", (e) => {
      const tr = e.target.closest("tr[data-id]");
      if (!tr) return;
      const rec = state.allRows.find((r) => String(r.id) === tr.dataset.id);
      if (rec) focusVillage(rec);
    });
  }

  function selectSuggestion(rec) {
    state.searchQuery = rec.village_habitation;
    els.villageSearch.value = rec.village_habitation;
    state.selectedBlock = "ALL";
    els.blockFilter.value = "ALL";
    state.selectedAgency = "ALL";
    els.agencyFilter.value = "ALL";
    state.selectedBand = null;
    els.suggestions.classList.add("hidden");
    els.clearSearch.classList.remove("hidden");
    renderAll(false);
    focusVillage(rec);
  }

  // ---------- Load Cleaned CSV ----------
  async function loadData() {
    try {
      const resp = await fetch(DATA_URL, { cache: "no-cache" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const text = await resp.text();
      const raw = parseCSV(text);

      state.allRows = raw
        .map((r, idx) => {
          const fluoride = parseFloat(r.fluoride_mg_l);
          if (Number.isNaN(fluoride)) return null;
          const lat = parseFloat(r.latitude);
          const lon = parseFloat(r.longitude);
          const hasCoords = !Number.isNaN(lat) && !Number.isNaN(lon);
          return {
            id: idx + 1,
            district: r.district,
            block: r.block,
            village_habitation: r.village_habitation,
            gram_panchayat: r.gram_panchayat || "",
            source_type: r.source_type,
            fluoride,
            band: getBisBand(fluoride),
            sample_date: r.sample_date,
            lat,
            lon,
            hasCoords,
            location_accuracy: r.location_accuracy || "approximate location",
            source_agency: r.source_agency || "",
            source_url: r.source_url,
            notes: r.notes || "",
          };
        })
        .filter(Boolean);

      populateBlocks(state.allRows);
      els.mapStatus.classList.add("hidden");
      renderAll(true);
    } catch (err) {
      console.error("Failed to load CSV:", err);
      els.mapStatus.textContent =
        "Could not load data/jalore_fluoride.csv. Please serve this folder via a local web server (e.g. python -m http.server).";
    }
  }

  // ---------- Boot ----------
  initTheme();
  initMap();
  initLanguage();
  bindEvents();
  loadData();
})();
