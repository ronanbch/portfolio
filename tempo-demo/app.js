const api = `${location.origin}/api`;
let expanded = new Set();
let expandedSites = new Set();
let selected = null;
let latest = null;
let currentPage = "session";
let currentPeriod = "day";
let latestHistory = null;
let historyChartMode = "apps";
const hiddenWindowProcesses = new Set(["applicationframehost", "systemsettings", "textinputhost"]);
// Helper and shell processes stay available in the tables but do not dominate the usage chart.
const chartHiddenProcesses = new Set(["applicationframehost", "systemsettings", "textinputhost", "edgegameassist", "pickerhost", "shellexperiencehost", "snippingtool", "steamwebhelper"]);
const chartHiddenSites = new Set(["newtab", "site inconnu"]);

function isDisplayableWindow(window) {
  return window.isOpen && !hiddenWindowProcesses.has(String(window.process || "").toLowerCase());
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(seconds || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remaining = total % 60;
  return hours ? `${hours} h ${String(minutes).padStart(2, "0")}` : `${minutes} min ${String(remaining).padStart(2, "0")} s`;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function setConnection(online, text) {
  document.getElementById("statusDot").className = `status-dot ${online ? "on" : ""}`;
  document.getElementById("connectionText").textContent = text;
}

function renderMetrics(state) {
  const windows = state.windows.filter(isDisplayableWindow);
  const foreground = windows.find(window => window.foreground);
  const activeTabs = state.tabs.filter(tab => tab.isOpen && tab.mediaPlaying);
  const interaction = windows.reduce((total, window) => total + window.foregroundInteractiveSeconds, 0);
  const minimized = windows.reduce((total, window) => total + window.minimizedSeconds, 0);

  document.getElementById("foregroundMetric").textContent = foreground ? formatDuration(foreground.foregroundSeconds) : "0 min 00 s";
  document.getElementById("foregroundName").textContent = foreground ? `${foreground.process} · ${foreground.title}` : "Aucune fenêtre active détectée";
  document.getElementById("interactionMetric").textContent = formatDuration(interaction);
  document.getElementById("idleLabel").textContent = state.idle ? `Inactif depuis ${formatDuration(state.idleSeconds)}` : "Actif selon le clavier / la souris";
  document.getElementById("mediaMetric").textContent = String(activeTabs.length);
  document.getElementById("minimizedMetric").textContent = formatDuration(minimized);
  document.getElementById("mediaLabel").textContent = `${state.tabs.filter(tab => tab.isOpen && tab.audible).length} onglets avec audio détecté`;
  document.getElementById("sessionLabel").textContent = `Simulation commencée à ${new Date(state.startedAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} · données de cette session`;
  document.getElementById("toggleCollection").textContent = state.collecting ? "Mettre en pause" : "Reprendre la simulation";
  document.getElementById("collectingChip").textContent = state.collecting ? "● Simulation active" : "● Simulation en pause";
  document.getElementById("collectingChip").classList.toggle("paused", !state.collecting);
}

function sortTabs(tabs) {
  const rank = tab => tab.active && tab.windowFocused ? 0 : tab.active ? 1 : tab.mediaPlaying ? 2 : tab.audible ? 3 : 4;
  return [...tabs].sort((left, right) => rank(left) - rank(right) || left.title.localeCompare(right.title, "fr"));
}

function groupTabsBySite(tabs) {
  const groups = new Map();
  for (const tab of tabs) {
    const label = tab.siteLabel || tab.host || "Site inconnu";
    const key = label.toLocaleLowerCase("fr");
    if (!groups.has(key)) groups.set(key, { key, label, tabs: [] });
    groups.get(key).tabs.push(tab);
  }
  const rank = group => {
    if (group.tabs.some(tab => tab.active && tab.windowFocused)) return 0;
    if (group.tabs.some(tab => tab.active)) return 1;
    if (group.tabs.some(tab => tab.mediaPlaying)) return 2;
    if (group.tabs.some(tab => tab.audible)) return 3;
    return 4;
  };
  return [...groups.values()].sort((left, right) => rank(left) - rank(right) || left.label.localeCompare(right.label, "fr"));
}

function tabDisplayTitle(tab) {
  const site = tab.siteLabel || tab.host || "Site inconnu";
  return tab.title && tab.title !== site ? tab.title : `${site} · onglet`;
}

function tabState(tab, windows) {
  if (tab.active && tab.windowFocused) return ["Onglet actif · fenêtre au premier plan", "good"];
  if (tab.active) {
    const browserWindow = windows.find(window => window.process.toLowerCase().includes("chrome") && window.title.startsWith(`${tab.title} - `));
    if (browserWindow) return [`Onglet actif · ${browserWindow.display} · ${browserWindow.visibility.toLowerCase()}`, browserWindow.visibility === "Partiellement recouverte" ? "warn" : ""];
    return ["Onglet actif · autre fenêtre", ""];
  }
  if (tab.mediaPlaying) return ["Lecture média", "media"];
  if (tab.audible) return ["Audio détecté", "media"];
  return ["Onglet ouvert · inactif", ""];
}

function renderRows(state) {
  const rows = document.getElementById("activityRows");
  const groups = new Map();
  for (const window of state.windows.filter(isDisplayableWindow)) {
    const processLabel = window.process;
    if (!groups.has(processLabel)) groups.set(processLabel, []);
    groups.get(processLabel).push(window);
  }
  const chromeTabs = sortTabs(state.tabs.filter(tab => tab.isOpen));
  const browserGroup = [...groups.keys()].find(name => name.toLowerCase().includes("chrome")) || (chromeTabs.length ? "Google Chrome" : null);
  if (browserGroup && !groups.has(browserGroup)) groups.set(browserGroup, []);
  rows.innerHTML = "";
  const allAppNames = [...groups.keys()];
  if (!allAppNames.length) {
    rows.innerHTML = '<tr><td colspan="9" class="empty">Aucune fenêtre utilisateur détectée pour le moment.</td></tr>';
    return;
  }

  const appRank = name => {
    const windows = groups.get(name);
    const tabs = name === browserGroup ? chromeTabs : [];
    if (windows.some(window => window.foreground) || tabs.some(tab => tab.active && tab.windowFocused)) return 0;
    if (windows.some(window => window.visibility === "Visible" || window.visibility === "Partiellement recouverte") || tabs.some(tab => tab.active)) return 1;
    if (windows.some(window => window.visibility === "Minimisée")) return 2;
    return windows.length ? 3 : 4;
  };
  const sortedAppNames = allAppNames.sort((a, b) => {
    return appRank(a) - appRank(b) || a.localeCompare(b, "fr");
  });

  for (const process of sortedAppNames) {
    const windows = groups.get(process);
    const tabs = process === browserGroup ? chromeTabs : [];
    const key = `app:${process}`;
    const open = expanded.has(key);
    const canExpand = windows.length > 0 || tabs.length > 0;
    const foreground = windows.find(window => window.foreground);
    const focusedSeconds = windows.reduce((sum, window) => sum + window.foregroundSeconds, 0);
    const visibleSeconds = windows.reduce((sum, window) => sum + window.visibleSeconds, 0);
    const partialSeconds = windows.reduce((sum, window) => sum + window.partialSeconds, 0);
    const minimizedSeconds = windows.reduce((sum, window) => sum + window.minimizedSeconds, 0);
    const mediaSeconds = tabs.reduce((sum, tab) => sum + tab.mediaSeconds, 0);
    const currentState = foreground ? "Au premier plan" : windows.some(w => w.visibility === "Visible") ? "Visible · sans focus" : windows.some(w => w.visibility === "Partiellement recouverte") ? "Partiellement recouverte" : windows.some(w => w.visibility === "Minimisée") ? "Minimisée" : tabs.length ? "Onglets ouverts" : "Ouverte sans focus";
    const row = document.createElement("tr");
    row.className = "group-row";
    const summary = windows.length ? `${windows.length} fenêtre${windows.length === 1 ? "" : "s"}` : "";
    const focusWindow = windows.find(window => window.foreground) || windows[0];
    const rowAction = focusWindow ? `<button class="activate-button" type="button" data-focus-key="${escapeHtml(focusWindow.key)}">Mettre au premier plan</button>` : "—";
    row.innerHTML = `<td><div class="row-name"><span class="chev ${open ? "open" : ""}" style="${canExpand ? "" : "visibility:hidden"}">▶</span><span class="app-icon">${escapeHtml(process.slice(0, 1).toUpperCase())}</span><span>${escapeHtml(process)} <span class="muted">${summary ? `(${summary}${tabs.length ? ` · ${tabs.length} onglets` : ""})` : tabs.length ? `(${tabs.length} onglets)` : ""}</span></span></div></td><td><span class="pill ${foreground ? "good" : ""}">${escapeHtml(currentState)}</span></td><td>${formatDuration(focusedSeconds)}</td><td>${formatDuration(visibleSeconds)}</td><td>${formatDuration(partialSeconds)}</td><td>${formatDuration(minimizedSeconds)}</td><td>${formatDuration(windows.reduce((sum, window) => sum + window.openBackgroundSeconds, 0))}</td><td>${formatDuration(mediaSeconds)}</td><td>${rowAction}</td>`;
    row.addEventListener("click", () => {
      selected = { type: "app", process };
      if (canExpand) open ? expanded.delete(key) : expanded.add(key);
      renderRows(latest);
      showAppDetail(process, windows, tabs);
    });
    row.querySelector("[data-focus-key]")?.addEventListener("click", event => { event.stopPropagation(); activateWindow(focusWindow.key); });
    rows.appendChild(row);

    if (!open) continue;
    for (const window of windows) {
      const windowRow = document.createElement("tr");
      windowRow.className = "child-row";
      windowRow.innerHTML = `<td><div class="row-name"><span class="app-icon">▱</span><span>${escapeHtml(window.title || "Fenêtre sans titre")}</span></div></td><td><span class="pill ${window.foreground ? "good" : window.visibility === "Partiellement recouverte" ? "warn" : ""}">${window.foreground ? "Premier plan" : escapeHtml(window.visibility)}${window.idle && window.foreground ? " · inactif" : ""}</span></td><td>${formatDuration(window.foregroundSeconds)}</td><td>${formatDuration(window.visibleSeconds)}</td><td>${formatDuration(window.partialSeconds)}</td><td>${formatDuration(window.hiddenSeconds + window.minimizedSeconds)}</td><td>${formatDuration(window.openBackgroundSeconds)}</td><td>—</td><td><button class="activate-button" type="button" data-focus-key="${escapeHtml(window.key)}">Mettre au premier plan</button></td>`;
      windowRow.addEventListener("click", event => { event.stopPropagation(); selected = { type: "window", window }; showWindowDetail(window); });
      windowRow.querySelector("[data-focus-key]").addEventListener("click", event => { event.stopPropagation(); activateWindow(window.key); });
      rows.appendChild(windowRow);
    }

    for (const site of groupTabsBySite(tabs)) {
      const siteKey = `${process}:${site.key}`;
      const siteOpen = expandedSites.has(siteKey);
      const siteActive = site.tabs.some(tab => tab.active && tab.windowFocused);
      const siteMedia = site.tabs.some(tab => tab.mediaPlaying);
      const siteAudible = site.tabs.some(tab => tab.audible);
      const siteState = siteActive ? "Onglet actif · fenêtre au premier plan" : site.tabs.some(tab => tab.active) ? "Onglet actif · autre fenêtre" : siteMedia ? "Lecture média" : siteAudible ? "Audio détecté" : "Onglets ouverts";
      const siteRow = document.createElement("tr");
      siteRow.className = "child-row site-row";
      siteRow.innerHTML = `<td><div class="row-name"><span class="chev ${siteOpen ? "open" : ""}">▶</span><span class="app-icon">●</span><span>${escapeHtml(site.label)} <span class="muted">(${site.tabs.length} onglet${site.tabs.length === 1 ? "" : "s"})</span></span></div></td><td><span class="pill ${siteActive ? "good" : siteMedia || siteAudible ? "media" : ""}">${siteState}</span></td><td>${formatDuration(site.tabs.reduce((sum, tab) => sum + tab.activeSeconds, 0))}</td><td>—</td><td>—</td><td>—</td><td>${formatDuration(site.tabs.reduce((sum, tab) => sum + tab.openBackgroundSeconds, 0))}</td><td>${formatDuration(site.tabs.reduce((sum, tab) => sum + tab.mediaSeconds, 0))}</td><td>—</td>`;
      siteRow.addEventListener("click", event => {
        event.stopPropagation();
        siteOpen ? expandedSites.delete(siteKey) : expandedSites.add(siteKey);
        renderRows(latest);
      });
      rows.appendChild(siteRow);

      if (!siteOpen) continue;
      for (const tab of sortTabs(site.tabs)) {
        const [label, className] = tabState(tab, state.windows);
        const tabRow = document.createElement("tr");
        tabRow.className = "child-row tab-child";
        tabRow.innerHTML = `<td><div class="row-name"><span class="app-icon">↳</span><span>${escapeHtml(tabDisplayTitle(tab))} <span class="muted">${escapeHtml(tab.host)}</span></span></div></td><td><span class="pill ${className}">${label}</span></td><td>${formatDuration(tab.activeSeconds)}</td><td>—</td><td>—</td><td>—</td><td>${formatDuration(tab.openBackgroundSeconds)}</td><td>${formatDuration(tab.mediaSeconds)}</td><td>—</td>`;
        tabRow.addEventListener("click", event => { event.stopPropagation(); selected = { type: "tab", tab }; showTabDetail(tab); });
        rows.appendChild(tabRow);
      }
    }
  }
}

function showAppDetail(process, windows, tabs) {
  document.getElementById("detailSubtitle").textContent = process;
  document.getElementById("detailContent").className = "detail-content";
  const focusHint = windows.length ? "Utilise la colonne Action pour afficher sa fenêtre." : "Aucune fenêtre utilisateur n’est ouverte pour cette application.";
  document.getElementById("detailContent").innerHTML = `<div class="detail-line"><span>Fenêtres détectées</span><strong>${windows.length}</strong></div><div class="detail-line"><span>Premier plan</span><strong>${formatDuration(windows.reduce((sum, w) => sum + w.foregroundSeconds, 0))}</strong></div><div class="detail-line"><span>Interaction au premier plan</span><strong>${formatDuration(windows.reduce((sum, w) => sum + w.foregroundInteractiveSeconds, 0))}</strong></div><div class="detail-line"><span>Ouverte sans focus</span><strong>${formatDuration(windows.reduce((sum, w) => sum + w.openBackgroundSeconds, 0))}</strong></div><div class="detail-line"><span>Partiellement recouverte</span><strong>${formatDuration(windows.reduce((sum, w) => sum + w.partialSeconds, 0))}</strong></div><div class="detail-line"><span>Onglets Chrome</span><strong>${tabs.length}</strong></div><p class="focus-hint">${focusHint}</p>`;
}

function renderClosedApps(state) {
  const rows = document.getElementById("closedRows");
  const openProcesses = new Set(state.windows.filter(isDisplayableWindow).map(window => window.process.toLocaleLowerCase("fr")));
  const groups = new Map();
  for (const window of state.windows) {
    const process = String(window.process || "");
    const key = process.toLocaleLowerCase("fr");
    if (window.isOpen || !process || hiddenWindowProcesses.has(key) || openProcesses.has(key)) continue;
    if (!groups.has(key)) groups.set(key, { process, windows: [] });
    groups.get(key).windows.push(window);
  }

  const closedApps = [...groups.values()].sort((left, right) => {
    const leftClosed = Math.max(...left.windows.map(window => new Date(window.lastSeen).getTime()));
    const rightClosed = Math.max(...right.windows.map(window => new Date(window.lastSeen).getTime()));
    return rightClosed - leftClosed || left.process.localeCompare(right.process, "fr");
  });
  rows.innerHTML = "";
  if (!closedApps.length) {
    rows.innerHTML = '<tr><td colspan="9" class="empty">Aucune application fermée durant cette session.</td></tr>';
    return;
  }

  for (const app of closedApps) {
    const key = `closed:${app.process.toLocaleLowerCase("fr")}`;
    const open = expanded.has(key);
    const windows = app.windows;
    const seconds = field => windows.reduce((sum, window) => sum + window[field], 0);
    const summary = `${windows.length} fenêtre${windows.length === 1 ? "" : "s"}`;
    const row = document.createElement("tr");
    row.className = "group-row";
    row.innerHTML = `<td><div class="row-name"><span class="chev ${open ? "open" : ""}">▶</span><span class="app-icon">${escapeHtml(app.process.slice(0, 1).toUpperCase())}</span><span>${escapeHtml(app.process)} <span class="muted">(${summary})</span></span></div></td><td><span class="pill">Fermée</span></td><td>${formatDuration(seconds("foregroundSeconds"))}</td><td>${formatDuration(seconds("visibleSeconds"))}</td><td>${formatDuration(seconds("partialSeconds"))}</td><td>${formatDuration(windows.reduce((sum, window) => sum + window.hiddenSeconds + window.minimizedSeconds, 0))}</td><td>${formatDuration(seconds("openBackgroundSeconds"))}</td><td>—</td><td>—</td>`;
    row.addEventListener("click", () => {
      open ? expanded.delete(key) : expanded.add(key);
      renderClosedApps(latest);
      showClosedAppDetail(app.process, windows);
    });
    rows.appendChild(row);

    if (!open) continue;
    for (const window of windows) {
      const closedAt = new Date(window.lastSeen).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      const windowRow = document.createElement("tr");
      windowRow.className = "child-row";
      windowRow.innerHTML = `<td><div class="row-name"><span class="app-icon">▱</span><span>${escapeHtml(window.title || "Fenêtre sans titre")}</span></div></td><td><span class="pill">Fermée · ${closedAt}</span></td><td>${formatDuration(window.foregroundSeconds)}</td><td>${formatDuration(window.visibleSeconds)}</td><td>${formatDuration(window.partialSeconds)}</td><td>${formatDuration(window.hiddenSeconds + window.minimizedSeconds)}</td><td>${formatDuration(window.openBackgroundSeconds)}</td><td>—</td><td>—</td>`;
      windowRow.addEventListener("click", event => {
        event.stopPropagation();
        showWindowDetail(window);
      });
      rows.appendChild(windowRow);
    }
  }
}

function showClosedAppDetail(process, windows) {
  const latestClose = Math.max(...windows.map(window => new Date(window.lastSeen).getTime()));
  const seconds = field => windows.reduce((sum, window) => sum + window[field], 0);
  document.getElementById("detailSubtitle").textContent = `${process} · fermée`;
  document.getElementById("detailContent").className = "detail-content";
  document.getElementById("detailContent").innerHTML = `<div class="detail-line"><span>Fenêtres fermées</span><strong>${windows.length}</strong></div><div class="detail-line"><span>Dernière fermeture</span><strong>${new Date(latestClose).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</strong></div><div class="detail-line"><span>Au premier plan</span><strong>${formatDuration(seconds("foregroundSeconds"))}</strong></div><div class="detail-line"><span>Visible</span><strong>${formatDuration(seconds("visibleSeconds"))}</strong></div><div class="detail-line"><span>Ouverte sans focus</span><strong>${formatDuration(seconds("openBackgroundSeconds"))}</strong></div>`;
}

async function activateWindow(key) {
  try {
    const response = await fetch(`${api}/focus`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key }) });
    if (!response.ok) alert("Windows n’a pas pu mettre cette fenêtre au premier plan. Elle a peut-être été fermée ou son application refuse le changement de fenêtre.");
    else await refresh();
  } catch {
    alert("Impossible de joindre le collecteur Tempo.");
  }
}

