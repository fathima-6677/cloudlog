const LEVEL_COLORS = {
  INFO: "#3b82f6",
  WARN: "#f59e0b",
  WARNING: "#f59e0b",
  ERROR: "#ef4444",
  CRITICAL: "#8b5cf6",
  DEBUG: "#22c55e",
  UNKNOWN: "#94a3b8"
};

const sampleDatasets = [
  {
    id: "sample-api",
    name: "api-server.log",
    records: [
      ["2026-11-28 08:02:14", "INFO", "api-server", "Server started successfully"],
      ["2026-11-28 08:05:32", "INFO", "auth-service", "User login completed"],
      ["2026-11-28 08:09:10", "WARN", "database", "Slow query detected: 1250 ms"],
      ["2026-11-28 08:12:44", "INFO", "api-server", "Health check passed"],
      ["2026-11-28 08:18:22", "ERROR", "payment-service", "Payment gateway connection timed out"],
      ["2026-11-28 09:03:51", "INFO", "api-server", "Request completed with status 200"],
      ["2026-11-28 09:14:18", "ERROR", "payment-service", "Payment gateway connection timed out"],
      ["2026-11-28 09:20:06", "WARN", "cache", "Cache hit ratio dropped below threshold"],
      ["2026-11-28 09:32:40", "INFO", "auth-service", "Session token refreshed"],
      ["2026-11-28 09:45:12", "DEBUG", "worker", "Queue batch received: 24 jobs"],
      ["2026-11-28 10:02:37", "INFO", "api-server", "Request completed with status 200"],
      ["2026-11-28 10:06:55", "ERROR", "database", "Failed to acquire database connection"],
      ["2026-11-28 10:11:23", "CRITICAL", "database", "Database primary is unavailable"],
      ["2026-11-28 10:14:51", "WARN", "database", "Retry attempt 2 of 5"],
      ["2026-11-28 10:18:09", "ERROR", "database", "Failed to acquire database connection"],
      ["2026-11-28 10:22:33", "INFO", "api-server", "Readiness probe passed"],
      ["2026-11-28 10:31:44", "DEBUG", "worker", "Background task completed"],
      ["2026-11-28 10:42:18", "ERROR", "storage", "File upload failed: disk quota exceeded"],
      ["2026-11-28 10:48:26", "INFO", "api-server", "Request completed with status 201"],
      ["2026-11-28 11:03:09", "WARNING", "security", "Multiple failed login attempts detected"],
      ["2026-11-28 11:14:42", "INFO", "auth-service", "User login completed"],
      ["2026-11-28 11:21:57", "CRITICAL", "security", "Account temporarily locked"],
      ["2026-11-28 11:32:15", "ERROR", "storage", "File upload failed: disk quota exceeded"],
      ["2026-11-28 11:44:31", "UNKNOWN", "parser", "Legacy record with no recognized level"]
    ]
  },
  {
    id: "sample-worker",
    name: "worker-events.txt",
    records: [
      ["2026-11-28 07:10:00", "DEBUG", "worker", "Worker initialized"],
      ["2026-11-28 07:12:10", "INFO", "worker", "Job queue polling started"],
      ["2026-11-28 07:14:20", "WARN", "worker", "Queue depth above normal"],
      ["2026-11-28 07:22:11", "ERROR", "worker", "Job 4829 execution failed"],
      ["2026-11-28 07:31:08", "INFO", "worker", "Retry scheduled"],
      ["2026-11-28 07:45:42", "CRITICAL", "worker", "Max retry limit reached"]
    ]
  }
];

let activeDatasetId = sampleDatasets[0].id;
let charts = {};
let currentView = "dashboard";

const elements = {
  datasetSelect: document.querySelector("#datasetSelect"),
  searchInput: document.querySelector("#searchInput"),
  levelFilter: document.querySelector("#levelFilter"),
  logsTableBody: document.querySelector("#logsTableBody"),
  emptyState: document.querySelector("#emptyState")
};

function queryElement(id) {
  return document.getElementById(id);
}

function getActiveDataset() {
  return sampleDatasets.find((dataset) => dataset.id === activeDatasetId) || sampleDatasets[0];
}

