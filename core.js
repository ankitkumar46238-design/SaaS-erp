/* =====================================================================
   GLASSERP SAAS — MULTI-TENANT CORE ENGINE (v1.0)
   Live/Test Auto-Switch, Tenant Isolation, Dynamic Branding,
   Subscription Lock, Custom Modals, Order CRUD, OCR, Vector Stickers & PDFs
   ===================================================================== */

const IS_TEST_ENV =
    window.location.hostname.includes("test--") ||
    window.location.hostname.includes("staging--") ||
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";

const FIREBASE_LIVE_CONFIG = {
    apiKey: "AIzaSyBEMYPD1lrPo5UUDJVB2BFHPspjbvIcXfY",
    authDomain: "amba-glass-llp-47d94.firebaseapp.com",
    databaseURL: "https://amba-glass-llp-47d94-default-rtdb.asia-southeast1.firebasedatabase.app"
};

const FIREBASE_TEST_CONFIG = {
    apiKey: "REPLACE_WITH_TEST_API_KEY",
    authDomain: "REPLACE_WITH_TEST_PROJECT.firebaseapp.com",
    databaseURL: "https://REPLACE_WITH_TEST_PROJECT-default-rtdb.asia-southeast1.firebasedatabase.app"
};

const HAS_VALID_TEST_CONFIG =
    FIREBASE_TEST_CONFIG.apiKey &&
    !FIREBASE_TEST_CONFIG.apiKey.startsWith("REPLACE_") &&
    FIREBASE_TEST_CONFIG.databaseURL &&
    !FIREBASE_TEST_CONFIG.databaseURL.includes("REPLACE_");

const USING_TEST_DB = IS_TEST_ENV && HAS_VALID_TEST_CONFIG;
const firebaseConfig = USING_TEST_DB ? FIREBASE_TEST_CONFIG : FIREBASE_LIVE_CONFIG;

if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
var auth = firebase.auth();
var db = firebase.database();

try { auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL); } catch (e) {}

const APP_VERSION = "v1.0";
const DEFAULT_BRAND_NAME = "Glass Nexus India";
var EFFECTIVE_BED_AREA = 7.2835;
var DEFAULT_FULL_BED_AREA = 10.405;

window.CURRENT_COMPANY_ID = null;
window.COMPANY_PROFILE = {
    companyId: "",
    code: "",
    name: DEFAULT_BRAND_NAME,
    shortPrefix: "GlassNexus",
    addressLine1: "",
    addressLine2: "",
    gstin: "",
    hsn: "700719",
    contact: "",
    adminName: "Operations Admin",
    signatory: "Authorized Signatory",
    bank: { name: "", accountNo: "", ifsc: "", branch: "" },
    terms: "1. Delivery within 5-7 working days from PI confirmation.\n2. Payment terms as agreed on confirmation.\n3. No size modifications after order confirmation.\n4. Unloading and transit insurance by consignee.\n5. Subject to local jurisdiction.",
    furnaceLabel: "TEMPERING FURNACE",
    effectiveBedArea: 7.2835,
    fullBedArea: 10.405,
    enabledDepts: ["tempering", "cutting"],
    officeEnabled: true,
    isActive: true,
    planExpiry: "2099-12-31"
};

window.liveStatsData = {};
window.liveBreakageData = {};
window.currentUserProfile = null;
window.companyLogos = { sg: "", amba: "", isi: "" };
window.isSuperAdminUser = false;

window.AI_CONFIG = {
    proxyUrl: "/.netlify/functions/ai-ocr"
};

// Capture Super Admin target company from URL (?cid=...) so navigation stays inside that workspace
(function syncSaCompanyFromUrl() {
    try {
        var params = new URLSearchParams(window.location.search);
        var urlCid = (params.get("cid") || "").trim();
        if (urlCid) localStorage.setItem("erp_saCompanyId", urlCid);
    } catch (e) {}
})();

// ===== MULTI-TENANT PATH & STORAGE HELPERS =====
function companyPath(nodePath) {
    if (!window.CURRENT_COMPANY_ID) throw new Error("Company session not initialized.");
    var clean = String(nodePath || "").replace(/^\/+/, "");
    return "companies/" + window.CURRENT_COMPANY_ID + "/" + clean;
}

function companyStorageKey(baseKey) {
    return "erp_" + (window.CURRENT_COMPANY_ID || "global") + "_" + baseKey;
}

function getCompanyFilePrefix() {
    var raw = (window.COMPANY_PROFILE && (window.COMPANY_PROFILE.shortPrefix || window.COMPANY_PROFILE.name)) || "GlassNexus";
    return String(raw).replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").substring(0, 20) || "GlassNexus";
}

// ===== DEPARTMENTS ENGINE =====
window.DEPARTMENTS = {
    tempering: {
        id: "tempering",
        code: "DEPT-TEMP-01",
        name: "Tempering Department",
        shortName: "Tempering",
        prefix: "",
        isMaster: true,
        bedSettingKey: "settings/fullBedArea",
        filePrefix: "Tempering"
    },
    cutting: {
        id: "cutting",
        code: "DEPT-CUT-02",
        name: "Cutting Department",
        shortName: "Cutting",
        prefix: "cutting/",
        isMaster: false,
        bedSettingKey: "settings/cuttingFullBedArea",
        filePrefix: "Cutting"
    }
};

function getEnabledDepartments() {
    var enabled = (window.COMPANY_PROFILE && Array.isArray(window.COMPANY_PROFILE.enabledDepts) && window.COMPANY_PROFILE.enabledDepts.length)
        ? window.COMPANY_PROFILE.enabledDepts
        : ["tempering", "cutting"];
    return enabled.filter(id => Boolean(window.DEPARTMENTS[id]));
}

function getDeptPdfHeaderLine(dept) {
    var p = window.COMPANY_PROFILE || {};
    var loc = [p.addressLine1, p.addressLine2].filter(Boolean).join(", ");
    var equip = dept.id === "cutting" ? "CNC CUTTING LINE" : (p.furnaceLabel || "TEMPERING FURNACE");
    var parts = [dept.name.toUpperCase() + " (" + dept.code + ")"];
    if (loc) parts.push(loc.toUpperCase());
    parts.push(equip.toUpperCase());
    return parts.join("  |  ");
}

(function syncDeptFromUrl() {
    try {
        var params = new URLSearchParams(window.location.search);
        var urlDept = (params.get("dept") || "").toLowerCase();
        if (urlDept && window.DEPARTMENTS[urlDept]) localStorage.setItem("erp_activeDept", urlDept);
        var stored = localStorage.getItem("erp_activeDept") || "tempering";
        document.documentElement.setAttribute("data-dept", window.DEPARTMENTS[stored] ? stored : "tempering");
    } catch (e) {}
})();

function getActiveDept() {
    var id = "tempering";
    try {
        var stored = localStorage.getItem("erp_activeDept");
        if (stored && window.DEPARTMENTS[stored]) id = stored;
    } catch (e) {}
    return window.DEPARTMENTS[id];
}
function isMasterDept() { return Boolean(getActiveDept().isMaster); }
function isCuttingDept() { return getActiveDept().id === "cutting"; }
function deptPath(nodePath) { return companyPath(getActiveDept().prefix + String(nodePath || "").replace(/^\/+/, "")); }
function deptProgressPath(woKey) {
    var base = companyPath("dept_progress/" + getActiveDept().id);
    return woKey ? (base + "/" + woKey) : base;
}
function deptStorageKey(baseKey) {
    var d = getActiveDept();
    return companyStorageKey(d.isMaster ? baseKey : (d.id + "_" + baseKey));
}

function getUserAllowedDept(ud) {
    if (!ud) return "tempering";
    if (ud.role === "admin" || ud.role === "hod" || ud.department === "both" || ud.department === "all") return "both";
    if (ud.department && window.DEPARTMENTS[ud.department]) return ud.department;
    return "tempering";
}
function canSwitchDepartment() {
    return getUserAllowedDept(window.currentUserProfile) === "both" && getEnabledDepartments().length > 1;
}
function switchDepartment(targetId) {
    if (window.currentUserProfile && !canSwitchDepartment()) {
        showToast("Access restricted to your assigned department.", "error");
        return;
    }
    var nextId = window.DEPARTMENTS[targetId] ? targetId : "tempering";
    try { localStorage.setItem("erp_activeDept", nextId); } catch (e) {}
    var d = window.DEPARTMENTS[nextId];
    showToast("Switching to " + d.name + " (" + d.code + ")...", "info");
    setTimeout(() => { window.location.href = "index.html?dept=" + encodeURIComponent(nextId); }, 180);
}

// ===== CUSTOM ASYNC DIALOGS (NO BROWSER ALERT / CONFIRM / PROMPT) =====
function erpConfirm(message, title) {
    return new Promise(resolve => {
        var bd = document.createElement("div");
        bd.className = "erp-dialog-backdrop";
        bd.innerHTML = `
            <div class="erp-dialog-box" role="dialog" aria-modal="true">
                <h3>${sanitize(title || "Please Confirm")}</h3>
                <p>${sanitize(message)}</p>
                <div class="erp-dialog-actions">
                    <button type="button" class="gray btn-sm" id="erpDlgCancel">Cancel</button>
                    <button type="button" class="green btn-sm" id="erpDlgOk">Confirm</button>
                </div>
            </div>`;
        document.body.appendChild(bd);
        var done = val => { document.removeEventListener("keydown", onKey); bd.remove(); resolve(val); };
        var onKey = e => { if (e.key === "Escape") done(false); if (e.key === "Enter") done(true); };
        document.addEventListener("keydown", onKey);
        bd.querySelector("#erpDlgCancel").onclick = () => done(false);
        bd.querySelector("#erpDlgOk").onclick = () => done(true);
        bd.addEventListener("click", e => { if (e.target === bd) done(false); });
        bd.querySelector("#erpDlgOk").focus();
    });
}

function erpPrompt(message, defaultValue, title, inputType) {
    return new Promise(resolve => {
        var bd = document.createElement("div");
        bd.className = "erp-dialog-backdrop";
        bd.innerHTML = `
            <div class="erp-dialog-box" role="dialog" aria-modal="true">
                <h3>${sanitize(title || "Enter Value")}</h3>
                <p>${sanitize(message)}</p>
                <input type="${sanitize(inputType || "text")}" id="erpDlgInput" value="${sanitize(defaultValue || "")}" autocomplete="off">
                <div class="erp-dialog-actions">
                    <button type="button" class="gray btn-sm" id="erpDlgCancel">Cancel</button>
                    <button type="button" class="blue btn-sm" id="erpDlgOk">Save</button>
                </div>
            </div>`;
        document.body.appendChild(bd);
        var inp = bd.querySelector("#erpDlgInput");
        var done = val => { document.removeEventListener("keydown", onKey); bd.remove(); resolve(val); };
        var onKey = e => { if (e.key === "Escape") done(null); if (e.key === "Enter") done(inp.value); };
        document.addEventListener("keydown", onKey);
        bd.querySelector("#erpDlgCancel").onclick = () => done(null);
        bd.querySelector("#erpDlgOk").onclick = () => done(inp.value);
        bd.addEventListener("click", e => { if (e.target === bd) done(null); });
        setTimeout(() => { inp.focus(); inp.select(); }, 30);
    });
}

// ===== BRANDING & SUBSCRIPTION =====
function applyCompanyBranding(profile) {
    window.COMPANY_PROFILE = Object.assign({}, window.COMPANY_PROFILE, profile || {});
    var p = window.COMPANY_PROFILE;
    EFFECTIVE_BED_AREA = parseFloat(p.effectiveBedArea) || 7.2835;
    DEFAULT_FULL_BED_AREA = parseFloat(p.fullBedArea) || 10.405;

    if (p.theme && !isCuttingDept()) {
        var root = document.documentElement;
        if (p.theme.primary) root.style.setProperty("--primary", p.theme.primary);
        if (p.theme.primary2) root.style.setProperty("--primary-2", p.theme.primary2);
        if (p.theme.primaryLight) root.style.setProperty("--primary-light", p.theme.primaryLight);
        if (p.theme.accent) root.style.setProperty("--accent", p.theme.accent);
    }

    var pageTitlePrefix = (document.title.split("•")[0] || "ERP").trim();
    document.title = pageTitlePrefix + " • " + p.name;
    document.querySelectorAll(".header-brand .title").forEach(el => { el.textContent = p.name; });

    var footerEl = document.querySelector(".dev-footer");
    if (footerEl) {
        var dept = getActiveDept();
        footerEl.innerHTML = `&copy; ${new Date().getFullYear()} ${sanitize(p.name)} &nbsp;|&nbsp; ${sanitize(dept.name)} (${sanitize(dept.code)}) &nbsp;|&nbsp; ${APP_VERSION}`;
    }
}

function isSubscriptionValid(profile) {
    if (!profile) return false;
    if (profile.isActive === false) return false;
    if (profile.planExpiry && String(profile.planExpiry).trim().length >= 10) {
        return getLocalDate() <= String(profile.planExpiry).trim().substring(0, 10);
    }
    return true;
}

function renderSubscriptionLockScreen(profile) {
    var compName = (profile && profile.name) ? sanitize(profile.name) : "Your Workspace";
    var exp = (profile && profile.planExpiry) ? sanitize(profile.planExpiry) : "Inactive";
    document.body.innerHTML = `
        <div style="min-height:100vh; display:flex; align-items:center; justify-content:center; padding:20px; background:#0f172a; color:#f8fafc; font-family:system-ui,sans-serif;">
            <div style="max-width:440px; width:100%; background:#1e293b; border:1px solid #334155; border-top:5px solid #dc2626; border-radius:18px; padding:28px; text-align:center; box-shadow:0 24px 60px rgba(0,0,0,0.5);">
                <h2 style="margin:0 0 8px; font-size:20px;">Subscription Suspended or Expired</h2>
                <p style="font-size:13.5px; color:#cbd5e1; line-height:1.55; margin:0 0 18px;">
                    Access for <b>${compName}</b> is currently paused (Expiry: <b>${exp}</b>). Contact your administrator to reactivate your plan.
                </p>
                <button type="button" onclick="auth.signOut().then(()=>window.location.replace('login.html'))" style="background:#dc2626; color:#fff; border:none; border-radius:10px; padding:12px 18px; font-weight:700; cursor:pointer; width:100%;">Sign Out</button>
            </div>
        </div>`;
}

function injectSuperAdminBanner(profile, isSubValid) {
    if ($("saViewingBar")) return;
    var statusTag = isSubValid ? "ACTIVE" : "SUSPENDED/EXPIRED";
    var bar = document.createElement("div");
    bar.id = "saViewingBar";
    bar.style.cssText = "background:linear-gradient(90deg,#3b0764,#6d28d9); color:#fff; padding:6px 14px; font-size:11.5px; font-weight:800; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; letter-spacing:0.3px;";
    bar.innerHTML = `
        <span>SUPER ADMIN MODE &bull; Workspace: ${sanitize((profile && profile.name) || window.CURRENT_COMPANY_ID)} (${sanitize((profile && profile.code) || "-")}) &bull; ${statusTag}</span>
        <a href="super-admin.html" style="background:rgba(255,255,255,0.18); color:#fff; text-decoration:none; padding:4px 11px; border-radius:999px; border:1px solid rgba(255,255,255,0.35); font-size:11px; font-weight:800;">&larr; Super Admin Console</a>
    `;
    document.body.insertBefore(bar, document.body.firstChild);
}

// ===== COMMON UTILITIES =====
function $(id) { return document.getElementById(id); }