function showWindowDetail(window) {
  document.getElementById("detailSubtitle").textContent = window.title || window.process;
  document.getElementById("detailContent").className = "detail-content";
  const appLabel = window.process.toLowerCase() === "applicationframehost" ? `${window.title || "Application Windows"} (application Windows)` : window.process;
  const closedLine = window.isOpen ? "" : `<div class="detail-line"><span>Fermée</span><strong>${new Date(window.lastSeen).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</strong></div>`;
  document.getElementById("detailContent").innerHTML = `<div class="detail-line"><span>Application</span><strong>${escapeHtml(appLabel)}</strong></div><div class="detail-line"><span>Écran</span><strong>${escapeHtml(window.display)}</strong></div><div class="detail-line"><span>Visibilité</span><strong>${escapeHtml(window.visibility)}</strong></div>${closedLine}<div class="detail-line"><span>Au premier plan</span><strong>${formatDuration(window.foregroundSeconds)}</strong></div><div class="detail-line"><span>Premier plan avec interaction</span><strong>${formatDuration(window.foregroundInteractiveSeconds)}</strong></div><div class="detail-line"><span>Visible / recouverte / minimisée</span><strong>${formatDuration(window.visibleSeconds)} / ${formatDuration(window.partialSeconds)} / ${formatDuration(window.minimizedSeconds)}</strong></div>`;
}