function normalizeLevel(level) {
  if (level === "WARN") return "WARN";
  return level;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatHour(timestamp) {
  const match = timestamp.match(/(\d{2}):\d{2}:\d{2}$/);
  return match ? `${match[1]}:00` : "Unknown";
}

function countByLevel(records) {
  const counts = { INFO: 0, WARN: 0, WARNING: 0, ERROR: 0, CRITICAL: 0, DEBUG: 0, UNKNOWN: 0 };
  records.forEach((record) => {
    const level = record[1];
    counts[level] = (counts[level] || 0) + 1;
  });
  counts.WARN = (counts.WARN || 0) + (counts.WARNING || 0);
  return counts;
}

function initializeDatasetSelect() {
  elements.datasetSelect.innerHTML = sampleDatasets
    .map((dataset) => `<option value="${dataset.id}"${dataset.id === activeDatasetId ? " selected" : ""}>${escapeHtml(dataset.name)}</option>`)
    .join("");
}

function setChartDefaults() {
  if (!window.Chart) return;
  Chart.defaults.font.family = 'Inter, "Segoe UI", Arial, sans-serif';
  Chart.defaults.color = getComputedStyle(document.documentElement).getPropertyValue("--muted").trim();
  Chart.defaults.plugins.legend.labels.usePointStyle = true;
  Chart.defaults.plugins.legend.labels.boxWidth = 7;
}

function updateStats(records) {
  const counts = countByLevel(records);
  const total = records.length;
  const warningTotal = counts.WARN;
  const percent = (value) => total ? ((value / total) * 100).toFixed(1) : "0.0";

  document.getElementById("totalCount").textContent = total.toLocaleString();
  document.getElementById("infoCount").textContent = counts.INFO.toLocaleString();
  document.getElementById("warningCount").textContent = warningTotal.toLocaleString();
  document.getElementById("errorCount").textContent = counts.ERROR.toLocaleString();
  document.getElementById("criticalCount").textContent = counts.CRITICAL.toLocaleString();
  document.getElementById("infoPercent").textContent = `${percent(counts.INFO)}% of records`;
  document.getElementById("warningPercent").textContent = `${percent(warningTotal)}% of records`;
  document.getElementById("errorPercent").textContent = `${percent(counts.ERROR)}% error rate`;
  document.getElementById("criticalPercent").textContent = `${percent(counts.CRITICAL)}% of records`;
  document.getElementById("totalTrend").textContent = `${records.filter((record) => record[1] === "UNKNOWN").length} unknown records`;
}

function timelineData(records) {
  const totals = {};
  const errors = {};
  records.forEach((record) => {
    const hour = formatHour(record[0]);
    totals[hour] = (totals[hour] || 0) + 1;
    if (record[1] === "ERROR" || record[1] === "CRITICAL") {
      errors[hour] = (errors[hour] || 0) + 1;
    }
  });
  const labels = Object.keys(totals).sort();
  return {
    labels,
    totals: labels.map((label) => totals[label] || 0),
    errors: labels.map((label) => errors[label] || 0)
  };
}

function destroyChart(name) {
  if (charts[name]) {
    charts[name].destroy();
    delete charts[name];
  }
}

function createCharts(records) {
  if (!window.Chart) {
    showToast("Chart.js could not load. Check your internet connection.");
    return;
  }
  setChartDefaults();
  const counts = countByLevel(records);
  const timeline = timelineData(records);
  const levelEntries = ["INFO", "WARN", "ERROR", "CRITICAL", "DEBUG", "UNKNOWN"]
    .map((level) => [level, level === "WARN" ? counts.WARN : counts[level]])
    .filter(([, count]) => count > 0);
  const gridColor = getComputedStyle(document.documentElement).getPropertyValue("--border").trim();

  destroyChart("level");
  charts.level = new Chart(document.getElementById("levelChart"), {
    type: "doughnut",
    data: {
      labels: levelEntries.map(([level]) => level),
      datasets: [{ data: levelEntries.map(([, count]) => count), backgroundColor: levelEntries.map(([level]) => LEVEL_COLORS[level]), borderWidth: 0, hoverOffset: 3 }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "68%",
      plugins: {
        legend: { position: "bottom", labels: { padding: 12, boxWidth: 8 } },
        tooltip: { callbacks: { label: (context) => ` ${context.label}: ${context.raw}` } }
      }
    }
  });

  destroyChart("timeline");
  charts.timeline = new Chart(document.getElementById("timelineChart"), {
    type: "line",
    data: {
      labels: timeline.labels,
      datasets: [{
        label: "Log records",
        data: timeline.totals,
        borderColor: "#4f46e5",
        backgroundColor: "rgba(79, 70, 229, 0.08)",
        borderWidth: 2,
        fill: true,
        pointRadius: 3,
        pointBackgroundColor: "#4f46e5",
        tension: 0.35
      }]
    },
    options: chartOptions(gridColor)
  });

  destroyChart("errors");
  charts.errors = new Chart(document.getElementById("errorChart"), {
    type: "bar",
    data: {
      labels: timeline.labels,
      datasets: [{ label: "Errors", data: timeline.errors, backgroundColor: "#ef4444", borderRadius: 4, barThickness: 16 }]
    },
    options: chartOptions(gridColor)
  });

  destroyChart("comparison");
  charts.comparison = new Chart(document.getElementById("comparisonChart"), {
    type: "bar",
    data: {
      labels: levelEntries.map(([level]) => level),
      datasets: [{ data: levelEntries.map(([, count]) => count), backgroundColor: levelEntries.map(([level]) => LEVEL_COLORS[level]), borderRadius: 4, barThickness: 18 }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { display: false }, ticks: { font: { size: 10 } }, border: { display: false } },
        y: { beginAtZero: true, grid: { color: gridColor }, ticks: { precision: 0, font: { size: 10 } }, border: { display: false } }
      }
    }
  });
}

function chartOptions(gridColor) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: {
      x: { grid: { display: false }, ticks: { font: { size: 10 } }, border: { display: false } },
      y: { beginAtZero: true, grid: { color: gridColor }, ticks: { precision: 0, font: { size: 10 } }, border: { display: false } }
    }
  };
}