function getLocalDate(offsetDays) {
    var d = new Date();
    if (offsetDays) d.setDate(d.getDate() + offsetDays);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function getLastNDates(n) {
    var arr = [];
    for (var i = n - 1; i >= 0; i--) arr.push(getLocalDate(-i));
    return arr;
}

function getISTTimestamp() {
    return getLocalDate() + " " + new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
}

function sanitizeKey(str) { return String(str || "").trim().replace(/[.#$\[\]\/]/g, "-"); }

function sanitize(str) {
    if (str === undefined || str === null) return "";
    return String(str).replace(/[&<>'"]/g, t => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[t] || t));
}

function escapeJsArg(str) {
    return sanitize(String(str || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'"));
}

function getOrderAgeDays(orderDate) {
    if (!orderDate) return 0;
    return Math.max(0, Math.floor((new Date(getLocalDate() + "T00:00:00") - new Date(orderDate + "T00:00:00")) / 86400000));
}

function isLate(orderDate) { return getOrderAgeDays(orderDate) >= 3; }

function showToast(msg, type = "info") {
    var container = $("toastContainer");
    if (!container) {
        container = document.createElement("div");
        container.id = "toastContainer";
        document.body.appendChild(container);
    }
    var div = document.createElement("div");
    div.className = "toast " + type;
    div.textContent = msg;
    container.appendChild(div);
    setTimeout(() => { div.style.opacity = "0"; div.style.transition = "0.3s"; setTimeout(() => div.remove(), 300); }, 3400);
}

function preventDoubleClick(btn) {
    if (!btn) return;
    var orig = btn.innerText;
    btn.innerText = "Processing...";
    btn.disabled = true;
    setTimeout(() => { btn.innerText = orig; btn.disabled = false; }, 2200);
}

function copyTextFallback(text, successMsg) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); showToast(successMsg || "Copied to clipboard.", "success"); }
    catch (e) { showToast("Copy failed.", "error"); }
    ta.remove();
}

// ===== THEME, ESCAPE & NAVIGATION =====
(function applySavedTheme() {
    if (localStorage.getItem("erp_darkMode") === "1") {
        document.documentElement.classList.add("dark");
        if (document.body) document.body.classList.add("dark");
    }
})();

function toggleDarkMode() {
    document.body.classList.toggle("dark");
    var isDark = document.body.classList.contains("dark");
    localStorage.setItem("erp_darkMode", isDark ? "1" : "0");
    if ($("themeBtn")) $("themeBtn").innerText = isDark ? "☀️" : "🌙";
}

document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    if ($("sidebarMenu") && $("sidebarMenu").classList.contains("active")) toggleMenu();
    if ($("slipPreviewModal") && $("slipPreviewModal").style.display === "flex") $("slipPreviewModal").style.display = "none";
    if ($("smartPrintModal")) $("smartPrintModal").remove();
    if (typeof closeLogoManager === "function") closeLogoManager();
    closeNotifPanel();
});

document.addEventListener("click", e => {
    var wrap = $("notifWrap");
    if (wrap && !wrap.contains(e.target)) closeNotifPanel();
});

function smartGoBack() {
    var ref = document.referrer || "";
    if (window.history.length > 1 && ref.startsWith(window.location.origin) && !ref.toLowerCase().includes("login.html")) {
        window.history.back();
    } else {
        window.location.href = "index.html";
    }
}

function toggleMenu() {
    if ($("sidebarMenu")) $("sidebarMenu").classList.toggle("active");
    if ($("menuOverlay")) $("menuOverlay").classList.toggle("active");
}

async function logout() {
    if (!(await erpConfirm("Are you sure you want to sign out?", "Sign Out"))) return;
    try { localStorage.removeItem("erp_saCompanyId"); } catch (e) {}
    auth.signOut().then(() => window.location.replace("login.html"));
}

// ===== MASTER + DEPARTMENT PROGRESS ENGINE =====
function mergeOrderForDept(master, prog) {
    if (!master) return null;
    if (isMasterDept()) return master;
    prog = prog || {};
    var itemProds = prog.itemProds || {};
    var rawItems = Array.isArray(master.items) ? master.items : Object.values(master.items || {});
    var totQ = 0, totP = 0, totPd = 0;
    var mergedItems = rawItems.map((it, idx) => {
        var q = parseInt(it.qty) || 0;
        var p = Math.min(q, Math.max(0, parseInt(itemProds[idx]) || 0));
        var pd = Math.max(0, q - p);
        totQ += q; totP += p; totPd += pd;
        return Object.assign({}, it, { prod: p, pend: pd });
    });
    var st = prog.status === "Dispatched" ? "Dispatched" : (totP > 0 ? (totPd <= 0 ? "Completed" : "In Progress") : "Pending");
    return Object.assign({}, master, { items: mergedItems, totalQty: totQ, produced: totP, pending: totPd, status: st, lastUpdated: prog.lastUpdated || master.lastUpdated || 0 });
}

async function fetchMergedWorkOrders() {
    if (isMasterDept()) {
        var s = await db.ref(companyPath("workorders")).once("value");
        return s.val() || {};
    }
    const [mSnap, pSnap] = await Promise.all([
        db.ref(companyPath("workorders")).once("value"),
        db.ref(deptProgressPath()).once("value")
    ]);
    var masters = mSnap.val() || {}, progs = pSnap.val() || {}, merged = {};
    Object.keys(masters).forEach(k => { merged[k] = mergeOrderForDept(masters[k], progs[k]); });
    return merged;
}

function resolveOrderDbKey(woKeyOrNo) {
    var raw = String(woKeyOrNo || "").trim(), sk = sanitizeKey(raw);
    if (window.liveStatsData) {
        if (window.liveStatsData[raw]) return raw;
        if (window.liveStatsData[sk]) return sk;
        var found = Object.keys(window.liveStatsData).find(k => {
            var o = window.liveStatsData[k];
            return o && (String(o.woNo || "").trim() === raw || sanitizeKey(o.woNo) === sk);
        });
        if (found) return found;
    }
    return sk;
}

async function fetchSingleMergedOrder(woKeyOrNo) {
    var dbKey = resolveOrderDbKey(woKeyOrNo);
    var mSnap = await db.ref(companyPath("workorders/" + dbKey)).once("value");
    var master = mSnap.val();
    if (!master) {
        var qSnap = await db.ref(companyPath("workorders")).orderByChild("woNo").equalTo(String(woKeyOrNo || "").trim()).once("value");
        qSnap.forEach(c => { if (!master) { dbKey = c.key; master = c.val(); } });
    }
    if (!master) return null;
    master._dbKey = dbKey;
    if (isMasterDept()) return master;
    var pSnap = await db.ref(deptProgressPath(dbKey)).once("value");
    var merged = mergeOrderForDept(master, pSnap.val());
    if (merged) merged._dbKey = dbKey;
    return merged;
}

function saveDeptProductionTransaction(woKey, userInputs, onDone) {
    woKey = resolveOrderDbKey(woKey);
    if (isMasterDept()) {
        db.ref(companyPath("workorders/" + woKey)).transaction(d => {
            if (!d) return null;
            userInputs.forEach(ui => {
                let it = d.items ? d.items[ui.idx] : null;
                if (it) {
                    let rp = Math.max(0, (parseInt(it.qty) || 0) - (parseInt(it.prod) || 0));
                    let apply = Math.min(ui.val, rp);
                    it.prod = (parseInt(it.prod) || 0) + apply;
                    it.pend = Math.max(0, (parseInt(it.qty) || 0) - it.prod);
                    ui.appliedVal = apply; ui.sn = it.sn; ui.spec = it.spec || "";
                    ui.h = parseFloat(it.h) || 0; ui.w = parseFloat(it.w) || 0;
                }
            });
            let nP = 0, nPd = 0;
            Object.values(d.items || {}).forEach(it => { nP += parseInt(it.prod) || 0; nPd += parseInt(it.pend) || 0; });
            d.produced = nP; d.pending = nPd; d.status = nPd <= 0 ? "Completed" : "In Progress"; d.lastUpdated = Date.now();
            return d;
        }, onDone);
        return;
    }

    db.ref(companyPath("workorders/" + woKey)).once("value").then(mSnap => {
        var master = mSnap.val();
        if (!master) return onDone(new Error("Order not found"), false);
        var mItems = Array.isArray(master.items) ? master.items : Object.values(master.items || {});
        db.ref(deptProgressPath(woKey)).transaction(prog => {
            prog = prog || { itemProds: {} };
            prog.itemProds = prog.itemProds || {};
            userInputs.forEach(ui => {
                let it = mItems[ui.idx];
                if (it) {
                    let curP = parseInt(prog.itemProds[ui.idx]) || 0;
                    let rp = Math.max(0, (parseInt(it.qty) || 0) - curP);
                    let apply = Math.min(ui.val, rp);
                    prog.itemProds[ui.idx] = curP + apply;
                    ui.appliedVal = apply; ui.sn = it.sn; ui.spec = it.spec || "";
                    ui.h = parseFloat(it.h) || 0; ui.w = parseFloat(it.w) || 0;
                }
            });
            prog.lastUpdated = Date.now();
            return prog;
        }, onDone);
    }).catch(err => onDone(err, false));
}

// ===== TICKER & NOTIFICATIONS =====
function updateUrgentTicker() {
    var box = $("urgentTickerContainer"), track = $("urgentTicker");
    if (!box || !track) return;
    var chips = [];
    Object.keys(window.liveStatsData).forEach(k => {
        var o = window.liveStatsData[k];
        if (o && o.status !== "Completed" && o.status !== "Dispatched" && isLate(o.date) && (parseInt(o.pending) || 0) > 0) {
            chips.push(`<a class="urgent-chip" href="update.html?wo=${encodeURIComponent(o.woNo)}">Overdue W.O.: ${sanitize(o.woNo)} (${getOrderAgeDays(o.date)}d) <span class="badge">Pending: ${o.pending}</span></a>`);
        }
    });
    if (chips.length > 0) {
        track.innerHTML = chips.join("");
        box.style.display = "block";
        requestAnimationFrame(() => {
            track.style.animationDuration = Math.max(20, Math.round(((track.scrollWidth || chips.length * 220) + window.innerWidth) / 52)) + "s";
        });
    } else {
        box.style.display = "none";
    }
}

function toggleNotifPanel(ev) { if (ev) ev.stopPropagation(); if ($("notifDropdown")) $("notifDropdown").classList.toggle("open"); }
function closeNotifPanel() { if ($("notifDropdown")) $("notifDropdown").classList.remove("open"); }

function openOrderFromNotif(wo, openPrint) {
    closeNotifPanel();
    if (typeof loadOrder === "function" && $("tbody")) {
        if (openPrint) loadOrder(wo, () => printStickers());
        else loadOrder(wo);
    } else {
        window.location.href = (openPrint ? "index.html?print=" : "index.html?wo=") + encodeURIComponent(wo);
    }
}

function updateActiveNotifBell() {
    var badge = $("notifBadge"), list = $("notifList"), sub = $("notifSub");
    if (!badge || !list) return;
    var active = [];
    Object.keys(window.liveStatsData || {}).forEach(k => {
        var o = window.liveStatsData[k];
        if (o && o.status !== "Completed" && o.status !== "Dispatched" && (parseInt(o.pending) || 0) > 0) active.push(o);
    });
    active.sort((a, b) => (b.lastUpdated || 0) - (a.lastUpdated || 0));
    badge.innerText = active.length > 99 ? "99+" : String(active.length);
    badge.style.display = active.length > 0 ? "inline-flex" : "none";
    if (sub) sub.innerText = active.length ? `${active.length} active order${active.length === 1 ? "" : "s"}` : "All orders completed";
    if (!active.length) { list.innerHTML = `<div class="notif-empty">All active orders are completed.</div>`; return; }

    list.innerHTML = active.slice(0, 8).map(d => {
        var age = getOrderAgeDays(d.date);
        var bHtml = age >= 3
            ? `<span class="pill pill-red" style="font-size:10px; padding:2px 6px;">Overdue (${age}d)</span>`
            : `<span class="pill pill-orange" style="font-size:10px; padding:2px 6px;">${sanitize(d.status || "WIP")}</span>`;
        return `<div class="notif-item">
            <div class="notif-item-top"><span class="notif-wo">W.O. ${sanitize(d.woNo)}</span>${bHtml}</div>
            <div class="notif-meta">${sanitize(d.customer || "N/A")} &bull; Produced: <b style="color:var(--success);">${parseInt(d.produced) || 0}</b>/${parseInt(d.totalQty) || 0} &bull; Pending: <b style="color:var(--danger);">${parseInt(d.pending) || 0}</b></div>
            <div class="notif-actions">
                <button type="button" class="blue btn-sm" onclick="openOrderFromNotif('${escapeJsArg(d.woNo)}', false)">Open</button>
                <a href="update.html?wo=${encodeURIComponent(d.woNo)}" class="btn orange btn-sm" onclick="closeNotifPanel()">Update</a>
                <button type="button" class="purple btn-sm" onclick="openOrderFromNotif('${escapeJsArg(d.woNo)}', true)">Stickers</button>
            </div>
        </div>`;
    }).join("");
}

// ===== SHARED SHELL & AUTH GUARD =====
function initAppShell(opts) {
    opts = opts || {};
    var dept = getActiveDept();
    var isCut = dept.id === "cutting";
    var otherDept = isCut ? window.DEPARTMENTS.tempering : window.DEPARTMENTS.cutting;
    document.body.setAttribute("data-dept", dept.id);
    document.documentElement.setAttribute("data-dept", dept.id);

    var pageId = opts.pageId || "orders";
    var pageSub = `${dept.name} (${dept.code}) • ${APP_VERSION}`;
    var showBack = opts.showBack !== false && pageId !== "orders";
    if (localStorage.getItem("erp_darkMode") === "1") document.body.classList.add("dark");
    var isDark = document.body.classList.contains("dark");
    var today = getLocalDate(), curMonth = today.substring(0, 7);

    var navLinks = [
        { section: "Commercial & Office", officeOnly: true },
        { id: "office", href: "office.html", label: "Office (PI / W.O. / OCR)", officeOnly: true },
        { divider: true, officeOnly: true },
        { section: dept.shortName + " Operations" },
        { id: "orders", href: "index.html", label: "Dashboard & Work Orders" },
        { id: "update", href: "update.html", label: "Update Production" },
        { id: "loadmon", href: "load-monitoring.html", label: "Load Monitoring Sheet" },
        { id: "pending", href: "pending.html", label: "Work in Progress (WIP)" },
        { id: "dispatch", href: "dispatch.html", label: "Production & Dispatch" },
        { divider: true },
        { section: "Search & Quality" },
        { id: "search", href: "search.html", label: "Search Orders" },
        { id: "size", href: "size-finder.html", label: "Glass Size Finder" },
        { id: "history", href: "history.html", label: "Completed History" },
        { id: "breakage", href: "breakage.html", label: "Breakage Log" },
        { divider: true },
        { section: "Reports & Analytics" },
        { id: "reports", href: "reports.html", label: "Daily Status Report" }
    ];

    var sidebarItemsHtml = navLinks.map(item => {
        var extraAttr = item.officeOnly ? ' data-office-nav="1"' : "";
        if (item.divider) return `<div class="menu-divider"${extraAttr}></div>`;
        if (item.section) return `<div class="nav-section-label"${extraAttr}>${item.section}</div>`;
        return `<a href="${item.href}" class="${item.id === pageId ? "nav-item active-page" : "nav-item"}"${extraAttr}>${item.label}</a>`;
    }).join("");

    var envBanner = USING_TEST_DB
        ? `<div class="staging-banner">STAGING / TEST ENVIRONMENT — ISOLATED FROM LIVE PRODUCTION DATA</div>`
        : "";

    var shellHTML = `
        ${envBanner}
        <div id="toastContainer"></div>
        <div class="header">
            <div class="header-left">
                ${showBack ? '<button type="button" class="icon-btn" onclick="smartGoBack()" title="Go Back">&larr;</button>' : ""}
                <button type="button" class="icon-btn" onclick="toggleMenu()" title="Open Menu">&#9776;</button>
            </div>
            <div class="header-brand">
                <div class="title">${sanitize(window.COMPANY_PROFILE.name)}</div>
                <div class="sub">${sanitize(pageSub)}</div>
            </div>
            <div class="header-right">
                <button type="button" id="deptSwitchPill" class="dept-switch-pill" style="display:none;" onclick="switchDepartment('${otherDept.id}')">${otherDept.shortName}</button>
                <div class="notif-wrap" id="notifWrap">
                    <button type="button" class="icon-btn notif-bell-btn" id="notifBellBtn" onclick="toggleNotifPanel(event)" title="Active Orders">
                        &#128276;<span class="notif-badge" id="notifBadge" style="display:none;">0</span>
                    </button>
                    <div class="notif-dropdown" id="notifDropdown">
                        <div class="notif-head">
                            <div>
                                <div class="notif-title">${dept.shortName} Active Orders</div>
                                <div class="notif-sub" id="notifSub">Work in progress feed</div>
                            </div>
                            <a href="pending.html" class="notif-view-all">View All &rarr;</a>
                        </div>
                        <div class="notif-list" id="notifList"><div class="notif-empty">Loading...</div></div>
                    </div>
                </div>
                <button type="button" class="icon-btn" id="themeBtn" onclick="toggleDarkMode()" title="Toggle Theme">${isDark ? "☀️" : "🌙"}</button>
            </div>
        </div>

        <div id="urgentTickerContainer" class="urgent-bar"><div id="urgentTicker" class="ticker-track"></div></div>

        <div class="overlay" id="menuOverlay" onclick="toggleMenu()"></div>
        <div class="sidebar" id="sidebarMenu">
            <div class="sidebar-header">
                <div class="sidebar-user">
                    <span class="co">${dept.name.toUpperCase()}</span>
                    <span class="u-email" id="sidebarUserEmail">Loading session...</span>
                </div>
                <button type="button" class="close-btn" onclick="toggleMenu()" title="Close">&times;</button>
            </div>
            <div class="sidebar-dept-card">
                <span class="sidebar-dept-badge" id="sidebarDeptBadge">ACTIVE: ${dept.code}</span>
                <button type="button" id="sidebarDeptBtn" class="sidebar-dept-btn" style="display:none; margin-top:8px;" onclick="switchDepartment('${otherDept.id}')">
                    <span>Switch to ${otherDept.name}</span><span>&rarr;</span>
                </button>
            </div>
            ${sidebarItemsHtml}
            <div class="menu-input-group" style="margin-top:4px;">
                <label>Daily Report Date</label>
                <input type="date" id="reportDate" value="${today}">
            </div>
            <button type="button" class="nav-item" onclick="dailyPDFFixed()">Daily Production PDF</button>
            <button type="button" class="nav-item" onclick="pendingOrdersPDF()">Work in Progress PDF</button>
            <div class="menu-input-group" style="margin-top:4px;">
                <label>Monthly Export</label>
                <input type="month" id="reportMonth" value="${curMonth}">
            </div>
            <button type="button" class="nav-item" onclick="monthlyPDF()">Monthly Performance PDF</button>
            <button type="button" class="nav-item" onclick="exportToExcel(event)">Monthly Excel Backup</button>
            <div class="menu-divider"></div>
            <div class="nav-section-label">Administration</div>
            <button type="button" class="nav-item" onclick="if(typeof openLogoManager==='function') openLogoManager();">Print Sticker Logos</button>
            <a href="archive.html" class="nav-item ${pageId === "archive" ? "active-page" : ""}">Archived Orders</a>
            <a href="admin.html" class="nav-item ${pageId === "admin" ? "active-page" : ""}" style="background:#0f172a; color:#fff; font-weight:800; margin-top:6px;">Admin Panel</a>
            <a href="super-admin.html" id="superAdminNavLink" class="nav-item hide" style="background:#4c1d95; color:#fff; font-weight:800; margin-top:4px;">Super Admin Console</a>
            <button type="button" class="nav-item" onclick="logout()" style="color:#dc2626; font-weight:800; margin-top:4px;">Sign Out</button>
        </div>

        <nav class="bottom-nav">
            <a href="index.html" class="bnav-item ${pageId === "orders" ? "active-page" : ""}">Orders</a>
            <a href="update.html" class="bnav-item ${pageId === "update" ? "active-page" : ""}">Update</a>
            <a href="pending.html" class="bnav-item ${pageId === "pending" ? "active-page" : ""}">WIP</a>
            <a href="breakage.html" class="bnav-item ${pageId === "breakage" ? "active-page" : ""}">Breakage</a>
            <a href="reports.html" class="bnav-item ${pageId === "reports" ? "active-page" : ""}">Reports</a>
        </nav>

        <div class="dev-footer"></div>
    `;
    document.body.insertAdjacentHTML("afterbegin", shellHTML);

    if (isCut) {
        document.querySelectorAll(".page-hero h2, .page-hero .subtitle").forEach(el => {
            if (el.getAttribute("data-no-dept-rewrite") === "1") return;
            var t = el.innerHTML;
            if (/Tempering|Furnace/i.test(t)) {
                el.innerHTML = t.replace(/Tempering Department/gi, "Cutting Department")
                                .replace(/Tempering/gi, "Cutting")
                                .replace(/Furnace/gi, "Cutting Line");
            }
        });
    }

    var initializedForUid = null;
    auth.onAuthStateChanged(user => {
        if (!user) { window.location.replace("login.html"); return; }
        if (initializedForUid === user.uid) return;
        initializedForUid = user.uid;

        db.ref("users/" + user.uid).once("value").then(async snap => {
            var ud = snap.val();
            var isSA = false;
            try { isSA = (await db.ref("super_admins/" + user.uid).once("value")).val() === true; } catch (e) {}

            var activeCompanyId = (ud && ud.status === "approved" && ud.companyId) ? ud.companyId : null;
            var saSelectedCid = "";
            try { saSelectedCid = (localStorage.getItem("erp_saCompanyId") || "").trim(); } catch (e) {}

            if (isSA && saSelectedCid) {
                activeCompanyId = saSelectedCid;
            }

            if (!activeCompanyId) {
                if (isSA) {
                    window.location.replace("super-admin.html");
                    return;
                }
                await auth.signOut();
                window.location.replace("login.html");
                return;
            }

            if (isSA) {
                window.isSuperAdminUser = true;
                if ($("superAdminNavLink")) $("superAdminNavLink").classList.remove("hide");
                window.currentUserProfile = Object.assign({}, ud || {}, {
                    name: (ud && ud.name) || user.displayName || "Super Admin",
                    email: (ud && ud.email) || user.email || "",
                    companyId: activeCompanyId,
                    role: "admin",
                    department: "both",
                    status: "approved"
                });
            } else {
                window.currentUserProfile = ud;
            }
            window.CURRENT_COMPANY_ID = activeCompanyId;

            var profSnap = await db.ref(companyPath("profile")).once("value");
            var profile = profSnap.val();
            if (!profile) {
                if (isSA) {
                    try { localStorage.removeItem("erp_saCompanyId"); } catch (e) {}
                    window.location.replace("super-admin.html");
                    return;
                }
                renderSubscriptionLockScreen(null);
                return;
            }

            var subValid = isSubscriptionValid(profile);
            if (!subValid && !isSA) {
                renderSubscriptionLockScreen(profile);
                return;
            }

            applyCompanyBranding(profile);
            if (isSA) injectSuperAdminBanner(profile, subValid);

            if (profile.officeEnabled === false) {
                document.querySelectorAll('[data-office-nav="1"]').forEach(el => el.remove());
            }

            var enabledDepts = getEnabledDepartments();
            var allowedDept = getUserAllowedDept(window.currentUserProfile);
            var targetDept = getActiveDept().id;
            if (!enabledDepts.includes(targetDept)) targetDept = enabledDepts[0] || "tempering";
            if (allowedDept !== "both" && targetDept !== allowedDept) targetDept = allowedDept;
            if (targetDept !== getActiveDept().id) {
                try { localStorage.setItem("erp_activeDept", targetDept); } catch (e) {}
                window.location.replace(window.location.pathname + "?dept=" + encodeURIComponent(targetDept));
                return;
            }

            if (canSwitchDepartment()) {
                if ($("deptSwitchPill")) $("deptSwitchPill").style.display = "inline-flex";
                if ($("sidebarDeptBtn")) $("sidebarDeptBtn").style.display = "flex";
            } else {
                if ($("sidebarDeptBadge")) $("sidebarDeptBadge").innerText = getActiveDept().code + " • ASSIGNED";
            }
            if ($("sidebarUserEmail")) $("sidebarUserEmail").innerText = (window.currentUserProfile.name || "User") + " • " + (window.currentUserProfile.email || user.email);
            if (typeof loadSavedLogos === "function") loadSavedLogos();

            var _masterCache = {}, _progCache = {};
            function _rebuildLiveStats() {
                if (isMasterDept()) window.liveStatsData = _masterCache;
                else {
                    var merged = {};
                    Object.keys(_masterCache).forEach(k => { merged[k] = mergeOrderForDept(_masterCache[k], _progCache[k]); });
                    window.liveStatsData = merged;
                }
                updateUrgentTicker();
                updateActiveNotifBell();
                if (typeof opts.onOrdersUpdate === "function") opts.onOrdersUpdate(window.liveStatsData);
            }

            db.ref(companyPath("workorders")).off("value");
            db.ref(companyPath("workorders")).on("value", woSnap => { _masterCache = woSnap.val() || {}; _rebuildLiveStats(); });
            if (!isMasterDept()) {
                db.ref(deptProgressPath()).off("value");
                db.ref(deptProgressPath()).on("value", pSnap => { _progCache = pSnap.val() || {}; _rebuildLiveStats(); });
            }
            if (typeof opts.onReady === "function") opts.onReady(user, window.currentUserProfile, profile);
        }).catch(err => showToast("Session error: " + err.message, "error"));
    });
}

// ===== SECURE OCR HELPERS (CALLS NETLIFY PROXY) =====
function safeParseJson(rawText) {
    let clean = String(rawText || "").replace(/```json/gi, "").replace(/```/g, "").trim();
    let start = clean.indexOf("{"), end = clean.lastIndexOf("}");
    if (start === -1 || end === -1) throw new Error("Scanner did not return valid JSON.");
    return JSON.parse(clean.substring(start, end + 1));
}

function safeParseJsonArray(rawText) {
    let clean = String(rawText || "").replace(/```json/gi, "").replace(/```/g, "").trim();
    let start = clean.indexOf("["), end = clean.lastIndexOf("]");
    if (start === -1 || end === -1) throw new Error("Scanner did not return a valid list.");
    return JSON.parse(clean.substring(start, end + 1));
}

async function callAiOcrProxy(payload, pageIndex) {
    const res = await fetch(window.AI_CONFIG.proxyUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "ocr", pageIndex: pageIndex || 0, payload: payload })
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || "OCR proxy error.");
    if (!data.candidates || !data.candidates[0] || !data.candidates[0].content) {
        throw new Error("Empty scanner response.");
    }
    return data.candidates[0].content.parts[0].text;
}

function enhanceImageForOCR(dataUrl) {
    return new Promise((resolve, reject) => {
        let img = new Image();
        img.onload = function() {
            let maxDim = 2048, scale = Math.min(1, maxDim / Math.max(img.width, img.height));
            let cvs = document.createElement("canvas");
            cvs.width = Math.round(img.width * scale);
            cvs.height = Math.round(img.height * scale);
            let ctx = cvs.getContext("2d");
            ctx.fillStyle = "#FFFFFF";
            ctx.fillRect(0, 0, cvs.width, cvs.height);
            try { ctx.filter = "contrast(1.22) brightness(1.04) saturate(0.85)"; } catch (e) {}
            ctx.drawImage(img, 0, 0, cvs.width, cvs.height);
            let outUrl = cvs.toDataURL("image/jpeg", 0.86);
            resolve({ data: outUrl.split(",")[1], mime: "image/jpeg", previewUrl: outUrl });
        };
        img.onerror = reject;
        img.src = dataUrl;
    });
}

function speakAlert(text) {
    if (!("speechSynthesis" in window)) return;
    try {
        window.speechSynthesis.cancel();
        let msg = new SpeechSynthesisUtterance(text);
        msg.lang = "en-US"; msg.rate = 0.98;
        window.speechSynthesis.speak(msg);
    } catch (e) {}
}

// ===== ORDER EDITOR, OCR & VECTOR STICKER PRINT ENGINE (FOR index.html) =====
window.lastScannedImage = "";
var slipZoom = 1, slipRot = 0;

function addRow(sn, tp, sp, h, w, q, s, p, pend, isDoubt, doubtReason, skipTotals) {
    var tb = $("tbody");
    if (!tb) return null;
    sn = (sn !== undefined && sn !== null) ? sn : "";
    tp = (tp || "DRAWING").toUpperCase();
    sp = sp || "";
    h = (h !== undefined && h !== null) ? h : "";
    w = (w !== undefined && w !== null) ? w : "";
    q = (q !== undefined && q !== null) ? q : "";
    s = s || "0.000";
    p = (p !== undefined && p !== null && p !== "") ? p : 0;
    pend = (pend !== undefined && pend !== null && pend !== "") ? pend : Math.max(0, (parseInt(q) || 0) - (parseInt(p) || 0));

    var tr = document.createElement("tr");
    if (isDoubt) tr.classList.add("doubt-row");
    var doubtAlert = isDoubt ? `<div class="doubt-pill">${sanitize(doubtReason || "Check Size")}</div>` : "";
    var isDraw = tp.includes("DRAW") ? "selected" : "";
    var isBlock = tp.includes("BLOC") ? "selected" : "";
    var isTemp = tp.includes("TEMP") ? "selected" : "";
    if (!isDraw && !isBlock && !isTemp) isDraw = "selected";

    tr.innerHTML = `
        <td><input class="sn" value="${sanitize(sn)}" style="font-weight:800; color:#dc2626; width:48px;"></td>
        <td><select class="tp" style="color:var(--primary-light); font-weight:700; padding:5px; font-size:12.5px;">
            <option value="DRAWING" ${isDraw}>DRAWING</option>
            <option value="BLOCK" ${isBlock}>BLOCK</option>
            <option value="TEMPLATE" ${isTemp}>TEMPLATE</option>
        </select></td>
        <td><input class="sp" value="${sanitize(sp)}"></td>
        <td><input type="number" class="h" oninput="calc(this)" value="${h}" onclick="this.closest('tr').classList.remove('doubt-row')">${doubtAlert}</td>
        <td><input type="number" class="w" oninput="calc(this)" value="${w}" onclick="this.closest('tr').classList.remove('doubt-row')"></td>
        <td><input type="number" class="q" oninput="calc(this)" value="${q}"></td>
        <td><input class="s readonly-bg" readonly value="${s}"></td>
        <td class="prod-cell">
            <input type="number" class="p" oninput="calc(this)" value="${p}" style="background:rgba(37,99,235,0.08); width:54px;">
            <button type="button" class="quick-fill" onclick="fillFull(this)" title="Fill Max">Max</button>
        </td>
        <td><input class="pd readonly-bg" readonly value="${pend}"></td>
        <td><div style="display:flex; gap:4px; justify-content:center;">
            <button type="button" class="blue" style="padding:5px 7px; font-size:11px; width:auto;" onclick="splitSection(this)" title="Split Group">Split</button>
            <button type="button" class="red" style="padding:5px 8px; font-size:11px; width:auto;" onclick="this.closest('tr').remove(); totals();" title="Remove">&times;</button>
        </div></td>`;
    tb.appendChild(tr);
    if (!skipTotals) totals();
    return tr;
}

function createHeaderRow(title, readonly) {
    let tr = document.createElement("tr");
    tr.className = "is-header";
    tr.innerHTML = `<td colspan="10" style="background:var(--primary); padding:5px;">
        <div style="display:flex; justify-content:space-between; align-items:center; padding:0 6px;">
            <div style="width:28px;"></div>
            <input value="${sanitize(title)}" ${readonly ? "readonly" : ""} style="background:transparent; color:#fff; font-weight:800; text-align:center; border:none; flex:1; font-size:14px;" onkeyup="updateHeaderGroup(this)">
            ${readonly ? '<div style="width:28px;"></div>' : '<button type="button" onclick="removeHeader(this)" class="red" style="padding:3px 10px; font-size:12px; width:auto;">&times;</button>'}
        </div></td>`;
    return tr;
}

function createSubtotalRow(title) {
    let tr = document.createElement("tr");
    tr.className = "is-subtotal";
    tr.innerHTML = `<td colspan="5" style="background:rgba(37,99,235,0.09); text-align:right; font-weight:800; color:var(--primary-light);">${sanitize(title)} TOTAL:</td>
        <td class="sub-q" style="background:rgba(37,99,235,0.09); font-weight:800; color:var(--primary-light);">0</td>
        <td class="sub-s" style="background:rgba(37,99,235,0.09); font-weight:800; color:var(--primary-light);">0.000</td>
        <td colspan="3" style="background:rgba(37,99,235,0.09);"></td>`;
    return tr;
}

async function splitSection(btn) {
    let tr = btn.closest("tr");
    let oldSpec = (tr.querySelector(".sp").value || "PREVIOUS").trim().toUpperCase();
    let newSpec = await erpPrompt("Enter new glass specification heading:", "8MM CLEAR TOUGHENED GLASS", "Split Group");
    if (!newSpec || !newSpec.trim()) return;
    newSpec = newSpec.trim().toUpperCase();
    let curr = tr;
    while (curr) {
        if (!curr.classList.contains("is-header") && !curr.classList.contains("is-subtotal")) {
            let spIn = curr.querySelector(".sp");
            if (spIn) spIn.value = newSpec;
        }
        curr = curr.nextElementSibling;
    }
    tr.parentNode.insertBefore(createSubtotalRow(oldSpec), tr);
    tr.parentNode.insertBefore(createHeaderRow(newSpec, false), tr);
    totals();
}

function removeHeader(btn) {
    let headTr = btn.closest("tr"), prev = headTr.previousElementSibling;
    if (prev && prev.classList.contains("is-subtotal")) prev.remove();
    headTr.remove();
    totals();
}

function updateHeaderGroup(inp) {
    let newName = inp.value.trim().toUpperCase();
    let curr = inp.closest("tr").nextElementSibling;
    while (curr && !curr.classList.contains("is-header")) {
        if (!curr.classList.contains("is-subtotal")) { let sp = curr.querySelector(".sp"); if (sp) sp.value = newName; }
        else curr.children[0].innerText = newName + " TOTAL:";
        curr = curr.nextElementSibling;
    }
}

function fillFull(btn) {
    var tr = btn.closest("tr");
    tr.querySelector(".p").value = parseInt(tr.querySelector(".q").value) || 0;
    calc(tr.querySelector(".p"));
}

let totalsTimeout;
function calc(el) {
    var tr = el.closest("tr");
    var h = parseFloat(tr.querySelector(".h").value) || 0,
        w = parseFloat(tr.querySelector(".w").value) || 0,
        q = parseInt(tr.querySelector(".q").value) || 0,
        p = parseInt(tr.querySelector(".p").value) || 0;
    if (p > q) { p = q; tr.querySelector(".p").value = q; showToast("Produced quantity cannot exceed order quantity.", "warn"); }
    if (p < 0) { p = 0; tr.querySelector(".p").value = 0; }
    tr.querySelector(".s").value = ((h * w * q) / 1000000).toFixed(3);
    tr.querySelector(".pd").value = Math.max(0, q - p);
    clearTimeout(totalsTimeout);
    totalsTimeout = setTimeout(totals, 160);
}

function totals() {
    if (!$("tQty")) return;
    var tq = 0, ts = 0, tp = 0, td = 0, secQ = 0, secS = 0;
    document.querySelectorAll("#tbody tr").forEach(r => {
        if (r.classList.contains("is-header")) { secQ = 0; secS = 0; }
        else if (r.classList.contains("is-subtotal")) {
            let sqEl = r.querySelector(".sub-q"), ssEl = r.querySelector(".sub-s");
            if (sqEl) sqEl.innerText = secQ;
            if (ssEl) ssEl.innerText = secS.toFixed(3);
        } else if (r.querySelector(".q")) {
            var q = parseInt(r.querySelector(".q").value) || 0, s = parseFloat(r.querySelector(".s").value) || 0;
            var p = parseInt(r.querySelector(".p").value) || 0, d = parseInt(r.querySelector(".pd").value) || 0;
            secQ += q; secS += s; tq += q; ts += s; tp += p; td += d;
        }
    });
    $("tQty").innerText = tq; $("tSqm").innerText = ts.toFixed(3);
    $("tProd").innerText = tp; $("tPend").innerText = td;
    $("tLoads").innerText = ts > 0 ? (ts / EFFECTIVE_BED_AREA).toFixed(1) : "0.0";
}

async function markAllComplete() {
    if (!(await erpConfirm("Mark all items as 100% produced?", "Complete All"))) return;
    document.querySelectorAll("#tbody tr:not(.is-header):not(.is-subtotal)").forEach(r => {
        if (!r.querySelector(".q")) return;
        var q = parseInt(r.querySelector(".q").value) || 0;
        if (q > 0) { r.querySelector(".p").value = q; r.querySelector(".pd").value = 0; }
    });
    totals();
    showToast("All rows marked complete. Click Save Order to persist.", "info");
}

function clearForm() {
    $("woNo").value = ""; $("woNo").removeAttribute("data-loaded"); $("woNo").removeAttribute("data-orig-date");
    $("customer").value = ""; $("poNo").value = ""; $("tbody").innerHTML = "";
    window.lastScannedImage = "";
    if ($("btnPreviewSlip")) $("btnPreviewSlip").classList.add("hide");
    if ($("ocrClearBefore")) $("ocrClearBefore").checked = true;
    addRow();
}

function openSlipPreview() {
    if (!window.lastScannedImage) return showToast("No scanned image available.", "warn");
    slipZoom = 1; slipRot = 0;
    $("slipPreviewImg").src = window.lastScannedImage;
    $("slipPreviewImg").style.transform = "scale(1) rotate(0deg)";
    $("slipPreviewModal").style.display = "flex";
}
function closeSlipPreview() { $("slipPreviewModal").style.display = "none"; }
function zoomSlip(delta) { slipZoom = Math.max(0.5, Math.min(3.5, slipZoom + delta)); $("slipPreviewImg").style.transform = `scale(${slipZoom}) rotate(${slipRot}deg)`; }
function rotateSlip() { slipRot = (slipRot + 90) % 360; $("slipPreviewImg").style.transform = `scale(${slipZoom}) rotate(${slipRot}deg)`; }

function processImageWithOCR(ev) {
    var files = ev.target.files;
    if (!files || !files.length) return;
    if ($("ocrClearBefore").checked) {
        $("tbody").innerHTML = ""; $("woNo").value = ""; $("woNo").removeAttribute("data-loaded"); $("woNo").removeAttribute("data-orig-date");
        $("customer").value = ""; $("poNo").value = "";
    }
    var st = $("aiStatus"), btnGrp = $("ocrBtnGroup");
    btnGrp.classList.add("hide");
    st.style.display = "block";
    st.style.background = "rgba(37,99,235,0.1)";
    st.style.color = "var(--primary-light)";
    st.innerText = `Scanning ${files.length} file(s)...`;

    var isPDFUpload = false;
    var filePromises = Array.from(files).map(file => new Promise((resolve, reject) => {
        var r = new FileReader();
        r.onload = e => {
            if (file.type === "application/pdf") { isPDFUpload = true; resolve({ data: e.target.result.split(",")[1], mime: "application/pdf", previewUrl: "" }); }
            else enhanceImageForOCR(e.target.result).then(resolve).catch(reject);
        };
        r.onerror = reject; r.readAsDataURL(file);
    }));

    Promise.all(filePromises).then(processedFiles => {
        if (!isPDFUpload && processedFiles[0] && processedFiles[0].previewUrl) {
            window.lastScannedImage = processedFiles[0].previewUrl;
            $("btnPreviewSlip").classList.remove("hide");
        }
        const ocrPrompt = {
            text: `You are a precision industrial OCR engine for a glass processing ERP. Extract every glass item row from this work order sheet.
RULES:
1. Read left-to-right, top-to-bottom in exact row order.
2. Never confuse serial number (S.No.) with quantity (QTY).
3. Detect glass specification headings (e.g., "5MM CLEAR TOUGHENED") and apply to all rows below until the next heading.
4. Dimensions H and W must be integer millimeters (mm).
5. If any row is unclear, set "doubt": true and explain in "doubt_reason".
6. Extract printed bottom summary "sheet_total_qty" (integer or 0).
7. Detect type: "DRAWING", "BLOCK", or "TEMPLATE".
8. Output ONLY valid JSON:
{"woNo":"","customer":"","poNo":"","sheet_total_qty":0,"items":[{"sn":"1","type":"DRAWING","spec":"5MM CLEAR TOUGHENED","h":1200,"w":600,"q":2,"doubt":false,"doubt_reason":""}]}`
        };

        return Promise.all(processedFiles.map((f, idx) =>
            callAiOcrProxy({
                contents: [{ parts: [ocrPrompt, { inline_data: { mime_type: f.mime, data: f.data } }] }],
                generationConfig: { responseMimeType: "application/json", temperature: 0.05 }
            }, idx).then(safeParseJson)
        )).then(allPages => ({ allPages, processedFiles }));
    }).then(({ allPages, processedFiles }) => {
        let printedSheetTotal = 0, allItems = [];
        allPages.forEach(data => {
            if (data.woNo && !$("woNo").value) $("woNo").value = String(data.woNo).trim();
            if (data.customer && !$("customer").value) $("customer").value = String(data.customer).replace(/customer\s*name|party\s*name|details|:/gi, "").trim();
            if (data.poNo && !$("poNo").value) $("poNo").value = String(data.poNo).trim();
            if (parseInt(data.sheet_total_qty) > 0) printedSheetTotal += parseInt(data.sheet_total_qty);
            if (Array.isArray(data.items)) allItems = allItems.concat(data.items);
        });
        if (!allItems.length) throw new Error("No glass items detected.");

        let lastSpec = "GENERAL GLASS";
        let firstValid = allItems.find(it => it.spec && it.spec.toUpperCase() !== "UNKNOWN" && it.spec.trim() !== "");
        if (firstValid) lastSpec = firstValid.spec.toUpperCase().trim();
        allItems.forEach(it => {
            let sp = (it.spec || "").toUpperCase().trim();
            if (!sp || sp === "UNKNOWN") it.spec = lastSpec; else { lastSpec = sp; it.spec = sp; }
        });

        let grouped = {};
        allItems.forEach(it => { if (!grouped[it.spec]) grouped[it.spec] = []; grouped[it.spec].push(it); });
        for (let th in grouped) {
            let exH = Array.from(document.querySelectorAll(".is-header input")).find(inp => inp.value.toUpperCase() === th);
            let targetNode = null;
            if (exH) {
                let curr = exH.closest("tr").nextElementSibling;
                while (curr && !curr.classList.contains("is-subtotal")) curr = curr.nextElementSibling;
                targetNode = curr;
            } else {
                $("tbody").appendChild(createHeaderRow(th, false));
                targetNode = createSubtotalRow(th);
                $("tbody").appendChild(targetNode);
            }
            grouped[th].forEach(it => {
                let h = parseInt(it.h) || 0, w = parseInt(it.w) || 0, q = parseInt(it.q) || parseInt(it.qty) || 1;
                let isDoubt = Boolean(it.doubt), reason = it.doubt_reason || "";
                if (h < 100 || w < 100 || h > 4250 || w > 4250) { isDoubt = true; reason = reason || "Check Size"; }
                if (q > 300) { isDoubt = true; reason = reason || "High Qty"; }
                let row = addRow(it.sn, it.type, th, h, w, q, ((h * w * q) / 1000000).toFixed(3), 0, q, isDoubt, reason, true);
                $("tbody").insertBefore(row, targetNode);
            });
        }

        document.querySelectorAll("#tbody tr:not(.is-header):not(.is-subtotal)").forEach(r => {
            if ((parseFloat(r.querySelector(".h").value) || 0) === 0 && (parseFloat(r.querySelector(".w").value) || 0) === 0 && !r.querySelector(".sn").value) r.remove();
        });
        totals();
        $("ocrClearBefore").checked = false;
        btnGrp.classList.remove("hide"); ev.target.value = "";

        let rows = document.querySelectorAll("#tbody tr:not(.is-header):not(.is-subtotal)");
        let totalQtyScanned = 0, doubtSNs = [], missingSNs = [], duplicateSNs = [], seenBySpec = {};
        rows.forEach(r => {
            let sn = parseInt(r.querySelector(".sn").value) || 0, sp = (r.querySelector(".sp").value || "").toUpperCase(), q = parseInt(r.querySelector(".q").value) || 0;
            totalQtyScanned += q;
            if (r.classList.contains("doubt-row")) doubtSNs.push(sn || "?");
            if (sn > 0) {
                if (!seenBySpec[sp]) seenBySpec[sp] = [];
                if (seenBySpec[sp].includes(sn)) duplicateSNs.push(`${sp.substring(0, 8)} #${sn}`);
                seenBySpec[sp].push(sn);
            }
        });
        for (let sp in seenBySpec) {
            let arr = [...new Set(seenBySpec[sp])].sort((a, b) => a - b);
            for (let i = 1; i < arr.length; i++) {
                if (arr[i] > arr[i - 1] + 1 && arr[i] - arr[i - 1] <= 5) {
                    for (let m = arr[i - 1] + 1; m < arr[i]; m++) missingSNs.push(m);
                }
            }
        }
        let alerts = [];
        if (printedSheetTotal > 0 && printedSheetTotal !== totalQtyScanned) alerts.push(`<b>Total Qty Mismatch:</b> Slip shows <b>${printedSheetTotal}</b> vs scanned <b>${totalQtyScanned} Pcs</b>`);
        if (duplicateSNs.length) alerts.push(`<b>Duplicate S.No.:</b> ${duplicateSNs.join(", ")}`);
        if (missingSNs.length) alerts.push(`<b>Missing S.No.:</b> ${missingSNs.join(", ")}`);
        if (doubtSNs.length) alerts.push(`<b>Review highlighted rows:</b> S.No. ${doubtSNs.join(", ")}`);

        if (alerts.length) {
            st.style.background = "rgba(220,38,38,0.12)"; st.style.color = "#dc2626";
            st.innerHTML = `<b>Verification Alert (${totalQtyScanned} Pcs):</b><br>` + alerts.join("<br>");
            speakAlert("Scan complete with verification alerts. Please review highlighted rows.");
        } else {
            st.style.background = "rgba(22,163,74,0.12)"; st.style.color = "#15803d";
            st.innerText = `Scan complete: ${totalQtyScanned} Pcs (${rows.length} items)` + (printedSheetTotal ? " • Sheet total matched." : "");
            speakAlert(`Scan complete. ${totalQtyScanned} pieces detected.`);
        }
        if (!isPDFUpload) runSecondaryQtyAudit(processedFiles, totalQtyScanned);
    }).catch(err => {
        st.style.background = "rgba(220,38,38,0.12)"; st.style.color = "#dc2626";
        st.innerText = "OCR Error: " + err.message;
        btnGrp.classList.remove("hide"); ev.target.value = "";
    });
}

async function runSecondaryQtyAudit(processedFiles, primaryQty) {
    try {
        const messages = [{
            role: "user",
            content: [
                { type: "text", text: 'Count the exact sum of the QTY column across these glass order sheet image(s). Return ONLY JSON: {"total_qty": number}' },
                ...processedFiles.map(f => ({ type: "image_url", image_url: { url: "data:image/jpeg;base64," + f.data } }))
            ]
        }];
        const res = await fetch(window.AI_CONFIG.proxyUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mode: "audit", messages: messages })
        });
        const data = await res.json();
        if (!data || data.skipped || !data.content) return;
        const auditQty = parseInt(safeParseJson(data.content).total_qty) || 0;
        if (auditQty <= 0) return;
        if (auditQty === primaryQty) {
            $("aiStatus").style.background = "rgba(22,163,74,0.15)"; $("aiStatus").style.color = "#15803d";
            $("aiStatus").innerText = `Double-verified: Primary & ${data.auditor} matched (${auditQty} Pcs).`;
        } else {
            $("aiStatus").innerHTML += `<br><b>Audit difference:</b> Primary=${primaryQty} vs ${sanitize(data.auditor)}=${auditQty}. Verify using View Scanned Slip.`;
        }
    } catch (e) {}
}

