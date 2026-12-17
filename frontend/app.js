/* 
 * AgriPrecision AI — Unified Frontend Application Engine
 * Matches React App Component & Vanilla JS Dashboard Interop
 * Connects to FastAPI Backend at http://127.0.0.1:8000
 */

// Default API base = the host this page was served from, port 8000.
// Works on the Pi itself (localhost), on the LAN (192.168.x.x) and over Tailscale (100.x.x.x).
function defaultApiBase() {
    const host = window.location.hostname || "127.0.0.1";
    const proto = window.location.protocol === "https:" ? "https:" : "http:";
    // Over HTTPS (Tailscale Funnel / a reverse proxy) the API is on the same origin
    // under /api, /captures, /gradcam. Over plain HTTP it is the backend on port 8000.
    const auto = proto === "https:" ? `${proto}//${host}` : `${proto}//${host}:8000`;
    // A saved override is only honoured for the host it was saved on
    try {
        const saved = localStorage.getItem("fertigation.apiBase");
        if (saved && new URL(saved).hostname === host && !(proto === "https:" && saved.includes(":8000"))) return saved;
    } catch (e) {}
    return auto;
}

function getApiBase() {
    const input = document.getElementById("api-server-url");
    let base = (input && input.value.trim()) || defaultApiBase();
    if (base.endsWith("/")) base = base.slice(0, -1);
    return base;
}

