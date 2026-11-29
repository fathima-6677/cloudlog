import { cloudLogApi } from "./api.js";
import { buildLogCsv } from "./csv.js";

const LEVEL_COLORS = {
  INFO: "#3b82f6",
  WARN: "#f59e0b",
  ERROR: "#ef4444",
  CRITICAL: "#8b5cf6",
  DEBUG: "#22c55e",
  UNKNOWN: "#94a3b8"
};
const LEVELS = ["INFO", "WARN", "ERROR", "CRITICAL", "DEBUG", "UNKNOWN"];
const PAGE_SIZE = 100;

const elements = {
  datasetSelect: document.querySelector("#datasetSelect"),
  searchInput: document.querySelector("#searchInput"),
  levelFilter: document.querySelector("#levelFilter"),
  fromFilter: document.querySelector("#fromFilter"),
  toFilter: document.querySelector("#toFilter"),
  logsTableBody: document.querySelector("#logsTableBody"),
  emptyState: document.querySelector("#emptyState"),
  statusBanner: document.querySelector("#statusBanner"),
  loadMoreButton: document.querySelector("#loadMoreButton"),
  recordsPanel: document.querySelector(".records-panel")
};

let datasets = [];
let activeDatasetId = null;
let currentView = "dashboard";
let charts = {};
let selectedUploadFile = null;
let searchTimer = null;
let logRequestVersion = 0;
let dashboardRequestVersion = 0;
let currentFilters = {};
let currentLogPage = { records: [], total: 0 };