function saveOrder(event) {
    var btn = event.target, orig = btn.innerText;
    var wo = $("woNo").value.trim(), cust = $("customer").value.trim(), po = $("poNo").value.trim();
    if (!wo) return showToast("W.O. No. is required.", "error");
    var baseWo = wo;

    async function attemptSave(currentWo, suffixCode) {
        var testWo = suffixCode >= 65 ? (baseWo + "-" + String.fromCharCode(suffixCode)) : currentWo;
        var testKey = sanitizeKey(testWo);
        var snap = await db.ref(companyPath("workorders/" + testKey)).once("value");
        var d = snap.val();
        if (d && $("woNo").getAttribute("data-loaded") !== "true") {
            if ((d.customer || "") === cust && (d.poNo || "") === po) {
                if (!(await erpConfirm(`Order ${testWo} already exists. Update this record?`, "Duplicate Order"))) return;
                finalizeSave(testWo, testKey, d.date);
            } else {
                var nextCode = suffixCode < 65 ? 65 : suffixCode + 1;
                if (nextCode > 90) return showToast("Duplicate suffix limit reached.", "error");
                attemptSave(baseWo, nextCode);
            }
        } else {
            if (suffixCode >= 65) {
                if (!(await erpConfirm(`W.O. No. ${baseWo} belongs to another customer. Save as ${testWo}?`, "Rename Order"))) return;
                $("woNo").value = testWo;
            }
            var preservedDate = $("woNo").getAttribute("data-orig-date") || (d && d.date) || getLocalDate();
            finalizeSave(testWo, testKey, preservedDate);
        }
    }

    function finalizeSave(finalWo, finalKey, orderDate) {
        var items = [], hasSizeError = false;
        document.querySelectorAll("#tbody tr:not(.is-header):not(.is-subtotal)").forEach(r => {
            if (!r.querySelector(".q")) return;
            var qVal = parseInt(r.querySelector(".q").value) || 0;
            if (qVal > 0) {
                var hVal = parseFloat(r.querySelector(".h").value) || 0, wVal = parseFloat(r.querySelector(".w").value) || 0;
                if (hVal <= 0 || wVal <= 0) { hasSizeError = true; r.classList.add("doubt-row"); }
                var pVal = parseInt(r.querySelector(".p").value) || 0;
                items.push({
                    sn: r.querySelector(".sn").value, type: r.querySelector(".tp").value.toUpperCase(),
                    spec: r.querySelector(".sp").value.toUpperCase(), h: hVal, w: wVal, qty: qVal,
                    sqm: ((hVal * wVal * qVal) / 1000000).toFixed(3), prod: pVal, pend: Math.max(0, qVal - pVal)
                });
            }
        });
        if (hasSizeError) return showToast("Enter valid height and width for all rows.", "error");
        if (!items.length) return showToast("Order table is empty.", "error");

        btn.innerText = "Saving..."; btn.disabled = true;
        totals();
        var tQ = parseInt($("tQty").innerText) || 0;
        $("woNo").setAttribute("data-loaded", "true");
        $("woNo").setAttribute("data-orig-date", orderDate || getLocalDate());

        var masterRef = db.ref(companyPath("workorders/" + finalKey));
        masterRef.once("value").then(async mSnap => {
            var existingMaster = mSnap.val();
            var existingItems = existingMaster ? (Array.isArray(existingMaster.items) ? existingMaster.items : Object.values(existingMaster.items || {})) : [];
            var masterItems = items.map((it, idx) => {
                if (isMasterDept()) return it;
                var oldIt = existingItems[idx] || null;
                var oldP = oldIt ? Math.min(it.qty, Math.max(0, parseInt(oldIt.prod) || 0)) : 0;
                return Object.assign({}, it, { prod: oldP, pend: Math.max(0, it.qty - oldP) });
            });
            var mProd = masterItems.reduce((s, x) => s + (parseInt(x.prod) || 0), 0);
            var mPend = Math.max(0, tQ - mProd);
            var mStat = (existingMaster && existingMaster.status === "Dispatched" && !isMasterDept())
                ? "Dispatched"
                : (mProd > 0 ? (mPend <= 0 ? "Completed" : "In Progress") : "Pending");

            await masterRef.set({
                woNo: finalWo, customer: cust, poNo: po, date: orderDate || getLocalDate(),
                items: masterItems, totalQty: tQ, totalSqm: $("tSqm").innerText,
                produced: mProd, pending: mPend, status: mStat, lastUpdated: Date.now()
            });

            if (!isMasterDept()) {
                var itemProds = {};
                items.forEach((it, idx) => { if (it.prod > 0) itemProds[idx] = it.prod; });
                await db.ref(deptProgressPath(finalKey)).update({ itemProds: itemProds, lastUpdated: Date.now() });
            }

            if ($("ocrClearBefore")) $("ocrClearBefore").checked = true;
            syncLoadMonitoringForDate(getLocalDate());
            if (orderDate && orderDate !== getLocalDate()) syncLoadMonitoringForDate(orderDate);
            showToast(existingMaster ? `Order ${finalWo} updated.` : `Order ${finalWo} created.`, "success");
            btn.innerText = orig; btn.disabled = false;
        }).catch(err => { showToast("Save error: " + err.message, "error"); btn.innerText = orig; btn.disabled = false; });
    }
    attemptSave(baseWo, 0);
}