function timeAgo(iso) {
    if (!iso) return "--";
    const t = new Date(iso.endsWith("Z") ? iso : iso + "Z");
    const s = Math.max(0, Math.round((Date.now() - t.getTime()) / 1000));
    if (s < 60) return `${s}s ago`;
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${(s / 3600).toFixed(1)} h ago`;
    return t.toLocaleString();
}

function fmtTime(iso) {
    if (!iso) return "--";
    const t = new Date(iso.endsWith("Z") ? iso : iso + "Z");
    return t.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

let selectedCropFile = null;

// --- FORMAT DISEASE NAME ---
function formatDiseaseName(name) {
    if (!name) return "";
    return name
        .replaceAll("_", " ")
        .replace(
            "Spider mites Two-spotted spider mite",
            "Spider Mites (Two-spotted Spider Mite)"
        )
        .replace(
            "Tomato Yellow Leaf Curl Virus",
            "Tomato Yellow Leaf Curl Virus"
        );
}

// --- DOM INITIALIZATION ---
document.addEventListener("DOMContentLoaded", () => {
    const apiInput = document.getElementById("api-server-url");
    const settingsInput = document.getElementById("settings-api-url");
    if (apiInput && !apiInput.value) apiInput.value = defaultApiBase();
    setText("meta-server-target", "On this device");
    if (settingsInput) {
        settingsInput.value = getApiBase();
        settingsInput.addEventListener("change", () => {
            const v = settingsInput.value.trim().replace(/\/$/, "");
            if (apiInput) apiInput.value = v;
            localStorage.setItem("fertigation.apiBase", v);
            loadDashboardData();
        });
    }
    if (apiInput) apiInput.addEventListener("change", () => {
        localStorage.setItem("fertigation.apiBase", getApiBase());
        if (settingsInput) settingsInput.value = getApiBase();
    });
    setInterval(() => loadDashboardData(), 60000);   // keep the page live while the Pi captures
    initNavigation();
    initClock();
    initRefreshButton();
    initServerConnect();
    initImageUpload();
    initIrrigationTester();
    initFertilizerTester();
    initZones();
    loadDashboardData();
});

// --- LIVE CLOCK ---
function initClock() {
    const el = document.getElementById("live-datetime");
    if (!el) return;
    const update = () => {
        const now = new Date();
        el.textContent = now.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) +
            " | " + now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
    };
    update();
    setInterval(update, 1000);
}

// --- NAVIGATION & LEAF OVERLAY ---
function initNavigation() {
    const navBtns = document.querySelectorAll(".nav-btn");
    const tabPages = document.querySelectorAll(".tab-page");
    const leafOverlay = document.getElementById("leaf-overlay");

    navBtns.forEach(btn => {
        btn.addEventListener("click", () => {
            if (btn.classList.contains("active")) return;
            const targetTab = btn.getAttribute("data-tab");
            const targetPage = document.getElementById(`tab-${targetTab}`);

            if (!targetPage) return;
            if (targetTab === "scan") loadLocalScanner();
            else document.getElementById("local-scanner").contentWindow?.dispatchEvent(new Event("pause-preview"));

            if (leafOverlay) leafOverlay.classList.add("active");

            setTimeout(() => {
                navBtns.forEach(b => b.classList.remove("active"));
                tabPages.forEach(p => p.classList.add("hidden-tab"));

                btn.classList.add("active");
                targetPage.classList.remove("hidden-tab");
            }, 200);

            setTimeout(() => {
                if (leafOverlay) leafOverlay.classList.remove("active");
            }, 450);
        });
    });
}

function initRefreshButton() {
    const refreshBtn = document.getElementById("refresh-btn");
    if (refreshBtn) {
        refreshBtn.addEventListener("click", () => {
            refreshBtn.innerHTML = '<i class="fa-solid fa-rotate-right fa-spin"></i> Refreshing...';
            loadDashboardData().finally(() => {
                setTimeout(() => {
                    refreshBtn.innerHTML = '<i class="fa-solid fa-rotate-right"></i> Refresh';
                }, 400);
            });
        });
    }
}

// --- FETCH LIVE DASHBOARD DATA FROM BACKEND ---
async function loadDashboardData() {
    if (location.hostname.endsWith(".github.io") && getApiBase() === location.origin) {
        setEdgeOffline("Use Image scan for local analysis. Live sensor readings require a configured data source.");
        setText("mode-pill", "LOCAL SCANNING");
        setText("server-status-badge", "Static site");
        return;
    }
    try {
        const base = getApiBase();
        const apiPath = base.endsWith("/api") ? base : `${base}/api`;
        const res = await fetch(`${apiPath}/health`);
        const badge = document.getElementById("server-status-badge");
        if (res.ok) {
            if (badge) {
                badge.className = "server-status online";
                badge.innerHTML = '<span class="badge-dot"></span> Backend online';
            }
            await loadZoneCfg();          // so the Field Camera card knows whether zone mode is on
            await fetchEdgeStatus();
            await fetchZonesAll();
            await fetchUpdates();
            await fetchRequirements();
            await fetchDecisions();
            await fetchActions();
        } else {
            setOfflineState();
        }
    } catch (e) {
        setOfflineState();
    }
}

function setOfflineState() {
    const badge = document.getElementById("server-status-badge");
    if (badge) {
        badge.className = "server-status offline";
        badge.innerHTML = '<span class="badge-dot"></span> Backend unreachable';
    }
    ["val-soil", "val-temp", "val-hum", "val-canopy", "val-health", "req-ge-val",
     "mtl-t1", "mtl-t2", "mtl-t3", "mtl-t4"].forEach(id => setText(id, "--"));
    setText("val-health-status", "NO DATA");
    setEdgeOffline("Backend unreachable");
    renderSHAPList(null);
}

function setEdgeOffline(reason) {
    const dot = document.getElementById("hw-status-dot");
    if (dot) dot.className = "status-indicator offline";
    setText("hw-status-title", "Edge node: offline");
    setText("hw-status-sub", reason || "No recent captures");
    const pill = document.getElementById("mode-pill");
    if (pill) { pill.className = "dataset-mode-pill mode-offline"; pill.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i> EDGE NODE OFFLINE'; }
    setText("mode-desc", reason || "No capture received from the Raspberry Pi recently.");
    ["edge-badge", "node1-badge"].forEach(id => { const b = document.getElementById(id); if (b) { b.className = "node-badge offline"; b.textContent = "Offline"; } });
    setText("ai-insight-3-title", "Edge node: offline");
    setText("ai-insight-3-desc", reason || "No capture received recently.");
}

let edgeTrendChart = null;

async function fetchEdgeStatus() {
    const base = getApiBase();
    try {
        const res = await fetch(`${base}/api/edge/latest`);
        if (!res.ok) { setEdgeOffline("Edge endpoint not available on this backend"); return; }
        const d = await res.json();
        const L = d.latest;
        setText("edge-interval", Math.round((d.capture_interval_s || 300) / 60));
        // Liveness comes from the newest CAPTURE (even if it was rejected as "no plant");
        // the analysis numbers come from the newest valid PREDICTION.
        const capTime = d.latest_capture_time || (L && L.timestamp);
        if (!capTime) { setEdgeOffline("No captures logged yet"); return; }

        const online = !!d.pi_online;
        const when = timeAgo(capTime);
        const predWhen = L ? timeAgo(L.timestamp) : null;
        const capIsNewer = L && d.latest_capture_time && d.latest_capture_time > L.timestamp;
        const dot = document.getElementById("hw-status-dot");
        if (dot) dot.className = "status-indicator " + (online ? "online" : "offline");
        setText("hw-status-title", online ? "Edge node: online" : "Edge node: stale");
        setText("hw-status-sub", `Last capture ${when}`);

        const pill = document.getElementById("mode-pill");
        if (pill) {
            pill.className = "dataset-mode-pill " + (online ? "mode-live" : "mode-offline");
            pill.innerHTML = online ? '<i class="fa-solid fa-satellite-dish"></i> DATA MODE: LIVE EDGE NODE'
                                    : '<i class="fa-solid fa-triangle-exclamation"></i> EDGE NODE STALE';
        }
        const clf = d.classifier === "cnn" ? "Trained CNN active." : "Rule-based classifier (CNN not loaded).";
        setText("edge-note-text", d.classifier === "cnn"
            ? "Leaf analysis: MobileNetV3 CNN v2 trained on PlantVillage + PlantDoc field photos (96% lab / ~46% field-tomato accuracy on PlantDoc; 10 diseases + not-tomato rejection, tile voting). Treat field results as indicative until validated on this crop. Irrigation and fertilizer classes come from the Random-Forest models on the Requirements tab (advisory only)."
            : "Leaf analysis is a rule-based OpenCV pipeline (prototype) — the CNN model is not loaded on this backend. Irrigation and fertilizer classes come from the Random-Forest models on the Requirements tab.");
        setText("mode-desc", online
            ? `Raspberry Pi 4 is capturing and analysing on-device. Last capture ${when}. ${clf} Soil/climate sensors not yet installed — those tiles show dataset values.`
            : `Last capture was ${when}; expected every ${Math.round((d.capture_interval_s||300)/60)} min. Check power, internet or the fertigation-camera service on the Pi.`);

        ["edge-badge", "node1-badge"].forEach(id => {
            const b = document.getElementById(id);
            if (b) { b.className = "node-badge " + (online ? "online" : "offline"); b.textContent = online ? "Online" : "Stale"; }
        });
        setText("ai-insight-1-title", d.classifier === "cnn" ? "Image analysis: trained CNN (MobileNetV3)" : "Image analysis: rule-based OpenCV");
        setText("ai-insight-1-desc", d.classifier === "cnn" ? "99.8% on PlantVillage test set; rejects non-plant images. Field validation pending." : "Colour/texture heuristics — prototype indicator only.");
        setText("ai-insight-3-title", online ? "Edge node: online" : "Edge node: stale");
        setText("ai-insight-3-desc", `Raspberry Pi 4 + Camera Module 3 · last capture ${when}`);

        // Latest capture card: always show the newest photo; numbers from the newest valid prediction
        const cap = document.getElementById("edge-capture-img");
        const hm = document.getElementById("edge-heatmap-img");
        const n1 = document.getElementById("node1-img");
        const newestPhoto = d.latest_capture_url || (L && L.capture_url);
        if (cap && newestPhoto) cap.src = previewUrl(base, newestPhoto, 800);
        if (n1 && newestPhoto) n1.src = previewUrl(base, newestPhoto, 800);
        if (hm) {
            if (L && L.heatmap_url && !capIsNewer) { hm.src = `${base}${L.heatmap_url}?t=${Date.now()}`; hm.style.opacity = "1"; }
            else { hm.style.opacity = "0.25"; }   // heat-map belongs to the older prediction, dim it
        }

        if (!L) {
            setText("edge-time", `${fmtTime(capTime)} (${when})`);
            setText("edge-disease", "No plant detected yet");
            ["edge-health","edge-canopy","edge-exg","edge-water","edge-fert","node1-disease","node1-exg","node1-health"].forEach(id => setText(id, "--"));
            setText("node1-time", when);
            return;
        }
        setText("edge-time", capIsNewer
            ? `${fmtTime(capTime)} (${when}) — no plant detected; last plant analysis ${predWhen}`
            : `${fmtTime(L.timestamp)} (${when})`);
        setText("edge-disease", `${formatDiseaseName(L.disease)} · ${L.disease_confidence}%${capIsNewer ? " (from " + predWhen + ")" : ""}`);
        setText("edge-health", formatOptionalValue(L.health_score, " / 100"));
        setText("edge-canopy", formatOptionalValue(L.canopy_area_cm2, " cm²"));
        setText("edge-exg", formatOptionalValue(L.excess_green_index, ""));
        setText("edge-water", formatOptionalValue(L.water_requirement_ml, " ml/day"));
        setText("edge-fert", L.fertilizer_dosage_g != null ? `${L.fertilizer_dosage_g} g · ${L.fertilizer_type || ""}` : "--");

        setText("node1-time", when);
        setText("node1-disease", formatDiseaseName(L.disease));
        setText("node1-exg", formatOptionalValue(L.excess_green_index, ""));
        setText("node1-health", formatOptionalValue(L.health_score, " / 100"));

        // Canopy tile comes from the camera
        setText("val-canopy", formatOptionalValue(L.canopy_area_cm2, " cm²"));

        renderEdgeHealth(d.health);
        await fetchEdgeHistory(base);
    } catch (e) {
        setEdgeOffline("Backend unreachable");
    }
}

function renderEdgeHealth(h) {
    const box = document.getElementById("edge-health-strip");
    if (!box) return;
    if (!h || h.error) { box.style.display = "none"; return; }
    box.style.display = "flex";
    const warn = (el, bad) => { if (el) el.classList.toggle("eh-warn", !!bad); };
    const t = document.getElementById("eh-temp");
    if (t) t.innerHTML = `<i class="fa-solid fa-temperature-half"></i> CPU ${h.cpu_temp_c != null ? h.cpu_temp_c.toFixed(0) + " °C" : "--"}`;
    warn(t, h.cpu_temp_c != null && h.cpu_temp_c >= 70);
    const th = h.throttled || {};
    const p = document.getElementById("eh-power");
    if (p) p.innerHTML = `<i class="fa-solid fa-bolt"></i> ${th.under_voltage_now ? "Low voltage!" : th.throttled_now ? "Throttled!" : th.under_voltage_ever ? "Power OK (dips seen)" : "Power OK"}`;
    warn(p, th.under_voltage_now || th.throttled_now);
    const dsk = document.getElementById("eh-disk");
    if (dsk) dsk.innerHTML = `<i class="fa-solid fa-hard-drive"></i> Disk ${h.disk_free_mb != null ? (h.disk_free_mb/1000).toFixed(1) + " GB free" : "--"}`;
    warn(dsk, h.disk_free_mb != null && h.disk_free_mb < 500);
    const up = document.getElementById("eh-up");
    if (up) up.innerHTML = `<i class="fa-solid fa-clock"></i> Up ${h.uptime_s != null ? (h.uptime_s/3600).toFixed(1) + " h" : "--"}`;
    const lk = document.getElementById("eh-link");
    const L = h.link || {};
    if (lk) lk.innerHTML = `<i class="fa-solid fa-wifi"></i> ${L.wifi_signal_dbm != null ? L.wifi_signal_dbm + " dBm" : (L.ip || "no IP")}${L.tailscale ? " · TS" : ""}`;
    warn(lk, L.wifi_signal_dbm != null && L.wifi_signal_dbm < -75);
    const st = document.getElementById("eh-state");
    const states = { ok: "Capturing", night: "Night — idle", backend_down: "Backend down", starting: "Starting", stopped: "Stopped" };
    if (st) st.innerHTML = `<i class="fa-solid fa-circle-dot"></i> ${states[h.state] || h.state || "--"}${h.age_s != null ? " · " + Math.round(h.age_s/60) + " min ago" : ""}`;
    warn(st, h.state === "backend_down" || h.state === "stopped");
    setText("node1-dataset", h.dataset_frames != null ? `${h.dataset_frames} frames` : "--");
    setText("node1-focus", h.focus_locked === false ? "continuous autofocus" : h.focus_locked === true ? "locked (field)" : "--");
}

async function fetchEdgeHistory(base) {
    const canvas = document.getElementById("edgeTrendChart");
    if (!canvas) return;
    if (zoneCfg && zoneCfg.enabled) {           // zone mode: one health line per zone
        try {
            const r = await fetch(`${base}/api/zones/history?hours=48`);
            if (!r.ok || typeof Chart === "undefined") return;
            const d = await r.json();
            let n = 0;
            const datasets = Object.entries(d.series).map(([id, sr], i) => { n = Math.max(n, sr.items.length); return {
                label: sr.name, borderColor: zoneColor(zoneIndex(id) >= 0 ? zoneIndex(id) : i), backgroundColor: "transparent", tension: 0.3, pointRadius: 2, spanGaps: true,
                data: sr.items.filter(it => !it.rejected && !it.uncertain && it.health != null).map(it => ({ x: new Date(it.t).getTime(), y: it.health })) }; });
            setText("edge-trend-n", n);
            if (edgeTrendChart) edgeTrendChart.destroy();
            edgeTrendChart = new Chart(canvas.getContext("2d"), { type: "line", data: { datasets },
                options: { responsive: true, maintainAspectRatio: false, animation: false, parsing: false,
                    scales: { x: { type: "linear", ticks: { maxTicksLimit: 8, font: { size: 10 }, callback: v => fmtTime(new Date(v).toISOString()) } }, y: { min: 0, max: 100, ticks: { stepSize: 25 } } },
                    plugins: { legend: { display: true, labels: { boxWidth: 10, font: { size: 11 } } } } } });
        } catch (e) { /* optional */ }
        return;
    }
    try {
        const res = await fetch(`${base}/api/edge/history?limit=48`);
        if (!res.ok) return;
        const d = await res.json();
        const items = d.items || [];
        setText("edge-trend-n", items.length);
        if (typeof Chart === "undefined") return;   // Chart.js CDN not loaded (offline) — numbers above still show
        const labels = items.map(r => fmtTime(r.timestamp));
        const health = items.map(r => r.health_score);
        const exg = items.map(r => r.excess_green_index != null ? Math.round(r.excess_green_index * 100) : null);
        if (edgeTrendChart) edgeTrendChart.destroy();
        edgeTrendChart = new Chart(canvas.getContext("2d"), {
            type: "line",
            data: { labels, datasets: [
                { label: "Health score", data: health, borderColor: "#059669", backgroundColor: "rgba(5,150,105,0.12)", tension: 0.3, fill: true, pointRadius: 2 },
                { label: "ExG ×100", data: exg, borderColor: "#2563eb", tension: 0.3, pointRadius: 2, borderDash: [4, 3] }
            ]},
            options: { responsive: true, maintainAspectRatio: false, animation: false,
                scales: { y: { min: 0, max: 100, ticks: { stepSize: 25 } }, x: { ticks: { maxTicksLimit: 8, font: { size: 10 } } } },
                plugins: { legend: { display: true, labels: { boxWidth: 10, font: { size: 11 } } } } }
        });
    } catch (e) { /* trend is optional */ }
}

function formatOptionalValue(val, unit = "", fallback = "--") {
    if (val === null || val === undefined) return fallback;
    return `${val}${unit}`;
}

async function fetchUpdates() {
    try {
        const base = getApiBase();
        const apiPath = base.endsWith("/api") ? base : `${base}/api`;
        const res = await fetch(`${apiPath}/dashboard/updates`);
        if (!res.ok) {
            setText("val-soil", "--");
            setText("val-temp", "--");
            setText("val-hum", "--");
            setText("val-canopy", "--");
            setText("val-health", "--");
            setText("val-health-status", "NO DATA");
            setText("req-ge-val", "--");
            return;
        }
        const d = await res.json();
        setText("val-soil", formatOptionalValue(d.soil_moisture, "%"));
        setText("val-temp", formatOptionalValue(d.ambient_temp, "°C"));
        setText("val-hum", formatOptionalValue(d.humidity, "%"));
        setText("val-canopy", formatOptionalValue(d.canopy_area, " cm²"));
        
        const healthVal = d.health_score;
        setText("val-health", formatOptionalValue(healthVal, "%"));
        if (healthVal != null) {
            setText("val-health-status", healthVal >= 90 ? "EXCELLENT" : healthVal >= 75 ? "GOOD" : "ATTENTION");
            const gaugeFill = document.getElementById("gauge-fill");
            if (gaugeFill) {
                const offset = Math.round(267 * (1 - healthVal / 100));
                gaugeFill.setAttribute("stroke-dashoffset", offset);
            }
        } else {
            setText("val-health-status", "--");
        }

        setText("req-ge-val", formatOptionalValue(d.growth_efficiency_index, ""));
    } catch (e) { 
        console.log("Telemetry sync:", e.message); 
    }
}

async function fetchRequirements() {
    try {
        const base = getApiBase();
        const apiPath = base.endsWith("/api") ? base : `${base}/api`;
        const res = await fetch(`${apiPath}/dashboard/requirements`);
        if (!res.ok) return;
        const d = await res.json();
        const w = d.water_requirement;
        const f = d.fertilizer_requirement;
        const irr = d.irrigation_model;

        const elW = document.getElementById("req-water-val");
        if (elW) elW.innerHTML = w ? `${w.amount_ml} <small>ml / day</small>` : "--";

        setText("req-water-sub", w ? `(${w.amount_liters} Liters)` : "(-- Liters)");
        setText("req-water-forecast", w ? `${w.forecast_tomorrow_ml} ml` : "--");

        const elF = document.getElementById("req-fert-val");
        if (elF) elF.innerHTML = f ? `${f.dosage_grams} <small>grams</small>` : "--";

        setText("req-fert-sub", f ? f.recommended_type : "--");

        if (irr && irr.irrigation_need) {
            setText("irrigation-need-val", irr.irrigation_need);
            setText("irrigation-conf-val", irr.confidence ? `(${(irr.confidence * 100).toFixed(1)}% Confidence)` : "(--% Confidence)");
            const irrBadge = document.getElementById("irrigation-need-badge");
            if (irrBadge) {
                irrBadge.className = irr.irrigation_need === "High" ? "req-status-pill red" : irr.irrigation_need === "Medium" ? "req-status-pill amber" : "req-status-pill green";
                irrBadge.textContent = `${irr.irrigation_need} Demand`;
            }
        }
    } catch (e) { 
        console.log("Requirements sync:", e.message); 
    }
}

async function fetchDecisions() {
    try {
        const base = getApiBase();
        const apiPath = base.endsWith("/api") ? base : `${base}/api`;
        const res = await fetch(`${apiPath}/dashboard/decisions`);
        if (!res.ok) {
            setText("mtl-t1", "--");
            setText("mtl-t2", "--");
            setText("mtl-t3", "--");
            setText("mtl-t4", "--");
            renderSHAPList(null);
            return;
        }
        const d = await res.json();
        const m = d.multi_task_predictions;
        const x = d.explainable_ai;

        if (m) {
            setText("mtl-t1", formatOptionalValue(m.predicted_growth_rate, " cm²/day", "--"));
            setText("mtl-t2", formatOptionalValue(m.water_requirement_ml, " ml/day", "--"));
            setText("mtl-t3", formatOptionalValue(m.fertilizer_npk_dose_g ?? m.fertilizer_dosage_g, " grams", "--"));
            setText("mtl-t4", m.disease_status ? formatDiseaseName(m.disease_status) : "--");
        } else {
            setText("mtl-t1", "--");
            setText("mtl-t2", "--");
            setText("mtl-t3", "--");
            setText("mtl-t4", "--");
        }

        if (x && x.shap_breakdown && Array.isArray(x.shap_breakdown) && x.shap_breakdown.length > 0) {
            renderSHAPList(x.shap_breakdown);
        } else {
            renderSHAPList(null);
        }
    } catch (e) {
        setText("mtl-t1", "--");
        setText("mtl-t2", "--");
        setText("mtl-t3", "--");
        setText("mtl-t4", "--");
        renderSHAPList(null);
    }
}

function renderSHAPList(shapItems) {
    const container = document.getElementById("shap-list-container");
    if (!container) return;
    if (!shapItems || !Array.isArray(shapItems) || shapItems.length === 0) {
        container.innerHTML = `<div style="text-align: center; color: #6b7280; padding: 16px; font-size: 13px;">Feature contribution unavailable</div>`;
        return;
    }
    container.innerHTML = shapItems.map(item => {
        const pct = Math.round(Math.abs(item.impact) * 100);
        return `
            <div class="shap-bar-item">
                <span class="shap-bar-label">${item.feature}</span>
                <div class="shap-bar-track">
                    <div class="shap-bar-fill" style="width: ${pct}%;"></div>
                </div>
                <span class="shap-bar-value">${item.impact > 0 ? '+' : ''}${pct}%</span>
            </div>
        `;
    }).join("");
}

async function fetchActions() {
    let actions = null;
    try {
        const base = getApiBase();
        const apiPath = base.endsWith("/api") ? base : `${base}/api`;
        const res = await fetch(`${apiPath}/dashboard/actions`);
        if (res.ok) actions = await res.json();
    } catch (e) { }

    const container = document.getElementById("action-cards-list");
    if (!container) return;

    if (!actions || !Array.isArray(actions) || actions.length === 0) {
        container.innerHTML = `
            <div style="text-align: center; padding: 32px 16px; color: #6b7280; background: #ffffff; border-radius: 14px; border: 1px solid #e5e7eb;">
                <i class="fa-solid fa-clipboard-check" style="font-size: 28px; color: #9ca3af; margin-bottom: 8px; display: block;"></i>
                <strong>No recommendations available</strong>
                <p style="font-size: 12px; margin-top: 4px;">The database currently has no pending farmer action recommendations.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = actions.map(act => `
        <div class="action-item-card">
            <div class="action-card-left">
                <div class="action-icon-badge ${act.category}">
                    <i class="fa-solid ${getCategoryIcon(act.category)}"></i>
                </div>
                <div class="action-info-text">
                    <h4>${act.title}</h4>
                    <p>${act.description}</p>
                </div>
            </div>
            <button class="btn-trigger-action ${act.action_status === 'EXECUTED' ? 'done' : ''}"
                    onclick="triggerAction(${act.id}, this)">
                ${act.action_status === 'EXECUTED' ? '<i class="fa-solid fa-check"></i> Acknowledged' : 'Acknowledge Action'}
            </button>
        </div>
    `).join("");
}