function renderAnomalies(records) {
  const counts = countByLevel(records);
  const total = records.length;
  const errorRate = total ? (counts.ERROR / total) * 100 : 0;
  const repeated = {};
  records.filter((record) => record[1] === "ERROR").forEach((record) => {
    repeated[record[3]] = (repeated[record[3]] || 0) + 1;
  });
  const repeatedEntry = Object.entries(repeated).sort((a, b) => b[1] - a[1])[0];
  const items = [];

  if (repeatedEntry && repeatedEntry[1] >= 2) {
    items.push({
      severity: "high",
      title: "Repeated error message",
      detail: `"${repeatedEntry[0]}" occurred ${repeatedEntry[1]} times`
    });
  }
  if (errorRate >= 10) {
    items.push({
      severity: "medium",
      title: "Elevated error percentage",
      detail: `${errorRate.toFixed(1)}% of records are errors`
    });
  }
  if (counts.CRITICAL > 0) {
    items.push({
      severity: "medium",
      title: "Critical log event detected",
      detail: `${counts.CRITICAL} critical event${counts.CRITICAL === 1 ? "" : "s"} require review`
    });
  }
  if (!items.length) {
    items.push({ severity: "low", title: "No urgent anomalies", detail: "No configured threshold was exceeded" });
  }

  document.getElementById("navAnomalyCount").textContent = items.length;
  document.getElementById("anomalyList").innerHTML = items.slice(0, 3).map((item) => `
    <div class="anomaly-item">
      <div class="anomaly-symbol ${item.severity}">
        <svg viewBox="0 0 24 24"><path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 9v5M12 17h.01"/></svg>
      </div>
      <div><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.detail)}</p></div>
    </div>
  `).join("");
}

function getFilteredRecords() {
  const dataset = getActiveDataset();
  const query = elements.searchInput.value.trim().toLowerCase();
  const level = elements.levelFilter.value;
  return dataset.records.filter((record) => {
    const levelMatch = !level || record[1] === level || (level === "WARN" && record[1] === "WARNING");
    const searchMatch = !query || record.join(" ").toLowerCase().includes(query);
    return levelMatch && searchMatch;
  });
}