function queryElement(id) {
  return document.getElementById(id);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function getSelectedDataset() {
  return datasets.find((dataset) => dataset.id === activeDatasetId) || null;
}

function getFilters() {
  return {
    q: elements.searchInput.value.trim(),
    level: elements.levelFilter.value,
    from: elements.fromFilter.value,
    to: elements.toFilter.value
  };
}

function setStatus(message, type = "info") {
  elements.statusBanner.textContent = message;
  elements.statusBanner.className = `status-banner ${type}`;
  elements.statusBanner.hidden = !message;
}

function clearStatus() {
  elements.statusBanner.hidden = true;
  elements.statusBanner.textContent = "";
}

function showToast(message) {
  const toast = queryElement("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2800);
}

function displayApiError(error) {
  setStatus(error.message || "The request failed. Please try again.", "error");
}

function initializeTheme() {
  if (localStorage.getItem("cloudlog-theme") === "dark") {
    document.documentElement.dataset.theme = "dark";
  }
}

function initializeChartDefaults() {
  if (!window.Chart) return;
  Chart.defaults.font.family = 'Inter, "Segoe UI", Arial, sans-serif';
  Chart.defaults.color = getComputedStyle(document.documentElement).getPropertyValue("--muted").trim();
  Chart.defaults.plugins.legend.labels.usePointStyle = true;
  Chart.defaults.plugins.legend.labels.boxWidth = 7;
}

function destroyChart(name) {
  if (!charts[name]) return;
  charts[name].destroy();
  delete charts[name];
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

function renderStats(stats) {
  const counts = stats?.byLevel || {};
  const total = stats?.totalRecords || 0;
  const percentage = (level) => total ? ((100 * (counts[level] || 0)) / total).toFixed(1) : "0.0";

  queryElement("totalCount").textContent = total.toLocaleString();
  queryElement("infoCount").textContent = (counts.INFO || 0).toLocaleString();
  queryElement("warningCount").textContent = (counts.WARN || 0).toLocaleString();
  queryElement("errorCount").textContent = (counts.ERROR || 0).toLocaleString();
  queryElement("criticalCount").textContent = (counts.CRITICAL || 0).toLocaleString();
  queryElement("infoPercent").textContent = `${percentage("INFO")}% of records`;
  queryElement("warningPercent").textContent = `${percentage("WARN")}% of records`;
  queryElement("errorPercent").textContent = `${Number(stats?.errorPercentage || 0).toFixed(1)}% error rate`;
  queryElement("criticalPercent").textContent = `${percentage("CRITICAL")}% of records`;
  queryElement("totalTrend").textContent = `${(counts.UNKNOWN || 0).toLocaleString()} unknown records`;
}

function renderCharts(stats, timeline) {
  if (!window.Chart) {
    showToast("Chart.js did not load. Check your internet connection.");
    return;
  }

  initializeChartDefaults();
  const counts = stats?.byLevel || {};
  const buckets = timeline?.buckets || [];
  const gridColor = getComputedStyle(document.documentElement).getPropertyValue("--border").trim();
  const timelineLabels = buckets.map((bucket) => `${bucket.hour.slice(5, 10)} ${bucket.hour.slice(11, 16)}`);

  destroyChart("level");
  charts.level = new Chart(queryElement("levelChart"), {
    type: "doughnut",
    data: {
      labels: LEVELS,
      datasets: [{
        data: LEVELS.map((level) => counts[level] || 0),
        backgroundColor: LEVELS.map((level) => LEVEL_COLORS[level]),
        borderWidth: 0,
        hoverOffset: 3
      }]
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
  charts.timeline = new Chart(queryElement("timelineChart"), {
    type: "line",
    data: {
      labels: timelineLabels,
      datasets: [{
        label: "Log records",
        data: buckets.map((bucket) => bucket.total),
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
  charts.errors = new Chart(queryElement("errorChart"), {
    type: "bar",
    data: {
      labels: timelineLabels,
      datasets: [{
        label: "Errors",
        data: buckets.map((bucket) => bucket.errorCount),
        backgroundColor: "#ef4444",
        borderRadius: 4,
        barThickness: 16
      }]
    },
    options: chartOptions(gridColor)
  });

  destroyChart("comparison");
  charts.comparison = new Chart(queryElement("comparisonChart"), {
    type: "bar",
    data: {
      labels: LEVELS,
      datasets: [{
        data: LEVELS.map((level) => counts[level] || 0),
        backgroundColor: LEVELS.map((level) => LEVEL_COLORS[level]),
        borderRadius: 4,
        barThickness: 18
      }]
    },
    options: {
      ...chartOptions(gridColor),
      plugins: { legend: { display: false } }
    }
  });
}

function renderAnomalyList(target, anomalies, compact = false) {
  const items = anomalies || [];
  queryElement(target).innerHTML = items.length
    ? items.slice(0, compact ? 3 : 20).map((item) => `
      <div class="anomaly-item">
        <div class="anomaly-symbol ${item.severity === "high" ? "high" : "medium"}">
          <svg viewBox="0 0 24 24"><path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 9v5M12 17h.01"/></svg>
        </div>
        <div><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.description)}</p></div>
      </div>
    `).join("")
    : `<div class="empty-state"><strong>No anomaly alerts</strong><span>No configured rule was triggered for these records.</span></div>`;

  if (target === "anomalyList") {
    queryElement("navAnomalyCount").textContent = items.length;
  }
}

function renderAnalysisList(target, groups, emptyMessage) {
  const container = queryElement(target);
  if (!groups?.length) {
    container.innerHTML = `<div class="analysis-row"><span>${escapeHtml(emptyMessage)}</span></div>`;
    return;
  }
  container.innerHTML = groups.map((group) => `
    <div class="analysis-row">
      <div>
        <strong>${escapeHtml(group.message)}</strong>
        <p>Last seen: ${escapeHtml(group.lastSeen || "Timestamp unavailable")}</p>
      </div>
      <span class="analysis-count">${group.count} events</span>
    </div>
  `).join("");
}

function renderCriticalEvents(events) {
  const container = queryElement("criticalEventsList");
  if (!events?.length) {
    container.innerHTML = '<div class="analysis-row"><span>No critical events in this filter.</span></div>';
    return;
  }
  container.innerHTML = events.map((event) => `
    <div class="analysis-row">
      <div>
        <strong>${escapeHtml(event.message)}</strong>
        <p>${escapeHtml(event.timestamp || "Timestamp unavailable")} · ${escapeHtml(event.source || "Unknown source")}</p>
      </div>
    </div>
  `).join("");
}

function renderErrorAnalysis(errors) {
  renderAnalysisList("errorGroupsList", errors?.repeatedErrors, "No repeated error groups.");
  renderAnalysisList("commonWarningsList", errors?.commonWarnings, "No warning records.");
  renderCriticalEvents(errors?.criticalEvents);
}

function renderLogRecords(records, total, append = false) {
  const body = elements.logsTableBody;
  if (append) {
    body.insertAdjacentHTML("beforeend", records.map(renderLogRow).join(""));
  } else {
    body.innerHTML = records.map(renderLogRow).join("");
  }

  const displayed = body.querySelectorAll("tr").length;
  elements.emptyState.hidden = total !== 0;
  document.querySelector(".table-scroll").hidden = total === 0;
  queryElement("recordsCountLabel").textContent = `${displayed} of ${total} matching records`;
  queryElement("tableResultCount").textContent = total
    ? `Showing ${displayed} of ${total} matching records`
    : "No matching records";
  elements.loadMoreButton.hidden = displayed >= total || total === 0;
  elements.loadMoreButton.disabled = false;
  elements.loadMoreButton.textContent = "Load more";
}

function renderLogRow(record) {
  const level = record.level === "WARNING" ? "WARN" : record.level;
  return `
    <tr>
      <td>${escapeHtml(record.timestamp || "—")}</td>
      <td><span class="level-badge level-${escapeHtml(level)}">${escapeHtml(record.level)}</span></td>
      <td>${escapeHtml(record.source || "—")}</td>
      <td title="${escapeHtml(record.message)}">${escapeHtml(record.message)}</td>
    </tr>
  `;
}

function validateDateRange(filters) {
  if (filters.from && filters.to && filters.from > filters.to) {
    setStatus("The start date must be on or before the end date.", "error");
    return false;
  }
  return true;
}

async function loadDashboard() {
  const dataset = getSelectedDataset();
  const requestVersion = ++dashboardRequestVersion;
  logRequestVersion += 1;
  currentFilters = getFilters();

  if (!validateDateRange(currentFilters)) return;
  if (!dataset) {
    renderStats({ totalRecords: 0, byLevel: {} });
    renderCharts({ byLevel: {} }, { buckets: [] });
    renderAnomalyList("anomalyList", [], true);
    renderAnomalyList("allAnomalyList", [], false);
    renderErrorAnalysis({ repeatedErrors: [], commonWarnings: [], criticalEvents: [] });
    currentLogPage = { records: [], total: 0 };
    renderLogRecords([], 0);
    return;
  }

  elements.loadMoreButton.disabled = true;
  elements.loadMoreButton.textContent = "Loading...";
  try {
    const [stats, timeline, errors, anomalyData, logPage] = await Promise.all([
      cloudLogApi.getStats(dataset.id, currentFilters),
      cloudLogApi.getTimeline(dataset.id, currentFilters),
      cloudLogApi.getErrors(dataset.id, currentFilters),
      cloudLogApi.getAnomalies(dataset.id, currentFilters),
      cloudLogApi.getLogs(dataset.id, currentFilters, { limit: PAGE_SIZE, offset: 0 })
    ]);

    if (requestVersion !== dashboardRequestVersion || activeDatasetId !== dataset.id) return;

    currentLogPage = { records: logPage.records, total: logPage.total };
    renderStats(stats);
    renderCharts(stats, timeline);
    renderAnomalyList("anomalyList", anomalyData.anomalies, true);
    renderAnomalyList("allAnomalyList", anomalyData.anomalies, false);
    renderErrorAnalysis(errors);
    renderLogRecords(logPage.records, logPage.total);
    clearStatus();
  } catch (error) {
    if (requestVersion === dashboardRequestVersion) displayApiError(error);
  }
}

async function loadMoreLogs() {
  const dataset = getSelectedDataset();
  if (!dataset || currentLogPage.records.length >= currentLogPage.total) return;

  const requestVersion = ++logRequestVersion;
  const offset = currentLogPage.records.length;
  elements.loadMoreButton.disabled = true;
  elements.loadMoreButton.textContent = "Loading...";
  try {
    const result = await cloudLogApi.getLogs(dataset.id, currentFilters, { limit: PAGE_SIZE, offset });
    if (requestVersion !== logRequestVersion || activeDatasetId !== dataset.id) return;
    currentLogPage.records = [...currentLogPage.records, ...result.records];
    currentLogPage.total = result.total;
    renderLogRecords(result.records, result.total, true);
  } catch (error) {
    displayApiError(error);
    elements.loadMoreButton.disabled = false;
    elements.loadMoreButton.textContent = "Load more";
  }
}

function renderDatasetSelect() {
  elements.datasetSelect.innerHTML = datasets.length
    ? datasets.map((dataset) => `
      <option value="${escapeHtml(dataset.id)}"${dataset.id === activeDatasetId ? " selected" : ""}>
        ${escapeHtml(dataset.filename)}
      </option>
    `).join("")
    : '<option value="">No datasets</option>';
  elements.datasetSelect.disabled = datasets.length === 0;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function renderDatasets() {
  const body = queryElement("datasetsTableBody");
  queryElement("datasetsEmptyState").hidden = datasets.length !== 0;
  document.querySelector("#datasetManagementView .table-scroll").hidden = datasets.length === 0;
  body.innerHTML = datasets.map((dataset) => `
    <tr>
      <td>${escapeHtml(dataset.filename)}</td>
      <td>${dataset.parsedCount.toLocaleString()}</td>
      <td>${formatBytes(dataset.originalSizeBytes)}</td>
      <td>${escapeHtml(formatDate(dataset.createdAt))}</td>
      <td>
        <div class="dataset-actions">
          <button class="secondary-button" type="button" data-open-dataset="${escapeHtml(dataset.id)}">Open</button>
          <button class="secondary-button danger-button" type="button" data-delete-dataset="${escapeHtml(dataset.id)}">Delete</button>
        </div>
      </td>
    </tr>
  `).join("");
}

async function refreshDatasets(preferredId = activeDatasetId) {
  const result = await cloudLogApi.listDatasets();
  datasets = result.datasets;
  activeDatasetId = datasets.some((dataset) => dataset.id === preferredId)
    ? preferredId
    : (datasets[0]?.id || null);
  renderDatasetSelect();
  renderDatasets();
  if (datasets.length === 0) {
    setStatus("No datasets yet. Upload a .log or .txt file to start analyzing.", "info");
  }
}

function switchView(view) {
  currentView = view;
  document.querySelectorAll(".nav-item").forEach((item) => {
    item.classList.toggle("active", item.dataset.view === view);
  });

  const datasetPage = view === "datasets";
  const anomalyPage = view === "anomalies";
  document.getElementById("dashboardView").hidden = datasetPage || anomalyPage;
  document.getElementById("datasetManagementView").hidden = !datasetPage;
  document.getElementById("anomalyManagementView").hidden = !anomalyPage;
  queryElement("statsGrid").hidden = view === "logs";
  queryElement("dashboardGrid").hidden = view === "logs";

  const headings = {
    dashboard: ["Dashboard", "Overview of your server activity"],
    logs: ["Log Records", "Search and inspect parsed records"],
    datasets: ["Datasets", "Manage uploaded log files"],
    anomalies: ["Anomalies", "Review rule-based findings"]
  };
  const [title, subtitle] = headings[view];
  queryElement("pageTitle").textContent = title;
  queryElement("pageSubtitle").textContent = subtitle;

  if (view === "logs") elements.recordsPanel.scrollIntoView({ behavior: "smooth", block: "start" });
  closeSidebar();
}

async function exportCsv() {
  const dataset = getSelectedDataset();
  if (!dataset) {
    showToast("Select a dataset before exporting.");
    return;
  }

  const button = queryElement("exportButton");
  button.disabled = true;
  button.textContent = "Preparing...";
  try {
    const filters = getFilters();
    const firstPage = await cloudLogApi.getLogs(dataset.id, filters, { limit: PAGE_SIZE, offset: 0 });
    const records = [...firstPage.records];
    for (let offset = records.length; offset < firstPage.total; offset += PAGE_SIZE) {
      const page = await cloudLogApi.getLogs(dataset.id, filters, { limit: PAGE_SIZE, offset });
      records.push(...page.records);
    }

    const csv = buildLogCsv(records);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${dataset.filename.replace(/\.(log|txt)$/i, "")}-filtered.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    showToast(`Exported ${records.length} filtered records.`);
  } catch (error) {
    displayApiError(error);
  } finally {
    button.disabled = false;
    button.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 4v12M7 11l5 5 5-5M5 20h14"/></svg> CSV';
  }
}

function openUploadDialog() {
  queryElement("uploadFeedback").hidden = true;
  queryElement("uploadDialog").showModal();
}

function resetUploadForm() {
  queryElement("fileInput").value = "";
  queryElement("dropTitle").textContent = "Drop a log file here";
  queryElement("dropDescription").innerHTML = "or <u>browse your computer</u>";
  queryElement("processUpload").disabled = true;
  selectedUploadFile = null;
}

function closeUploadDialog() {
  queryElement("uploadDialog").close();
  resetUploadForm();
}

function showUploadError(message) {
  const feedback = queryElement("uploadFeedback");
  feedback.hidden = false;
  feedback.classList.remove("valid");
  feedback.textContent = message;
}

function validateFile(file) {
  const feedback = queryElement("uploadFeedback");
  feedback.hidden = true;
  feedback.classList.remove("valid");
  if (!file) return false;
  if (!/\.(log|txt)$/i.test(file.name)) {
    showUploadError("Invalid file type. Please select a .log or .txt file.");
    queryElement("processUpload").disabled = true;
    return false;
  }
  if (!file.size) {
    showUploadError("This file is empty.");
    queryElement("processUpload").disabled = true;
    return false;
  }
  if (file.size > 5 * 1024 * 1024) {
    showUploadError("Files must be 5 MiB or smaller.");
    queryElement("processUpload").disabled = true;
    return false;
  }

  selectedUploadFile = file;
  queryElement("dropTitle").textContent = file.name;
  queryElement("dropDescription").textContent = `${(file.size / 1024).toFixed(1)} KB selected`;
  queryElement("processUpload").disabled = false;
  return true;
}

async function processUpload() {
  if (!selectedUploadFile) return;
  const button = queryElement("processUpload");
  button.disabled = true;
  button.textContent = "Uploading...";
  try {
    const result = await cloudLogApi.uploadDataset(selectedUploadFile);
    const dataset = result.dataset;
    closeUploadDialog();
    await refreshDatasets(dataset.id);
    await loadDashboard();
    showToast(`Uploaded ${dataset.filename} (${dataset.parsedCount} records).`);
  } catch (error) {
    showUploadError(error.message || "The upload failed. Please try again.");
  } finally {
    button.textContent = "Process file";
    button.disabled = !selectedUploadFile;
  }
}

async function deleteDataset(id) {
  const dataset = datasets.find((item) => item.id === id);
  if (!dataset || !window.confirm(`Delete "${dataset.filename}" and all its log records?`)) return;
  try {
    await cloudLogApi.deleteDataset(id);
    await refreshDatasets(activeDatasetId === id ? null : activeDatasetId);
    await loadDashboard();
    showToast(`Deleted ${dataset.filename}.`);
  } catch (error) {
    displayApiError(error);
  }
}

function openSidebar() {
  queryElement("sidebar").classList.add("open");
  queryElement("sidebarOverlay").classList.add("show");
}

function closeSidebar() {
  queryElement("sidebar").classList.remove("open");
  queryElement("sidebarOverlay").classList.remove("show");
}

function bindEvents() {
  elements.datasetSelect.addEventListener("change", async (event) => {
    activeDatasetId = event.target.value || null;
    elements.searchInput.value = "";
    elements.levelFilter.value = "";
    elements.fromFilter.value = "";
    elements.toFilter.value = "";
    currentFilters = getFilters();
    clearStatus();
    await loadDashboard();
    if (currentView === "datasets") renderDatasets();
  });

  [elements.searchInput, elements.levelFilter, elements.fromFilter, elements.toFilter].forEach((element) => {
    element.addEventListener(element === elements.searchInput ? "input" : "change", () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(loadDashboard, element === elements.searchInput ? 300 : 0);
    });
  });

  document.getElementById("exportButton").addEventListener("click", exportCsv);
  elements.loadMoreButton.addEventListener("click", loadMoreLogs);
  document.getElementById("uploadButton").addEventListener("click", openUploadDialog);
  document.getElementById("manageUploadButton").addEventListener("click", openUploadDialog);
  document.getElementById("closeUpload").addEventListener("click", closeUploadDialog);
  document.getElementById("cancelUpload").addEventListener("click", closeUploadDialog);
  document.getElementById("viewAnomalies").addEventListener("click", () => switchView("anomalies"));
  document.getElementById("menuButton").addEventListener("click", openSidebar);
  document.getElementById("sidebarOverlay").addEventListener("click", closeSidebar);

  document.getElementById("themeButton").addEventListener("click", async () => {
    const dark = document.documentElement.dataset.theme !== "dark";
    if (dark) document.documentElement.dataset.theme = "dark";
    else delete document.documentElement.dataset.theme;
    localStorage.setItem("cloudlog-theme", dark ? "dark" : "light");
    if (activeDatasetId) await loadDashboard();
  });

  document.querySelectorAll(".nav-item").forEach((item) => {
    item.addEventListener("click", () => switchView(item.dataset.view));
  });

  queryElement("datasetsTableBody").addEventListener("click", (event) => {
    const openButton = event.target.closest("[data-open-dataset]");
    const deleteButton = event.target.closest("[data-delete-dataset]");
    if (openButton) {
      activeDatasetId = openButton.dataset.openDataset;
      renderDatasetSelect();
      switchView("dashboard");
      loadDashboard();
    } else if (deleteButton) {
      deleteDataset(deleteButton.dataset.deleteDataset);
    }
  });

  const fileInput = queryElement("fileInput");
  const dropZone = queryElement("dropZone");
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
    processUpload();
  });
  queryElement("uploadDialog").addEventListener("click", (event) => {
    if (event.target === event.currentTarget) closeUploadDialog();
  });
}

async function initialize() {
  initializeTheme();
  bindEvents();
  try {
    await refreshDatasets(null);
    if (datasets.length) clearStatus();
    await loadDashboard();
  } catch (error) {
    displayApiError(error);
    renderStats({ totalRecords: 0, byLevel: {} });
    renderLogRecords([], 0);
  }
}

document.addEventListener("DOMContentLoaded", initialize);