function getCategoryIcon(cat) {
    switch (cat) {
        case "IRRIGATION": return "fa-droplet";
        case "FERTIGATION": return "fa-flask";
        case "DISEASE_ALERT": return "fa-shield-halved";
        default: return "fa-bell";
    }
}

async function triggerAction(id, btn) {
    if (btn.classList.contains("done")) return;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Processing...';
    try {
        const base = getApiBase();
        const apiPath = base.endsWith("/api") ? base : `${base}/api`;
        await fetch(`${apiPath}/actions/${id}/execute`, { method: "POST" });
    } catch (e) { }
    btn.classList.add("done");
    btn.innerHTML = '<i class="fa-solid fa-check"></i> Acknowledged';
}

function setText(id, val) {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
}

// --- SERVER CONNECTION HANDLER ---
function initServerConnect() {
    const connectBtn = document.getElementById("btn-ping-server");
    const badge = document.getElementById("server-status-badge");

    if (connectBtn) {
        connectBtn.addEventListener("click", async () => {
            connectBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Connecting...';
            const base = getApiBase();

            try {
                const apiPath = base.endsWith("/api") ? base : `${base}/api`;
                const res = await fetch(`${apiPath}/health`);
                if (res.ok) {
                    if (badge) {
                        badge.className = "server-status online";
                        badge.innerHTML = '<span class="badge-dot"></span> Backend online';
                    }
                    loadDashboardData();
                } else {
                    setOfflineState();
                }
            } catch (err) {
                setOfflineState();
            } finally {
                setTimeout(() => {
                    connectBtn.innerHTML = '<i class="fa-solid fa-plug"></i> Connect';
                }, 500);
            }
        });
    }

}