function showTabDetail(tab) {
  document.getElementById("detailSubtitle").textContent = tab.title || "Onglet Chrome";
  document.getElementById("detailContent").className = "detail-content";
  document.getElementById("detailContent").innerHTML = `<div class="detail-line"><span>Site</span><strong>${escapeHtml(tab.host)}</strong></div><div class="detail-line"><span>Onglet actif dans la fenêtre</span><strong>${tab.active ? "Oui" : "Non"}</strong></div><div class="detail-line"><span>Fenêtre Chrome au premier plan</span><strong>${tab.windowFocused ? "Oui" : "Non"}</strong></div><div class="detail-line"><span>Audio détecté</span><strong>${tab.audible ? "Oui" : "Non"}</strong></div><div class="detail-line"><span>Lecture média</span><strong>${tab.mediaPlaying ? "Oui" : "Non"}</strong></div><div class="detail-line"><span>Temps actif / ouvert sans focus / média</span><strong>${formatDuration(tab.activeSeconds)} / ${formatDuration(tab.openBackgroundSeconds)} / ${formatDuration(tab.mediaSeconds)}</strong></div>`;
}

function render(state) {
  latest = state;
  renderMetrics(state);
  renderRows(state);
  renderClosedApps(state);
  const connected = state.browserStatus === "Extension connectée";
  setConnection(true, state.collecting ? "Démonstration · données fictives" : "Démonstration en pause");
  if (!connected) document.getElementById("mediaLabel").textContent = `${state.browserStatus} · ${state.tabs.filter(tab => tab.isOpen).length} onglet(s) observé(s)`;
}