function loadOrder(id, callback, fromArchive) {
    var loader = fromArchive
        ? db.ref(deptPath("archived_workorders/" + sanitizeKey(id))).once("value").then(s => s.val())
        : fetchSingleMergedOrder(sanitizeKey(id));
    loader.then(d => {
        if (!d) return showToast("Order not found: " + id, "error");
        $("woNo").value = d.woNo;
        $("woNo").setAttribute("data-loaded", "true");
        $("woNo").setAttribute("data-orig-date", d.date || getLocalDate());
        $("customer").value = d.customer || "";
        $("poNo").value = d.poNo || "";
        $("tbody").innerHTML = "";
        let groups = {}, itemsArr = Array.isArray(d.items) ? d.items : Object.values(d.items || {});
        itemsArr.forEach(it => { let th = (it.spec || "UNKNOWN").toUpperCase(); if (!groups[th]) groups[th] = []; groups[th].push(it); });
        for (let th in groups) {
            $("tbody").appendChild(createHeaderRow(fromArchive ? th + " (ARCHIVED)" : th, Boolean(fromArchive)));
            groups[th].forEach(it => addRow(it.sn, it.type, it.spec, it.h, it.w, it.qty, it.sqm, it.prod, it.pend, false, "", true));
            $("tbody").appendChild(createSubtotalRow(th));
        }
        totals();
        if ($("orderEditorBox")) $("orderEditorBox").scrollIntoView({ behavior: "smooth" });
        if (typeof callback === "function") callback();
    });
}