// --- CROP IMAGE UPLOADER & CV ANALYSIS ---
function initImageUpload() {
    const dropzone = document.getElementById("dropzone-area");
    const fileInput = document.getElementById("crop-image-input") || document.getElementById("leaf-upload");
    const previewContainer = document.getElementById("preview-container");
    const previewImg = document.getElementById("crop-image-preview");
    const prompt = document.getElementById("dropzone-prompt");
    const removeBtn = document.getElementById("btn-remove-image");
    const runBtn = document.getElementById("btn-run-inference");
    const metaFilename = document.getElementById("meta-filename");

    if (!dropzone || !fileInput) return;

    dropzone.addEventListener("click", (e) => {
        if (e.target.closest("#btn-remove-image")) return;
        fileInput.click();
    });

    fileInput.addEventListener("change", (e) => {
        const file = e.target.files[0];
        if (file) handleSelectedFile(file);
    });

    dropzone.addEventListener("dragover", (e) => {
        e.preventDefault();
        dropzone.classList.add("dragover");
    });
    dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
    dropzone.addEventListener("drop", (e) => {
        e.preventDefault();
        dropzone.classList.remove("dragover");
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
            handleSelectedFile(e.dataTransfer.files[0]);
        }
    });

    if (removeBtn) {
        removeBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            selectedCropFile = null;
            fileInput.value = "";
            if (previewImg) previewImg.src = "";
            if (previewContainer) previewContainer.style.display = "none";
            if (prompt) prompt.style.display = "flex";
            if (runBtn) runBtn.disabled = true;
            if (metaFilename) metaFilename.textContent = "No image selected";
            const resultsBox = document.getElementById("inference-results");
            if (resultsBox) resultsBox.style.display = "none";
        });
    }

    const demoBtn = document.getElementById("btn-load-sample");
    if (demoBtn) {
        demoBtn.addEventListener("click", () => {
            const canvas = document.createElement("canvas");
            canvas.width = 400;
            canvas.height = 400;
            const ctx = canvas.getContext("2d");

            // Draw a leaf with lesion spot on canvas for synthetic demo test
            ctx.fillStyle = "#0f2b18";
            ctx.fillRect(0, 0, 400, 400);

            ctx.fillStyle = "#228b22";
            ctx.beginPath();
            ctx.ellipse(200, 200, 140, 90, Math.PI / 4, 0, 2 * Math.PI);
            ctx.fill();

            // Leaf main vein
            ctx.strokeStyle = "#145214";
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.moveTo(100, 300);
            ctx.lineTo(300, 100);
            ctx.stroke();

            // Lesion spot for blight test
            ctx.fillStyle = "#4a2410";
            ctx.beginPath();
            ctx.arc(170, 180, 24, 0, 2 * Math.PI);
            ctx.fill();

            ctx.fillStyle = "#daa520";
            ctx.beginPath();
            ctx.arc(170, 180, 36, 0, 2 * Math.PI);
            ctx.fill();

            canvas.toBlob((blob) => {
                const sampleFile = new File([blob], "demo_synthetic_leaf.jpg", { type: "image/jpeg" });
                handleSelectedFile(sampleFile, true);
            }, "image/jpeg");
        });
    }

    if (runBtn) {
        runBtn.addEventListener("click", () => {
            if (selectedCropFile) {
                const file = selectedCropFile;
                document.querySelector('[data-tab="scan"]').click();
                loadLocalScanner(file);
            }
        });
    }

    function handleSelectedFile(file, isDemo = false) {
        if (!file.type.startsWith("image/")) {
            alert("Please select a valid image file (.jpg, .png, .webp).");
            return;
        }
        selectedCropFile = file;
        const sourceTag = isDemo ? "Synthetic Test Image (Demo)" : "User Uploaded Image";
        if (metaFilename) metaFilename.textContent = `${file.name} (${(file.size / 1024).toFixed(1)} KB) • ${sourceTag}`;

        const reader = new FileReader();
        reader.onload = (evt) => {
            if (previewImg) previewImg.src = evt.target.result;
            if (prompt) prompt.style.display = "none";
            if (previewContainer) previewContainer.style.display = "flex";
            if (runBtn) runBtn.disabled = false;
        };
        reader.readAsDataURL(file);
    }
}

// Pass the file directly to the same-origin scanner. No uploads or storage.
function loadLocalScanner(file) {
    const frame = document.getElementById("local-scanner");
    if (!frame.hasAttribute("src")) frame.src = "../image.html";
    if (!file) return;
    function deliver() {
        const receiver = frame.contentWindow;
        if (receiver.location.origin === window.location.origin) {
            receiver.dispatchEvent(new CustomEvent("sezhil-photo", { detail: file }));
        }
    }
    if (frame.contentDocument?.getElementById("scan")?.onclick) deliver();
    else frame.addEventListener("load", deliver, { once: true });
}

// --- STAGE 3.3.3 IRRIGATION DECISION-SUPPORT TESTER ---
let currentIrrigationPayload = null;