async function refresh() {
  try {
    const response = await fetch(`${api}/state`, { cache: "no-store" });
    if (!response.ok) throw new Error("Le collecteur ne répond pas.");
    render(await response.json());
  } catch (error) {
    setConnection(false, "Collecteur hors ligne");
  }
}

function todayLocalDate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function displayPeriodRange(history) {
  const start = new Date(`${history.startDate}T00:00:00`);
  const end = new Date(`${history.endDate}T00:00:00`);
  if (history.period === "day") return new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(start);
  if (history.period === "month") return new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" }).format(start);
  if (history.period === "year") return String(start.getFullYear());
  const fmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" });
  return `Du ${fmt.format(start)} au ${fmt.format(end)}`;
}

function renderHistory(history) {
  latestHistory = history;
  renderParallel(history);
  document.getElementById("historyRange").textContent = displayPeriodRange(history);
  const metric = document.getElementById("chartMetric").value;
  const showingSites = historyChartMode === "sites";
  const chartRows = showingSites
    ? history.sites.filter(site => !chartHiddenSites.has(String(site.site || "").toLowerCase()) && !/^[a-p]{32}$/.test(String(site.site || "")))
    : history.applications.filter(app => !chartHiddenProcesses.has(String(app.process || "").toLowerCase()));
  const metricTotal = chartRows.reduce((sum, row) => sum + row[metric], 0);
  const chart = document.getElementById("historyChart");
  const ranked = chartRows.filter(row => row[metric] > 0).sort((left, right) => right[metric] - left[metric]);
  document.getElementById("historyChartTitle").textContent = showingSites ? "Google Chrome · répartition par site" : "Répartition par application";
  document.getElementById("historyChartCaption").textContent = showingSites
    ? "Part de chaque site dans l’activité des onglets Chrome."
    : "Les composants techniques sont masqués du graphique. Clique sur Google Chrome pour voir ses sites.";
  if (!ranked.length || metricTotal <= 0) {
    chart.innerHTML = '<p class="empty">Aucune donnée pour cette période.</p>';
  } else {
    const maximum = Math.max(...ranked.map(app => app[metric]));
    chart.innerHTML = ranked.map(app => {
      const value = app[metric];
      const share = value / metricTotal * 100;
      const width = value / maximum * 100;
      const label = showingSites ? app.site : app.process;
      const drillable = !showingSites && String(app.process || "").toLowerCase().includes("chrome");
      return `<div class="history-bar-row ${drillable ? "drillable" : ""}" ${drillable ? 'data-drill-chrome="true" role="button" tabindex="0"' : ""}><span class="history-bar-name" title="${escapeHtml(label)}">${escapeHtml(label)}</span><span class="history-bar-track"><i style="width:${width.toFixed(1)}%"></i></span><span class="history-bar-value">${share.toFixed(1)}% · ${formatDuration(value)}</span></div>`;
    }).join("");
    chart.querySelectorAll("[data-drill-chrome]").forEach(row => {
      const open = () => setHistoryChartMode("sites");
      row.addEventListener("click", open);
      row.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(); } });
    });
  }

  const appRows = document.getElementById("historyApps");
  appRows.innerHTML = history.applications.length ? history.applications.map(app => `<tr><td>${escapeHtml(app.process)}</td><td>${formatDuration(app.foregroundSeconds)}</td><td>${formatDuration(app.foregroundInteractiveSeconds)}</td><td>${formatDuration(app.visibleSeconds)}</td><td>${formatDuration(app.partialSeconds)}</td><td>${formatDuration(app.minimizedSeconds)}</td><td>${formatDuration(app.hiddenSeconds)}</td><td>${formatDuration(app.openBackgroundSeconds)}</td></tr>`).join("") : '<tr><td colspan="8" class="empty">Aucune application enregistrée pour cette période.</td></tr>';
  const siteRows = document.getElementById("historySites");
  siteRows.innerHTML = history.sites.length ? history.sites.map(site => `<tr><td>${escapeHtml(site.site)}</td><td>${formatDuration(site.activeSeconds)}</td><td>${formatDuration(site.openBackgroundSeconds)}</td><td>${formatDuration(site.mediaSeconds)}</td></tr>`).join("") : '<tr><td colspan="4" class="empty">Aucun onglet observé pour cette période.</td></tr>';
}