async function deleteOrder() {
    var wo = $("woNo").value.trim();
    if (!wo || $("woNo").getAttribute("data-loaded") !== "true") return showToast("Load an order first.", "warn");
    var woKey = sanitizeKey(wo);
    if (!isMasterDept()) {
        if (await erpConfirm(`Reset ${getActiveDept().shortName} progress for order ${wo} to 0? Master order stays intact.`, "Reset Department Progress")) {
            db.ref(deptProgressPath(woKey)).remove().then(() => { showToast("Department progress reset.", "success"); loadOrder(wo); });
        }
        return;
    }
    if (await erpConfirm(`Permanently delete order ${wo} across all departments?`, "Delete Master Order")) {
        db.ref(companyPath("workorders/" + woKey)).remove().then(() => { showToast("Order deleted.", "success"); clearForm(); });
    }
}

// ===== VECTOR PDF & HD THERMAL STICKER PRINT ENGINE =====
const CODE39_MAP = {
    "0":"nnnwwnwnn","1":"wnnwnnnnw","2":"nnwwnnnnw","3":"wnwwnnnnn","4":"nnnwwnnnw",
    "5":"wnnwwnnnn","6":"nnwwwnnnn","7":"nnnwnnwnw","8":"wnnwnnwnn","9":"nnwwnnwnn",
    "A":"wnnnnwnnw","B":"nnwnnwnnw","C":"wnwnnwnnn","D":"nnnnwwnnw","E":"wnnnwwnnn",
    "F":"nnwnwwnnn","G":"nnnnnwwnw","H":"wnnnnwwnn","I":"nnwnnwwnn","J":"nnnnwwwnn",
    "K":"wnnnnnnww","L":"nnwnnnnww","M":"wnwnnnnwn","N":"nnnnwnnww","O":"wnnnwnnwn",
    "P":"nnwnwnnwn","Q":"nnnnnnwww","R":"wnnnnnwwn","S":"nnwnnnwwn","T":"nnnnwnwwn",
    "U":"wwnnnnnnw","V":"nwwnnnnnw","W":"wwwnnnnnn","X":"nwnnwnnnw","Y":"wwnnwnnnn",
    "Z":"nwwnwnnnn","-":"nwnnnnwnw",".":"wwnnnnwnn"," ":"nwwnnnwnn","*":"nwnnwnwnn",
    "$":"nwnwnwnnn","/":"nwnwnnnwn","+":"nwnnnwnwn","%":"nnnwnwnwn"
};

function encodeCode39Bars(rawText) {
    var clean = "*" + String(rawText || "").toUpperCase().replace(/[^0-9A-Z\-\. \$\/\+%]/g, "-") + "*";
    var bars = [];
    for (var i = 0; i < clean.length; i++) {
        var pat = CODE39_MAP[clean[i]];
        if (!pat) continue;
        for (var j = 0; j < 9; j++) bars.push({ isBar: j % 2 === 0, w: pat[j] === "w" ? 2.5 : 1 });
        if (i < clean.length - 1) bars.push({ isBar: false, w: 1 });
    }
    return bars;
}

function buildCode39SVG(text, heightPx) {
    var bars = encodeCode39Bars(text), totalUnits = bars.reduce((s, b) => s + b.w, 0) || 1, x = 0, rects = "";
    bars.forEach(b => { if (b.isBar) rects += `<rect x="${x}" y="0" width="${b.w}" height="${heightPx}" fill="#000"/>`; x += b.w; });
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalUnits} ${heightPx}" preserveAspectRatio="none" style="width:100%; height:${heightPx}px; display:block; shape-rendering:crispEdges;">${rects}</svg>`;
}

function drawCode39OnPDF(doc, text, x, y, maxW, h) {
    var bars = encodeCode39Bars(text), totalUnits = bars.reduce((s, b) => s + b.w, 0) || 1, unitW = maxW / totalUnits, cx = x;
    doc.setFillColor(0, 0, 0);
    bars.forEach(b => { if (b.isBar) doc.rect(cx, y, b.w * unitW, h, "F"); cx += b.w * unitW; });
}

function getOrderTableItems() {
    var items = [];
    document.querySelectorAll("#tbody tr:not(.is-header):not(.is-subtotal)").forEach(r => {
        if (!r.querySelector(".q")) return;
        var q = parseInt(r.querySelector(".q").value) || 0;
        if (q > 0) items.push({
            sn: String(r.querySelector(".sn").value || "").trim(),
            tp: String(r.querySelector(".tp").value || "DRAWING").trim().toUpperCase(),
            sp: String(r.querySelector(".sp").value || "").trim().toUpperCase(),
            h: String(r.querySelector(".h").value || "").trim(),
            w: String(r.querySelector(".w").value || "").trim(),
            q: q
        });
    });
    return items;
}

function parseSnFilter(filterStr) {
    var set = new Set();
    String(filterStr || "").split(",").forEach(part => {
        part = part.trim();
        if (!part) return;
        if (part.includes("-")) {
            var rng = part.split("-").map(x => parseInt(x.trim(), 10));
            if (!isNaN(rng[0]) && !isNaN(rng[1]) && rng[1] >= rng[0]) {
                for (var n = rng[0]; n <= Math.min(rng[1], rng[0] + 500); n++) set.add(String(n));
            }
        } else set.add(part);
    });
    return set;
}

function loadStickerPrefs() {
    try { return JSON.parse(localStorage.getItem(companyStorageKey("stickerPrefs")) || "{}"); } catch (e) { return {}; }
}
function saveStickerPrefs(prefs) {
    try { localStorage.setItem(companyStorageKey("stickerPrefs"), JSON.stringify(prefs)); } catch (e) {}
}

function printStickers() {
    var wo = $("woNo").value.trim();
    if (!wo || $("woNo").getAttribute("data-loaded") !== "true") return showToast("Load or save an order first.", "warn");
    var items = getOrderTableItems();
    if (!items.length) return showToast("No glass items available to print.", "error");
    if ($("smartPrintModal")) $("smartPrintModal").remove();

    var party = $("customer").value.trim() || "";
    var pi = $("poNo").value.trim() || "N/A";
    var compTitle = String((window.COMPANY_PROFILE && window.COMPANY_PROFILE.name) || "GLASS ERP").toUpperCase();
    var prefs = loadStickerPrefs();
    var pW = prefs.w || 75, pH = prefs.h || 38, pMode = prefs.mode || "pdf_print";
    var pScale = prefs.fontScale || 100, pOffX = prefs.offX || 0, pOffY = prefs.offY || 0;
    var pBold = prefs.boldness || "bold", pPieceCount = prefs.pieceCounter === true, pShowDate = prefs.showDate === true, pShowBarcode = prefs.showBarcode === true;

    var overlay = document.createElement("div");
    overlay.id = "smartPrintModal";
    overlay.className = "sticker-modal-backdrop";
    overlay.innerHTML = `
        <div class="sticker-modal-box">
            <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1.5px solid var(--border); padding-bottom:12px; margin-bottom:16px; gap:10px;">
                <div>
                    <h3 style="margin:0; font-size:18px; font-weight:900; color:var(--primary-light);">Print Thermal Stickers</h3>
                    <div style="font-size:12px; color:var(--muted); margin-top:2px;">Crisp Vector Output for Industrial Label Printers</div>
                </div>
                <button type="button" class="close-btn" id="pm_close_x">&times;</button>
            </div>
            <div class="sticker-modal-grid">
                <div>
                    <div class="row" style="margin-bottom:6px;">
                        <div class="col">
                            <label class="field-label">Output Mode</label>
                            <select id="pm_mode">
                                <option value="pdf_print" ${pMode === "pdf_print" ? "selected" : ""}>Vector PDF (Print)</option>
                                <option value="pdf_download" ${pMode === "pdf_download" ? "selected" : ""}>Vector PDF (Download)</option>
                                <option value="html_hd" ${pMode === "html_hd" ? "selected" : ""}>Browser Print</option>
                            </select>
                        </div>
                    </div>
                    <div class="row" style="margin-bottom:6px;">
                        <div class="col">
                            <label class="field-label">Label Preset</label>
                            <select id="pm_preset">
                                <option value="75x38" ${pW == 75 && pH == 38 ? "selected" : ""}>75 &times; 38 mm</option>
                                <option value="100x50" ${pW == 100 && pH == 50 ? "selected" : ""}>100 &times; 50 mm</option>
                                <option value="75x50" ${pW == 75 && pH == 50 ? "selected" : ""}>75 &times; 50 mm</option>
                                <option value="50x25" ${pW == 50 && pH == 25 ? "selected" : ""}>50 &times; 25 mm</option>
                                <option value="custom" ${!["75x38","100x50","75x50","50x25"].includes(pW+"x"+pH) ? "selected" : ""}>Custom Size</option>
                            </select>
                        </div>
                        <div class="col" style="max-width:95px;"><label class="field-label">Width (mm)</label><input type="number" id="pm_width" value="${pW}" min="35" max="150"></div>
                        <div class="col" style="max-width:95px;"><label class="field-label">Height (mm)</label><input type="number" id="pm_height" value="${pH}" min="20" max="120"></div>
                    </div>
                    <div class="row" style="margin-bottom:6px;">
                        <div class="col"><label class="field-label">Customer Name</label><input type="text" id="pm_party" value="${sanitize(party)}"></div>
                    </div>
                    <div class="row" style="margin-bottom:6px;">
                        <div class="col">
                            <label class="field-label">Print Scope</label>
                            <select id="pm_scope">
                                <option value="all">Full Quantity</option>
                                <option value="one_each">One per Serial No.</option>
                                <option value="custom_sn">Selected S.No. Range</option>
                            </select>
                        </div>
                        <div class="col hide" id="pm_sn_wrap"><label class="field-label">S.No. Filter</label><input type="text" id="pm_sn_filter" placeholder="e.g., 1, 2, 5-8"></div>
                    </div>
                    <div class="sticker-toggle-row">
                        <label class="sticker-check"><input type="checkbox" id="pm_piece_counter" ${pPieceCount ? "checked" : ""}> Piece # (1/N)</label>
                        <label class="sticker-check"><input type="checkbox" id="pm_show_date" ${pShowDate ? "checked" : ""}> Print Date</label>
                        <label class="sticker-check"><input type="checkbox" id="pm_show_barcode" ${pShowBarcode ? "checked" : ""}> Barcode</label>
                    </div>
                    <div class="row" style="margin-top:6px;">
                        <div class="col"><label class="field-label">Font Weight</label>
                            <select id="pm_bold">
                                <option value="bold" ${pBold === "bold" ? "selected" : ""}>Bold</option>
                                <option value="extra" ${pBold === "extra" ? "selected" : ""}>Extra Bold</option>
                                <option value="normal" ${pBold === "normal" ? "selected" : ""}>Normal</option>
                            </select>
                        </div>
                        <div class="col"><label class="field-label">Scale (%)</label><input type="number" id="pm_scale" value="${pScale}" min="80" max="125" step="5"></div>
                        <div class="col"><label class="field-label">Offset X (mm)</label><input type="number" id="pm_offx" value="${pOffX}" min="-5" max="5" step="0.5"></div>
                        <div class="col"><label class="field-label">Offset Y (mm)</label><input type="number" id="pm_offy" value="${pOffY}" min="-5" max="5" step="0.5"></div>
                    </div>
                </div>
                <div>
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                        <span class="field-label" style="margin:0;">Preview (S.No. ${sanitize(items[0].sn)})</span>
                        <span class="pill pill-purple" id="pm_total_badge">0 Stickers</span>
                    </div>
                    <div class="sticker-preview-stage"><div id="pm_live_preview" class="sticker-paper"></div></div>
                    <div style="font-size:11.5px; color:var(--muted); margin-top:10px; background:var(--surface-2); padding:9px 11px; border-radius:10px; border:1px solid var(--border); line-height:1.45;">
                        Tip: Set printer scale to <b>Actual Size / 100%</b>. Upload high-contrast logos via Sidebar &rarr; Print Sticker Logos.
                    </div>
                </div>
            </div>
            <div style="display:flex; justify-content:flex-end; gap:10px; margin-top:18px; padding-top:14px; border-top:1px solid var(--border); flex-wrap:wrap;">
                <button type="button" class="gray btn-sm" id="pm_cancel" style="padding:10px 18px;">Cancel</button>
                <button type="button" class="green btn-sm" id="pm_print" style="padding:10px 22px;">Generate Stickers</button>
            </div>
        </div>`;
    document.body.appendChild(overlay);

    function collectConfig() {
        var stW = Math.max(35, parseFloat($("pm_width").value) || 75), stH = Math.max(20, parseFloat($("pm_height").value) || 38);
        var scope = $("pm_scope").value, snSet = scope === "custom_sn" ? parseSnFilter($("pm_sn_filter").value) : null;
        var filtered = items.filter(it => !snSet || snSet.size === 0 || snSet.has(it.sn));
        var totalStickers = filtered.reduce((s, it) => s + (scope === "one_each" ? 1 : it.q), 0);
        return {
            compTitle, wo, pi, party: $("pm_party").value.trim(), stW, stH, mode: $("pm_mode").value,
            scope, filteredItems: filtered, totalStickers,
            fontScale: Math.max(80, Math.min(125, parseFloat($("pm_scale").value) || 100)) / 100,
            offX: parseFloat($("pm_offx").value) || 0, offY: parseFloat($("pm_offy").value) || 0,
            boldness: $("pm_bold").value || "bold", pieceCounter: $("pm_piece_counter").checked,
            showDate: $("pm_show_date").checked, showBarcode: $("pm_show_barcode").checked
        };
    }

    function updatePreview() {
        var cfg = collectConfig();
        $("pm_sn_wrap").classList.toggle("hide", cfg.scope !== "custom_sn");
        $("pm_total_badge").innerText = cfg.totalStickers + " Stickers";
        var sample = cfg.filteredItems[0] || items[0], box = $("pm_live_preview");
        var pxPerMm = Math.min(3.8, 280 / cfg.stW), prevW = Math.round(cfg.stW * pxPerMm), prevH = Math.round(cfg.stH * pxPerMm);
        var sf = Math.min(cfg.stW / 75, cfg.stH / 38) * cfg.fontScale * (pxPerMm / 3.78), logoH = Math.max(13, Math.round(18 * sf));
        var logos = window.companyLogos || {};
        var sgHtml = logos.sg ? `<img src="${logos.sg}" style="height:${logoH}px;width:auto;image-rendering:pixelated;">` : "";
        var isiHtml = logos.isi ? `<img src="${logos.isi}" style="height:${logoH}px;width:auto;margin-right:4px;image-rendering:pixelated;">` : "";
        var ambaHtml = logos.amba ? `<img src="${logos.amba}" style="height:${Math.round(logoH * 0.72)}px;width:auto;image-rendering:pixelated;">` : "";
        var fw = cfg.boldness === "normal" ? "500" : (cfg.boldness === "bold" ? "700" : "900");
        var spText = sample.sp.length > 30 ? sample.sp.substring(0, 30) : sample.sp;
        var qtyDisp = cfg.pieceCounter ? `1/${sample.q}` : `${sample.q}`;
        var dateHtml = cfg.showDate ? `<span style="font-size:${(8.2 * sf).toFixed(1)}px; font-weight:${fw};">${getLocalDate()}</span>` : "";
        var bcHtml = cfg.showBarcode ? `<div style="margin-top:2px; padding:0 4px;">${buildCode39SVG(cfg.wo + "-" + sample.sn, Math.max(11, Math.round(13 * sf)))}</div>` : "";
        var rowFs = ((cfg.showBarcode ? 9.4 : 10.6) * sf).toFixed(1);

        box.style.width = prevW + "px"; box.style.height = prevH + "px";
        box.style.padding = `${Math.max(3, Math.round(2.5 * sf))}px ${Math.max(4, Math.round(4 * sf))}px ${Math.max(3, Math.round(2.5 * sf))}px ${Math.max(10, Math.round(12 * sf))}px`;
        box.innerHTML = `<div style="display:flex; flex-direction:column; height:100%; justify-content:space-between; color:#000;">
            <div style="display:flex; align-items:center; justify-content:space-between; border-bottom:1.5px solid #000; padding-bottom:2px; gap:4px;">
                <div style="display:flex; align-items:center;">${sgHtml}</div>
                <div style="font-weight:900; font-size:${(12.2 * sf).toFixed(1)}px; text-align:center; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${sanitize(cfg.compTitle)}</div>
                <div style="display:flex; align-items:center;">${isiHtml}${ambaHtml}</div>
            </div>
            <table style="width:100%; border-collapse:collapse; table-layout:fixed; color:#000; margin-top:2px; min-width:0;">
                <tr style="font-size:${rowFs}px; font-weight:${fw}; line-height:1.25;">
                    <td style="border:none;padding:0;text-align:left;width:21%;">W.O. No.</td><td style="border:none;padding:0;width:4%;">:</td><td style="border:none;padding:0;text-align:left;width:30%;overflow:hidden;white-space:nowrap;">${sanitize(cfg.wo)}</td>
                    <td style="border:none;padding:0;text-align:left;width:14%;">PI No.</td><td style="border:none;padding:0;width:4%;">:</td><td style="border:none;padding:0;text-align:left;width:27%;overflow:hidden;white-space:nowrap;">${sanitize(cfg.pi)}</td>
                </tr>
                <tr style="font-size:${rowFs}px; font-weight:${fw}; line-height:1.25;">
                    <td style="border:none;padding:0;text-align:left;">S.No.</td><td style="border:none;padding:0;">:</td><td style="border:none;padding:0;text-align:left;">${sanitize(sample.sn)}</td>
                    <td style="border:none;padding:0;text-align:left;">Type</td><td style="border:none;padding:0;">:</td><td style="border:none;padding:0;text-align:left;overflow:hidden;white-space:nowrap;">${sanitize(sample.tp)}</td>
                </tr>
                <tr style="font-size:${rowFs}px; font-weight:${fw}; line-height:1.25;">
                    <td style="border:none;padding:0;text-align:left;">Customer</td><td style="border:none;padding:0;">:</td><td colspan="4" style="border:none;padding:0;text-align:left;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;">${sanitize(cfg.party || "-")}</td>
                </tr>
                <tr style="font-size:${rowFs}px; font-weight:${fw}; line-height:1.25;">
                    <td style="border:none;padding:0;text-align:left;">Product</td><td style="border:none;padding:0;">:</td><td colspan="4" style="border:none;padding:0;text-align:left;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;">${sanitize(spText)}</td>
                </tr>
                <tr style="font-size:${rowFs}px; font-weight:${fw}; line-height:1.25;">
                    <td style="border:none;padding:0;text-align:left;">Size</td><td style="border:none;padding:0;">:</td><td style="border:none;padding:0;text-align:left;white-space:nowrap;">${sanitize(sample.h)} x ${sanitize(sample.w)}</td>
                    <td style="border:none;padding:0;text-align:left;">Qty</td><td style="border:none;padding:0;">:</td><td style="border:none;padding:0;text-align:left;white-space:nowrap;">${qtyDisp} ${dateHtml}</td>
                </tr>
            </table>
            ${bcHtml}
        </div>`;
    }

    $("pm_preset").onchange = function() {
        if (this.value !== "custom") { var p = this.value.split("x"); $("pm_width").value = p[0]; $("pm_height").value = p[1]; }
        updatePreview();
    };
    ["pm_mode","pm_width","pm_height","pm_party","pm_scope","pm_sn_filter","pm_bold","pm_piece_counter","pm_show_date","pm_show_barcode","pm_scale","pm_offx","pm_offy"].forEach(id => {
        if ($(id)) { $(id).addEventListener("input", updatePreview); $(id).addEventListener("change", updatePreview); }
    });
    $("pm_cancel").onclick = $("pm_close_x").onclick = () => overlay.remove();
    overlay.addEventListener("click", e => { if (e.target === overlay) overlay.remove(); });
    $("pm_print").onclick = function() {
        var cfg = collectConfig();
        if (!cfg.totalStickers) return showToast("No stickers match the selected filter.", "warn");
        saveStickerPrefs({ w: cfg.stW, h: cfg.stH, mode: cfg.mode, fontScale: Math.round(cfg.fontScale * 100), offX: cfg.offX, offY: cfg.offY, boldness: cfg.boldness, pieceCounter: cfg.pieceCounter, showDate: cfg.showDate, showBarcode: cfg.showBarcode });
        overlay.remove();
        if (cfg.mode === "html_hd") executeStickerPrintHTML(cfg);
        else executeStickerPrintVectorPDF(cfg, cfg.mode === "pdf_download");
    };
    updatePreview();
}