function initIrrigationTester() {
    const loadSampleBtn = document.getElementById("btn-load-sample-irrigation");
    const runInferenceBtn = document.getElementById("btn-run-irrigation-inference");
    const missingAlert = document.getElementById("missing-features-alert");
    const missingList = document.getElementById("missing-features-list");
    const sampleDetails = document.getElementById("irrigation-sample-details");

    if (loadSampleBtn) {
        loadSampleBtn.addEventListener("click", async () => {
            const base = getApiBase();
            loadSampleBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Loading Real Dataset Row...';
            try {
                const res = await fetch(`${base}/api/irrigation/dataset-sample`);
                if (res.ok) {
                    const data = await res.json();
                    currentIrrigationPayload = data.features;
                    if (missingAlert) missingAlert.style.display = "none";
                    loadSampleBtn.innerHTML = '<i class="fa-solid fa-check text-green"></i> Historical Row Loaded';
                    if (sampleDetails) {
                        sampleDetails.style.display = "block";
                        sampleDetails.innerHTML = `
                            <strong>Dataset Row #${data.dataset_row_index ?? 0}:</strong> 
                            ${data.features.Crop_Type || ''} (${data.features.Soil_Type || ''} soil), 
                            Moisture: ${data.features.Soil_Moisture}%, Temp: ${data.features.Temperature_C}°C, 
                            Humidity: ${data.features.Humidity}%, Season: ${data.features.Season}
                            <span style="display:block; font-size:10.5px; color:#64748b; margin-top:2px;">(Actual Ground Truth Label in Dataset: <strong>${data.actual_dataset_label || 'N/A'}</strong>)</span>
                        `;
                    }
                } else {
                    throw new Error("Failed to load dataset sample from backend");
                }
            } catch (err) {
                // Safe fallback to pre-verified historical benchmark row if network unavailable
                currentIrrigationPayload = {
                    "Soil_Type": "Loamy",
                    "Crop_Type": "Tomato",
                    "Crop_Growth_Stage": "Vegetative",
                    "Season": "Rabi",
                    "Irrigation_Type": "Drip",
                    "Water_Source": "Groundwater",
                    "Mulching_Used": "No",
                    "Region": "South",
                    "Soil_pH": 6.5,
                    "Soil_Moisture": 42.0,
                    "Organic_Carbon": 0.65,
                    "Electrical_Conductivity": 1.2,
                    "Temperature_C": 28.5,
                    "Humidity": 65.0,
                    "Rainfall_mm": 0.0,
                    "Sunlight_Hours": 8.5,
                    "Wind_Speed_kmh": 12.0,
                    "Field_Area_hectare": 1.0,
                    "Previous_Irrigation_mm": 15.0
                };
                if (missingAlert) missingAlert.style.display = "none";
                loadSampleBtn.innerHTML = '<i class="fa-solid fa-check text-green"></i> 19 Features Loaded';
                if (sampleDetails) {
                    sampleDetails.style.display = "block";
                    sampleDetails.innerHTML = `<strong>Benchmark Sample:</strong> Tomato (Loamy soil), Moisture: 42%, Temp: 28.5°C, Humidity: 65%`;
                }
            }
            setTimeout(() => {
                loadSampleBtn.innerHTML = '<i class="fa-solid fa-vial"></i> Load Validated Sample';
            }, 2500);
        });
    }

    if (runInferenceBtn) {
        runInferenceBtn.addEventListener("click", async () => {
            runInferenceBtn.disabled = true;
            runInferenceBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Running Stage 3.3.3 Pipeline...';

            const base = getApiBase();
            const payload = currentIrrigationPayload ? { features: currentIrrigationPayload } : {};

            try {
                const res = await fetch(`${base}/api/irrigation/predict`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload)
                });

                if (res.status === 422) {
                    const errData = await res.json();
                    const missingItems = errData.detail?.missing_or_invalid_features || ["Missing required features"];
                    if (missingList) {
                        missingList.innerHTML = missingItems.map(m => `<li>${m}</li>`).join("");
                    }
                    if (missingAlert) missingAlert.style.display = "block";
                    setText("irrigation-need-val", "Validation Failed");
                    setText("irrigation-conf-val", "Incomplete 19-Feature Input");
                    const badge = document.getElementById("irrigation-need-badge");
                    if (badge) {
                        badge.className = "req-status-pill red";
                        badge.textContent = "Rejected (422)";
                    }
                    return;
                }

                if (!res.ok) {
                    const errData = await res.json().catch(() => ({}));
                    alert(`Inference failed: ${errData.detail || 'Server error'}`);
                    return;
                }

                const result = await res.json();
                if (missingAlert) missingAlert.style.display = "none";

                setText("irrigation-need-val", result.irrigation_need);
                setText("irrigation-conf-val", `(${(result.confidence * 100).toFixed(2)}% Confidence)`);

                const probs = result.probabilities || {};
                setText("prob-low-val", probs.Low !== undefined ? `${(probs.Low * 100).toFixed(2)}%` : "--%");
                setText("prob-med-val", probs.Medium !== undefined ? `${(probs.Medium * 100).toFixed(2)}%` : "--%");
                setText("prob-high-val", probs.High !== undefined ? `${(probs.High * 100).toFixed(2)}%` : "--%");

                const badge = document.getElementById("irrigation-need-badge");
                if (badge) {
                    if (result.irrigation_need === "High") {
                        badge.className = "req-status-pill red";
                        badge.textContent = "High Demand";
                    } else if (result.irrigation_need === "Medium") {
                        badge.className = "req-status-pill amber";
                        badge.textContent = "Medium Demand";
                    } else {
                        badge.className = "req-status-pill green";
                        badge.textContent = "Low Demand";
                    }
                }
            } catch (err) {
                alert(`Error connecting to model endpoint at ${base}/api/irrigation/predict`);
            } finally {
                runInferenceBtn.disabled = false;
                runInferenceBtn.innerHTML = '<i class="fa-solid fa-bolt"></i> Run Stage 3.3.3 Inference (POST /api/irrigation/predict)';
            }
        });
    }
}
// --- STAGE 3.4 FERTILIZER DECISION-SUPPORT TESTER ---
let currentFertilizerPayload = null;

function initFertilizerTester() {
    const loadSampleBtn = document.getElementById("btn-load-sample-fertilizer");
    const runInferenceBtn = document.getElementById("btn-run-fertilizer-inference");
    if (!loadSampleBtn || !runInferenceBtn) return;

    const sampleDetails = document.getElementById("fertilizer-sample-details");
    const missingAlert = document.getElementById("fertilizer-missing-alert");

    loadSampleBtn.addEventListener("click", async () => {
        const base = getApiBase();
        loadSampleBtn.disabled = true;
        loadSampleBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Loading...';
        try {
            const res = await fetch(`${base}/api/fertilizer/dataset-sample`);
            if (res.ok) {
                const data = await res.json();
                currentFertilizerPayload = data.features;
                if (sampleDetails) {
                    const lines = Object.entries(data.features)
                        .map(([k, v]) => `<span style="font-weight:600">${k}:</span> ${v}`).join(" &nbsp;|&nbsp; ");
                    sampleDetails.innerHTML = `<i class="fa-solid fa-vial text-emerald"></i> <strong>Row ${data.dataset_row_index} loaded:</strong> ${lines} &nbsp;<span style="color:#059669;font-weight:600">Actual label: ${data.actual_dataset_label || '--'}</span>`;
                    sampleDetails.style.display = "block";
                }
                if (missingAlert) missingAlert.style.display = "none";
            } else {
                // Fallback known-good sample
                currentFertilizerPayload = {
                    "District_Name": "Kolhapur",
                    "Soil_color": "Black",
                    "Crop": "Sugarcane",
                    "Nitrogen": 80,
                    "Phosphorus": 40,
                    "Potassium": 40,
                    "pH": 6.5,
                    "Rainfall": 1200,
                    "Temperature": 28
                };
                if (sampleDetails) {
                    sampleDetails.innerHTML = '<i class="fa-solid fa-triangle-exclamation text-amber"></i> Dataset endpoint unavailable. Using built-in 9-feature fallback payload (Kolhapur / Black / Sugarcane).';
                    sampleDetails.style.display = "block";
                }
            }
        } catch (err) {
            currentFertilizerPayload = {
                "District_Name": "Kolhapur",
                "Soil_color": "Black",
                "Crop": "Sugarcane",
                "Nitrogen": 80,
                "Phosphorus": 40,
                "Potassium": 40,
                "pH": 6.5,
                "Rainfall": 1200,
                "Temperature": 28
            };
            if (sampleDetails) {
                sampleDetails.innerHTML = '<i class="fa-solid fa-triangle-exclamation text-amber"></i> Using built-in fallback payload.';
                sampleDetails.style.display = "block";
            }
        } finally {
            loadSampleBtn.disabled = false;
            loadSampleBtn.innerHTML = '<i class="fa-solid fa-vial"></i> Load Validated Sample';
        }
    });

    runInferenceBtn.addEventListener("click", async () => {
        const base = getApiBase();
        if (!currentFertilizerPayload) {
            if (missingAlert) {
                missingAlert.innerHTML = '<strong><i class="fa-solid fa-circle-exclamation"></i> No validated sample loaded.</strong> Click "Load Validated Sample" first.';
                missingAlert.style.display = "block";
            }
            return;
        }
        runInferenceBtn.disabled = true;
        runInferenceBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Running Inference...';
        try {
            const res = await fetch(`${base}/api/fertilizer/predict`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ features: currentFertilizerPayload })
            });

            if (res.status === 422) {
                const errData = await res.json();
                const missingFeats = errData?.detail?.missing_or_invalid_features || [];
                if (missingAlert) {
                    missingAlert.innerHTML = `<strong><i class="fa-solid fa-circle-exclamation"></i> Validation Failed (HTTP 422):</strong><ul style="margin:5px 0 0 15px">${missingFeats.map(f => `<li>${f}</li>`).join('')}</ul>`;
                    missingAlert.style.display = "block";
                }
                setText("fertilizer-rec-val", "Validation Failed");
                setText("fertilizer-conf-val", "Incomplete 9-Feature Input");
                const badge = document.getElementById("fertilizer-rec-badge");
                if (badge) { badge.className = "req-status-pill red"; badge.textContent = "Rejected (422)"; }
                return;
            }

            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                alert(`Fertilizer inference failed: ${errData.detail || 'Server error'}`);
                return;
            }

            const result = await res.json();
            if (missingAlert) missingAlert.style.display = "none";

            // Update main recommendation display
            setText("fertilizer-rec-val", result.fertilizer_recommendation);
            setText("fertilizer-conf-val", `(${(result.confidence * 100).toFixed(2)}% Confidence)`);

            const badge = document.getElementById("fertilizer-rec-badge");
            if (badge) {
                badge.className = "req-status-pill green";
                badge.textContent = "Advisory Result";
            }

            // Render top probability breakdown
            const topProbs = result.top_probabilities || [];
            const probContainer = document.getElementById("fertilizer-top-probs");
            if (probContainer) {
                probContainer.innerHTML = topProbs.map(p => {
                    const pct = (p.probability * 100).toFixed(2);
                    const isTop = p.class === result.fertilizer_recommendation;
                    return `<div style="margin-bottom:8px">
                        <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:3px">
                            <span style="font-weight:${isTop ? 700 : 400};color:${isTop ? '#059669' : '#475569'}">${p.class}</span>
                            <span style="font-weight:600;color:${isTop ? '#059669' : '#334155'}">${pct}%</span>
                        </div>
                        <div style="background:#e2e8f0;border-radius:4px;height:8px;overflow:hidden">
                            <div style="background:${isTop ? 'linear-gradient(90deg,#10b981,#059669)' : '#94a3b8'};height:100%;width:${Math.min(pct,100)}%;transition:width 0.4s ease"></div>
                        </div>
                    </div>`;
                }).join('');
            }
        } catch (err) {
            alert(`Error connecting to fertilizer endpoint at ${base}/api/fertilizer/predict`);
        } finally {
            runInferenceBtn.disabled = false;
            runInferenceBtn.innerHTML = '<i class="fa-solid fa-bolt"></i> Run Stage 3.4 Inference (POST /api/fertilizer/predict)';
        }
    });
}