function renderParallel(history) {
  const body = document.getElementById("historyParallel");
  const summary = document.getElementById("parallelSummary");
  if (!history.parallel) {
    body.innerHTML = '<tr><td colspan="4" class="empty">Relance Tempo après l’avoir recompilé pour voir cette vue.</td></tr>';
    return;
  }
  const groups = new Map();
  for (const row of history.parallel) {
    // « ▶ » signale ce qui était en lecture ; le reste était seulement visible sur l’autre écran.
    const beside = [...(row.media ? row.media.split(" + ").map(name => `▶ ${name}`) : []), ...(row.otherScreen ? row.otherScreen.split(" + ") : [])].join(" + ");
    const key = JSON.stringify([row.main, beside]);
    const group = groups.get(key) || { main: row.main, beside, seconds: 0, idle: 0 };
    group.seconds += row.seconds;
    group.idle += row.idleSeconds;
    groups.set(key, group);
  }
  const all = [...groups.values()];
  const total = all.reduce((sum, row) => sum + row.seconds, 0);
  const together = all.filter(row => row.beside).reduce((sum, row) => sum + row.seconds, 0);
  summary.textContent = total > 0 ? `${formatDuration(together)} avec autre chose à côté, sur ${formatDuration(total)} mesurées. ▶ = en lecture.` : "Ce qui était au premier plan, et ce qu’il y avait à côté.";
  const rows = all.filter(row => row.seconds >= 60).sort((left, right) => right.seconds - left.seconds).slice(0, 25);
  body.innerHTML = rows.length ? rows.map(row => `<tr><td>${escapeHtml(row.main)}</td><td>${row.beside ? escapeHtml(row.beside) : '<span class="muted">rien</span>'}</td><td>${formatDuration(row.seconds)}</td><td>${formatDuration(row.idle)}</td></tr>`).join("") : '<tr><td colspan="4" class="empty">Aucune activité d’au moins une minute sur cette période.</td></tr>';
}

