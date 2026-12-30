/* =====================================================================
   LOGO MANAGER ENGINE (v1.0 — TENANT-SCOPED 300 DPI THERMAL B&W)
   ===================================================================== */
window.companyLogos = { sg: "", amba: "", isi: "" };

function injectLogoManager() {
    if (document.getElementById("logoModal")) return;
    const items = [
        { key: "sg", label: "1. Left Header Logo" },
        { key: "isi", label: "2. Right Primary Logo" },
        { key: "amba", label: "3. Right Secondary Logo" }
    ];
    const rowsHtml = items.map(it => `
        <div style="display:flex; justify-content:space-between; align-items:center; background:var(--surface-2,#f8fafc); padding:10px 12px; margin-bottom:10px; border:1px solid var(--border,#e2e8f0); border-radius:11px;">
            <div style="text-align:left;">
                <strong style="font-size:13px;">${it.label}</strong><br>
                <img id="preview-${it.key}" src="" style="height:30px; margin-top:5px; display:none; border:1px solid #cbd5e1; border-radius:4px; background:#fff; padding:2px; image-rendering:pixelated;">
            </div>
            <div style="display:flex; gap:6px;">
                <button type="button" id="btn-upload-${it.key}" class="blue btn-sm" onclick="document.getElementById('upload-${it.key}').click()">Upload Logo</button>
                <button type="button" class="red btn-sm" onclick="deleteLogo('${it.key}')">Remove</button>
                <input type="file" id="upload-${it.key}" accept="image/*" style="display:none;" onchange="processLogoUpload(event, '${it.key}')">
            </div>
        </div>`).join("");

    document.body.insertAdjacentHTML("beforeend", `
        <div id="logoOverlay" onclick="closeLogoManager()" style="display:none; position:fixed; inset:0; background:rgba(2,6,23,0.65); backdrop-filter:blur(4px); z-index:2500;"></div>
        <div id="logoModal" class="modal-card" style="max-width:460px; border-top:5px solid #0891b2;">
            <h3 style="margin:0 0 6px;">Print Sticker &amp; Document Logos</h3>
            <p style="font-size:12px; color:var(--muted,#64748b); margin:0 0 12px;">Logos are saved strictly to your company workspace and optimized at 300 DPI for thermal printing.</p>
            <label style="display:flex; align-items:center; justify-content:center; gap:8px; background:var(--surface-2,#f8fafc); border:1px solid var(--border,#e2e8f0); padding:8px 10px; border-radius:10px; margin-bottom:12px; font-size:12.5px; font-weight:700; cursor:pointer;">
                <input type="checkbox" id="logoThermalCrisp" checked style="width:auto; margin:0;">
                High-Contrast B&amp;W (Thermal Print)
            </label>
            ${rowsHtml}
            <button type="button" class="dark" style="margin-top:8px;" onclick="closeLogoManager()">Done</button>
        </div>`);
}

function openLogoManager() {
    var sb = document.getElementById("sidebarMenu");
    if (sb && sb.classList.contains("active") && typeof toggleMenu === "function") toggleMenu();
    if (!document.getElementById("logoModal")) injectLogoManager();
    document.getElementById("logoOverlay").style.display = "block";
    document.getElementById("logoModal").style.display = "block";
    loadSavedLogos();
}

function closeLogoManager() {
    if (document.getElementById("logoOverlay")) document.getElementById("logoOverlay").style.display = "none";
    if (document.getElementById("logoModal")) document.getElementById("logoModal").style.display = "none";
}

function loadSavedLogos() {
    if (typeof db === "undefined" || !window.CURRENT_COMPANY_ID) return;
    db.ref(companyPath("settings/logos")).once("value").then(snap => {
        let data = snap.val() || {};
        ["sg", "amba", "isi"].forEach(key => {
            window.companyLogos[key] = data[key] || "";
            let imgEl = document.getElementById("preview-" + key);
            if (!imgEl) return;
            if (data[key]) { imgEl.src = data[key]; imgEl.style.display = "block"; }
            else imgEl.style.display = "none";
        });
        if (typeof renderOfficeLogoPreviews === "function") renderOfficeLogoPreviews();
    });
}

function processLogoUpload(event, typeKey) {
    let file = event.target.files[0];
    if (!file || !window.CURRENT_COMPANY_ID) return;
    let btn = document.getElementById("btn-upload-" + typeKey);
    if (btn) btn.innerText = "Saving...";
    let thermalCrisp = document.getElementById("logoThermalCrisp") ? document.getElementById("logoThermalCrisp").checked : true;
    let reader = new FileReader();
    reader.onload = function(e) {
        let img = new Image();
        img.onload = function() {
            let canvas = document.createElement("canvas");
            let targetH = 240, scale = targetH / img.height;
            canvas.width = Math.min(900, Math.max(40, Math.round(img.width * scale)));
            canvas.height = targetH;
            let ctx = canvas.getContext("2d");
            ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            if (thermalCrisp) {
                let imgData = ctx.getImageData(0, 0, canvas.width, canvas.height), d = imgData.data;
                for (let i = 0; i < d.length; i += 4) {
                    let v = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) < 175 ? 0 : 255;
                    d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
                }
                ctx.putImageData(imgData, 0, 0);
            }
            let b64 = canvas.toDataURL("image/png");
            db.ref(companyPath("settings/logos/" + typeKey)).set(b64).then(() => {
                window.companyLogos[typeKey] = b64;
                let preview = document.getElementById("preview-" + typeKey);
                if (preview) { preview.src = b64; preview.style.display = "block"; }
                if (typeof renderOfficeLogoPreviews === "function") renderOfficeLogoPreviews();
                if (btn) { btn.innerText = "Saved"; setTimeout(() => btn.innerText = "Upload Logo", 1800); }
                if (typeof showToast === "function") showToast("Logo saved successfully.", "success");
            }).catch(err => {
                if (btn) btn.innerText = "Upload Logo";
                if (typeof showToast === "function") showToast("Logo error: " + err.message, "error");
            });
        };
        img.src = e.target.result;
    };
    reader.readAsDataURL(file);
    event.target.value = "";
}

async function deleteLogo(typeKey) {
    if (!window.CURRENT_COMPANY_ID) return;
    if (!(await erpConfirm("Remove this logo from your company workspace?", "Remove Logo"))) return;
    db.ref(companyPath("settings/logos/" + typeKey)).remove().then(() => {
        window.companyLogos[typeKey] = "";
        let p = document.getElementById("preview-" + typeKey);
        if (p) { p.style.display = "none"; p.src = ""; }
        if (typeof renderOfficeLogoPreviews === "function") renderOfficeLogoPreviews();
        if (typeof showToast === "function") showToast("Logo removed.", "info");
    });
}

window.addEventListener("load", () => { injectLogoManager(); });