// =====================================================================
// FIELD ZONES — one camera, three irrigation treatments (Bundle A, Nov 2026)
// =====================================================================
const ZONE_COLORS = ["#2563eb", "#059669", "#d97706", "#7c3aed", "#db2777", "#0891b2", "#65a30d", "#dc2626"];
let zoneCfg = null;          // current config from /api/zones
let zoneLatest = null;       // /api/zones/latest
let zoneCompareChart = null;
let calib = { open: false, zones: [], selected: 0, drag: null };

// Small preview of a capture instead of the 12 MP original (fast over the public link). Heat-maps are already small.
function previewUrl(base, captureUrl, w) {
    if (!captureUrl || !captureUrl.startsWith("/captures/")) return captureUrl ? `${base}${captureUrl}` : "";
    return `${base}/api/zones/preview?file=${encodeURIComponent(captureUrl.slice("/captures/".length))}&w=${w}`;
}

function zoneColor(i) { return ZONE_COLORS[i % ZONE_COLORS.length]; }
function zoneIndex(id) { return zoneCfg ? zoneCfg.zones.findIndex(z => z.id === id) : -1; }

function initZones() {
    const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
    on("zones-toggle-btn", "click", toggleZoneMode);
    on("zones-calib-btn", "click", () => calib.open ? closeCalib() : openCalib());
    on("zone-cancel-btn", "click", closeCalib);
    on("zone-save-btn", "click", saveCalib);
    on("zone-add-btn", "click", () => { if (calib.zones.length >= 8) return; const n = calib.zones.length + 1; calib.zones.push({ id: `z${n}`, name: `Zone ${n}`, rect: [0.1, 0.1, 0.3, 0.6] }); calib.selected = calib.zones.length - 1; renderCalib(); });
    on("zone-defaults-btn", "click", () => { calib.zones = [
        { id: "z80", name: "80% irrigation", rect: [0.00, 0.20, 0.33, 0.70] },
        { id: "z100", name: "100% irrigation", rect: [0.335, 0.20, 0.33, 0.70] },
        { id: "z120", name: "120% irrigation", rect: [0.67, 0.20, 0.33, 0.70] }]; calib.selected = 0; renderCalib(); });
    on("zone-hist-hours", "change", fetchZoneHistory);
    on("zone-sum-days", "change", fetchZoneSummary);
    on("gt-form", "submit", submitGroundTruth);
    const d = document.getElementById("gt-date"); if (d && !d.value) d.value = new Date().toISOString().slice(0, 10);
    const canvas = document.getElementById("zone-calib-canvas");
    if (canvas) {
        canvas.addEventListener("pointerdown", calibDown);
        canvas.addEventListener("pointermove", calibMove);
        canvas.addEventListener("pointerup", calibUp);
        canvas.addEventListener("pointercancel", calibUp);
        window.addEventListener("resize", () => { if (calib.open) drawCalib(); });
        const img = document.getElementById("zone-calib-img");
        if (img) img.addEventListener("load", drawCalib);
    }
}

async function loadZoneCfg() {
    try { const r = await fetch(`${getApiBase()}/api/zones`); if (r.ok) zoneCfg = await r.json(); } catch (e) { /* backend without zones */ }
}

async function fetchZonesAll() {
    const base = getApiBase();
    try {
        const [c, l] = await Promise.all([fetch(`${base}/api/zones`), fetch(`${base}/api/zones/latest`)]);
        if (!c.ok || !l.ok) { renderZoneUnavailable(); return; }
        zoneCfg = await c.json(); zoneLatest = await l.json();
    } catch (e) { renderZoneUnavailable(); return; }
    renderZoneMode();
    renderZoneCards();
    renderEdgeZoneStrip();
    fillGtZoneSelect();
    fetchZoneHistory(); fetchZoneSummary(); fetchGroundTruth();
}

function renderZoneUnavailable() {
    const badge = document.getElementById("zones-mode-badge");
    if (badge) { badge.className = "node-badge offline"; badge.textContent = "Zones: backend not updated"; }
    const strip = document.getElementById("edge-zone-strip"); if (strip) strip.style.display = "none";
}

function renderZoneMode() {
    const en = !!(zoneCfg && zoneCfg.enabled);
    const badge = document.getElementById("zones-mode-badge");
    if (badge) { badge.className = "node-badge " + (en ? "online" : "offline"); badge.textContent = en ? `Zone mode: on (${zoneCfg.zones.length} zones)` : "Zone mode: off"; }
    const btn = document.getElementById("zones-toggle-btn");
    if (btn) btn.innerHTML = en ? '<i class="fa-solid fa-toggle-on"></i> Disable zone mode' : '<i class="fa-solid fa-toggle-off"></i> Enable zone mode';
}

async function toggleZoneMode() {
    if (!zoneCfg) return;
    const next = { enabled: !zoneCfg.enabled, zones: zoneCfg.zones };
    if (next.enabled && !confirm("Enable zone mode? From the next capture, every photo is split into the zones and each is analysed separately. Set the zones first if you have not.")) return;
    try {
        const r = await fetch(`${getApiBase()}/api/zones`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) });
        if (!r.ok) throw new Error(await r.text());
        await fetchZonesAll();
    } catch (e) { alert("Could not change zone mode: " + e.message); }
}

function zoneStateOf(L) {
    if (!L) return { cls: "none", text: "No capture yet" };
    if (L.rejected) return { cls: "none", text: "No tomato plant detected" };
    const healthy = (L.disease || "").toLowerCase().includes("healthy");
    if (L.uncertain) return { cls: "uncertain", text: `Uncertain — likely ${formatDiseaseName(L.disease)} (${L.confidence}%)` };
    return { cls: healthy ? "ok" : "disease", text: `${formatDiseaseName(L.disease)} · ${L.confidence}%` };
}