function setHistoryChartMode(mode) {
  historyChartMode = mode;
  const showingSites = mode === "sites";
  const select = document.getElementById("chartMetric");
  select.innerHTML = showingSites
    ? '<option value="activeSeconds">Onglet actif</option><option value="mediaSeconds">Média en lecture</option><option value="openBackgroundSeconds">Onglets ouverts sans focus</option>'
    : '<option value="foregroundSeconds">Premier plan</option><option value="foregroundInteractiveSeconds">Interaction clavier/souris</option>';
  document.getElementById("chartBackButton").classList.toggle("hidden", !showingSites);
  document.getElementById("historyAppsPanel").classList.toggle("hidden", showingSites);
  document.getElementById("historySitesTitle").textContent = showingSites ? "Sites de Google Chrome" : "Sites web";
  document.getElementById("historySitesCaption").textContent = showingSites ? "Durées agrégées par site pour la période choisie." : "Activité des onglets observés dans Chrome.";
  if (latestHistory) renderHistory(latestHistory);
}

let historyRequest = 0;

// Affiche le préchargement à la place de toute la page, avec l'avancement réel quand le journal est relu.
function showHistoryLoader(request) {
  const page = document.getElementById("historyPage");
  const bar = document.getElementById("loaderBar");
  const detail = document.getElementById("loaderDetail");
  page.classList.add("loading");
  bar.style.width = "";
  bar.classList.add("waiting");
  detail.textContent = "";
  const poll = setInterval(async () => {
    try {
      const { percent } = await (await fetch(`${api}/history/progress`, { cache: "no-store" })).json();
      if (request !== historyRequest || percent < 0) return;
      bar.classList.remove("waiting");
      bar.style.width = `${percent}%`;
      detail.textContent = `Lecture de l’historique : ${percent} %`;
    } catch { /* la barre reste animée */ }
  }, 300);
  return () => {
    clearInterval(poll);
    if (request === historyRequest) page.classList.remove("loading");
  };
}