function executeStickerPrintVectorPDF(cfg, forceDownload) {
    if (!window.jspdf) return executeStickerPrintHTML(cfg);
    var preWin = null;
    if (!forceDownload) {
        preWin = window.open("", "_blank");
        if (preWin) {
            try { preWin.document.write("<html><body style='font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#0f172a;color:#fff;'><h2>Generating " + cfg.totalStickers + " Stickers...</h2></body></html>"); } catch (e) {}
        }
    }

    var stW = cfg.stW, stH = cfg.stH, orient = stW >= stH ? "l" : "p";
    var doc = new window.jspdf.jsPDF({ orientation: orient, unit: "mm", format: [stW, stH], compress: true });
    var sf = Math.min(stW / 75, stH / 38) * cfg.fontScale;
    var left = 5.5 * sf + cfg.offX, right = stW - 2.2 * sf + cfg.offX, usableW = stW - 7.7 * sf;
    var todayStr = getLocalDate(), pageIdx = 0, logos = window.companyLogos || {};

    function fitPdfText(str, maxW) {
        var s = String(str || "");
        if (doc.getTextWidth(s) <= maxW) return s;
        while (s.length > 1 && doc.getTextWidth(s + "...") > maxW) s = s.slice(0, -1);
        return s.trim() + "...";
    }

    cfg.filteredItems.forEach(item => {
        var copies = cfg.scope === "one_each" ? 1 : item.q;
        for (var i = 1; i <= copies; i++) {
            if (pageIdx > 0) doc.addPage([stW, stH], orient);
            pageIdx++;
            doc.setTextColor(0, 0, 0); doc.setDrawColor(0, 0, 0);
            var logoH = 5.4 * sf, headerTop = 1.8 * sf + cfg.offY, rightCursor = right;
            try {
                if (logos.sg) { var sp = doc.getImageProperties(logos.sg); doc.addImage(logos.sg, "PNG", left, headerTop, Math.min(12.5 * sf, logoH * (sp.width / sp.height)), logoH, "logo_sg", "NONE"); }
                if (logos.amba) { var amH = logoH * 0.68, ap = doc.getImageProperties(logos.amba), amW = Math.min(7.5 * sf, amH * (ap.width / ap.height)); rightCursor -= amW; doc.addImage(logos.amba, "PNG", rightCursor, headerTop + (logoH - amH) / 2, amW, amH, "logo_amba", "NONE"); rightCursor -= 1.8 * sf; }
                if (logos.isi) { var ip = doc.getImageProperties(logos.isi), isW = Math.min(9.5 * sf, logoH * (ip.width / ip.height)); rightCursor -= isW; doc.addImage(logos.isi, "PNG", rightCursor, headerTop, isW, logoH, "logo_isi", "NONE"); }
            } catch (e) {}

            var pdfStyle = cfg.boldness === "normal" ? "normal" : "bold";
            var isExtra = cfg.boldness === "extra", useStroke = cfg.boldness !== "normal";
            var txtOpts = useStroke ? { renderingMode: "fillThenStroke", charSpace: (isExtra ? 0.14 : 0.10) * sf } : { charSpace: 0.08 * sf };
            if (useStroke) doc.setLineWidth((isExtra ? 0.085 : 0.045) * sf);

            doc.setFont("helvetica", "bold"); doc.setFontSize(10.8 * sf);
            doc.text(fitPdfText(cfg.compTitle, usableW * 0.56), left + usableW * 0.44, headerTop + logoH * 0.78, Object.assign({ align: "center" }, txtOpts));
            var line1Y = headerTop + logoH + 1.0 * sf;
            doc.setLineWidth(0.35); doc.line(left, line1Y, right, line1Y);

            var rowStep = (cfg.showBarcode ? 4.05 : 5.05) * sf;
            doc.setFont("helvetica", pdfStyle); doc.setFontSize((cfg.showBarcode ? 7.4 : 8.2) * sf);
            if (useStroke) doc.setLineWidth((isExtra ? 0.08 : 0.04) * sf);

            var c1L = left, c1C = left + usableW * 0.22, c1V = left + usableW * 0.248;
            var c2L = left + usableW * 0.565, c2C = left + usableW * 0.705, c2V = left + usableW * 0.732;
            var y = line1Y + rowStep * 0.88;

            doc.text("W.O. No.", c1L, y, txtOpts); doc.text(":", c1C, y, Object.assign({ align: "center" }, txtOpts)); doc.text(fitPdfText(cfg.wo, usableW * 0.30), c1V, y, txtOpts);
            doc.text("PI No.", c2L, y, txtOpts); doc.text(":", c2C, y, Object.assign({ align: "center" }, txtOpts)); doc.text(fitPdfText(cfg.pi, usableW * 0.26), c2V, y, txtOpts);

            y += rowStep;
            doc.text("S.No.", c1L, y, txtOpts); doc.text(":", c1C, y, Object.assign({ align: "center" }, txtOpts)); doc.text(fitPdfText(item.sn, usableW * 0.30), c1V, y, txtOpts);
            doc.text("Type", c2L, y, txtOpts); doc.text(":", c2C, y, Object.assign({ align: "center" }, txtOpts)); doc.text(fitPdfText(item.tp, usableW * 0.26), c2V, y, txtOpts);

            y += rowStep;
            doc.text("Customer", c1L, y, txtOpts); doc.text(":", c1C, y, Object.assign({ align: "center" }, txtOpts)); doc.text(fitPdfText(cfg.party || "-", usableW * 0.74), c1V, y, txtOpts);

            y += rowStep;
            doc.text("Product", c1L, y, txtOpts); doc.text(":", c1C, y, Object.assign({ align: "center" }, txtOpts)); doc.text(fitPdfText(item.sp, usableW * 0.74), c1V, y, txtOpts);

            y += rowStep;
            var qtyTxt = cfg.pieceCounter ? `${i}/${item.q}` : `${item.q}`;
            doc.text("Size", c1L, y, txtOpts); doc.text(":", c1C, y, Object.assign({ align: "center" }, txtOpts)); doc.text(fitPdfText(`${item.h} x ${item.w}`, usableW * 0.30), c1V, y, txtOpts);
            doc.text("Qty", c2L, y, txtOpts); doc.text(":", c2C, y, Object.assign({ align: "center" }, txtOpts)); doc.text(fitPdfText(qtyTxt + (cfg.showDate ? ("  " + todayStr) : ""), usableW * 0.26), c2V, y, txtOpts);

            if (cfg.showBarcode) {
                var bcY = y + 1.1 * sf, bcH = Math.max(3.6 * sf, stH - 1.8 * sf - bcY + cfg.offY);
                drawCode39OnPDF(doc, cfg.wo + "-" + item.sn, left + usableW * 0.08, bcY, usableW * 0.84, Math.min(4.6 * sf, bcH));
            }
        }
    });

    if (forceDownload) {
        doc.save(`${getCompanyFilePrefix()}_Stickers_${sanitizeKey(cfg.wo)}_${stW}x${stH}mm.pdf`);
        showToast(`${pageIdx} sticker PDF downloaded.`, "success");
        return;
    }
    doc.autoPrint();
    var blobUrl = doc.output("bloburl");
    if (preWin && !preWin.closed) { preWin.location.href = blobUrl; showToast(`${pageIdx} vector stickers ready.`, "success"); }
    else {
        var w = window.open(blobUrl, "_blank");
        if (!w) { doc.save(`${getCompanyFilePrefix()}_Stickers_${sanitizeKey(cfg.wo)}_${stW}x${stH}mm.pdf`); showToast("Popup blocked — PDF downloaded instead.", "warn"); }
    }
}

function executeStickerPrintHTML(cfg) {
    var stW = cfg.stW, stH = cfg.stH, sf = Math.min(stW / 75, stH / 38) * cfg.fontScale;
    var printWin = window.open("", "", "width=820,height=620");
    if (!printWin) return showToast("Popup blocked. Allow popups or select Vector PDF mode.", "error");
    var logos = window.companyLogos || {}, todayStr = getLocalDate(), totalStickers = 0;
    var hFw = cfg.boldness === "normal" ? "500" : (cfg.boldness === "bold" ? "700" : "800");
    var logoH = (5.4 * sf).toFixed(2) + "mm", ambaH = (3.7 * sf).toFixed(2) + "mm";
    var sgHtml = logos.sg ? `<img src="${logos.sg}" style="height:${logoH}; width:auto;">` : "";
    var isiHtml = logos.isi ? `<img src="${logos.isi}" style="height:${logoH}; width:auto; margin-right:1.6mm;">` : "";
    var ambaHtml = logos.amba ? `<img src="${logos.amba}" style="height:${ambaH}; width:auto;">` : "";

    var ht = [`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Stickers - ${sanitize(cfg.wo)}</title><style>
        @page { margin: 0; size: ${stW}mm ${stH}mm; }
        html, body { margin:0; padding:0; background:#fff; color:#000 !important; font-family:Arial,Helvetica,sans-serif; width:${stW}mm; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
        .card { width:${stW}mm; height:${stH}mm; box-sizing:border-box; padding:${(1.8 * sf + cfg.offY).toFixed(2)}mm ${(2.2 * sf).toFixed(2)}mm ${(1.6 * sf).toFixed(2)}mm ${(5.5 * sf + cfg.offX).toFixed(2)}mm; overflow:hidden; page-break-after:always; break-after:page; display:flex; flex-direction:column; justify-content:space-between; }
        .card:last-child { page-break-after:auto; break-after:auto; }
        .hd { display:flex; align-items:center; justify-content:space-between; border-bottom:0.35mm solid #000; padding-bottom:0.8mm; font-weight:800; }
        .hd img { image-rendering:pixelated; display:block; }
        .tb { width:100%; border-collapse:collapse; table-layout:fixed; }
        .tb td { border:none; font-weight:${hFw}; line-height:1.22; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; padding:0.2mm 0; font-size:${((cfg.showBarcode ? 7.6 : 8.6) * sf).toFixed(1)}pt; }
        .ft { display:flex; justify-content:space-between; font-weight:${hFw}; font-size:${((cfg.showBarcode ? 7.8 : 8.8) * sf).toFixed(1)}pt; padding:0.2mm 1.5mm; }
        </style></head><body>`];

    cfg.filteredItems.forEach(item => {
        var copies = cfg.scope === "one_each" ? 1 : item.q;
        var spText = item.sp.length > 30 ? item.sp.substring(0, 30) : item.sp;
        for (var i = 1; i <= copies; i++) {
            totalStickers++;
            var qtyTxt = cfg.pieceCounter ? `${i}/${item.q}` : `${item.q}`;
            var bcHtml = cfg.showBarcode ? `<div style="padding:0.4mm 3mm 0;">${buildCode39SVG(cfg.wo + "-" + item.sn, Math.round(13 * sf))}</div>` : "";
            var dtHtml = cfg.showDate ? `<span style="font-size:${(6.8 * sf).toFixed(1)}pt;">${todayStr}</span>` : "";
            ht.push(`<div class="card"><div class="hd"><div>${sgHtml}</div><div style="flex:1;text-align:center;font-size:${(10.8 * sf).toFixed(1)}pt;">${sanitize(cfg.compTitle)}</div><div style="display:flex;align-items:center;">${isiHtml}${ambaHtml}</div></div>
                <table class="tb">
                    <tr><td style="width:21%;">W.O. No.</td><td style="width:4%;text-align:center;">:</td><td style="width:30%;">${sanitize(cfg.wo)}</td><td style="width:14%;">PI No.</td><td style="width:4%;text-align:center;">:</td><td style="width:27%;">${sanitize(cfg.pi)}</td></tr>
                    <tr><td>S.No.</td><td style="text-align:center;">:</td><td>${sanitize(item.sn)}</td><td>Type</td><td style="text-align:center;">:</td><td>${sanitize(item.tp)}</td></tr>
                    <tr><td>Customer</td><td style="text-align:center;">:</td><td colspan="4">${sanitize(cfg.party || "-")}</td></tr>
                    <tr><td>Product</td><td style="text-align:center;">:</td><td colspan="4">${sanitize(spText)}</td></tr>
                </table>
                <div class="ft"><span>Size: ${sanitize(item.h)} x ${sanitize(item.w)}</span>${dtHtml}<span>Qty: ${qtyTxt}</span></div>${bcHtml}</div>`);
        }
    });
    ht.push(`<script>window.onload=function(){setTimeout(function(){window.print();window.close();},${Math.min(4000, 900 + totalStickers * 6)});};</script></body></html>`);
    printWin.document.write(ht.join(""));
    printWin.document.close();
}