function renderZoneCards() {
    const box = document.getElementById("zone-cards"); if (!box) return;
    if (!zoneCfg || !zoneCfg.enabled) {
        box.innerHTML = '<div class="card zone-card zone-card-empty">Zone mode is off — the whole frame is analysed as one plot. Mount the camera at the field, click <b>Set zones</b> to draw the three treatment areas, then <b>Enable zone mode</b>.</div>';
        return;
    }
    const base = getApiBase();
    box.innerHTML = (zoneLatest.zones || []).map((z, i) => {
        const L = z.latest, P = z.latest_plant, st = zoneStateOf(L);
        const show = (L && !L.rejected) ? L : P;         // numbers from the newest plant reading
        const stale = L && P && L.rejected && P.timestamp !== L.timestamp;
        return `<div class="card zone-card" style="--zone-color:${zoneColor(i)}">
            <div class="zone-card-head"><h3>${z.name}</h3><span class="zone-when">${L ? timeAgo(L.timestamp) : "--"}</span></div>
            <div class="zone-card-imgs">
                <img alt="${z.name} crop" src="${L && L.crop_url ? previewUrl(base, L.crop_url, 480) : ""}">
                <img alt="${z.name} heat-map" src="${show && show.heatmap_url ? base + show.heatmap_url + "?t=" + Date.now() : ""}" style="opacity:${stale ? 0.35 : 1}">
            </div>
            <div class="zone-state ${st.cls}">${st.text}${stale ? ` <small style="font-weight:500;color:#6b7280">(last plant reading ${timeAgo(P.timestamp)})</small>` : ""}</div>
            <div class="zone-facts">
                <div><span>Health</span><strong>${formatOptionalValue(show && show.health_score, " / 100")}</strong></div>
                <div><span>Canopy</span><strong>${formatOptionalValue(show && show.canopy_area_cm2, " cm²")}</strong></div>
                <div><span>Plant tiles</span><strong>${L && L.plant_tiles != null ? `${L.plant_tiles} / ${L.total_tiles}` : "--"}</strong></div>
                <div><span>Water advice</span><strong>${formatOptionalValue(show && show.water_requirement_ml, " ml/day")}</strong></div>
            </div>
        </div>`;
    }).join("");
}

function renderEdgeZoneStrip() {
    const strip = document.getElementById("edge-zone-strip"); if (!strip) return;
    if (!zoneCfg || !zoneCfg.enabled || !zoneLatest) { strip.style.display = "none"; return; }
    strip.style.display = "flex";
    strip.innerHTML = (zoneLatest.zones || []).map((z, i) => {
        const st = zoneStateOf(z.latest);
        return `<span class="edge-zone-chip"><span class="zone-dot" style="background:${zoneColor(i)}"></span><b>${z.name}</b> ${st.text}</span>`;
    }).join("");
    // In zone mode the legacy single-plot numbers are not written any more: show zone aggregates instead.
    const zs = zoneLatest.zones || [];
    const plant = zs.map(z => (z.latest && !z.latest.rejected) ? z.latest : null).filter(Boolean);
    const conf = plant.filter(L => !L.uncertain && L.health_score != null);
    const mean = (arr, k) => arr.length ? Math.round(arr.reduce((a, L) => a + (L[k] || 0), 0) / arr.length * 10) / 10 : null;
    const sick = conf.filter(L => !(L.disease || "").toLowerCase().includes("healthy")).length;
    setText("edge-disease", plant.length
        ? `${plant.length}/${zs.length} zones with plant · ${sick ? sick + " zone" + (sick > 1 ? "s" : "") + " showing disease" : "no disease in confident readings"}`
        : `No plant detected in any of the ${zs.length} zones`);
    setText("edge-health", conf.length ? `${mean(conf, "health_score")} / 100 (mean of ${conf.length})` : "--");
    setText("edge-canopy", plant.length ? `${mean(plant, "canopy_area_cm2")} cm² (mean)` : "--");
    setText("edge-exg", plant.length ? `${mean(plant, "excess_green_index")}` : "--");
    setText("edge-water", conf.length ? `${mean(conf, "water_requirement_ml")} ml/day (mean)` : "--");
    setText("edge-fert", conf.length ? `${mean(conf, "fertilizer_dosage_g")} g · ${conf[0].fertilizer_type || ""}` : "--");
    const hm = document.getElementById("edge-heatmap-img");
    const best = conf[0] || plant[0];
    if (hm && best && best.heatmap_url) { hm.src = `${getApiBase()}${best.heatmap_url}?t=${Date.now()}`; hm.style.opacity = "1"; }
    if (zoneLatest.latest_capture_time) setText("edge-time", `${fmtTime(zoneLatest.latest_capture_time)} (${timeAgo(zoneLatest.latest_capture_time)}) — zone mode`);
}

async function fetchZoneHistory() {
    const canvas = document.getElementById("zoneCompareChart");
    if (!canvas || !zoneCfg || typeof Chart === "undefined") return;
    const hours = (document.getElementById("zone-hist-hours") || {}).value || 48;
    try {
        const r = await fetch(`${getApiBase()}/api/zones/history?hours=${hours}`);
        if (!r.ok) return;
        const d = await r.json();
        const datasets = Object.entries(d.series).map(([id, s], i) => ({
            label: s.name,
            data: s.items.filter(it => !it.rejected && !it.uncertain && it.health != null).map(it => ({ x: new Date(it.t).getTime(), y: it.health })),
            borderColor: zoneColor(zoneIndex(id) >= 0 ? zoneIndex(id) : i), backgroundColor: "transparent", tension: 0.3, pointRadius: 2, spanGaps: true,
        }));
        if (zoneCompareChart) zoneCompareChart.destroy();
        zoneCompareChart = new Chart(canvas.getContext("2d"), {
            type: "line", data: { datasets },
            options: { responsive: true, maintainAspectRatio: false, animation: false, parsing: false,
                scales: { x: { type: "linear", ticks: { maxTicksLimit: 8, font: { size: 10 }, callback: v => fmtTime(new Date(v).toISOString()) } },
                          y: { min: 0, max: 100, ticks: { stepSize: 25 }, title: { display: true, text: "Health score" } } },
                plugins: { legend: { display: true, labels: { boxWidth: 10, font: { size: 11 } } },
                           tooltip: { callbacks: { title: items => fmtTime(new Date(items[0].parsed.x).toISOString()) } } } }
        });
    } catch (e) { /* optional */ }
}

async function fetchZoneSummary() {
    const tb = document.querySelector("#zone-summary-table tbody"); if (!tb || !zoneCfg) return;
    const days = (document.getElementById("zone-sum-days") || {}).value || 7;
    try {
        const r = await fetch(`${getApiBase()}/api/zones/summary?days=${days}`);
        if (!r.ok) return;
        const d = await r.json();
        if (!d.zones.length || d.zones.every(z => !z.captures)) { tb.innerHTML = '<tr><td colspan="7" class="muted">No zone data in this period.</td></tr>'; return; }
        tb.innerHTML = d.zones.map((z, i) => `<tr>
            <td><span class="zone-dot" style="background:${zoneColor(i)}"></span>${z.name}</td>
            <td>${z.captures}</td>
            <td>${z.plant_detected}${z.captures ? ` <small style="color:#6b7280">(${Math.round(100 * z.plant_detected / z.captures)}%)</small>` : ""}</td>
            <td>${z.disease_incidence_pct != null ? z.disease_incidence_pct + "%" : "--"}</td>
            <td>${z.top_disease ? formatDiseaseName(z.top_disease) : (z.confident ? "none" : "--")}</td>
            <td>${formatOptionalValue(z.mean_health, "")}</td>
            <td>${formatOptionalValue(z.mean_canopy_cm2, " cm²")}</td></tr>`).join("");
    } catch (e) { /* optional */ }
}

// ---------- ground truth ----------
function fillGtZoneSelect() {
    const sel = document.getElementById("gt-zone"); if (!sel || !zoneCfg) return;
    const cur = sel.value;
    sel.innerHTML = zoneCfg.zones.map(z => `<option value="${z.id}">${z.name}</option>`).join("") + '<option value="whole">Whole plot</option>';
    if (cur) sel.value = cur;
}

async function fetchGroundTruth() {
    const tb = document.querySelector("#gt-table tbody"); if (!tb) return;
    try {
        const r = await fetch(`${getApiBase()}/api/ground-truth?days=365`);
        if (!r.ok) return;
        const d = await r.json();
        if (!d.items.length) { tb.innerHTML = '<tr><td colspan="12" class="muted">No observations yet.</td></tr>'; return; }
        const name = id => { const z = zoneCfg && zoneCfg.zones.find(z => z.id === id); return z ? z.name : id; };
        const v = x => (x === null || x === undefined || x === "") ? "–" : x;
        tb.innerHTML = d.items.map(g => `<tr><td>${g.date}</td><td>${name(g.zone_id)}</td><td>${v(g.plants_counted)}</td><td>${v(g.fruits)}</td><td>${v(g.flowers)}</td><td>${v(g.buds)}</td><td>${v(g.leaves)}</td><td>${g.height_cm != null ? g.height_cm + " cm" : "–"}</td><td>${v(g.disease_seen)}</td><td>${v(g.recorded_by)}</td><td>${v(g.notes)}</td><td><button class="del-btn" title="Delete" onclick="deleteGroundTruth(${g.id})"><i class="fa-solid fa-trash"></i></button></td></tr>`).join("");
    } catch (e) { /* optional */ }
}