async function loadHistory({ silent = false } = {}) {
  // L'actualisation de chaque minute ne doit ni masquer la page ni couper un chargement en cours.
  if (silent && document.getElementById("historyPage").classList.contains("loading")) return;
  const request = ++historyRequest;
  const done = silent ? () => {} : showHistoryLoader(request);
  const date = document.getElementById("historyDate").value || todayLocalDate();
  const query = new URLSearchParams({ period: currentPeriod, date });
  try {
    const response = await fetch(`${api}/history?${query}`, { cache: "no-store" });
    if (!response.ok) throw new Error("L’historique n’a pas pu être chargé.");
    const history = await response.json();
    if (request === historyRequest) renderHistory(history);
  } catch {
    if (request === historyRequest) document.getElementById("historyChart").innerHTML = '<p class="empty">Impossible de charger les données historiques.</p>';
  } finally {
    done();
  }
}

function shiftPeriod(direction) {
  const value = document.getElementById("historyDate").value || todayLocalDate();
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (currentPeriod === "day") date.setDate(date.getDate() + direction);
  else if (currentPeriod === "week") date.setDate(date.getDate() + 7 * direction);
  else if (currentPeriod === "month") {
    date.setDate(1);
    date.setMonth(date.getMonth() + direction);
    date.setDate(Math.min(day, new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()));
  } else {
    date.setFullYear(date.getFullYear() + direction);
  }
  document.getElementById("historyDate").value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  loadHistory();
}