function sharePrintLink() {
    var wo = $("woNo").value.trim();
    if (!wo || $("woNo").getAttribute("data-loaded") !== "true") return showToast("Load an order first.", "warn");
    var url = window.location.href.split("?")[0] + "?print=" + encodeURIComponent(sanitizeKey(wo)) + "&dept=" + encodeURIComponent(getActiveDept().id);
    window.open("https://wa.me/?text=" + encodeURIComponent(`*${window.COMPANY_PROFILE.name} — STICKER PRINT*\n\n${url}`), "_blank");
}

// ===== EXECUTIVE PDF DESIGN ENGINE =====
function drawExecutivePDFHeader(doc, reportTitle, subtitleLeft, subtitleRight) {
    var dept = getActiveDept(), p = window.COMPANY_PROFILE || {}, isCut = dept.id === "cutting";
    var pW = doc.internal.pageSize.getWidth();
    doc.setFillColor(isCut ? 2 : 11, isCut ? 44 : 37, isCut ? 34 : 69); doc.rect(0, 0, pW, 28, "F");
    doc.setFillColor(isCut ? 16 : 14, isCut ? 185 : 165, isCut ? 129 : 233); doc.rect(0, 28, pW, 1.8, "F");

    doc.setFont("helvetica", "bold"); doc.setTextColor(255, 255, 255); doc.setFontSize(17);
    doc.text(String(p.name || "GLASS ERP").toUpperCase(), 14, 12.5);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.2); doc.setTextColor(isCut ? 167 : 191, isCut ? 243 : 219, isCut ? 208 : 254);
    doc.text(getDeptPdfHeaderLine(dept), 14, 19);
    if (p.adminName) doc.text("Operations Lead: " + p.adminName, 14, 24.5);

    doc.setFont("helvetica", "bold"); doc.setFontSize(11.5); doc.setTextColor(255, 255, 255);
    doc.text(reportTitle, pW - 14, 13, { align: "right" });
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.2); doc.setTextColor(226, 232, 240);
    doc.text("Generated: " + getISTTimestamp(), pW - 14, 20, { align: "right" });

    doc.setFillColor(241, 245, 249); doc.rect(14, 33, pW - 28, 8.5, "F");
    doc.setDrawColor(203, 213, 225); doc.setLineWidth(0.3); doc.rect(14, 33, pW - 28, 8.5, "S");
    doc.setFont("helvetica", "bold"); doc.setFontSize(8.5); doc.setTextColor(15, 23, 42);
    doc.text(subtitleLeft || "", 17, 38.5);
    if (subtitleRight) { doc.setTextColor(15, 76, 129); doc.text(subtitleRight, pW - 17, 38.5, { align: "right" }); }
    return 46;
}

function drawExecutiveKPICards(doc, startY, cards) {
    var pW = doc.internal.pageSize.getWidth(), margin = 14, gap = 4, cardH = 18;
    var cardW = (pW - margin * 2 - gap * (cards.length - 1)) / cards.length;
    cards.forEach((c, i) => {
        var x = margin + i * (cardW + gap), accent = c.color || [15, 76, 129];
        doc.setFillColor(248, 250, 252); doc.setDrawColor(203, 213, 225); doc.setLineWidth(0.35);
        doc.roundedRect(x, startY, cardW, cardH, 2.5, 2.5, "FD");
        doc.setFillColor(accent[0], accent[1], accent[2]); doc.rect(x, startY, cardW, 2.2, "F");
        doc.setFont("helvetica", "bold"); doc.setFontSize(7.2); doc.setTextColor(100, 116, 139);
        doc.text(String(c.label).toUpperCase(), x + cardW / 2, startY + 7, { align: "center" });
        doc.setFontSize(11.5); doc.setTextColor(accent[0], accent[1], accent[2]);
        doc.text(String(c.value), x + cardW / 2, startY + 14.5, { align: "center" });
    });
    return startY + cardH + 7;
}

function drawExecutivePDFFooter(doc, includeSignatures) {
    var pageCount = doc.internal.getNumberOfPages(), pW = doc.internal.pageSize.getWidth(), pH = doc.internal.pageSize.getHeight();
    var compName = (window.COMPANY_PROFILE && window.COMPANY_PROFILE.name) || "GLASS ERP";
    var signLabel = (window.COMPANY_PROFILE && window.COMPANY_PROFILE.signatory) || "Authorized Signatory";

    if (includeSignatures) {
        doc.setPage(pageCount);
        var lastY = (doc.lastAutoTable ? doc.lastAutoTable.finalY : 120) + 18;
        if (lastY > pH - 26) { doc.addPage(); pageCount = doc.internal.getNumberOfPages(); lastY = 35; }
        doc.setDrawColor(148, 163, 184); doc.setLineWidth(0.35);
        doc.line(14, lastY, 68, lastY); doc.line(pW / 2 - 27, lastY, pW / 2 + 27, lastY); doc.line(pW - 68, lastY, pW - 14, lastY);
        doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.setTextColor(71, 85, 105);
        doc.text(isCuttingDept() ? "Cutting Operator" : "Furnace Operator", 41, lastY + 4.5, { align: "center" });
        doc.text("QC / Dispatch Supervisor", pW / 2, lastY + 4.5, { align: "center" });
        doc.text(signLabel, pW - 41, lastY + 4.5, { align: "center" });
    }
    for (var i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setDrawColor(226, 232, 240); doc.setLineWidth(0.3); doc.line(14, pH - 12, pW - 14, pH - 12);
        doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(100, 116, 139);
        doc.text(`${compName} • ${getActiveDept().name} (${getActiveDept().code}) • Confidential`, 14, pH - 7);
        doc.text("Page " + i + " of " + pageCount, pW - 14, pH - 7, { align: "right" });
    }
}

// ===== REPORT EXPORTS =====
async function dailyPDFFixed(customDate) {
    const selDate = customDate || ($("reportDate") && $("reportDate").value) || getLocalDate();
    if (!window.jspdf) return showToast("PDF library not loaded.", "error");
    const doc = new window.jspdf.jsPDF("p", "mm", "a4");
    let pRows = [], gQty = 0, gSqm = 0, gTotalPend = 0, thicknessSummary = {};
    try {
        const [prodSnap, allWOs, breakSnap] = await Promise.all([
            db.ref(deptPath("daily_production/" + selDate)).once("value"),
            fetchMergedWorkOrders(),
            db.ref(deptPath("breakage")).once("value")
        ]);
        const activeWOs = prodSnap.val() || {};
        let savedHours = 0;
        Object.keys(activeWOs).forEach(k => {
            let q = parseInt(activeWOs[k].qty) || 0, s = parseFloat(activeWOs[k].sTotal) || 0;
            if (s === 0 && activeWOs[k].itemDetails && allWOs[k]) {
                let logs = Array.isArray(activeWOs[k].itemDetails) ? activeWOs[k].itemDetails : Object.values(activeWOs[k].itemDetails);
                let items = Array.isArray(allWOs[k].items) ? allWOs[k].items : Object.values(allWOs[k].items || {});
                logs.forEach(l => {
                    let it = items.find((x, i) => (l.idx !== undefined ? i === l.idx : String(x.sn).trim() === String(l.sn).trim()));
                    if (it) s += ((parseFloat(it.h) || 0) * (parseFloat(it.w) || 0) * (parseInt(l.qToday) || 0)) / 1000000;
                });
            }
            gQty += q; gSqm += s;
            if (parseFloat(activeWOs[k].hours) > savedHours) savedHours = parseFloat(activeWOs[k].hours);
        });

        let printedDailyKeys = {}, activeOrderCount = 0;
        Object.keys(allWOs).forEach(key => {
            const d = allWOs[key], items = Array.isArray(d.items) ? d.items : Object.values(d.items || {});
            if (d.status !== "Completed" && d.status !== "Dispatched") items.forEach(it => { gTotalPend += Math.max(0, (parseInt(it.qty) || 0) - (parseInt(it.prod) || 0)); });
            const dailyKey = activeWOs[key] ? key : (activeWOs[d.woNo] ? d.woNo : null);
            if (!dailyKey || printedDailyKeys[dailyKey]) return;
            let logs = activeWOs[dailyKey].itemDetails ? (Array.isArray(activeWOs[dailyKey].itemDetails) ? activeWOs[dailyKey].itemDetails : Object.values(activeWOs[dailyKey].itemDetails)) : [];
            let qtyByIdx = {}, qtyBySn = {};
            logs.forEach(l => { let qT = parseInt(l.qToday) || 0; if (l.idx !== undefined) qtyByIdx[l.idx] = (qtyByIdx[l.idx] || 0) + qT; else { let s = String(l.sn).trim(); qtyBySn[s] = (qtyBySn[s] || 0) + qT; } });
            let itemsToPrint = [], orderDone = 0, orderSqm = 0;
            items.forEach((it, idx) => {
                let take = qtyByIdx[idx] || 0;
                if (!take && qtyBySn[String(it.sn).trim()]) { take = Math.min(qtyBySn[String(it.sn).trim()], parseInt(it.qty) || 0); qtyBySn[String(it.sn).trim()] -= take; }
                if (take > 0) {
                    let rowSqm = ((parseFloat(it.h) || 0) * (parseFloat(it.w) || 0) * take) / 1000000;
                    orderDone += take; orderSqm += rowSqm;
                    itemsToPrint.push([it.sn, it.type || "DRAWING", it.spec || "-", `${it.h} x ${it.w}`, it.qty, take, rowSqm.toFixed(3), Math.max(0, (parseInt(it.qty) || 0) - (parseInt(it.prod) || 0))]);
                    let m = (it.spec || "").toUpperCase().match(/(\d+(?:\.\d+)?)\s*MM/), th = m ? m[1] + " MM" : "OTHER";
                    if (!thicknessSummary[th]) thicknessSummary[th] = { qty: 0, sqm: 0 };
                    thicknessSummary[th].qty += take; thicknessSummary[th].sqm += rowSqm;
                }
            });
            if (itemsToPrint.length) {
                printedDailyKeys[dailyKey] = true; activeOrderCount++;
                pRows.push([{ content: `W.O. No.: ${d.woNo}  |  Customer: ${d.customer || "N/A"}  |  PI No.: ${d.poNo || "N/A"}  |  Produced: ${orderDone} Pcs (${orderSqm.toFixed(3)} SQM)`, colSpan: 8, styles: { fillColor: [219, 234, 254], fontStyle: "bold", textColor: [11, 37, 69], halign: "left" } }]);
                itemsToPrint.forEach(r => pRows.push(r));
            }
        });

        let bRows = [], bTotQty = 0, bTotSqm = 0;
        breakSnap.forEach(bc => {
            let bd = bc.val();
            if (bd && bd.date === selDate) {
                let bq = parseInt(bd.qty) || 0, bsq = parseFloat(bd.sqm) || (((parseFloat(bd.h) || 0) * (parseFloat(bd.w) || 0) * bq) / 1000000);
                bTotQty += bq; bTotSqm += bsq;
                bRows.push([bd.wo || "-", bd.shift || "Day", `${bd.h} x ${bd.w}`, bd.th || "-", bq, bsq.toFixed(3), bd.reason + (bd.remark ? " (" + bd.remark + ")" : "")]);
            }
        });

        if (!pRows.length && !bRows.length) return showToast("No production or breakage records for " + selDate, "warn");
        let estLoadsNum = gSqm > 0 ? (gSqm / EFFECTIVE_BED_AREA) : 0;
        let brkRate = (gQty + bTotQty) > 0 ? ((bTotQty / (gQty + bTotQty)) * 100).toFixed(2) + "%" : "0.00%";
        let curY = drawExecutivePDFHeader(doc, getActiveDept().shortName.toUpperCase() + " DAILY PRODUCTION REPORT", "Date: " + selDate + "   |   Orders: " + activeOrderCount, "Hours: " + savedHours + " Hrs   |   Avg: " + (savedHours > 0 ? (gSqm / savedHours).toFixed(2) : "0.00") + " SQM/Hr");
        curY = drawExecutiveKPICards(doc, curY, [
            { label: "Produced Qty", value: gQty + " Pcs", color: [22, 163, 74] },
            { label: "Produced Area", value: gSqm.toFixed(2) + " SQM", color: [15, 76, 129] },
            { label: "Est. Loads", value: estLoadsNum.toFixed(1), color: [234, 88, 12] },
            { label: "Breakage Rate", value: `${bTotQty} (${brkRate})`, color: [220, 38, 38] },
            { label: "Total Pending", value: gTotalPend + " Pcs", color: [124, 58, 237] }
        ]);
        if (pRows.length) {
            doc.autoTable({ startY: curY, head: [["S.No.", "Type", "Glass Specification", "Size (mm)", "Order Qty", "Produced", "SQM", "Pending"]], body: pRows, theme: "grid", headStyles: { fillColor: [11, 37, 69], textColor: [255, 255, 255], fontSize: 8.5, halign: "center" }, styles: { fontSize: 8, cellPadding: 2.4, halign: "center", valign: "middle" }, columnStyles: { 2: { halign: "left" }, 5: { fontStyle: "bold", textColor: [22, 163, 74] }, 7: { fontStyle: "bold", textColor: [220, 38, 38] } } });
            curY = doc.lastAutoTable.finalY + 9;
        }
        if (curY > 238) { doc.addPage(); curY = 20; }
        doc.setFont("helvetica", "bold"); doc.setFontSize(10.5); doc.setTextColor(11, 37, 69);
        doc.text(isCuttingDept() ? "CUTTING LINE EFFICIENCY" : "FURNACE EFFICIENCY", 14, curY);
        doc.autoTable({ startY: curY + 3, head: [["Working Hours", "Total SQM", "Avg SQM / Hr", "Est. Loads", "Avg SQM / Load", "Yield %"]], body: [[savedHours + " Hrs", gSqm.toFixed(3), savedHours > 0 ? (gSqm / savedHours).toFixed(3) : "0.000", estLoadsNum.toFixed(1), estLoadsNum > 0 ? (gSqm / estLoadsNum).toFixed(3) : "0.000", (gQty + bTotQty) > 0 ? ((gQty / (gQty + bTotQty)) * 100).toFixed(2) + "%" : "100.00%"]], theme: "grid", headStyles: { fillColor: [234, 88, 12], halign: "center", fontSize: 8.5 }, bodyStyles: { halign: "center", fontStyle: "bold", fontSize: 8.5 } });
        curY = doc.lastAutoTable.finalY + 9;
        let tRows = Object.keys(thicknessSummary).sort((a, b) => parseFloat(a) - parseFloat(b)).map(th => [th, thicknessSummary[th].qty + " Pcs", thicknessSummary[th].sqm.toFixed(3) + " SQM", (thicknessSummary[th].sqm / EFFECTIVE_BED_AREA).toFixed(1), gSqm > 0 ? ((thicknessSummary[th].sqm / gSqm) * 100).toFixed(1) + "%" : "0%"]);
        if (tRows.length) {
            if (curY > 238) { doc.addPage(); curY = 20; }
            doc.setFont("helvetica", "bold"); doc.setFontSize(10.5); doc.setTextColor(124, 58, 237); doc.text("THICKNESS-WISE SUMMARY", 14, curY);
            doc.autoTable({ startY: curY + 3, head: [["Thickness", "Produced Pcs", "Area (SQM)", "Est. Loads", "Share %"]], body: tRows, theme: "grid", headStyles: { fillColor: [124, 58, 237], halign: "center", fontSize: 8.5 }, bodyStyles: { halign: "center", fontStyle: "bold", fontSize: 8.5 } });
            curY = doc.lastAutoTable.finalY + 9;
        }
        if (bRows.length) {
            if (curY > 235) { doc.addPage(); curY = 20; }
            doc.setFont("helvetica", "bold"); doc.setFontSize(10.5); doc.setTextColor(220, 38, 38); doc.text(`BREAKAGE DETAILS (${bTotQty} Pcs | ${bTotSqm.toFixed(3)} SQM)`, 14, curY);
            doc.autoTable({ startY: curY + 3, head: [["W.O. No.", "Shift", "Size (mm)", "Thickness", "Qty", "SQM", "Reason"]], body: bRows, theme: "grid", headStyles: { fillColor: [220, 38, 38], halign: "center", fontSize: 8.5 }, styles: { fontSize: 8, halign: "center" }, columnStyles: { 6: { halign: "left" } } });
        }
        drawExecutivePDFFooter(doc, true);
        doc.save(`${getCompanyFilePrefix()}_${getActiveDept().filePrefix}_Daily_Report_${selDate}.pdf`);
        showToast("Daily production PDF downloaded.", "success");
    } catch (e) { showToast("PDF error: " + e.message, "error"); }
}