function renderTable() {
  const records = getFilteredRecords();
  const recent = [...records].reverse();
  elements.logsTableBody.innerHTML = recent.map((record) => `
    <tr>
      <td>${escapeHtml(record[0])}</td>
      <td><span class="level-badge level-${escapeHtml(normalizeLevel(record[1]))}">${escapeHtml(record[1])}</span></td>
      <td>${escapeHtml(record[2])}</td>
      <td title="${escapeHtml(record[3])}">${escapeHtml(record[3])}</td>
    </tr>
  `).join("");
  elements.emptyState.hidden = recent.length !== 0;
  document.querySelector(".table-scroll").hidden = recent.length === 0;
  document.getElementById("recordsCountLabel").textContent =
    `${recent.length} of ${getActiveDataset().records.length} records`;
}

function updateDashboard() {
  const records = getActiveDataset().records;
  updateStats(records);
  createCharts(records);
  renderAnomalies(records);
  renderTable();
}

function switchView(view) {
  currentView = view;
  document.querySelectorAll(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.view === view));
  const dashboard = document.getElementById("dashboardView");
  const alternate = document.getElementById("alternateView");

  if (view === "dashboard") {
    dashboard.hidden = false;
    alternate.hidden = true;
    document.getElementById("pageTitle").textContent = "Dashboard";
    document.getElementById("pageSubtitle").textContent = "Overview of your server activity";
  } else {
    dashboard.hidden = true;
    alternate.hidden = false;
    const titles = {
      logs: ["Log Records", "Search and inspect parsed records"],
      datasets: ["Datasets", "Manage uploaded log files"],
      anomalies: ["Anomalies", "Review rule-based anomaly findings"]
    };
    const [title, subtitle] = titles[view];
    document.getElementById("pageTitle").textContent = title;
    document.getElementById("pageSubtitle").textContent = subtitle;
  }
  closeSidebar();
}