document.getElementById("toggleCollection").addEventListener("click", async () => {
  if (!latest) return;
  const response = await fetch(`${api}/collecting`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: !latest.collecting }) });
  if (response.ok) render(await response.json());
});

document.getElementById("clearData").addEventListener("click", async () => {
  if (!confirm("Effacer tout l’historique local et remettre à zéro les compteurs de la session ? L’état de collecte (active ou en pause) reste inchangé.")) return;
  await fetch(`${api}/data`, { method: "DELETE" });
  await refresh();
});

document.querySelectorAll(".nav-button").forEach(button => button.addEventListener("click", () => {
  document.querySelector(".nav-button.selected")?.classList.remove("selected");
  button.classList.add("selected");
  const page = button.dataset.page;
  currentPage = page === "help" ? "help" : page === "session" ? "session" : "history";
  if (currentPage === "history") {
    currentPeriod = page;
    document.getElementById("historyTitle").textContent = `Vue ${page === "day" ? "jour" : page === "week" ? "semaine" : page === "month" ? "mois" : "année"}`;
    document.getElementById("currentPeriod").textContent = page === "day" ? "Aujourd’hui" : page === "week" ? "Cette semaine" : page === "month" ? "Ce mois" : "Cette année";
    document.getElementById("historyDate").value ||= todayLocalDate();
    loadHistory();
  }
  document.getElementById("livePage").classList.toggle("hidden", currentPage !== "session");
  document.getElementById("historyPage").classList.toggle("hidden", currentPage !== "history");
  document.getElementById("helpPage").classList.toggle("hidden", currentPage !== "help");
  document.getElementById("breadcrumb").textContent = currentPage === "help" ? "États & confidentialité" : currentPage === "session" ? "Activité de la session" : document.getElementById("historyTitle").textContent;
}));

document.getElementById("previousPeriod").addEventListener("click", () => shiftPeriod(-1));
document.getElementById("nextPeriod").addEventListener("click", () => shiftPeriod(1));
document.getElementById("currentPeriod").addEventListener("click", () => { document.getElementById("historyDate").value = todayLocalDate(); loadHistory(); });
document.getElementById("historyDate").addEventListener("change", () => loadHistory());
document.getElementById("chartMetric").addEventListener("change", () => { if (latestHistory) renderHistory(latestHistory); });
document.getElementById("chartBackButton").addEventListener("click", () => setHistoryChartMode("apps"));

refresh();
setInterval(refresh, 1000);
setInterval(() => { if (currentPage === "history") loadHistory({ silent: true }); }, 60000);