async function submitGroundTruth(ev) {
    ev.preventDefault();
    const num = id => { const el = document.getElementById(id); return el && el.value !== "" ? Number(el.value) : null; };
    const txt = id => { const el = document.getElementById(id); return el && el.value.trim() ? el.value.trim() : null; };
    const body = { date: document.getElementById("gt-date").value, zone_id: document.getElementById("gt-zone").value,
        plants_counted: num("gt-plants"), fruits: num("gt-fruits"), flowers: num("gt-flowers"), buds: num("gt-buds"), leaves: num("gt-leaves"),
        height_cm: num("gt-height"), disease_seen: txt("gt-disease"), notes: txt("gt-notes"), recorded_by: txt("gt-by") };
    const msg = document.getElementById("gt-msg");
    try {
        const r = await fetch(`${getApiBase()}/api/ground-truth`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        if (!r.ok) throw new Error((await r.json()).detail || r.statusText);
        if (msg) { msg.className = "zone-calib-msg ok"; msg.textContent = "Saved."; }
        ["gt-plants", "gt-fruits", "gt-flowers", "gt-buds", "gt-leaves", "gt-height", "gt-disease", "gt-notes"].forEach(id => { const el = document.getElementById(id); if (el) el.value = ""; });
        try { localStorage.setItem("fertigation.gtBy", body.recorded_by || ""); } catch (e) {}
        fetchGroundTruth();
    } catch (e) { if (msg) { msg.className = "zone-calib-msg err"; msg.textContent = "Not saved: " + e.message; } }
}

async function deleteGroundTruth(id) {
    if (!confirm("Delete this observation?")) return;
    try { await fetch(`${getApiBase()}/api/ground-truth/${id}`, { method: "DELETE" }); } catch (e) {}
    fetchGroundTruth();
}

// ---------- zone calibration (draw rectangles on the latest photo) ----------
async function openCalib() {
    if (!zoneCfg) { alert("Zones are not available on this backend yet."); return; }
    calib.open = true; calib.selected = 0;
    calib.zones = zoneCfg.zones.map(z => ({ id: z.id, name: z.name, rect: z.rect.slice() }));
    const panel = document.getElementById("zone-calib"); if (panel) panel.style.display = "block";
    const btn = document.getElementById("zones-calib-btn"); if (btn) btn.innerHTML = '<i class="fa-solid fa-xmark"></i> Close zone editor';
    const img = document.getElementById("zone-calib-img");
    const empty = document.getElementById("zone-canvas-empty");
    let url = zoneLatest && zoneLatest.latest_capture_url;
    if (!url) { try { const r = await fetch(`${getApiBase()}/api/edge/latest`); const d = await r.json(); url = d.latest_capture_url; } catch (e) {} }
    if (img) {
        img.src = "";
        if (url) {
            if (empty) { empty.textContent = "Loading the latest photo…"; empty.style.display = "flex"; }
            img.onload = () => { if (empty) empty.style.display = "none"; drawCalib(); };
            img.onerror = () => { if (empty) { empty.textContent = "Could not load the latest photo. Wait for the next capture and open Set zones again."; empty.style.display = "flex"; } };
            img.src = previewUrl(getApiBase(), url, 1280);
        } else if (empty) { empty.textContent = "No full-frame capture yet — the Pi must send at least one photo first."; empty.style.display = "flex"; }
    }
    renderCalib();
    panel && panel.scrollIntoView({ behavior: "smooth", block: "start" });
}

function closeCalib() {
    calib.open = false;
    const panel = document.getElementById("zone-calib"); if (panel) panel.style.display = "none";
    const btn = document.getElementById("zones-calib-btn"); if (btn) btn.innerHTML = '<i class="fa-solid fa-vector-square"></i> Set zones';
    const msg = document.getElementById("zone-calib-msg"); if (msg) msg.textContent = "";
}

function renderCalib() {
    const list = document.getElementById("zone-list"); if (!list) return;
    list.innerHTML = calib.zones.map((z, i) => `<div class="zone-item ${i === calib.selected ? "selected" : ""}" data-i="${i}">
        <span class="zone-swatch" style="background:${zoneColor(i)}"></span>
        <div><input value="${z.name.replace(/"/g, "&quot;")}" data-i="${i}" aria-label="Zone name"><small>id ${z.id} · x ${Math.round(z.rect[0]*100)}% y ${Math.round(z.rect[1]*100)}% w ${Math.round(z.rect[2]*100)}% h ${Math.round(z.rect[3]*100)}%</small></div>
        <button class="zone-remove" title="Remove zone" data-i="${i}"><i class="fa-solid fa-xmark"></i></button></div>`).join("");
    list.querySelectorAll(".zone-item").forEach(el => el.addEventListener("click", e => { if (e.target.closest("input, button")) return; calib.selected = Number(el.dataset.i); renderCalib(); }));
    list.querySelectorAll("input").forEach(inp => { inp.addEventListener("focus", () => { calib.selected = Number(inp.dataset.i); drawCalib(); });
        inp.addEventListener("input", () => { calib.zones[Number(inp.dataset.i)].name = inp.value; }); });
    list.querySelectorAll(".zone-remove").forEach(b => b.addEventListener("click", () => { if (calib.zones.length <= 1) return; calib.zones.splice(Number(b.dataset.i), 1); calib.selected = 0; renderCalib(); }));
    drawCalib();
}

function drawCalib() {
    const canvas = document.getElementById("zone-calib-canvas"), img = document.getElementById("zone-calib-img");
    if (!canvas || !img) return;
    const W = img.clientWidth || canvas.parentElement.clientWidth, H = img.clientHeight || Math.round(W * 9 / 16);
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext("2d"); ctx.clearRect(0, 0, W, H);
    calib.zones.forEach((z, i) => {
        const [x, y, w, h] = z.rect, sel = i === calib.selected, c = zoneColor(i);
        ctx.fillStyle = c + (sel ? "33" : "1a"); ctx.fillRect(x * W, y * H, w * W, h * H);
        ctx.lineWidth = sel ? 3 : 2; ctx.strokeStyle = c; ctx.setLineDash(sel ? [] : [6, 4]); ctx.strokeRect(x * W, y * H, w * W, h * H); ctx.setLineDash([]);
        ctx.font = "600 13px Inter, sans-serif"; const label = z.name; const tw = ctx.measureText(label).width + 12;
        ctx.fillStyle = c; ctx.fillRect(x * W, y * H, tw, 20); ctx.fillStyle = "#fff"; ctx.fillText(label, x * W + 6, y * H + 14);
    });
    if (calib.drag) { const d = calib.drag; ctx.strokeStyle = "#fff"; ctx.setLineDash([4, 3]); ctx.strokeRect(d.x0, d.y0, d.x1 - d.x0, d.y1 - d.y0); ctx.setLineDash([]); }
}

function calibPos(ev) { const r = ev.currentTarget.getBoundingClientRect(); return { x: Math.min(Math.max(ev.clientX - r.left, 0), r.width), y: Math.min(Math.max(ev.clientY - r.top, 0), r.height) }; }
function calibDown(ev) { if (!calib.zones.length) return; ev.currentTarget.setPointerCapture(ev.pointerId); const p = calibPos(ev); calib.drag = { x0: p.x, y0: p.y, x1: p.x, y1: p.y }; }
function calibMove(ev) { if (!calib.drag) return; const p = calibPos(ev); calib.drag.x1 = p.x; calib.drag.y1 = p.y; drawCalib(); }
function calibUp(ev) {
    if (!calib.drag) return;
    const d = calib.drag, W = ev.currentTarget.width, H = ev.currentTarget.height; calib.drag = null;
    const x = Math.min(d.x0, d.x1) / W, y = Math.min(d.y0, d.y1) / H, w = Math.abs(d.x1 - d.x0) / W, h = Math.abs(d.y1 - d.y0) / H;
    if (w < 0.03 || h < 0.03) { drawCalib(); return; }        // a click, not a drag
    calib.zones[calib.selected].rect = [x, y, w, h].map(v => Math.round(v * 1000) / 1000);
    renderCalib();
}

async function saveCalib() {
    const msg = document.getElementById("zone-calib-msg");
    const body = { enabled: zoneCfg.enabled, zones: calib.zones };
    try {
        const r = await fetch(`${getApiBase()}/api/zones`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        if (!r.ok) throw new Error((await r.json()).detail || r.statusText);
        if (msg) { msg.className = "zone-calib-msg ok"; msg.textContent = "Zones saved. They apply from the next capture."; }
        await fetchZonesAll();
        setTimeout(closeCalib, 900);
    } catch (e) { if (msg) { msg.className = "zone-calib-msg err"; msg.textContent = "Not saved: " + e.message; } }
}