function exportCsv() {
  const records = getFilteredRecords();
  const rows = [["Timestamp", "Level", "Source", "Message"]];
  records.forEach((record) => rows.push(record));
  const csv = rows.map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(",")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${getActiveDataset().name.replace(/\.(log|txt)$/i, "")}-filtered.csv`;
  link.click();
  URL.revokeObjectURL(url);
  showToast(`Exported ${records.length} records to CSV`);
}

function parseSimpleLogText(text, filename) {
  const lines = text.replace(/\r\n/g, "\n").split("\n").filter((line) => line.trim());
  const parsed = [];

  lines.forEach((line, index) => {
    let timestamp = "";
    let level = "UNKNOWN";
    let source = "";
    let message = line.trim();

    const bracketed = line.match(/^\[([^\]]+)\]\s*(?:\[([^\]]+)\]\s*)?(?:\[([^\]]+)\]\s*)?(.*)$/);
    if (bracketed) {
      timestamp = bracketed[1];
      level = bracketed[2] ? bracketed[2].toUpperCase() : "UNKNOWN";
      source = bracketed[3] || "";
      message = bracketed[4] || line.trim();
    } else {
      const standard = line.match(/^(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?)\s+(DEBUG|INFO|WARN(?:ING)?|ERROR|CRITICAL)\b(?:\s+\[([^\]]+)])?\s*(.*)$/i);
      if (standard) {
        timestamp = standard[1].replace("T", " ");
        level = standard[2].toUpperCase();
        if (level === "WARNING") level = "WARN";
        source = standard[3] || "";
        message = standard[4] || "";
      }
    }

    parsed.push([timestamp || `Line ${index + 1}`, level, source || "unknown", message]);
  });

  return { filename, records: parsed };
}

function openUploadDialog() {
  const dialog = document.getElementById("uploadDialog");
  document.getElementById("uploadFeedback").hidden = true;
  dialog.showModal();
}

function closeUploadDialog() {
  document.getElementById("uploadDialog").close();
  resetUploadForm();
}

function resetUploadForm() {
  document.getElementById("fileInput").value = "";
  document.getElementById("dropTitle").textContent = "Drop a log file here";
  document.getElementById("dropDescription").innerHTML = "or <u>browse your computer</u>";
  document.getElementById("processUpload").disabled = true;
  window.selectedLogFile = null;
}

function validateFile(file) {
  const feedback = document.getElementById("uploadFeedback");
  feedback.hidden = false;
  feedback.classList.remove("valid");

  if (!file) return false;
  if (!/\.(log|txt)$/i.test(file.name)) {
    feedback.textContent = "Invalid file type. Please select a .log or .txt file.";
    document.getElementById("processUpload").disabled = true;
    return false;
  }
  if (file.size === 0) {
    feedback.textContent = "This file is empty.";
    document.getElementById("processUpload").disabled = true;
    return false;
  }
  if (file.size > 5 * 1024 * 1024) {
    feedback.textContent = "For this portfolio demo, files must be 5 MB or smaller.";
    document.getElementById("processUpload").disabled = true;
    return false;
  }

  feedback.hidden = true;
  document.getElementById("dropTitle").textContent = file.name;
  document.getElementById("dropDescription").textContent = `${(file.size / 1024).toFixed(1)} KB selected`;
  document.getElementById("processUpload").disabled = false;
  window.selectedLogFile = file;
  return true;
}

async function processUpload(file) {
  try {
    const text = await file.text();
    if (!text.trim()) {
      showUploadError("This file contains no log records.");
      return;
    }
    const dataset = parseSimpleLogText(text, file.name);
    const id = `upload-${Date.now()}`;
    sampleDatasets.unshift({ id, name: dataset.filename, records: dataset.records });
    activeDatasetId = id;
    initializeDatasetSelect();
    updateDashboard();
    closeUploadDialog();
    showToast(`Loaded ${dataset.records.length} records from ${file.name}`);
  } catch (error) {
    showUploadError("The file could not be read. Please try another text file.");
  }
}

function showUploadError(message) {
  const feedback = document.getElementById("uploadFeedback");
  feedback.hidden = false;
  feedback.classList.remove("valid");
  feedback.textContent = message;
}

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function openSidebar() {
  document.getElementById("sidebar").classList.add("open");
  document.getElementById("sidebarOverlay").classList.add("show");
}

function closeSidebar() {
  document.getElementById("sidebar").classList.remove("open");
  document.getElementById("sidebarOverlay").classList.remove("show");
}

function initializeTheme() {
  const savedTheme = localStorage.getItem("cloudlog-theme");
  if (savedTheme === "dark") document.documentElement.dataset.theme = "dark";
}

document.addEventListener("DOMContentLoaded", () => {
  initializeTheme();
  initializeDatasetSelect();
  updateDashboard();

  elements.datasetSelect.addEventListener("change", (event) => {
    activeDatasetId = event.target.value;
    elements.searchInput.value = "";
    elements.levelFilter.value = "";
    updateDashboard();
    showToast(`Selected ${getActiveDataset().name}`);
  });
  elements.searchInput.addEventListener("input", renderTable);
  elements.levelFilter.addEventListener("change", renderTable);
  document.getElementById("exportButton").addEventListener("click", exportCsv);

  document.querySelectorAll(".nav-item").forEach((item) => {
    item.addEventListener("click", () => switchView(item.dataset.view));
  });
  document.getElementById("viewAnomalies").addEventListener("click", () => switchView("anomalies"));

  document.getElementById("themeButton").addEventListener("click", () => {
    const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    if (nextTheme === "dark") document.documentElement.dataset.theme = "dark";
    else delete document.documentElement.dataset.theme;
    localStorage.setItem("cloudlog-theme", nextTheme);
    setTimeout(updateDashboard, 50);
  });

  document.getElementById("menuButton").addEventListener("click", openSidebar);
  document.getElementById("sidebarOverlay").addEventListener("click", closeSidebar);
  document.getElementById("uploadButton").addEventListener("click", openUploadDialog);
  document.getElementById("closeUpload").addEventListener("click", closeUploadDialog);
  document.getElementById("cancelUpload").addEventListener("click", closeUploadDialog);

  const fileInput = document.getElementById("fileInput");
  const dropZone = document.getElementById("dropZone");
  fileInput.addEventListener("change", () => validateFile(fileInput.files[0]));

  ["dragenter", "dragover"].forEach((eventName) => {
    dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropZone.classList.add("dragging");
    });
  });
  ["dragleave", "drop"].forEach((eventName) => {
    dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropZone.classList.remove("dragging");
    });
  });
  dropZone.addEventListener("drop", (event) => validateFile(event.dataTransfer.files[0]));

  document.getElementById("uploadForm").addEventListener("submit", (event) => {
    event.preventDefault();
    if (window.selectedLogFile) processUpload(window.selectedLogFile);
  });

  document.getElementById("uploadDialog").addEventListener("click", (event) => {
    if (event.target === event.currentTarget) closeUploadDialog();
  });
});
