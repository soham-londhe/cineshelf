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

// TV Time style: "2m 26d 21h"
function formatDuration(mins) {
  if (!mins || mins <= 0) return "0h";
  const totalH = Math.floor(mins / 60);
  const months = Math.floor(totalH / (24 * 30));
  const days = Math.floor((totalH % (24 * 30)) / 24);
  const hours = totalH % 24;
  if (months > 0) return `${months}m ${days}d ${hours}h`;
  if (days > 0) return `${days}d ${hours}h`;
  return `${hours}h ${Math.round(mins % 60)}m`;
}

$(function () {
  let viewMode = localStorage.getItem(VIEW_KEY) || "cover";
  let activeCategory = "all";
  let activeStatsTab = "all";
  let activeId = null;
  let activeType = null;
  let fetchingBatch = false;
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
      <div class="modal-box" style="max-width: 660px;">
        <button type="button" id="close-stats-btn" class="modal-close">&times;</button>
        <div class="stats-header">
          <h2 style="font-family: Georgia, serif;">Stats &amp; Time</h2>
        </div>
        <div class="genre-bar" id="stats-tabs" style="padding: 2px 0 8px;">
          <button type="button" class="genre-pill active" data-stab="all">All</button>
          <button type="button" class="genre-pill" data-stab="movie">Movies</button>
          <button type="button" class="genre-pill" data-stab="tv">TV Shows</button>
          <button type="button" class="genre-pill" data-stab="anime">Anime</button>
        </div>
        <div id="stats-modal-body"></div>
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

  async function ensureMeta(item) {
    const k = metaKeyFor(item);
    if (metaCache[k] || metaPending.has(k)) return metaCache[k];

    metaPending.add(k);
    const mType = item.mediaType || (item.type === "TV Show" ? "tv" : "movie");
    try {
      const d = await tmdb(`/${mType}/${item.id}`, { append_to_response: "watch/providers" });
      const flatrate = (d["watch/providers"]?.results?.IN?.flatrate || []).map((p) => ({
        name: p.provider_name,
        logo: p.logo_path ? IMG_SMALL + p.logo_path : ""
      }));
      const avgEp = (d.episode_run_time && d.episode_run_time[0]) || d.last_episode_to_air?.runtime || (item.isAnime ? 24 : 42);

      metaCache[k] = {
        runtime: mType === "movie" ? (d.runtime || 0) : avgEp,
        episodes: mType === "tv" ? (d.number_of_episodes || 0) : 1,
        genres: (d.genres || []).map((g) => g.name),
        providers: flatrate
      };
      saveMetaCache();
      return metaCache[k];
    } catch {
      return null;
    } finally {
      metaPending.delete(k);
    }
  }

  function refreshProviderFilter(list) {
    const sel = $("#provider-filter");
    const current = sel.val() || "all";
    const names = new Set();
    list.forEach((item) => {
      (metaCache[metaKeyFor(item)]?.providers || []).forEach((p) => names.add(p.name));
    });
    const sorted = [...names].sort((a, b) => a.localeCompare(b));
    sel.html('<option value="all">Platform</option>' + sorted.map((n) => `<option value="${n}">${n}</option>`).join(""));
    sel.val(names.has(current) ? current : "all");
  }

  function updateViewBtn() {
    $("#view-toggle-btn").text(viewMode === "spine" ? "🖼️ Cover" : "📚 Spine");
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

  function updateHeaderCounts(list) {
    const movies = list.filter((x) => !x.isAnime && x.type === "Movie").length;
    const tv = list.filter((x) => !x.isAnime && x.type === "TV Show").length;
    const anime = list.filter((x) => x.isAnime).length;
    const watched = list.filter((x) => x.status === "Watched").length;
    const rated = list.filter((x) => Number(x.userStars) > 0);
    const avg = rated.length
      ? (rated.reduce((sum, x) => sum + Number(x.userStars), 0) / rated.length).toFixed(1) + "★"
      : "—";

    $("#tab-all-count").text(`(${list.length})`);
    $("#tab-movie-count").text(`(${movies})`);
    $("#tab-tv-count").text(`(${tv})`);
    $("#tab-anime-count").text(`(${anime})`);
    $("#shelf-summary-line").text(
      `${watched} watched · ${list.length - watched} watchlist · Avg rating: ${avg}`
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
      const stars = Math.round(Number(item.userStars) || 0);
      if (minRate === "5" && stars !== 5) return false;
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
      ? `<img src="${item.poster}" alt="${item.title}" loading="lazy">`
      : `<div class="no-poster">${item.title}</div>`;
    const stars = Math.round(Number(item.userStars) || 0);
    const starBadge = stars ? `<span class="sleeve-badge">★ ${stars}</span>` : "";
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
          <p class="sleeve-overlay-meta">${item.year}${stars ? ` • ★ ${stars}` : ""}</p>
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
    section.removeClass("hidden");

    if (!section.find(".section-head-wrap").length) {
      section.find(".section-heading").wrap('<div class="section-head-wrap"></div>');
    }
    const headWrap = section.find(".section-head-wrap");
    headWrap.find(".view-all-btn").remove();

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
      $(".shelf-top-bar, .shelf-section, #random-pick-result").addClass("hidden");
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
      $(".shelf-top-bar, .shelf-section, #random-pick-result, #empty-shelf-msg").addClass("hidden");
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
    $(".shelf-top-bar").removeClass("hidden");

    const all = activeList();
    refreshProviderFilter(all);
    updateHeaderCounts(all);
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
        .text(all.length ? "No titles match your current filters." : "Your shelf is empty. Add titles from Discover or + Add!")
        .removeClass("hidden");
    } else {
      $("#empty-shelf-msg").addClass("hidden");
    }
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
    const val = Math.round(Number(stars) || 0);
    const html = [1, 2, 3, 4, 5].map((n) =>
      `<button type="button" class="star-btn ${n <= val ? "active" : ""}" data-star="${n}" ${readOnly ? "disabled" : ""}>★</button>`
    ).join("");
    return `${html}<span class="star-readout">${val ? val + "★" : "Unrated"}</span>`;
  }

  function renderSeasonChips(seasons, doneSeason) {
    const box = $("#modal-seasons").empty();
    if (!seasons || !seasons.length) return box.html('<span class="muted">Season data unavailable.</span>');
    const ro = isPublicMode() ? "disabled" : "";
    const total = seasons.length;
    seasons.forEach((s) => {
      const active = s.num <= doneSeason ? "active" : "";
      const yr = s.year ? `<span class="season-year">${s.year}</span>` : "";
      box.append(`<button type="button" class="season-chip ${active}" data-season="${s.num}" data-total="${total}" ${ro}><span>S${s.num}</span>${yr}</button>`);
    });
  }

  function loadSeasons(tmdbId, doneSeason) {
    if (seasonCache[tmdbId]) return renderSeasonChips(seasonCache[tmdbId], doneSeason);
    $("#modal-seasons").html('<span class="muted">Loading seasons...</span>');
    tmdb(`/tv/${tmdbId}`)
      .then((d) => {
        const realSeasons = (d.seasons || [])
          .filter((s) => s.season_number > 0)
          .map((s) => ({
            num: s.season_number,
            year: s.air_date ? s.air_date.slice(0, 4) : ""
          }));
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

  /* TV Time-Style Stats Modal (Instant + Safe Batch Sync) */
  function renderStatsModal() {
    const all = activeList();
    let list = all;
    let heroTitle = "Time spent watching everything";
    let heroClass = "";
    let countLabel = "Titles watched";

    if (activeStatsTab === "movie") {
      list = all.filter((x) => !x.isAnime && x.type === "Movie");
      heroTitle = "Time spent watching Movies";
      heroClass = "movie-grad";
      countLabel = "Movies watched";
    } else if (activeStatsTab === "tv") {
      list = all.filter((x) => !x.isAnime && x.type === "TV Show");
      heroTitle = "Time spent watching TV";
      heroClass = "tv-grad";
      countLabel = "Episodes watched";
    } else if (activeStatsTab === "anime") {
      list = all.filter((x) => x.isAnime);
      heroTitle = "Time spent watching Anime";
      heroClass = "anime-grad";
      countLabel = "Anime watched";
    }

    const watched = list.filter((x) => x.status === "Watched");
    const watchlist = list.filter((x) => x.status === "Watchlist");
    const cachedWatched = watched.filter((x) => metaCache[metaKeyFor(x)]);
    const missingCount = watched.length - cachedWatched.length;

    let totalMins = 0;
    let totalEpisodes = 0;
    let seasonsLogged = 0;
    const genreCounts = {};

    cachedWatched.forEach((item) => {
      const m = metaCache[metaKeyFor(item)];
      if (item.type === "Movie") {
        totalMins += m.runtime || 0;
      } else {
        const eps = m.episodes || 0;
        totalEpisodes += eps;
        totalMins += (m.runtime || (item.isAnime ? 24 : 42)) * eps;
      }
      (m.genres || []).forEach((g) => { genreCounts[g] = (genreCounts[g] || 0) + 1; });
    });
    watched.forEach((x) => { if (x.type === "TV Show") seasonsLogged += Number(x.season) || 0; });

    const heroRightVal = activeStatsTab === "tv"
      ? (totalEpisodes > 0 ? totalEpisodes.toLocaleString() : watched.length.toLocaleString())
      : watched.length.toLocaleString();
    const heroRightLbl = activeStatsTab === "tv" && totalEpisodes > 0 ? countLabel : "Watched titles";

    const rated = list.filter((x) => Math.round(Number(x.userStars) || 0) > 0);
    const myAvg = rated.length ? (rated.reduce((s, x) => s + Math.round(Number(x.userStars)), 0) / rated.length).toFixed(1) + "★" : "—";
    const tmdbRated = list.filter((x) => !isNaN(Number(x.rating)));
    const tmdbAvg = tmdbRated.length ? (tmdbRated.reduce((s, x) => s + Number(x.rating), 0) / tmdbRated.length).toFixed(1) : "—";

    const topSource = rated.length ? rated : tmdbRated;
    const topLabel = rated.length ? "Your Highest Rated" : "Top TMDB Rated on Shelf";
    const top3 = [...topSource]
      .sort((a, b) => (rated.length ? Number(b.userStars) - Number(a.userStars) : Number(b.rating) - Number(a.rating)))
      .slice(0, 3);

    const decades = { "2020s": 0, "2010s": 0, "2000s": 0, "Pre-2000": 0 };
    list.forEach((x) => {
      const y = Number(x.year);
      if (!y) return;
      if (y >= 2020) decades["2020s"]++;
      else if (y >= 2010) decades["2010s"]++;
      else if (y >= 2000) decades["2000s"]++;
      else decades["Pre-2000"]++;
    });
    const maxDecade = Math.max(...Object.values(decades), 1);

    const topGenres = Object.entries(genreCounts).sort((a, b) => b[1] - a[1]).slice(0, 6);

    const extraCard = activeStatsTab === "anime"
      ? `<div class="stat-card"><span class="stat-card-label">Films / Series</span><span class="stat-card-val">${list.filter((x) => x.type === "Movie").length} / ${list.filter((x) => x.type === "TV Show").length}</span></div>`
      : activeStatsTab === "tv"
      ? `<div class="stat-card"><span class="stat-card-label">Seasons Logged</span><span class="stat-card-val">${seasonsLogged}</span></div>`
      : `<div class="stat-card"><span class="stat-card-label">Watchlist</span><span class="stat-card-val">${watchlist.length}</span></div>`;

    const syncBar = missingCount > 0
      ? `<div class="stats-sync-bar">
           <span class="muted" style="font-size:12px;">${cachedWatched.length} / ${watched.length} watched synced for watch time &amp; genres</span>
           <button type="button" id="stats-load-more-btn" class="btn btn-primary btn-small" ${fetchingBatch ? "disabled" : ""}>
             ${fetchingBatch ? "Loading..." : `Load +25 More`}
           </button>
         </div>`
      : `<div class="stats-sync-bar"><span class="muted" style="font-size:12px;">All ${watched.length} watched titles synced ✓</span></div>`;

    $("#stats-modal-body").html(`
      <div class="hero-stat-card ${heroClass}">
        <p class="hero-stat-title">${heroTitle}</p>
        <div class="hero-stat-metrics">
          <div>
            <p class="hero-metric-val">${formatDuration(totalMins)}</p>
            <p class="hero-metric-lbl">${cachedWatched.length ? "Time spent (synced)" : "Tap Load +25 below"}</p>
          </div>
          <div>
            <p class="hero-metric-val">${heroRightVal}</p>
            <p class="hero-metric-lbl">${heroRightLbl}</p>
          </div>
        </div>
      </div>

      <div class="stats-grid">
        <div class="stat-card"><span class="stat-card-label">My Avg Rating</span><span class="stat-card-val">${myAvg}</span><span class="stat-card-sub">${rated.length} rated</span></div>
        <div class="stat-card"><span class="stat-card-label">TMDB Avg</span><span class="stat-card-val">${tmdbAvg}</span><span class="stat-card-sub">${list.length} titles</span></div>
        ${extraCard}
      </div>

      <div style="margin-bottom:14px;">
        <p class="modal-label">Release Eras</p>
        <div class="decade-bars">
          ${Object.entries(decades).map(([lbl, cnt]) => `
            <div class="decade-row">
              <span class="decade-lbl">${lbl}</span>
              <div class="decade-track"><div class="decade-fill" style="width:${Math.round((cnt / maxDecade) * 100)}%"></div></div>
              <span class="decade-cnt">${cnt}</span>
            </div>
          `).join("")}
        </div>
      </div>

      ${top3.length ? `
        <div style="margin-bottom:14px;">
          <p class="modal-label">${topLabel}</p>
          <div class="top-list">
            ${top3.map((x) => `
              <div class="top-list-row">
                <span>${x.title} <span class="muted">(${x.year})</span></span>
                <strong style="color:var(--accent);">★ ${rated.length ? Math.round(Number(x.userStars)) : x.rating}</strong>
              </div>
            `).join("")}
          </div>
        </div>` : ""}

      <div>
        <p class="modal-label">Top Genres</p>
        <div class="top-genres-list">
          ${topGenres.length
            ? topGenres.map(([g, c]) => `<span class="stat-pill">${g} <strong>${c}</strong></span>`).join("")
            : '<span class="muted" style="font-size:12px;">Tap "Load +25 More" to pull genres &amp; exact runtimes.</span>'}
        </div>
      </div>

      ${syncBar}
    `);
  }

  /* Events */
  $(document).on("click", "#gate-login-btn", () => { if (window.openLoginModal) openLoginModal(); });

  $("#more-menu-btn").on("click", (e) => {
    e.stopPropagation();
    $("#more-menu").toggleClass("hidden");
  });
  $(document).on("click", () => $("#more-menu").addClass("hidden"));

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

  $("#stats-btn").on("click", () => {
    $("#more-menu").addClass("hidden");
    $("#stats-modal").removeClass("hidden");
    renderStatsModal();
  });
  $("#close-stats-btn").on("click", () => $("#stats-modal").addClass("hidden"));
  $("#stats-modal").on("click", function (e) { if (e.target === this) $(this).addClass("hidden"); });
  $("#stats-tabs").on("click", ".genre-pill", function () {
    $("#stats-tabs .genre-pill").removeClass("active");
    $(this).addClass("active");
    activeStatsTab = $(this).data("stab");
    renderStatsModal();
  });

  $("#stats-modal-body").on("click", "#stats-load-more-btn", async () => {
    if (fetchingBatch) return;
    const all = activeList();
    let pool = all.filter((x) => x.status === "Watched" && !metaCache[metaKeyFor(x)]);
    if (activeStatsTab === "movie") pool = pool.filter((x) => !x.isAnime && x.type === "Movie");
    if (activeStatsTab === "tv") pool = pool.filter((x) => !x.isAnime && x.type === "TV Show");
    if (activeStatsTab === "anime") pool = pool.filter((x) => x.isAnime);

    const batch = pool.slice(0, 25);
    if (!batch.length) return;
    fetchingBatch = true;
    renderStatsModal();
    await Promise.all(batch.map((item) => ensureMeta(item)));
    fetchingBatch = false;
    refreshProviderFilter(all);
    renderStatsModal();
    render();
  });

  $("#share-btn").on("click", async () => {
    $("#more-menu").addClass("hidden");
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

  $("#book-modal-body").on("click", ".star-btn", function () {
    if (isPublicMode()) return;
    const picked = Number($(this).data("star"));
    const item = getItem(activeId, activeType);
    const nextStars = Math.round(Number(item.userStars) || 0) === picked ? 0 : picked;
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
    renderSeasonChips(seasonCache[activeId] || [], nextSeason);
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
    $("#more-menu").addClass("hidden");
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
    $("#more-menu").addClass("hidden");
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
      $("#book-modal, #bulk-modal, #stats-modal, #share-modal, #auth-modal, #more-menu").addClass("hidden");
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
      $("#stats-modal").removeClass("hidden");
      renderStatsModal();
    }
  });

  window.onShelfSync = render;
  render();
});