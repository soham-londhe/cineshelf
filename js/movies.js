const TMDB_PROXY = "/.netlify/functions/tmdb";
const IMG = "https://image.tmdb.org/t/p/w500";
const IMG_SMALL = "https://image.tmdb.org/t/p/w92";
const VIEW_KEY = "cineshelf_view";
const LOGO_KEY = "cineshelf_logos_v1";
const META_KEY = "cineshelf_meta_v1";

function tmdb(path, params = {}) {
  const qs = new URLSearchParams({ path, ...params });
  return fetch(`${TMDB_PROXY}?${qs}`).then((r) => {
    if (!r.ok) throw new Error("TMDB error");
    return r.json();
  });
}

function detectAnime(r) {
  const hasAnim = (r.genre_ids || []).includes(16) || (r.genres || []).some((g) => g.id === 16);
  return hasAnim && r.original_language === "ja";
}

function formatStars(val) {
  const n = Number(val) || 0;
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function formatHours(mins) {
  if (!mins || mins <= 0) return "0h";
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  return h >= 100 ? `${h}h` : `${h}h ${m}m`;
}

$(function () {
  let viewMode = localStorage.getItem(VIEW_KEY) || "cover";
  let activeCategory = "all";
  let activeStatsTab = "all";
  let activeStatsYear = "all";
  let activeId = null;
  let activeType = null;
  const seasonCache = {};
  const expandedRows = {};
  const logoCache = JSON.parse(localStorage.getItem(LOGO_KEY) || "{}");
  const metaCache = JSON.parse(localStorage.getItem(META_KEY) || "{}");
  const logoPending = new Set();
  const metaPending = new Set();

  $("body").append(`
    <div id="book-modal" class="modal hidden">
      <div class="modal-box">
        <button type="button" id="close-book-btn" class="modal-close">&times;</button>
        <div id="book-modal-body" class="modal-body"></div>
      </div>
    </div>

    <div id="bulk-modal" class="modal hidden">
      <div class="modal-box" style="max-width: 480px;">
        <button type="button" id="close-bulk-btn" class="modal-close">&times;</button>
        <h2 style="margin-bottom: 6px; font-family: Georgia, serif;">Bulk Add</h2>
        <p class="muted" style="margin-bottom: 12px;">Enter one movie, TV show, or anime title per line. Already saved items are skipped.</p>
        <textarea id="bulk-input" class="note-input" rows="6" placeholder="Interstellar&#10;Severance&#10;Attack on Titan&#10;Your Name" style="margin-bottom: 12px; resize: vertical;"></textarea>
        <div class="modal-actions">
          <button type="button" id="bulk-run-btn" class="btn btn-primary btn-small">Add Titles</button>
          <select id="bulk-status" class="sort-select">
            <option value="Watchlist">Watchlist</option>
            <option value="Watched">Watched</option>
          </select>
          <span id="bulk-status-msg" class="muted"></span>
        </div>
      </div>
    </div>

    <div id="stats-modal" class="modal hidden">
      <div class="modal-box" style="max-width: 720px;">
        <button type="button" id="close-stats-btn" class="modal-close">&times;</button>
        <div class="stats-header">
          <h2 style="font-family: Georgia, serif;">Wrapped &amp; Stats</h2>
          <select id="stats-year-select" class="sort-select"></select>
        </div>
        <div class="genre-bar" id="stats-tabs" style="padding: 4px 0 8px;">
          <button type="button" class="genre-pill active" data-stab="all">All</button>
          <button type="button" class="genre-pill" data-stab="movie">Movies</button>
          <button type="button" class="genre-pill" data-stab="tv">TV Shows</button>
          <button type="button" class="genre-pill" data-stab="anime">Anime</button>
        </div>
        <p id="stats-sync-msg" class="muted"></p>
        <div id="stats-modal-body"></div>
      </div>
    </div>

    <div id="upcoming-modal" class="modal hidden">
      <div class="modal-box" style="max-width: 620px;">
        <button type="button" id="close-upcoming-btn" class="modal-close">&times;</button>
        <h2 style="font-family: Georgia, serif; margin-bottom: 4px;">Upcoming Releases</h2>
        <p id="upcoming-msg" class="muted">Checking next episodes and release dates...</p>
        <div id="upcoming-list" class="upcoming-list"></div>
      </div>
    </div>

    <div id="share-modal" class="modal hidden">
      <div class="modal-box" style="max-width: 440px;">
        <button type="button" id="close-share-btn" class="modal-close">&times;</button>
        <h2 style="font-family: Georgia, serif; margin-bottom: 6px;">Share My Shelf</h2>
        <p class="muted" style="margin-bottom: 12px;">Pick a public username so friends can browse your shelf read-only.</p>
        <input type="text" id="share-username" class="note-input" placeholder="e.g. soham" style="margin-bottom: 10px;" />
        <label style="display:flex; align-items:center; gap:8px; font-size:13px; margin-bottom:14px; cursor:pointer;">
          <input type="checkbox" id="share-public-toggle" />
          Make my shelf public
        </label>
        <div class="modal-actions">
          <button type="button" id="share-save-btn" class="btn btn-primary btn-small">Save Settings</button>
          <button type="button" id="share-copy-btn" class="btn btn-secondary btn-small hidden">Copy Link</button>
        </div>
        <p id="share-link-preview" class="muted" style="margin-top:10px; word-break:break-all;"></p>
      </div>
    </div>
  `);

  function isPublicMode() {
    return Boolean(window.publicShelfState && !window.publicShelfState.notFound);
  }

  function activeList() {
    if (window.publicShelfState) return window.publicShelfState.items || [];
    return getShelf();
  }

  function metaKeyFor(item) {
    const mType = item.mediaType || (item.type === "TV Show" ? "tv" : "movie");
    return `${mType}_${item.id}`;
  }

  function saveLogoCache() {
    try { localStorage.setItem(LOGO_KEY, JSON.stringify(logoCache)); } catch {}
  }

  function saveMetaCache() {
    try { localStorage.setItem(META_KEY, JSON.stringify(metaCache)); } catch {}
  }

  function fetchSpineLogo(item) {
    const k = metaKeyFor(item);
    if (k in logoCache || logoPending.has(k)) return;
    logoPending.add(k);

    const mType = item.mediaType || (item.type === "TV Show" ? "tv" : "movie");
    tmdb(`/${mType}/${item.id}/images`, { include_image_language: "en,null" })
      .then((d) => {
        const logos = d.logos || [];
        const pick = logos.find((l) => l.iso_639_1 === "en") || logos[0];
        logoCache[k] = pick?.file_path ? IMG + pick.file_path : "";
        saveLogoCache();
        if (logoCache[k] && viewMode === "spine") {
          $(`.book-spine[data-id="${item.id}"][data-type="${item.type}"] .spine-title-slot`).html(
            `<img class="spine-logo" src="${logoCache[k]}" alt="${item.title}" />`
          );
        }
      })
      .catch(() => {})
      .finally(() => logoPending.delete(k));
  }

  async function ensureMeta(item, forceRefresh = false) {
    const k = metaKeyFor(item);
    const existing = metaCache[k];
    const stale = !existing || (forceRefresh && Date.now() - (existing.checkedAt || 0) > 86400000);
    if (!stale || metaPending.has(k)) return existing;

    metaPending.add(k);
    const mType = item.mediaType || (item.type === "TV Show" ? "tv" : "movie");
    try {
      const d = await tmdb(`/${mType}/${item.id}`, { append_to_response: "watch/providers" });
      const flatrate = (d["watch/providers"]?.results?.IN?.flatrate || []).map((p) => ({
        name: p.provider_name,
        logo: p.logo_path ? IMG_SMALL + p.logo_path : ""
      }));
      const avgEp = (d.episode_run_time && d.episode_run_time[0]) || d.last_episode_to_air?.runtime || (item.isAnime ? 24 : 42);
      const today = new Date().toISOString().slice(0, 10);
      let nextAirDate = "";
      let nextAirLabel = "";

      if (mType === "tv" && d.next_episode_to_air?.air_date && d.next_episode_to_air.air_date >= today) {
        nextAirDate = d.next_episode_to_air.air_date;
        const ep = d.next_episode_to_air;
        nextAirLabel = `S${ep.season_number}E${ep.episode_number}${ep.name ? ` • ${ep.name}` : ""}`;
      } else if (mType === "movie" && d.release_date && d.release_date >= today) {
        nextAirDate = d.release_date;
        nextAirLabel = "Theatrical Release";
      }

      metaCache[k] = {
        runtime: mType === "movie" ? (d.runtime || 110) : avgEp,
        episodes: mType === "tv" ? (d.number_of_episodes || 0) : 1,
        genres: (d.genres || []).map((g) => g.name),
        providers: flatrate,
        nextAirDate,
        nextAirLabel,
        checkedAt: Date.now()
      };
      saveMetaCache();
      return metaCache[k];
    } catch {
      return existing || null;
    } finally {
      metaPending.delete(k);
    }
  }

  function warmProvidersForVisible(list) {
    const missing = list.filter((item) => !metaCache[metaKeyFor(item)]).slice(0, 12);
    if (!missing.length) return;
    Promise.all(missing.map((item) => ensureMeta(item))).then(() => {
      refreshProviderFilter(activeList());
      if (viewMode === "cover") render();
    });
  }

  function refreshProviderFilter(list) {
    const sel = $("#provider-filter");
    const current = sel.val() || "all";
    const names = new Set();
    list.forEach((item) => {
      (metaCache[metaKeyFor(item)]?.providers || []).forEach((p) => names.add(p.name));
    });
    const sorted = [...names].sort((a, b) => a.localeCompare(b));
    sel.html('<option value="all">All Platforms</option>' + sorted.map((n) => `<option value="${n}">${n}</option>`).join(""));
    sel.val(names.has(current) ? current : "all");
  }

  function updateViewBtn() {
    $("#view-toggle-btn").text(viewMode === "spine" ? "🖼️ Cover View" : "📚 Spine View");
  }

  function updateClearBtn() {
    const hasFilter =
      ($("#shelf-search").val() || "").trim() !== "" ||
      $("#provider-filter").val() !== "all" ||
      $("#rating-filter").val() !== "all" ||
      $("#sort-select").val() !== "recent" ||
      activeCategory !== "all";
    $("#clear-filters-btn").toggleClass("hidden", !hasFilter);
  }

  function clothClass(id) {
    return `cloth-${Math.abs(Number(id) || 0) % 6}`;
  }

  function itemsPerLedge(containerEl) {
    const width = containerEl.clientWidth || 960;
    if (viewMode === "spine") {
      const spineStep = window.innerWidth <= 650 ? 56 : 66;
      return Math.max(4, Math.floor((width - 24 + 8) / spineStep));
    }
    const cardW = window.innerWidth <= 650 ? 120 : 148;
    const gap = 18;
    return Math.max(2, Math.floor((width - 24 + gap) / (cardW + gap)));
  }

  function updateStats(list) {
    const watched = list.filter((x) => x.status === "Watched").length;
    const movies = list.filter((x) => !x.isAnime && x.type === "Movie").length;
    const tv = list.filter((x) => !x.isAnime && x.type === "TV Show").length;
    const anime = list.filter((x) => x.isAnime).length;
    const rated = list.filter((x) => Number(x.userStars) > 0);
    const avg = rated.length
      ? (rated.reduce((sum, x) => sum + Number(x.userStars), 0) / rated.length).toFixed(1) + "★"
      : "—";

    $("#total-count").text(list.length);
    $("#watched-count").text(watched);
    $("#watchlist-count").text(list.length - watched);
    $("#movies-count").text(movies);
    $("#tv-count").text(tv);
    $("#anime-count").text(anime);
    $("#avg-rating").text(avg);

    const chart = $("#rating-chart");
    if (!rated.length) return chart.addClass("hidden");
    const buckets = [
      { label: "5★", fn: (s) => s === 5 },
      { label: "4–4.5", fn: (s) => s >= 4 && s < 5 },
      { label: "3–3.5", fn: (s) => s >= 3 && s < 4 },
      { label: "2–2.5", fn: (s) => s >= 2 && s < 3 },
      { label: "≤1.5", fn: (s) => s > 0 && s < 2 }
    ];
    const counts = buckets.map((b) => rated.filter((x) => b.fn(Number(x.userStars))).length);
    const max = Math.max(...counts, 1);
    chart.removeClass("hidden").html(
      buckets.map((b, i) => `
        <div class="rating-bar-item">
          <div class="rating-bar-track">
            <div class="rating-bar-fill" style="height:${Math.round((counts[i] / max) * 100)}%"></div>
          </div>
          <span class="rating-bar-label">${b.label} (${counts[i]})</span>
        </div>
      `).join("")
    );
  }

  function getFiltered(list) {
    const q = ($("#shelf-search").val() || "").trim().toLowerCase();
    const prov = $("#provider-filter").val() || "all";
    const minRate = $("#rating-filter").val();
    const sort = $("#sort-select").val();

    const out = list.filter((item) => {
      if (q && !item.title.toLowerCase().includes(q)) return false;
      if (prov !== "all") {
        const listProvs = metaCache[metaKeyFor(item)]?.providers || [];
        if (!listProvs.some((p) => p.name === prov)) return false;
      }
      const stars = Number(item.userStars) || 0;
      if (minRate === "5" && stars !== 5) return false;
      if (minRate === "4.5" && stars < 4.5) return false;
      if (minRate === "4" && stars < 4) return false;
      if (minRate === "3" && stars < 3) return false;
      if (minRate === "0" && stars > 0) return false;
      return true;
    });

    if (sort === "az") out.sort((a, b) => a.title.localeCompare(b.title));
    if (sort === "user-rating") out.sort((a, b) => (Number(b.userStars) || 0) - (Number(a.userStars) || 0));
    if (sort === "tmdb-rating") out.sort((a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0));
    if (sort === "year") out.sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0));
    return out;
  }

  function buildCoverCard(item, showKindBadge) {
    const img = item.poster
      ? `<img src="${item.poster}" alt="${item.title}">`
      : `<div class="no-poster">${item.title}</div>`;
    const stars = Number(item.userStars) || 0;
    const starBadge = stars ? `<span class="sleeve-badge">★ ${formatStars(stars)}</span>` : "";
    const kindBadge = showKindBadge
      ? `<span class="sleeve-badge kind">${item.type === "TV Show" ? "Series" : "Film"}</span>`
      : "";
    const tvProg = item.type === "TV Show" && Number(item.season) > 0 && item.status !== "Watched"
      ? `<span class="sleeve-badge progress">S${item.season}</span>`
      : "";

    const provs = (metaCache[metaKeyFor(item)]?.providers || []).slice(0, 2);
    const provHtml = provs.length
      ? `<div class="cover-providers">${provs.filter((p) => p.logo).map((p) => `<img src="${p.logo}" alt="${p.name}" title="${p.name}">`).join("")}</div>`
      : "";

    return `
      <div class="sleeve-card open-book" data-id="${item.id}" data-type="${item.type}">
        ${img}
        ${kindBadge}
        ${starBadge}
        ${provHtml}
        ${tvProg}
        <div class="sleeve-overlay">
          <p class="sleeve-overlay-title">${item.title}</p>
          <p class="sleeve-overlay-meta">${item.year}${stars ? ` • ★ ${formatStars(stars)}` : ""}</p>
        </div>
      </div>
    `;
  }

  function buildSpine(item) {
    const isTv = item.type === "TV Show";
    const done = item.status === "Watched";
    const yearShort = item.year && item.year !== "N/A" ? item.year : "—";
    const k = metaKeyFor(item);
    const cachedLogo = logoCache[k];
    if (!cachedLogo && !(k in logoCache)) fetchSpineLogo(item);

    const bgHtml = item.poster
      ? `<div class="spine-bg" style="background-image:url('${item.poster}')"></div><div class="spine-shade"></div>`
      : "";
    const centerHtml = cachedLogo
      ? `<img class="spine-logo" src="${cachedLogo}" alt="${item.title}" />`
      : `<span class="spine-title">${item.title}</span>`;

    return `
      <div class="book-spine ${item.poster ? "" : clothClass(item.id)} ${isTv ? "tv-spine" : ""} open-book"
           data-id="${item.id}" data-type="${item.type}" title="${item.title} (${yearShort})">
        ${bgHtml}
        <span class="spine-top-dot ${done ? "done" : ""}"></span>
        <div class="spine-title-slot">${centerHtml}</div>
        <span class="spine-band">${yearShort}</span>
      </div>
    `;
  }

  function makeLedge(chunk, isSpine, allowLean, showKindBadge, withArrows) {
    const html = chunk.map((item) => (isSpine ? buildSpine(item) : buildCoverCard(item, showKindBadge))).join("");
    const leanClass = isSpine && allowLean && chunk.length >= 2 ? "has-lean" : "";
    const ledge = `<div class="shelf-ledge ${isSpine ? "spine-mode" : ""} ${leanClass}">${html}</div>`;
    if (!withArrows) return ledge;
    return `
      <div class="ledge-wrap">
        <button type="button" class="scroll-arrow left" aria-label="Scroll left">‹</button>
        ${ledge}
        <button type="button" class="scroll-arrow right" aria-label="Scroll right">›</button>
      </div>
    `;
  }

  function renderRow(selector, items, visible, showKindBadge = false) {
    const box = $(selector).empty();
    const section = box.closest(".shelf-section");

    if (!visible || !items.length) {
      section.addClass("hidden");
      return 0;
    }
    section.removeClass("hidden is-empty");

    if (!section.find(".section-head-wrap").length) {
      section.find(".section-heading").wrap('<div class="section-head-wrap"></div>');
    }
    const headWrap = section.find(".section-head-wrap");
    headWrap.find(".view-all-btn").remove();
    box.removeClass("empty-row");

    const isSpine = viewMode === "spine";
    const isExpanded = Boolean(expandedRows[selector]);
    const perRow = itemsPerLedge(box[0]);

    if (items.length > perRow) {
      const label = isExpanded ? "Show Row" : `View All (${items.length})`;
      headWrap.append(`<button type="button" class="view-all-btn" data-target="${selector}">${label}</button>`);
    }

    if (!isExpanded) {
      box.append(makeLedge(items, isSpine, items.length < perRow, showKindBadge, items.length > perRow));
    } else {
      for (let i = 0; i < items.length; i += perRow) {
        const chunk = items.slice(i, i + perRow);
        box.append(makeLedge(chunk, isSpine, chunk.length < perRow, showKindBadge, false));
      }
    }
    return items.length;
  }

  function render() {
    updateViewBtn();
    updateClearBtn();

    const pub = window.publicShelfState;
    if (pub && pub.notFound) {
      $(".shelf-top-bar, #category-tabs, #rating-chart, .shelf-section, #random-pick-result").addClass("hidden");
      $("#public-banner").removeClass("hidden").html(`
        <span>No public shelf found for <strong>@${pub.username}</strong>.</span>
        <a href="movies.html" class="btn btn-secondary btn-small">Go to My Shelf</a>
      `);
      return;
    }

    const readOnly = isPublicMode();
    if (readOnly) {
      $("#public-banner").removeClass("hidden").html(`
        <span>Viewing <strong>@${pub.username}</strong>'s public shelf (read-only)</span>
        <a href="movies.html" class="btn btn-secondary btn-small">My Shelf</a>
      `);
      $("#bulk-open-btn, #export-btn, #share-btn").addClass("hidden");
    } else {
      $("#public-banner").addClass("hidden");
      $("#bulk-open-btn, #export-btn, #share-btn").removeClass("hidden");
    }

    const loggedIn = window.isLoggedIn && isLoggedIn();
    if (!readOnly && !loggedIn) {
      updateStats([]);
      $(".shelf-top-bar, #category-tabs, #rating-chart, .shelf-section, #random-pick-result, #empty-shelf-msg").addClass("hidden");
      if (!$("#login-gate").length) {
        $("main.container").append(`
          <div id="login-gate" class="login-gate">
            <h2>Your Personal Shelf</h2>
            <p class="muted">Log in or sign up to track your movies, TV shows, and anime across devices.</p>
            <button type="button" class="btn btn-primary" id="gate-login-btn">Login / Sign Up</button>
          </div>
        `);
      }
      $("#login-gate").removeClass("hidden");
      return;
    }

    $("#login-gate").addClass("hidden");
    $(".shelf-top-bar, #category-tabs").removeClass("hidden");

    const all = activeList();
    refreshProviderFilter(all);
    updateStats(all);
    const list = getFiltered(all);

    const showTv = activeCategory === "all" || activeCategory === "tv";
    const showMovie = activeCategory === "all" || activeCategory === "movie";
    const showAnime = activeCategory === "all" || activeCategory === "anime";

    let shown = 0;
    shown += renderRow("#tv-watchlist", list.filter((x) => !x.isAnime && x.type === "TV Show" && x.status === "Watchlist"), showTv);
    shown += renderRow("#tv-watched", list.filter((x) => !x.isAnime && x.type === "TV Show" && x.status === "Watched"), showTv);
    shown += renderRow("#movies-watchlist", list.filter((x) => !x.isAnime && x.type === "Movie" && x.status === "Watchlist"), showMovie);
    shown += renderRow("#movies-watched", list.filter((x) => !x.isAnime && x.type === "Movie" && x.status === "Watched"), showMovie);
    shown += renderRow("#anime-watchlist", list.filter((x) => x.isAnime && x.status === "Watchlist"), showAnime, true);
    shown += renderRow("#anime-watched", list.filter((x) => x.isAnime && x.status === "Watched"), showAnime, true);

    if (!shown) {
      if (!$("#empty-shelf-msg").length) {
        $("main.container").append('<p id="empty-shelf-msg" class="muted" style="text-align:center; padding:50px 0;"></p>');
      }
      $("#empty-shelf-msg")
        .text(all.length ? "No titles match your current filters." : "Your shelf is empty. Add titles from Discover or + Bulk Add!")
        .removeClass("hidden");
    } else {
      $("#empty-shelf-msg").addClass("hidden");
    }

    warmProvidersForVisible(all);
  }

  function getItem(id, type) {
    return activeList().find((x) => String(x.id) === String(id) && x.type === type);
  }

  function updateItem(id, type, patch) {
    if (isPublicMode()) return null;
    const shelf = getShelf();
    const idx = shelf.findIndex((x) => String(x.id) === String(id) && x.type === type);
    if (idx === -1) return null;
    shelf[idx] = { ...shelf[idx], ...patch, updatedAt: new Date().toISOString() };
    saveShelf(shelf);
    return shelf[idx];
  }

  function buildStarPickerHtml(stars, readOnly) {
    const val = Number(stars) || 0;
    const html = [1, 2, 3, 4, 5].map((n) => {
      const cls = val >= n ? "full" : val >= n - 0.5 ? "half" : "";
      const hits = readOnly ? "" : `
        <button type="button" class="star-hit left" data-star="${n - 0.5}" title="${n - 0.5}★"></button>
        <button type="button" class="star-hit right" data-star="${n}" title="${n}★"></button>
      `;
      return `<span class="star-wrap"><span class="star-glyph ${cls}">★</span>${hits}</span>`;
    }).join("");
    return `${html}<span class="star-readout">${val ? formatStars(val) + "★" : "Unrated"}</span>`;
  }

  function renderSeasonChips(totalSeasons, doneSeason) {
    const box = $("#modal-seasons").empty();
    if (!totalSeasons) return box.html('<span class="muted">Season data unavailable.</span>');
    const ro = isPublicMode() ? "disabled" : "";
    for (let s = 1; s <= totalSeasons; s++) {
      const active = s <= doneSeason ? "active" : "";
      box.append(`<button type="button" class="season-chip ${active}" data-season="${s}" data-total="${totalSeasons}" ${ro}>S${s}</button>`);
    }
  }

  function loadSeasons(tmdbId, doneSeason) {
    if (seasonCache[tmdbId]) return renderSeasonChips(seasonCache[tmdbId], doneSeason);
    $("#modal-seasons").html('<span class="muted">Loading seasons...</span>');
    tmdb(`/tv/${tmdbId}`)
      .then((d) => {
        const realSeasons = (d.seasons || []).filter((s) => s.season_number > 0).length;
        seasonCache[tmdbId] = realSeasons;
        if (String(activeId) === String(tmdbId)) renderSeasonChips(realSeasons, doneSeason);
      })
      .catch(() => $("#modal-seasons").html('<span class="muted">Could not load seasons.</span>'));
  }

  function openBookModal(id, type) {
    const item = getItem(id, type);
    if (!item) return;

    activeId = item.id;
    activeType = item.type;
    const readOnly = isPublicMode();

    const kindLabel = item.isAnime ? (item.type === "TV Show" ? "Anime Series" : "Anime Film") : item.type;
    const nextStatus = item.status === "Watched" ? "Watchlist" : "Watched";
    const statusLabel = item.status === "Watched" ? "Move to Watchlist" : "✓ Mark Watched";
    const statusClass = item.status === "Watched" ? "btn-secondary" : "btn-watched";

    const seasonHtml = item.type === "TV Show" ? `
      <div>
        <p class="modal-label">Seasons Completed</p>
        <div id="modal-seasons" class="season-chips"></div>
      </div>` : "";

    const actionBtns = readOnly
      ? `<button type="button" id="modal-info-btn" class="btn btn-secondary btn-small">Info &amp; Trailer</button>`
      : `<button type="button" id="modal-toggle-status" class="btn ${statusClass} btn-small" data-next="${nextStatus}">${statusLabel}</button>
         <button type="button" id="modal-info-btn" class="btn btn-secondary btn-small">Info &amp; Trailer</button>
         <button type="button" id="modal-delete-btn" class="btn btn-delete btn-small">Remove</button>`;

    $("#book-modal-body").html(`
      ${item.poster ? `<img src="${item.poster}" alt="${item.title}">` : ""}
      <div class="modal-info">
        <div>
          <h2>${item.title}</h2>
          <p class="modal-meta">${kindLabel} • ${item.year} • TMDB ★ ${item.rating}</p>
        </div>

        <div>
          <p class="modal-label">Rating</p>
          <div class="star-row">${buildStarPickerHtml(item.userStars, readOnly)}</div>
        </div>

        ${seasonHtml}

        <div id="modal-extra-details" class="extra-details hidden"></div>

        <div class="modal-actions" style="margin-top: auto; padding-top: 10px;">
          ${actionBtns}
        </div>
      </div>
    `);

    $("#book-modal").removeClass("hidden");
    if (item.type === "TV Show") loadSeasons(item.id, Number(item.season) || 0);
  }

  /* Wrapped / Year-in-Review Stats (separate All / Movies / TV / Anime) */
  function populateStatsYears(list) {
    const years = new Set([new Date().getFullYear().toString()]);
    list.forEach((x) => {
      if (x.updatedAt && /^\d{4}/.test(x.updatedAt)) years.add(x.updatedAt.slice(0, 4));
    });
    const sorted = [...years].sort((a, b) => Number(b) - Number(a));
    $("#stats-year-select").html(
      '<option value="all">All Time</option>' + sorted.map((y) => `<option value="${y}">${y}</option>`).join("")
    );
    $("#stats-year-select").val(activeStatsYear);
  }

  function renderStatsModal() {
    let base = activeList();
    if (activeStatsYear !== "all") {
      base = base.filter((x) => (x.updatedAt || "").startsWith(activeStatsYear));
    }

    if (activeStatsTab === "movie") base = base.filter((x) => !x.isAnime && x.type === "Movie");
    if (activeStatsTab === "tv") base = base.filter((x) => !x.isAnime && x.type === "TV Show");
    if (activeStatsTab === "anime") base = base.filter((x) => x.isAnime);

    const watched = base.filter((x) => x.status === "Watched");
    const watchlist = base.filter((x) => x.status === "Watchlist");
    const rated = base.filter((x) => Number(x.userStars) > 0);
    const avg = rated.length ? (rated.reduce((s, x) => s + Number(x.userStars), 0) / rated.length).toFixed(2) + "★" : "—";
    const highest = [...rated].sort((a, b) => Number(b.userStars) - Number(a.userStars))[0];

    let totalMins = 0;
    let seasonsTotal = 0;
    const genreCounts = {};

    watched.forEach((item) => {
      const m = metaCache[metaKeyFor(item)];
      if (item.type === "Movie") totalMins += m?.runtime || 110;
      else totalMins += (m?.runtime || (item.isAnime ? 24 : 42)) * (m?.episodes || 10);
      if (item.type === "TV Show") seasonsTotal += Number(item.season) || 0;
      (m?.genres || []).forEach((g) => { genreCounts[g] = (genreCounts[g] || 0) + 1; });
    });

    const topGenres = Object.entries(genreCounts).sort((a, b) => b[1] - a[1]).slice(0, 5);
    let extraCard = "";
    if (activeStatsTab === "tv") {
      extraCard = `<div class="stat-card"><span class="stat-card-label">Seasons Logged</span><span class="stat-card-val">${seasonsTotal}</span></div>`;
    } else if (activeStatsTab === "anime") {
      const films = base.filter((x) => x.type === "Movie").length;
      const series = base.filter((x) => x.type === "TV Show").length;
      extraCard = `<div class="stat-card"><span class="stat-card-label">Films / Series</span><span class="stat-card-val">${films} / ${series}</span></div>`;
    }

    $("#stats-modal-body").html(`
      <div class="stats-grid">
        <div class="stat-card"><span class="stat-card-label">Watched</span><span class="stat-card-val">${watched.length}</span><span class="stat-card-sub">${watchlist.length} in Watchlist</span></div>
        <div class="stat-card"><span class="stat-card-label">Watch Time</span><span class="stat-card-val">${formatHours(totalMins)}</span><span class="stat-card-sub">from watched titles</span></div>
        <div class="stat-card"><span class="stat-card-label">Avg Rating</span><span class="stat-card-val">${avg}</span><span class="stat-card-sub">${rated.length} rated</span></div>
        ${extraCard}
      </div>
      ${highest ? `<p class="muted" style="margin-bottom:10px;"><strong>Highest Rated:</strong> ${highest.title} (${formatStars(highest.userStars)}★)</p>` : ""}
      <div>
        <p class="modal-label">Top Genres</p>
        <div class="top-genres-list">
          ${topGenres.length ? topGenres.map(([g, c]) => `<span class="stat-pill">${g} <strong>${c}</strong></span>`).join("") : '<span class="muted">Loading genre data...</span>'}
        </div>
      </div>
    `);
  }

  async function openStatsModal() {
    const list = activeList();
    populateStatsYears(list);
    $("#stats-modal").removeClass("hidden");
    renderStatsModal();

    const missing = list.filter((x) => !metaCache[metaKeyFor(x)]);
    if (missing.length) {
      $("#stats-sync-msg").text(`Fetching runtime & genres for ${missing.length} title${missing.length === 1 ? "" : "s"}...`);
      for (const item of missing) {
        await ensureMeta(item);
      }
      $("#stats-sync-msg").text("");
      renderStatsModal();
    } else {
      $("#stats-sync-msg").text("");
    }
  }

  /* Upcoming / Airing Calendar */
  async function openUpcomingModal() {
    $("#upcoming-modal").removeClass("hidden");
    $("#upcoming-list").empty();
    const candidates = activeList().filter((x) => x.type === "TV Show" || x.status === "Watchlist");
    if (!candidates.length) {
      return $("#upcoming-msg").text("No TV shows or Watchlist titles to check yet.");
    }

    $("#upcoming-msg").text(`Checking ${candidates.length} title${candidates.length === 1 ? "" : "s"}...`);
    const upcoming = [];
    for (const item of candidates) {
      const m = await ensureMeta(item, true);
      if (m?.nextAirDate) upcoming.push({ item, date: m.nextAirDate, label: m.nextAirLabel });
    }
    upcoming.sort((a, b) => a.date.localeCompare(b.date));

    if (!upcoming.length) {
      return $("#upcoming-msg").text("No upcoming episodes or future release dates announced on your shelf right now.");
    }
    $("#upcoming-msg").text(`${upcoming.length} upcoming release${upcoming.length === 1 ? "" : "s"}`);
    $("#upcoming-list").html(
      upcoming.map(({ item, date, label }) => `
        <div class="upcoming-row">
          ${item.poster ? `<img src="${item.poster}" alt="${item.title}">` : ""}
          <div>
            <strong>${item.title}</strong>
            <p class="muted" style="font-size:12px;">${label}</p>
          </div>
          <span class="upcoming-date">${date}</span>
        </div>
      `).join("")
    );
  }

  /* Events */
  $(document).on("click", "#gate-login-btn", () => { if (window.openLoginModal) openLoginModal(); });

  $(document).on("click", ".scroll-arrow", function () {
    const ledge = $(this).siblings(".shelf-ledge")[0];
    if (!ledge) return;
    ledge.scrollBy({ left: ($(this).hasClass("left") ? -1 : 1) * 500, behavior: "smooth" });
  });

  $("#category-tabs").on("click", ".genre-pill", function () {
    $("#category-tabs .genre-pill").removeClass("active");
    $(this).addClass("active");
    activeCategory = $(this).data("cat");
    render();
  });

  $("#clear-filters-btn").on("click", () => {
    $("#shelf-search").val("");
    $("#provider-filter").val("all");
    $("#rating-filter").val("all");
    $("#sort-select").val("recent");
    activeCategory = "all";
    $("#category-tabs .genre-pill").removeClass("active").first().addClass("active");
    render();
  });

  $("#view-toggle-btn").on("click", () => {
    viewMode = viewMode === "spine" ? "cover" : "spine";
    localStorage.setItem(VIEW_KEY, viewMode);
    render();
  });

  $("#stats-btn").on("click", openStatsModal);
  $("#close-stats-btn").on("click", () => $("#stats-modal").addClass("hidden"));
  $("#stats-modal").on("click", function (e) { if (e.target === this) $(this).addClass("hidden"); });
  $("#stats-tabs").on("click", ".genre-pill", function () {
    $("#stats-tabs .genre-pill").removeClass("active");
    $(this).addClass("active");
    activeStatsTab = $(this).data("stab");
    renderStatsModal();
  });
  $("#stats-year-select").on("change", function () {
    activeStatsYear = $(this).val();
    renderStatsModal();
  });

  $("#upcoming-btn").on("click", openUpcomingModal);
  $("#close-upcoming-btn").on("click", () => $("#upcoming-modal").addClass("hidden"));
  $("#upcoming-modal").on("click", function (e) { if (e.target === this) $(this).addClass("hidden"); });

  $("#share-btn").on("click", async () => {
    if (!isLoggedIn()) return openLoginModal();
    $("#share-modal").removeClass("hidden");
    const profile = await getMyProfile();
    if (profile) {
      $("#share-username").val(profile.username);
      $("#share-public-toggle").prop("checked", profile.is_public);
      const url = `${window.location.origin}/movies.html?u=${profile.username}`;
      $("#share-link-preview").text(profile.is_public ? url : "Turn on 'Make my shelf public' to share.");
      $("#share-copy-btn").toggleClass("hidden", !profile.is_public).data("url", url);
    }
  });
  $("#close-share-btn").on("click", () => $("#share-modal").addClass("hidden"));
  $("#share-modal").on("click", function (e) { if (e.target === this) $(this).addClass("hidden"); });

  $("#share-save-btn").on("click", async () => {
    try {
      const saved = await saveMyProfile($("#share-username").val(), $("#share-public-toggle").is(":checked"));
      const url = `${window.location.origin}/movies.html?u=${saved.username}`;
      $("#share-username").val(saved.username);
      $("#share-link-preview").text(saved.is_public ? url : "Saved as private.");
      $("#share-copy-btn").toggleClass("hidden", !saved.is_public).data("url", url);
      showToast("Share settings saved!");
    } catch (err) {
      showToast(err.message);
    }
  });
  $("#share-copy-btn").on("click", function () {
    const url = $(this).data("url");
    if (url && navigator.clipboard) {
      navigator.clipboard.writeText(url);
      showToast("Public link copied!");
    }
  });

  $(document).on("click", ".view-all-btn", function () {
    const target = $(this).data("target");
    expandedRows[target] = !expandedRows[target];
    render();
  });

  let resizeTimer;
  $(window).on("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (Object.values(expandedRows).some(Boolean)) render();
    }, 150);
  });

  $("#shelf-search, #provider-filter, #rating-filter, #sort-select").on("input change", render);

  $(document).on("click", ".open-book", function () {
    openBookModal($(this).data("id"), $(this).data("type"));
  });

  $("#close-book-btn").on("click", () => $("#book-modal").addClass("hidden"));
  $("#book-modal").on("click", function (e) { if (e.target === this) $(this).addClass("hidden"); });

  $("#book-modal-body").on("click", "#modal-info-btn", function () {
    const item = getItem(activeId, activeType);
    if (!item) return;
    const box = $("#modal-extra-details").removeClass("hidden").html('<p class="muted">Loading details...</p>');
    const mediaType = item.mediaType || (item.type === "TV Show" ? "tv" : "movie");

    tmdb(`/${mediaType}/${item.id}`, { append_to_response: "credits,watch/providers,videos" })
      .then((d) => {
        const cast = d.credits?.cast?.slice(0, 4).map((c) => c.name).join(", ") || "N/A";
        const inProv = d["watch/providers"]?.results?.IN?.flatrate || [];
        const provHtml = inProv.length
          ? `<div class="provider-pills">${inProv.map((p) => `<span class="provider-pill">${p.logo_path ? `<img src="${IMG_SMALL + p.logo_path}" alt="">` : ""}${p.provider_name}</span>`).join("")}</div>`
          : '<span class="muted">Not listed in India</span>';
        const trailer = (d.videos?.results || []).find((v) => v.site === "YouTube" && (v.type === "Trailer" || v.type === "Teaser"));
        const trailerHtml = trailer
          ? `<a href="https://www.youtube.com/watch?v=${trailer.key}" target="_blank" class="btn btn-trailer btn-small" style="align-self:flex-start;">▶ Watch Trailer</a>`
          : "";
        box.html(`
          <p class="modal-overview" style="font-size:13px;">${d.overview || "No overview available."}</p>
          <div><p class="modal-meta"><strong>Streaming (IN):</strong></p>${provHtml}</div>
          <p class="modal-meta"><strong>Cast:</strong> ${cast}</p>
          ${trailerHtml}
        `);
      })
      .catch(() => box.html('<p class="muted">Could not load details.</p>'));
  });

  $("#book-modal-body").on("click", ".star-hit", function () {
    if (isPublicMode()) return;
    const picked = Number($(this).data("star"));
    const item = getItem(activeId, activeType);
    const nextStars = Number(item.userStars) === picked ? 0 : picked;
    updateItem(activeId, activeType, { userStars: nextStars });
    $("#book-modal-body .star-row").html(buildStarPickerHtml(nextStars, false));
    render();
  });

  $("#book-modal-body").on("click", ".season-chip", function () {
    if (isPublicMode()) return;
    const s = Number($(this).data("season"));
    const total = Number($(this).data("total"));
    const item = getItem(activeId, activeType);
    const nextSeason = Number(item.season) === s ? s - 1 : s;
    const patch = { season: nextSeason };
    if (nextSeason === total) patch.status = "Watched";
    updateItem(activeId, activeType, patch);
    renderSeasonChips(total, nextSeason);
    render();
    showToast(nextSeason === total ? "Series completed → Watched!" : `Saved: ${nextSeason} season${nextSeason === 1 ? "" : "s"} done`);
  });

  $("#book-modal-body").on("click", "#modal-toggle-status", function () {
    const next = $(this).data("next");
    updateItem(activeId, activeType, { status: next });
    render();
    openBookModal(activeId, activeType);
    showToast(`Moved to ${next}!`);
  });

  $("#book-modal-body").on("click", "#modal-delete-btn", function () {
    if (!confirm("Remove this title from your shelf?")) return;
    const item = getItem(activeId, activeType);
    const remaining = getShelf().filter((x) => !(String(x.id) === String(activeId) && x.type === activeType));
    localStorage.setItem(KEY, JSON.stringify(remaining));
    if (item && typeof deleteFromCloud === "function") {
      deleteFromCloud(item.id, item.mediaType || (item.type === "TV Show" ? "tv" : "movie"));
    }
    $("#book-modal").addClass("hidden");
    render();
    showToast("Removed from shelf");
  });

  /* Pick for Me */
  $("#pick-random-btn").on("click", () => {
    const list = activeList().filter((x) => x.status === "Watchlist");
    const box = $("#random-pick-result");
    if (!list.length) return showToast("Your Watchlist is empty!");
    const pick = list[Math.floor(Math.random() * list.length)];
    const kindLabel = pick.isAnime ? (pick.type === "TV Show" ? "Anime Series" : "Anime Film") : pick.type;
    box.removeClass("hidden").html(`
      <div class="random-box-content">
        ${pick.poster ? `<img src="${pick.poster}" alt="${pick.title}">` : ""}
        <div>
          <p class="random-label">Tonight's Pick</p>
          <h3 style="font-family: Georgia, serif;">${pick.title} (${pick.year})</h3>
          <p class="muted">${kindLabel} • TMDB ★ ${pick.rating}</p>
        </div>
        <button type="button" class="btn btn-secondary btn-small open-book" data-id="${pick.id}" data-type="${pick.type}" style="margin-left:auto;">Open</button>
      </div>
    `);
  });

  /* Bulk Add */
  $("#bulk-open-btn").on("click", () => {
    if (!isLoggedIn()) return openLoginModal();
    $("#bulk-status-msg").text("");
    $("#bulk-modal").removeClass("hidden");
  });
  $("#close-bulk-btn").on("click", () => $("#bulk-modal").addClass("hidden"));
  $("#bulk-modal").on("click", function (e) { if (e.target === this) $(this).addClass("hidden"); });

  $("#bulk-run-btn").on("click", async () => {
    const lines = $("#bulk-input").val().split("\n").map((s) => s.trim()).filter(Boolean);
    if (!lines.length) return;
    const status = $("#bulk-status").val();
    let added = 0;

    $("#bulk-status-msg").text("Adding...");
    for (const q of lines) {
      try {
        const res = await tmdb("/search/multi", { query: q });
        const hit = (res.results || []).find((x) => x.media_type === "movie" || x.media_type === "tv");
        if (!hit) continue;
        const type = hit.media_type === "tv" ? "TV Show" : "Movie";
        if (findOnShelf(hit.id, type)) continue;
        const date = hit.release_date || hit.first_air_date || "";
        addToShelf({
          id: hit.id,
          mediaType: hit.media_type,
          type,
          isAnime: detectAnime(hit),
          title: hit.title || hit.name,
          year: date ? date.slice(0, 4) : "N/A",
          rating: hit.vote_average ? hit.vote_average.toFixed(1) : "N/A",
          poster: hit.poster_path ? IMG + hit.poster_path : "",
          overview: hit.overview || "",
          status,
          userStars: 0,
          season: 0
        });
        added++;
      } catch (err) {
        console.error(err);
      }
    }

    $("#bulk-input").val("");
    $("#bulk-status-msg").text(`Added ${added} title${added === 1 ? "" : "s"}!`);
    render();
  });

  /* Export JSON Backup */
  $("#export-btn").on("click", () => {
    const blob = new Blob([JSON.stringify(getShelf(), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "cineshelf-backup.json";
    a.click();
    showToast("Backup exported!");
  });

  /* Keyboard Shortcuts */
  $(document).on("keydown", (e) => {
    if (e.key === "Escape") {
      $("#book-modal, #bulk-modal, #stats-modal, #upcoming-modal, #share-modal, #auth-modal").addClass("hidden");
      return;
    }
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return;

    if (e.key === "/") {
      e.preventDefault();
      $("#shelf-search").focus();
    } else if (e.key.toLowerCase() === "v") {
      $("#view-toggle-btn").click();
    } else if (e.key.toLowerCase() === "s") {
      openStatsModal();
    } else if (e.key.toLowerCase() === "u") {
      openUpcomingModal();
    }
  });

  window.onShelfSync = render;
  render();
});