function pendingOrdersPDF() {
    if (!window.jspdf) return showToast("PDF library not loaded.", "error");
    var doc = new window.jspdf.jsPDF("l", "mm", "a4"), rows = [], totPend = 0, totPendSqm = 0, lateCount = 0, today = getLocalDate();
    fetchMergedWorkOrders().then(allWOs => {
        Object.keys(allWOs).forEach(k => {
            var d = allWOs[k], tQ = parseInt(d.totalQty) || 0, pr = parseInt(d.produced) || 0, pd = Math.max(0, tQ - pr);
            if (pd > 0 && pr > 0 && d.status !== "Dispatched") {
                var pendSqm = 0;
                (Array.isArray(d.items) ? d.items : Object.values(d.items || {})).forEach(it => {
                    var ip = Math.max(0, (parseInt(it.qty) || 0) - (parseInt(it.prod) || 0));
                    pendSqm += ((parseFloat(it.h) || 0) * (parseFloat(it.w) || 0) * ip) / 1000000;
                });
                var age = getOrderAgeDays(d.date);
                if (age >= 3) lateCount++;
                totPend += pd; totPendSqm += pendSqm;
                rows.push([d.woNo, d.customer || "N/A", d.poNo || "-", d.date, age + " d", tQ, pr, pd, pendSqm.toFixed(3), age >= 3 ? "OVERDUE" : d.status]);
            }
        });
        rows.sort((a, b) => new Date(a[3]) - new Date(b[3]));
        if (!rows.length) return showToast("No work in progress orders found.", "info");
        var curY = drawExecutivePDFHeader(doc, getActiveDept().shortName.toUpperCase() + " WORK IN PROGRESS REPORT", "Date: " + today + "   |   WIP Orders: " + rows.length, "Overdue (3+ Days): " + lateCount);
        curY = drawExecutiveKPICards(doc, curY, [
            { label: "WIP Orders", value: rows.length, color: [15, 76, 129] },
            { label: "Pending Qty", value: totPend + " Pcs", color: [220, 38, 38] },
            { label: "Pending Area", value: totPendSqm.toFixed(2) + " SQM", color: [234, 88, 12] },
            { label: "Est. Loads", value: (totPendSqm / EFFECTIVE_BED_AREA).toFixed(1), color: [124, 58, 237] },
            { label: "Overdue", value: lateCount, color: [185, 28, 28] }
        ]);
        doc.autoTable({ startY: curY, head: [["W.O. No.", "Customer", "PI No.", "Order Date", "Age", "Total", "Produced", "Pending", "Pending SQM", "Status"]], body: rows, theme: "grid", headStyles: { fillColor: [185, 28, 28], halign: "center", fontSize: 8.5 }, styles: { fontSize: 8.5, halign: "center", valign: "middle" }, columnStyles: { 1: { halign: "left" }, 7: { fontStyle: "bold", textColor: [220, 38, 38] } }, didParseCell: data => { if (data.section === "body" && data.column.index === 9 && data.cell.raw === "OVERDUE") { data.cell.styles.textColor = [220, 38, 38]; data.cell.styles.fontStyle = "bold"; } } });
        drawExecutivePDFFooter(doc, true);
        doc.save(`${getCompanyFilePrefix()}_${getActiveDept().filePrefix}_WIP_Report_${today}.pdf`);
        showToast("WIP report PDF downloaded.", "success");
    });
}

async function monthlyPDF(customMonth) {
    let selMonth = customMonth || ($("reportMonth") && $("reportMonth").value) || ($("reportDate") && $("reportDate").value.substring(0, 7));
    if (!selMonth) return showToast("Select a month first.", "warn");
    if (!window.jspdf) return showToast("PDF library not loaded.", "error");
    try {
        const [prodSnap, breakSnap, allWOs] = await Promise.all([
            db.ref(deptPath("daily_production")).orderByKey().startAt(selMonth + "-01").endAt(selMonth + "-31").once("value"),
            db.ref(deptPath("breakage")).orderByChild("date").startAt(selMonth + "-01").endAt(selMonth + "-31").once("value"),
            fetchMergedWorkOrders()
        ]);
        const daily = prodSnap.val() || {}, brks = breakSnap.val() || {};
        let sum = {}, gPQ = 0, gPS = 0, gHrs = 0, gBQ = 0, workingDays = 0, peakDay = { date: "-", sqm: 0 };
        for (let dt in daily) {
            sum[dt] = { pQ: 0, pS: 0, hrs: 0, bQ: 0 };
            for (let wo in daily[dt]) {
                let q = parseInt(daily[dt][wo].qty) || 0, s = parseFloat(daily[dt][wo].sTotal) || 0;
                if (s === 0 && daily[dt][wo].itemDetails && allWOs[wo]) {
                    let logs = Array.isArray(daily[dt][wo].itemDetails) ? daily[dt][wo].itemDetails : Object.values(daily[dt][wo].itemDetails);
                    let items = Array.isArray(allWOs[wo].items) ? allWOs[wo].items : Object.values(allWOs[wo].items || {});
                    logs.forEach(l => { let it = items.find((x, i) => (l.idx !== undefined ? i === l.idx : String(x.sn).trim() === String(l.sn).trim())); if (it) s += ((parseFloat(it.h) || 0) * (parseFloat(it.w) || 0) * (parseInt(l.qToday) || 0)) / 1000000; });
                }
                sum[dt].pQ += q; sum[dt].pS += s;
                if (parseFloat(daily[dt][wo].hours) > sum[dt].hrs) sum[dt].hrs = parseFloat(daily[dt][wo].hours);
            }
            if (sum[dt].pQ > 0) workingDays++;
            if (sum[dt].pS > peakDay.sqm) peakDay = { date: dt, sqm: sum[dt].pS };
            gPQ += sum[dt].pQ; gPS += sum[dt].pS; gHrs += sum[dt].hrs;
        }
        Object.values(brks).forEach(b => { if (!b || !b.date) return; if (!sum[b.date]) sum[b.date] = { pQ: 0, pS: 0, hrs: 0, bQ: 0 }; sum[b.date].bQ += parseInt(b.qty) || 0; gBQ += parseInt(b.qty) || 0; });
        if (!Object.keys(sum).length) return showToast("No records found for " + selMonth, "warn");
        var doc = new window.jspdf.jsPDF("p", "mm", "a4"), brkPct = (gPQ + gBQ) > 0 ? ((gBQ / (gPQ + gBQ)) * 100).toFixed(2) + "%" : "0.00%";
        let curY = drawExecutivePDFHeader(doc, getActiveDept().shortName.toUpperCase() + " MONTHLY PERFORMANCE REPORT", "Month: " + selMonth + "   |   Active Days: " + workingDays, "Peak: " + peakDay.date + " (" + peakDay.sqm.toFixed(1) + " SQM)");
        curY = drawExecutiveKPICards(doc, curY, [
            { label: "Total Pieces", value: gPQ + " Pcs", color: [22, 163, 74] },
            { label: "Total Area", value: gPS.toFixed(1) + " SQM", color: [15, 76, 129] },
            { label: "Est. Loads", value: (gPS / EFFECTIVE_BED_AREA).toFixed(1), color: [234, 88, 12] },
            { label: "Breakage Rate", value: `${gBQ} (${brkPct})`, color: [220, 38, 38] },
            { label: "Avg SQM / Day", value: workingDays > 0 ? (gPS / workingDays).toFixed(2) : "0.00", color: [124, 58, 237] }
        ]);
        let [yr, mo] = selMonth.split("-").map(Number), days = new Date(yr, mo, 0).getDate(), rows = [];
        for (let d = 1; d <= days; d++) {
            let dk = `${yr}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`, isSun = new Date(yr, mo - 1, d).getDay() === 0;
            let lbl = dk + (isSun ? " (SUN)" : "");
            if (sum[dk] && (sum[dk].pQ > 0 || sum[dk].bQ > 0)) {
                let hrs = sum[dk].hrs || 0;
                rows.push([lbl, sum[dk].pQ + " Pcs", sum[dk].pS.toFixed(3), sum[dk].bQ + " Pcs", hrs + " Hrs", (sum[dk].pS / EFFECTIVE_BED_AREA).toFixed(1), hrs > 0 ? (sum[dk].pS / hrs).toFixed(2) : "-"]);
            } else rows.push([lbl, isSun ? "SUNDAY" : "NO PRODUCTION", "-", "-", "-", "-", "-"]);
        }
        doc.autoTable({ startY: curY, head: [["Date", "Total Pcs", "Total SQM", "Breakage", "Hours", "Loads", "SQM/Hr"]], body: rows, theme: "grid", headStyles: { fillColor: [11, 37, 69], halign: "center", fontSize: 8 }, styles: { halign: "center", fontSize: 7.6, cellPadding: 1.8 } });
        drawExecutivePDFFooter(doc, true);
        doc.save(`${getCompanyFilePrefix()}_${getActiveDept().filePrefix}_Monthly_Report_${selMonth}.pdf`);
        showToast("Monthly PDF downloaded.", "success");
    } catch (e) { showToast("Error: " + e.message, "error"); }
}

function exportToExcel(event, customMonth) {
    let selMonth = customMonth || ($("reportMonth") && $("reportMonth").value);
    if (!selMonth) return showToast("Select a month first.", "warn");
    if (!window.XLSX) return showToast("Excel library not loaded.", "error");
    db.ref(deptPath("daily_production")).orderByKey().startAt(selMonth + "-01").endAt(selMonth + "-31").once("value").then(snap => {
        var data = snap.val();
        if (!data) return showToast("No production data found for " + selMonth, "warn");
        var wb = XLSX.utils.book_new(), wsData = [["Date", "W.O. No.", "Produced Qty (Pcs)", "Produced SQM", "Working Hours"]];
        for (var dt in data) for (var wo in data[dt]) wsData.push([dt, data[dt][wo].woNo || wo, data[dt][wo].qty || 0, parseFloat(data[dt][wo].sTotal) || 0, data[dt][wo].hours || 0]);
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(wsData), "Production_" + selMonth);
        XLSX.writeFile(wb, `${getCompanyFilePrefix()}_${getActiveDept().filePrefix}_Production_${selMonth}.xlsx`);
        showToast("Excel backup downloaded.", "success");
    });
}

// ===== LOAD MONITORING SYNC ENGINE =====
const MONITOR_THICKNESSES = ["4", "5", "6", "8", "10", "12"];
function getFullBedArea() { var v = parseFloat(localStorage.getItem(deptStorageKey("fullBedArea"))); return (v && v > 1 && v < 50) ? v : DEFAULT_FULL_BED_AREA; }
function extractThicknessBucket(specStr) {
    var s = String(specStr || "").toUpperCase(), m = s.match(/(\d+(?:\.\d+)?)\s*MM/);
    if (!m) { var m2 = s.match(/^\s*(\d{1,2})\b/); return (m2 && MONITOR_THICKNESSES.includes(m2[1])) ? m2[1] : "other"; }
    var key = String(Math.round(parseFloat(m[1])));
    return MONITOR_THICKNESSES.includes(key) ? key : "other";
}
function getMonthDisplayTitle(ym) {
    var months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    var parts = String(ym || "").split("-");
    return `${getActiveDept().shortName} Load Report — ${months[(parseInt(parts[1], 10) || 1) - 1] || "Month"} ${parts[0] || new Date().getFullYear()}`;
}
function getMonthSheetTabName(ym) {
    var sm = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], p = String(ym || "").split("-");
    return `${sm[(parseInt(p[1], 10) || 1) - 1] || "Mon"}-${p[0] || new Date().getFullYear()}`;
}
function formatMonitoringDateDisplay(dateStr) {
    var sm = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], p = String(dateStr || "").split("-");
    return p.length === 3 ? `${p[2]}-${sm[(parseInt(p[1], 10) || 1) - 1] || p[1]}-${p[0]}` : dateStr;
}
function computeDayLoadMonitoring(dateStr, dailyDayObj, allWOs, existingSavedDay, fullBedArea) {
    fullBedArea = fullBedArea || getFullBedArea(); dailyDayObj = dailyDayObj || {}; allWOs = allWOs || {}; existingSavedDay = existingSavedDay || {};
    var sqm = { "4": 0, "5": 0, "6": 0, "8": 0, "10": 0, "12": 0, "other": 0 }, maxHours = 0, hasDailyEntries = false;
    Object.keys(dailyDayObj).forEach(woKey => {
        var entry = dailyDayObj[woKey]; if (!entry) return;
        var hrs = parseFloat(entry.hours) || 0; if (hrs > maxHours) maxHours = hrs;
        var woObj = allWOs[woKey] || allWOs[sanitizeKey(entry.woNo || woKey)] || null;
        var items = woObj ? (Array.isArray(woObj.items) ? woObj.items : Object.values(woObj.items || {})) : [];
        var logs = entry.itemDetails ? (Array.isArray(entry.itemDetails) ? entry.itemDetails : Object.values(entry.itemDetails)) : [];
        if (logs.length > 0) {
            logs.forEach(log => {
                var qT = parseInt(log.qToday) || 0; if (qT <= 0) return; hasDailyEntries = true;
                var matched = (log.idx !== undefined && items[log.idx]) ? items[log.idx] : items.find(x => String(x.sn).trim() === String(log.sn).trim() && (!log.spec || (x.spec || "").toUpperCase() === String(log.spec).toUpperCase()));
                var bucket = extractThicknessBucket((matched && matched.spec) ? matched.spec : (log.spec || ""));
                var sT = parseFloat(log.sToday) || 0;
                if (sT === 0 && matched) sT = ((parseFloat(matched.h) || 0) * (parseFloat(matched.w) || 0) * qT) / 1000000;
                sqm[bucket] = (sqm[bucket] || 0) + sT;
            });
        } else if ((parseInt(entry.qty) || 0) > 0 || (parseFloat(entry.sTotal) || 0) > 0) {
            hasDailyEntries = true;
            var fb = items.length ? extractThicknessBucket(items[0].spec) : "other";
            sqm[fb] = (sqm[fb] || 0) + (parseFloat(entry.sTotal) || 0);
        }
    });
    var totalSqm = 0; Object.keys(sqm).forEach(k => { sqm[k] = parseFloat((sqm[k] || 0).toFixed(3)); totalSqm += sqm[k]; });
    totalSqm = parseFloat(totalSqm.toFixed(3));
    var manualLoads = existingSavedDay.manualLoads || {}, loads = { "4": 0, "5": 0, "6": 0, "8": 0, "10": 0, "12": 0 }, totalLoads = 0;
    MONITOR_THICKNESSES.forEach(th => {
        loads[th] = (manualLoads[th] !== undefined && manualLoads[th] !== null && manualLoads[th] !== "") ? (parseFloat(manualLoads[th]) || 0) : (sqm[th] > 0 ? Math.max(1, Math.round(sqm[th] / EFFECTIVE_BED_AREA)) : 0);
        totalLoads += loads[th];
    });
    if (sqm.other > 0) totalLoads += Math.max(1, Math.round(sqm.other / EFFECTIVE_BED_AREA));
    var powerUnits = (existingSavedDay.powerUnits !== undefined && existingSavedDay.powerUnits !== null && existingSavedDay.powerUnits !== "") ? (parseFloat(existingSavedDay.powerUnits) || 0) : 0;
    var runningMinutes = (existingSavedDay.manualMinutes !== undefined && existingSavedDay.manualMinutes !== null && existingSavedDay.manualMinutes !== "") ? (parseInt(existingSavedDay.manualMinutes, 10) || 0) : (maxHours > 0 ? Math.round(maxHours * 60) : (parseInt(existingSavedDay.runningMinutes, 10) || 0));
    var hasProduction = (totalSqm > 0 || totalLoads > 0 || hasDailyEntries);
    return {
        date: dateStr, sqm, loads, manualLoads, totalSqm, totalLoads, powerUnits, runningMinutes,
        manualMinutes: (existingSavedDay.manualMinutes !== undefined) ? existingSavedDay.manualMinutes : null,
        bedUtilization: (totalLoads > 0 && totalSqm > 0) ? parseFloat(((totalSqm / (totalLoads * fullBedArea)) * 100).toFixed(1)) : 0,
        status: hasProduction ? "PRODUCTION" : "NO PRODUCTION", updatedAt: Date.now()
    };
}
async function syncLoadMonitoringForDate(dateStr, extraMeta) {
    if (!dateStr || dateStr.length < 10 || !window.CURRENT_COMPANY_ID) return null;
    extraMeta = extraMeta || {}; var ym = dateStr.substring(0, 7);
    try {
        const [prodSnap, allWOs, lmSnap] = await Promise.all([
            db.ref(deptPath("daily_production/" + dateStr)).once("value"),
            fetchMergedWorkOrders(),
            db.ref(deptPath("load_monitoring/" + ym + "/" + dateStr)).once("value")
        ]);
        var existing = lmSnap.val() || {};
        if (extraMeta.powerUnits !== undefined && extraMeta.powerUnits !== "" && !isNaN(parseFloat(extraMeta.powerUnits)) && parseFloat(extraMeta.powerUnits) > 0) existing.powerUnits = parseFloat(extraMeta.powerUnits);
        var computed = computeDayLoadMonitoring(dateStr, prodSnap.val() || {}, allWOs || {}, existing, getFullBedArea());
        await db.ref(deptPath("load_monitoring/" + ym + "/" + dateStr)).set(computed);
        return computed;
    } catch (e) { return null; }
}
