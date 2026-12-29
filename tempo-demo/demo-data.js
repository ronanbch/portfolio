// Démo en ligne : remplace le collecteur Windows par des données inventées. Rien n'est mesuré ni envoyé.
(() => {
  const realFetch = window.fetch.bind(window);
  const opened = Date.now() - 95 * 60000;
  let collecting = true, frozen = 0;
  const elapsed = () => collecting ? (Date.now() - opened) / 1000 - frozen : pausedAt;
  let pausedAt = 0;

  // Activité principale, lecture à côté, autre écran, minutes d'une journée type, minutes sans clavier/souris.
  const day = [
    ["Figma", "Twitch", "", 72, 6], ["Figma", "", "Notion", 48, 0], ["claude.ai", "YouTube", "", 41, 3],
    ["Visual Studio Code", "Twitch", "", 37, 2], ["mail.google.com", "", "Figma", 26, 0], ["YouTube", "", "Discord", 34, 14],
    ["claude.ai", "", "Visual Studio Code", 29, 0], ["Twitch", "", "Google Chrome (onglet non identifié)", 18, 7],
    ["Notion", "", "", 21, 1], ["Figma", "Spotify", "", 33, 0]
  ];
  const browserSites = ["claude.ai", "mail.google.com", "YouTube", "Twitch"];
  const factors = { day: 1, week: 5.4, month: 22, year: 240 };

  function history(period, date) {
    const selected = new Date(`${date}T12:00:00`);
    const iso = value => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
    let start = new Date(selected), end = new Date(selected);
    if (period === "week") { start.setDate(start.getDate() - (start.getDay() + 6) % 7); end = new Date(start); end.setDate(end.getDate() + 6); }
    if (period === "month") { start = new Date(selected.getFullYear(), selected.getMonth(), 1, 12); end = new Date(selected.getFullYear(), selected.getMonth() + 1, 0, 12); }
    if (period === "year") { start = new Date(selected.getFullYear(), 0, 1, 12); end = new Date(selected.getFullYear(), 11, 31, 12); }

    const parallel = day.map(([main, media, otherScreen, minutes, idle], index) => {
      const variation = 0.75 + ((selected.getDate() * 7 + index * 3) % 10) / 20;
      const scale = 60 * (factors[period] || 1) * variation;
      return { main, media, otherScreen, seconds: Math.round(minutes * scale), idleSeconds: Math.round(idle * scale) };
    });
    const apps = new Map(), sites = new Map();
    const site = name => sites.get(name) || sites.set(name, { site: name, activeSeconds: 0, openBackgroundSeconds: 0, mediaSeconds: 0 }).get(name);
    for (const row of parallel) {
      const name = browserSites.includes(row.main) ? "Google Chrome" : row.main;
      const app = apps.get(name) || apps.set(name, { process: name, foregroundSeconds: 0, foregroundInteractiveSeconds: 0, openBackgroundSeconds: 0, visibleSeconds: 0, partialSeconds: 0, hiddenSeconds: 0, minimizedSeconds: 0 }).get(name);
      app.foregroundSeconds += row.seconds;
      app.foregroundInteractiveSeconds += row.seconds - row.idleSeconds;
      app.visibleSeconds += row.seconds;
      app.openBackgroundSeconds += Math.round(row.seconds * 0.8);
      app.minimizedSeconds += Math.round(row.seconds * 0.3);
      app.partialSeconds += Math.round(row.seconds * 0.1);
      if (browserSites.includes(row.main)) site(row.main).activeSeconds += row.seconds;
      if (row.media === "Twitch" || row.media === "YouTube") site(row.media).mediaSeconds += row.seconds;
      if (row.main === "Twitch" || row.main === "YouTube") site(row.main).mediaSeconds += row.seconds;
    }
    for (const entry of sites.values()) entry.openBackgroundSeconds = Math.round(entry.mediaSeconds * 0.6 + entry.activeSeconds * 0.4);
    const applications = [...apps.values()].sort((a, b) => b.foregroundSeconds - a.foregroundSeconds);
    return { period, startDate: iso(start), endDate: iso(end), totalForegroundSeconds: applications.reduce((s, a) => s + a.foregroundSeconds, 0),
      applications, sites: [...sites.values()].sort((a, b) => b.activeSeconds - a.activeSeconds), parallel };
  }

  function state() {
    const t = elapsed();
    const now = new Date().toISOString(), first = new Date(opened).toISOString();
    const win = (key, process, title, display, visibility, foreground, share) => ({ key, processId: Number(key), process, title, display, visibility, isOpen: true, foreground, idle: false,
      foregroundSeconds: t * share, foregroundInteractiveSeconds: t * share * 0.93, openBackgroundSeconds: t * (1 - share), visibleSeconds: visibility === "Visible" ? t * 0.9 : t * share,
      partialSeconds: visibility === "Partiellement recouverte" ? t * 0.4 : 0, hiddenSeconds: 0, minimizedSeconds: visibility === "Minimisée" ? t * 0.7 : 0, firstSeen: first, lastSeen: now });
    const tab = (tabId, windowId, title, host, siteLabel, active, playing, share) => ({ tabId, windowId, title, host, siteLabel, isOpen: true, active, windowFocused: false, audible: playing, mediaPlaying: playing,
      activeSeconds: t * share, openBackgroundSeconds: t * (1 - share), mediaSeconds: playing ? t * 0.85 : 0, firstSeen: first });
    return { timestamp: now, collecting, idle: false, idleSeconds: 0, startedAt: first, storagePath: null, foregroundKey: "1", browserStatus: "Extension connectée",
      windows: [
        win("1", "Figma", "Maquettes - Figma", "Écran 1", "Visible", true, 0.56),
        win("2", "Google Chrome", "Live design - Twitch - Google Chrome", "Écran 2", "Visible", false, 0.12),
        win("3", "Google Chrome", "Boîte de réception - Google Chrome", "Écran 1", "Partiellement recouverte", false, 0.18),
        win("4", "Visual Studio Code", "demo.js - Visual Studio Code", "Écran 1", "Minimisée", false, 0.14)
      ],
      tabs: [
        tab(11, 2, "Live design - Twitch", "www.twitch.tv", "Twitch", true, true, 0.12),
        tab(12, 3, "Boîte de réception", "mail.google.com", "mail.google.com", true, false, 0.1),
        tab(13, 3, "Tutoriel prototypage - YouTube", "www.youtube.com", "YouTube", false, false, 0.08)
      ] };
  }

  const reply = body => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }));
  window.fetch = (input, options = {}) => {
    const url = new URL(String(input), location.href);
    if (!url.pathname.startsWith("/api/")) return realFetch(input, options);
    if (url.pathname === "/api/state") return reply(state());
    if (url.pathname === "/api/history") return reply(history(url.searchParams.get("period"), url.searchParams.get("date")));
    if (url.pathname === "/api/history/progress") return reply({ percent: -1 });
    if (url.pathname === "/api/collecting") {
      const enabled = JSON.parse(options.body).enabled;
      if (!enabled) pausedAt = elapsed(); else frozen = (Date.now() - opened) / 1000 - pausedAt;
      collecting = enabled;
      return reply(state());
    }
    return reply({ success: true });
  };

  // La démo s'ouvre sur la journée, là où se trouve la vue « En parallèle ».
  addEventListener("load", () => {
    document.querySelector('[data-page="day"]').click();
    if (new URLSearchParams(location.search).get("lang") === "en") {
      document.getElementById("demoText").textContent = "Demo with made-up data: nothing is measured on your computer. The interface is in French.";
      const back = document.getElementById("demoBack");
      back.textContent = "← Back to the portfolio";
      back.href = "/en/";
    }
  });
})();
