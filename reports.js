/* =====================================================================
   DAILY STATUS REPORT GENERATOR (v1.0 — TENANT-SCOPED)
   ===================================================================== */
async function generateDailyStatusReport(btn, mode = "pdf") {
    let fromDate = document.getElementById("fromDate").value;
    let toDate = document.getElementById("toDate").value;
    let prodDate = document.getElementById("prodDate").value;
    let minWoNo = parseInt(document.getElementById("minWoNo").value, 10) || 0;

    if (!fromDate || !toDate || !prodDate) return showToast("Please select all required dates.", "error");
    if (fromDate > toDate) return showToast("From Date cannot be after To Date.", "error");

    let origText = btn.innerText;
    btn.innerText = mode === "excel" ? "Generating Excel..." : "Generating PDF...";
    btn.disabled = true;

    try {
        const [allWOs, prodSnap] = await Promise.all([
            fetchMergedWorkOrders(),
            db.ref(deptPath("daily_production/" + prodDate)).once("value")
        ]);
        const dailyProd = prodSnap.val() || {};
        let finalRowsData = [];

        for (let woKey in allWOs) {
            let order = allWOs[woKey];
            if (!order) continue;
            let orderDate = order.date || "";
            let currentWoNum = parseInt(String(order.woNo || woKey).replace(/\D/g, ""), 10) || 0;
            if (minWoNo > 0 && currentWoNum < minWoNo) continue;

            let isWithinDate = (orderDate >= fromDate && orderDate <= toDate);
            let specGroups = {};
            let items = Array.isArray(order.items) ? order.items : Object.values(order.items || {});

            items.forEach(it => {
                let sp = (it.spec || "UNKNOWN").toUpperCase();
                if (!specGroups[sp]) specGroups[sp] = { total: 0, prod: 0, pend: 0, pendSqm: 0, todayQty: 0, todaySqm: 0 };
                let iQ = parseInt(it.qty, 10) || 0, iP = parseInt(it.prod, 10) || 0, iPend = Math.max(0, iQ - iP);
                specGroups[sp].total += iQ; specGroups[sp].prod += iP; specGroups[sp].pend += iPend;
                specGroups[sp].pendSqm += ((parseFloat(it.h) || 0) * (parseFloat(it.w) || 0) * iPend) / 1000000;
            });

            let todayObj = dailyProd[woKey] || dailyProd[order.woNo];
            if (todayObj && todayObj.itemDetails) {
                let logs = Array.isArray(todayObj.itemDetails) ? todayObj.itemDetails : Object.values(todayObj.itemDetails);
                logs.forEach(log => {
                    let matched = (log.idx !== undefined && items[log.idx])
                        ? items[log.idx]
                        : items.find(x => String(x.sn).trim() === String(log.sn).trim() && (!log.spec || (x.spec || "").toUpperCase() === log.spec.toUpperCase()));
                    let sp = matched ? (matched.spec || "UNKNOWN").toUpperCase() : (log.spec || "UNKNOWN").toUpperCase();
                    if (specGroups[sp]) {
                        let qT = parseInt(log.qToday, 10) || 0;
                        let sT = parseFloat(log.sToday) || 0;
                        if (sT === 0 && matched && qT > 0) sT = ((parseFloat(matched.h) || 0) * (parseFloat(matched.w) || 0) * qT) / 1000000;
                        specGroups[sp].todayQty += qT; specGroups[sp].todaySqm += sT;
                    }
                });
            }

            for (let sp in specGroups) {
                let grp = specGroups[sp];
                let workedToday = grp.todayQty > 0;
                let isPartialWIP = grp.prod > 0 && grp.pend > 0;
                if (grp.prod === 0 && !workedToday) continue;
                if (grp.pend === 0 && !workedToday) continue;
                if (isWithinDate || workedToday || isPartialWIP) {
                    finalRowsData.push({
                        date: order.date, woNo: order.woNo, customer: order.customer || "-",
                        spec: sp, totalQty: grp.total, producedTodayQty: grp.todayQty,
                        pendQty: grp.pend, pendSqm: grp.pendSqm, producedTodaySQM: grp.todaySqm
                    });
                }
            }
        }

        finalRowsData.sort((a, b) => a.date !== b.date ? new Date(a.date) - new Date(b.date) : String(a.woNo).localeCompare(String(b.woNo), undefined, { numeric: true }));
        if (!finalRowsData.length) {
            showToast("No matching orders found for selected filters.", "warn");
            btn.innerText = origText; btn.disabled = false; return;
        }

        let grandPend = 0, grandPendSqm = 0, grandSqm = 0, grandTodayPcs = 0;
        let tableRows = finalRowsData.map(r => {
            grandPend += r.pendQty; grandPendSqm += r.pendSqm; grandSqm += r.producedTodaySQM; grandTodayPcs += r.producedTodayQty;
            return [r.woNo, r.date || "-", r.customer, r.spec.length > 26 ? r.spec.substring(0, 26) + "..." : r.spec, r.totalQty, r.producedTodayQty, r.pendQty, r.producedTodaySQM.toFixed(3), r.pendQty <= 0 ? "Completed" : "Pending"];
        });

        if (mode === "excel") {
            let wsData = [["W.O. No.", "Order Date", "Customer", "Glass Specification", "Total", "Produced (" + prodDate + ")", "Pending", "Produced SQM", "Status"], ...tableRows];
            wsData.push(["", "", "GRAND TOTAL", "", "", grandTodayPcs, grandPend, grandSqm.toFixed(3), ""]);
            let wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(wsData), "Daily_Status_Report");
            XLSX.writeFile(wb, `${getCompanyFilePrefix()}_${getActiveDept().filePrefix}_Daily_Status_${prodDate}.xlsx`);
            showToast("Daily Status Excel downloaded.", "success");
            btn.innerText = origText; btn.disabled = false; return;
        }

        const { jsPDF } = window.jspdf;
        const doc = new jsPDF("landscape", "mm", "a4");
        let curY = drawExecutivePDFHeader(doc, getActiveDept().shortName.toUpperCase() + " DAILY STATUS REPORT", `Order Range: ${fromDate} to ${toDate}` + (minWoNo > 0 ? ` (W.O. >= ${minWoNo})` : ""), `Production Date: ${prodDate}   |   Rows: ${finalRowsData.length}`);
        curY = drawExecutiveKPICards(doc, curY, [
            { label: "Produced (" + prodDate + ")", value: grandTodayPcs + " Pcs", color: [22, 163, 74] },
            { label: "Produced Area", value: grandSqm.toFixed(2) + " SQM", color: [15, 76, 129] },
            { label: "Est. Loads", value: (grandSqm / EFFECTIVE_BED_AREA).toFixed(1), color: [234, 88, 12] },
            { label: "Pending Qty", value: grandPend + " Pcs", color: [220, 38, 38] },
            { label: "Pending Area", value: grandPendSqm.toFixed(2) + " SQM", color: [124, 58, 237] }
        ]);
        doc.autoTable({
            startY: curY,
            head: [["W.O. No.", "Order Date", "Customer", "Glass Specification", "Total", "Produced", "Pending", "Produced SQM", "Status"]],
            body: tableRows,
            theme: "grid",
            headStyles: { fillColor: [11, 37, 69], textColor: [255, 255, 255], fontStyle: "bold", halign: "center", fontSize: 8.5 },
            columnStyles: { 0: { textColor: [185, 28, 28], fontStyle: "bold" }, 2: { halign: "left" }, 3: { halign: "left", cellWidth: 52 }, 7: { textColor: [15, 76, 129] } },
            styles: { fontSize: 8.5, cellPadding: 2.6, valign: "middle", fontStyle: "bold", halign: "center" },
            alternateRowStyles: { fillColor: [248, 250, 255] },
            didParseCell: data => {
                if (data.section === "body") {
                    if (data.column.index === 8) data.cell.styles.textColor = data.cell.raw === "Completed" ? [22, 163, 74] : [220, 38, 38];
                    if (data.column.index === 6 && data.cell.raw > 0) data.cell.styles.textColor = [220, 38, 38];
                    if (data.column.index === 5 && data.cell.raw > 0) data.cell.styles.textColor = [22, 163, 74];
                }
            }
        });
        drawExecutivePDFFooter(doc, true);
        doc.save(`${getCompanyFilePrefix()}_${getActiveDept().filePrefix}_Daily_Status_${prodDate}.pdf`);
        showToast("Daily Status PDF downloaded.", "success");
    } catch (err) { showToast("Error: " + err.message, "error"); }
    btn.innerText = origText; btn.disabled = false;
}
