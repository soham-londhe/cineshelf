const PROXY = "/.netlify/functions/tmdb";
const IMG = "https://image.tmdb.org/t/p/w500";
const IMG_SM = "https://image.tmdb.org/t/p/w92";
const LOGO_KEY = "cineshelf_logos_v1";
const META_KEY = "cineshelf_meta_v2"; // v2 stores exact per-season episodes

const api = (path, params = {}) =>
  fetch(`${PROXY}?${new URLSearchParams({ path, ...params })}`).then((r) => {
    if (!r.ok) throw new Error("Request failed");
    return r.json();
  });

const detectAnime = (r) =>
  ((r.genre_ids || []).includes(16) || (r.genres || []).some((g) => g.id === 16)) && r.original_language === "ja";

const fmtTime = (mins) => {
  if (!mins) return "0h";
  const h = Math.floor(mins / 60), m = Math.floor(h / 720), d = Math.floor((h % 720) / 24);
  if (m > 0) return `${m}m ${d}d ${h % 24}h`;
  if (d > 0) return `${d}d ${h % 24}h`;
  return `${h}h ${Math.round(mins % 60)}m`;
};

$(function () {
  let viewMode = localStorage.getItem("cineshelf_view") || "cover";
  let cat = "all", statsTab = "all", activeId = null, activeType = null, syncing = false;
  const seasonCache = {}, expanded = {};
  const logos = JSON.parse(localStorage.getItem(LOGO_KEY) || "{}");
  const meta = JSON.parse(localStorage.getItem(META_KEY) || "{}");
  const pendingLogos = new Set();

  $("body").append(`
    <div id="book-modal" class="modal hidden"><div class="modal-box"><button type="button" class="modal-close">&times;</button><div id="book-modal-body" class="modal-body"></div></div></div>
    <div id="stats-modal" class="modal hidden"><div class="modal-box"><button type="button" class="modal-close">&times;</button>
      <h2 style="font-family:Georgia,serif;margin-bottom:8px;">Stats &amp; Time</h2>
      <div class="genre-bar" id="stats-tabs">
        <button type="button" class="genre-pill active" data-stab="all">All</button>
        <button type="button" class="genre-pill" data-stab="movie">Movies</button>
        <button type="button" class="genre-pill" data-stab="tv">TV Shows</button>
        <button type="button" class="genre-pill" data-stab="anime">Anime</button>
      </div>
      <div id="stats-modal-body"></div>
    </div></div>
    <div id="bulk-modal" class="modal hidden"><div class="modal-box" style="max-width:460px;"><button type="button" class="modal-close">&times;</button>
      <h2 style="font-family:Georgia,serif;margin-bottom:6px;">Bulk Add</h2>
      <p class="muted" style="margin-bottom:10px;">One title per line. Already saved items are skipped.</p>
      <textarea id="bulk-input" class="note-input" rows="6" placeholder="Interstellar&#10;Severance&#10;Attack on Titan" style="margin-bottom:10px;"></textarea>
      <div class="modal-actions">
        <button type="button" id="bulk-run-btn" class="btn btn-primary btn-small">Add Titles</button>
        <select id="bulk-status" class="sort-select"><option value="Watchlist">Watchlist</option><option value="Watched">Watched</option></select>
        <span id="bulk-status-msg" class="muted"></span>
      </div>
    </div></div>
    <div id="share-modal" class="modal hidden"><div class="modal-box" style="max-width:420px;"><button type="button" class="modal-close">&times;</button>
      <h2 style="font-family:Georgia,serif;margin-bottom:6px;">Share My Shelf</h2>
      <input type="text" id="share-username" class="note-input" placeholder="e.g. soham" style="margin:10px 0;" />
      <label style="display:flex;align-items:center;gap:8px;font-size:13px;margin-bottom:12px;"><input type="checkbox" id="share-public-toggle" /> Make my shelf public</label>
      <div class="modal-actions">
        <button type="button" id="share-save-btn" class="btn btn-primary btn-small">Save</button>
        <button type="button" id="share-copy-btn" class="btn btn-secondary btn-small hidden">Copy Link</button>
      </div>
      <p id="share-link-preview" class="muted" style="margin-top:8px;word-break:break-all;"></p>
    </div></div>
  `);

  const isPublic = () => Boolean(window.publicShelfState && !window.publicShelfState.notFound);
  const allItems = () => (window.publicShelfState ? window.publicShelfState.items || [] : getShelf());
  const keyOf = (x) => `${x.mediaType || (x.type === "TV Show" ? "tv" : "movie")}_${x.id}`;
  const findItem = (id, type) => allItems().find((x) => String(x.id) === String(id) && x.type === type);
  const saveJson = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

  function updateItem(id, type, patch) {
    if (isPublic()) return;
    const list = getShelf();
    const i = list.findIndex((x) => String(x.id) === String(id) && x.type === type);
    if (i === -1) return;
    list[i] = { ...list[i], ...patch, updatedAt: new Date().toISOString() };
    saveShelf(list);
  }

  function fetchLogo(item) {
    const k = keyOf(item);
    if (k in logos || pendingLogos.has(k)) return;
    pendingLogos.add(k);
    const mt = item.mediaType || (item.type === "TV Show" ? "tv" : "movie");
    api(`/${mt}/${item.id}/images`, { include_image_language: "en,null" })
      .then((d) => {
        const pick = (d.logos || []).find((l) => l.iso_639_1 === "en") || (d.logos || [])[0];
        logos[k] = pick?.file_path ? IMG + pick.file_path : "";
        saveJson(LOGO_KEY, logos);
        if (logos[k] && viewMode === "spine") {
          $(`.book-spine[data-id="${item.id}"][data-type="${item.type}"] .spine-title-slot`)
            .html(`<img class="spine-logo" src="${logos[k]}" alt="${item.title}" />`);
        }
      })
      .finally(() => pendingLogos.delete(k));
  }

  // Fetches exact runtime + per-season episode counts (no fake guesses)
  async function fetchMeta(item) {
    const k = keyOf(item);
    if (meta[k]) return;
    const mt = item.mediaType || (item.type === "TV Show" ? "tv" : "movie");
    try {
      const d = await api(`/${mt}/${item.id}`);
      const seasonsInfo = (d.seasons || [])
        .filter((s) => s.season_number > 0)
        .map((s) => ({ num: s.season_number, eps: s.episode_count || 0 }));
      meta[k] = {
        runtime: mt === "movie" ? (d.runtime || 0) : ((d.episode_run_time || [])[0] || d.last_episode_to_air?.runtime || 0),
        episodes: mt === "tv" ? (d.number_of_episodes || 0) : 1,
        seasonsInfo,
        genres: (d.genres || []).map((g) => g.name)
      };
      saveJson(META_KEY, meta);
    } catch {}
  }

  function perRow(el) {
    const w = el.clientWidth || 960;
    if (viewMode === "spine") return Math.max(4, Math.floor((w - 16) / (innerWidth <= 650 ? 56 : 66)));
    return Math.max(2, Math.floor((w - 6) / ((innerWidth <= 650 ? 120 : 148) + 18)));
  }

  function cardHtml(item, showKind) {
    const s = Math.round(Number(item.userStars) || 0);
    return `<div class="sleeve-card open-book" data-id="${item.id}" data-type="${item.type}">
      ${item.poster ? `<img src="${item.poster}" alt="${item.title}" loading="lazy">` : `<div class="no-poster">${item.title}</div>`}
      ${showKind ? `<span class="sleeve-badge kind">${item.type === "TV Show" ? "Series" : "Film"}</span>` : ""}
      ${s ? `<span class="sleeve-badge">★ ${s}</span>` : ""}
      ${item.type === "TV Show" && item.season > 0 && item.status !== "Watched" ? `<span class="sleeve-badge progress">S${item.season}</span>` : ""}
      <div class="sleeve-overlay"><p class="sleeve-overlay-title">${item.title}</p><p class="sleeve-overlay-meta">${item.year}${s ? ` • ★ ${s}` : ""}</p></div>
    </div>`;
  }

  function spineHtml(item) {
    const k = keyOf(item);
    if (!(k in logos)) fetchLogo(item);
    const center = logos[k] ? `<img class="spine-logo" src="${logos[k]}" alt="${item.title}" />` : `<span class="spine-title">${item.title}</span>`;
    return `<div class="book-spine ${item.type === "TV Show" ? "tv-spine" : ""} open-book" data-id="${item.id}" data-type="${item.type}" title="${item.title}">
      ${item.poster ? `<div class="spine-bg" style="background-image:url('${item.poster}')"></div><div class="spine-shade"></div>` : ""}
      <span class="spine-top-dot ${item.status === "Watched" ? "done" : ""}"></span>
      <div class="spine-title-slot">${center}</div>
      <span class="spine-band">${item.year && item.year !== "N/A" ? item.year : "—"}</span>
    </div>`;
  }

  function ledgeHtml(chunk, isSpine, lean, showKind, arrows) {
    const body = `<div class="shelf-ledge ${isSpine ? "spine-mode" : ""} ${isSpine && lean && chunk.length >= 2 ? "has-lean" : ""}">${chunk.map((x) => (isSpine ? spineHtml(x) : cardHtml(x, showKind))).join("")}</div>`;
    return arrows ? `<div class="ledge-wrap"><button type="button" class="scroll-arrow left">‹</button>${body}<button type="button" class="scroll-arrow right">›</button></div>` : body;
  }

  function renderRow(sel, items, visible, showKind = false) {
    const box = $(sel).empty(), sec = box.closest(".shelf-section");
    if (!visible || !items.length) return sec.addClass("hidden"), 0;
    sec.removeClass("hidden");
    if (!sec.find(".section-head-wrap").length) sec.find(".section-heading").wrap('<div class="section-head-wrap"></div>');
    const head = sec.find(".section-head-wrap");
    head.find(".view-all-btn").remove();
    const isSpine = viewMode === "spine", exp = Boolean(expanded[sel]), n = perRow(box[0]);
    if (items.length > n) head.append(`<button type="button" class="view-all-btn" data-target="${sel}">${exp ? "Show Row" : `View All (${items.length})`}</button>`);
    if (!exp) box.append(ledgeHtml(items, isSpine, items.length < n, showKind, items.length > n));
    else for (let i = 0; i < items.length; i += n) box.append(ledgeHtml(items.slice(i, i + n), isSpine, false, showKind, false));
    return items.length;
  }

  function getFiltered(list) {
    const q = ($("#shelf-search").val() || "").trim().toLowerCase();
    const r = $("#rating-filter").val(), sort = $("#sort-select").val();
    const out = list.filter((x) => {
      if (q && !x.title.toLowerCase().includes(q)) return false;
      const s = Math.round(Number(x.userStars) || 0);
      if (r === "5" && s !== 5) return false;
      if (r === "4" && s < 4) return false;
      if (r === "3" && s < 3) return false;
      if (r === "0" && s > 0) return false;
      return true;
    });
    if (sort === "az") out.sort((a, b) => a.title.localeCompare(b.title));
    if (sort === "user-rating") out.sort((a, b) => (Number(b.userStars) || 0) - (Number(a.userStars) || 0));
    if (sort === "score") out.sort((a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0));
    if (sort === "year") out.sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0));
    return out;
  }

  function render() {
    $("#view-toggle-btn").text(viewMode === "spine" ? "🖼️ Cover" : "📚 Spine");
    const dirty = ($("#shelf-search").val() || "").trim() || $("#rating-filter").val() !== "all" || $("#sort-select").val() !== "recent" || cat !== "all";
    $("#clear-filters-btn").toggleClass("hidden", !dirty);

    const pub = window.publicShelfState;
    if (pub && pub.notFound) {
      $(".shelf-top-bar, .shelf-section").addClass("hidden");
      return $("#public-banner").removeClass("hidden").html(`<span>No public shelf found for <strong>@${pub.username}</strong>.</span><a href="movies.html" class="btn btn-secondary btn-small">My Shelf</a>`);
    }
    const ro = isPublic();
    $("#public-banner").toggleClass("hidden", !ro).html(ro ? `<span>Viewing <strong>@${pub.username}</strong>'s public shelf</span><a href="movies.html" class="btn btn-secondary btn-small">My Shelf</a>` : "");
    $("#bulk-open-btn, #export-btn, #share-btn").toggleClass("hidden", ro);

    if (!ro && !(window.isLoggedIn && isLoggedIn())) {
      $(".shelf-top-bar, .shelf-section, #empty-shelf-msg").addClass("hidden");
      if (!$("#login-gate").length) $("main.container").append(`<div id="login-gate" class="login-gate"><h2>Your Personal Shelf</h2><p class="muted">Log in to sync movies, TV shows &amp; anime.</p><button type="button" class="btn btn-primary" id="gate-login-btn">Login / Sign Up</button></div>`);
      return $("#login-gate").removeClass("hidden");
    }
    $("#login-gate").addClass("hidden");
    $(".shelf-top-bar").removeClass("hidden");

    const all = allItems(), watched = all.filter((x) => x.status === "Watched").length;
    const rated = all.filter((x) => Math.round(Number(x.userStars) || 0) > 0);
    const avg = rated.length ? (rated.reduce((s, x) => s + Math.round(Number(x.userStars)), 0) / rated.length).toFixed(1) + "★" : "—";
    $("#tab-all-count").text(`(${all.length})`);
    $("#tab-movie-count").text(`(${all.filter((x) => !x.isAnime && x.type === "Movie").length})`);
    $("#tab-tv-count").text(`(${all.filter((x) => !x.isAnime && x.type === "TV Show").length})`);
    $("#tab-anime-count").text(`(${all.filter((x) => x.isAnime).length})`);
    $("#shelf-summary-line").text(`${watched} watched · ${all.length - watched} watchlist · Avg: ${avg}`);

    const list = getFiltered(all);
    const showTv = cat === "all" || cat === "tv", showMov = cat === "all" || cat === "movie", showAni = cat === "all" || cat === "anime";
    const shown =
      renderRow("#tv-watchlist", list.filter((x) => !x.isAnime && x.type === "TV Show" && x.status === "Watchlist"), showTv) +
      renderRow("#tv-watched", list.filter((x) => !x.isAnime && x.type === "TV Show" && x.status === "Watched"), showTv) +
      renderRow("#movies-watchlist", list.filter((x) => !x.isAnime && x.type === "Movie" && x.status === "Watchlist"), showMov) +
      renderRow("#movies-watched", list.filter((x) => !x.isAnime && x.type === "Movie" && x.status === "Watched"), showMov) +
      renderRow("#anime-watchlist", list.filter((x) => x.isAnime && x.status === "Watchlist"), showAni, true) +
      renderRow("#anime-watched", list.filter((x) => x.isAnime && x.status === "Watched"), showAni, true);

    if (!$("#empty-shelf-msg").length) $("main.container").append('<p id="empty-shelf-msg" class="muted" style="text-align:center;padding:50px 0;"></p>');
    $("#empty-shelf-msg").toggleClass("hidden", shown > 0).text(all.length ? "No titles match your filters." : "Your shelf is empty. Add titles from Discover or + Add!");
  }

  function renderStars(val, ro) {
    const v = Math.round(Number(val) || 0);
    return [1,2,3,4,5].map((n) => `<button type="button" class="star-btn ${n <= v ? "active" : ""}" data-star="${n}" ${ro ? "disabled" : ""}>★</button>`).join("")
      + `<span class="star-readout">${v ? v + "★" : "Unrated"}</span>`;
  }

  function renderSeasons(seasons, done) {
    const box = $("#modal-seasons").empty();
    if (!seasons?.length) return box.html('<span class="muted">Season data unavailable.</span>');
    const ro = isPublic() ? "disabled" : "";
    seasons.forEach((s) => box.append(`<button type="button" class="season-chip ${s.num <= done ? "active" : ""}" data-season="${s.num}" data-total="${seasons.length}" ${ro}><span>S${s.num}</span>${s.year ? `<span class="season-year">${s.year}</span>` : ""}</button>`));
  }

  function openBook(id, type) {
    const item = findItem(id, type);
    if (!item) return;
    activeId = item.id; activeType = item.type;
    const ro = isPublic(), kind = item.isAnime ? (item.type === "TV Show" ? "Anime Series" : "Anime Film") : item.type;
    const next = item.status === "Watched" ? "Watchlist" : "Watched";
    $("#book-modal-body").html(`
      ${item.poster ? `<img src="${item.poster}" alt="${item.title}">` : ""}
      <div class="modal-info">
        <div><h2>${item.title}</h2><p class="modal-meta">${kind} • ${item.year} • ★ ${item.rating}</p></div>
        <div><p class="modal-label">Rating</p><div class="star-row">${renderStars(item.userStars, ro)}</div></div>
        ${item.type === "TV Show" ? `<div><p class="modal-label">Seasons Completed</p><div id="modal-seasons" class="season-chips"></div></div>` : ""}
        <div id="modal-extra-details" class="extra-details hidden"></div>
        <div class="modal-actions" style="margin-top:auto;padding-top:10px;">
          ${ro ? "" : `<button type="button" id="modal-toggle-status" class="btn ${item.status === "Watched" ? "btn-secondary" : "btn-watched"} btn-small" data-next="${next}">${item.status === "Watched" ? "Move to Watchlist" : "✓ Mark Watched"}</button>`}
          <button type="button" id="modal-info-btn" class="btn btn-secondary btn-small">Info &amp; Trailer</button>
          ${ro ? "" : `<button type="button" id="modal-delete-btn" class="btn btn-delete btn-small">Remove</button>`}
        </div>
      </div>
    `);
    $("#book-modal").removeClass("hidden");
    if (item.type === "TV Show") {
      if (seasonCache[item.id]) return renderSeasons(seasonCache[item.id], Number(item.season) || 0);
      $("#modal-seasons").html('<span class="muted">Loading...</span>');
      api(`/tv/${item.id}`).then((d) => {
        seasonCache[item.id] = (d.seasons || []).filter((s) => s.season_number > 0).map((s) => ({ num: s.season_number, year: (s.air_date || "").slice(0, 4) }));
        if (String(activeId) === String(item.id)) renderSeasons(seasonCache[item.id], Number(item.season) || 0);
      });
    }
  }

  function renderStats() {
    const all = allItems();
    const filt = {
      all: ["Time spent watching everything", "", all],
      movie: ["Time spent watching Movies", "movie-grad", all.filter((x) => !x.isAnime && x.type === "Movie")],
      tv: ["Time spent watching TV", "tv-grad", all.filter((x) => !x.isAnime && x.type === "TV Show")],
      anime: ["Time spent watching Anime", "anime-grad", all.filter((x) => x.isAnime)]
    };
    const [title, grad, list] = filt[statsTab];
    const watched = list.filter((x) => x.status === "Watched");
    const synced = watched.filter((x) => meta[keyOf(x)]);
    let mins = 0, eps = 0, seasons = 0, timedCount = 0;
    const genres = {};

    // Strict accurate math: zero fake fallback runtimes
    synced.forEach((x) => {
      const m = meta[keyOf(x)];
      if (x.type === "Movie") {
        if (m.runtime > 0) { mins += m.runtime; timedCount++; }
      } else {
        const sDone = Number(x.season) || 0;
        const epCount = sDone > 0 && m.seasonsInfo?.length
          ? m.seasonsInfo.filter((s) => s.num <= sDone).reduce((sum, s) => sum + s.eps, 0)
          : m.episodes;
        eps += epCount;
        if (m.runtime > 0 && epCount > 0) { mins += m.runtime * epCount; timedCount++; }
      }
      (m.genres || []).forEach((g) => (genres[g] = (genres[g] || 0) + 1));
    });
    watched.forEach((x) => { if (x.type === "TV Show") seasons += Number(x.season) || 0; });

    const rated = list.filter((x) => Math.round(Number(x.userStars) || 0) > 0);
    const myAvg = rated.length ? (rated.reduce((s, x) => s + Math.round(Number(x.userStars)), 0) / rated.length).toFixed(1) + "★" : "—";
    const scored = list.filter((x) => !isNaN(Number(x.rating)));
    const avgScore = scored.length ? (scored.reduce((s, x) => s + Number(x.rating), 0) / scored.length).toFixed(1) : "—";
    const top3 = [...(rated.length ? rated : scored)].sort((a, b) => (rated.length ? b.userStars - a.userStars : b.rating - a.rating)).slice(0, 3);
    const decades = { "2020s": 0, "2010s": 0, "2000s": 0, "Pre-2000": 0 };
    list.forEach((x) => { const y = Number(x.year); if (y >= 2020) decades["2020s"]++; else if (y >= 2010) decades["2010s"]++; else if (y >= 2000) decades["2000s"]++; else if (y) decades["Pre-2000"]++; });
    const maxD = Math.max(...Object.values(decades), 1);
    const topGenres = Object.entries(genres).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const missing = watched.length - synced.length;

    $("#stats-modal-body").html(`
      <div class="hero-stat-card ${grad}">
        <p class="hero-stat-title">${title}</p>
        <div class="hero-stat-metrics">
          <div><p class="hero-metric-val">${timedCount ? fmtTime(mins) : "—"}</p><p class="hero-metric-lbl">${timedCount} exact runtime${timedCount === 1 ? "" : "s"} synced</p></div>
          <div><p class="hero-metric-val">${statsTab === "tv" && eps ? eps.toLocaleString() : watched.length.toLocaleString()}</p><p class="hero-metric-lbl">${statsTab === "tv" && eps ? "Episodes watched" : "Watched titles"}</p></div>
        </div>
      </div>
      <div class="stats-grid">
        <div class="stat-card"><span class="stat-card-label">My Avg</span><span class="stat-card-val">${myAvg}</span><span class="stat-card-sub">${rated.length} rated</span></div>
        <div class="stat-card"><span class="stat-card-label">Avg Score</span><span class="stat-card-val">${avgScore}</span><span class="stat-card-sub">${list.length} titles</span></div>
        <div class="stat-card"><span class="stat-card-label">${statsTab === "anime" ? "Films / Series" : statsTab === "tv" ? "Seasons" : "Watchlist"}</span><span class="stat-card-val">${statsTab === "anime" ? `${list.filter((x) => x.type === "Movie").length} / ${list.filter((x) => x.type === "TV Show").length}` : statsTab === "tv" ? seasons : list.length - watched.length}</span></div>
      </div>
      <p class="modal-label">Release Eras</p>
      <div class="decade-bars" style="margin-bottom:14px;">${Object.entries(decades).map(([l, c]) => `<div class="decade-row"><span class="decade-lbl">${l}</span><div class="decade-track"><div class="decade-fill" style="width:${Math.round((c / maxD) * 100)}%"></div></div><span class="decade-cnt">${c}</span></div>`).join("")}</div>
      ${top3.length ? `<p class="modal-label">${rated.length ? "Your Highest Rated" : "Top Rated on Shelf"}</p><div class="top-list" style="margin-bottom:14px;">${top3.map((x) => `<div class="top-list-row"><span>${x.title} <span class="muted">(${x.year})</span></span><strong style="color:var(--accent);">★ ${rated.length ? Math.round(x.userStars) : x.rating}</strong></div>`).join("")}</div>` : ""}
      <p class="modal-label">Top Genres</p>
      <div class="top-genres-list">${topGenres.length ? topGenres.map(([g, c]) => `<span class="stat-pill">${g} <strong>${c}</strong></span>`).join("") : '<span class="muted" style="font-size:12px;">Tap Load +25 to pull exact runtimes &amp; genres.</span>'}</div>
      <div class="stats-sync-bar">
        <span class="muted" style="font-size:12px;">${synced.length} / ${watched.length} synced${missing ? "" : " ✓"}</span>
        ${missing ? `<button type="button" id="stats-load-btn" class="btn btn-primary btn-small" ${syncing ? "disabled" : ""}>${syncing ? "Loading..." : "Load +25"}</button>` : ""}
      </div>
    `);
  }

  /* Events */
  $(document).on("click", "#gate-login-btn", () => window.openLoginModal && openLoginModal());
  $(document).on("click", ".modal-close", function () { $(this).closest(".modal").addClass("hidden"); });
  $(document).on("click", ".modal", function (e) { if (e.target === this) $(this).addClass("hidden"); });
  $(document).on("click", ".open-book", function () { openBook($(this).data("id"), $(this).data("type")); });
  $(document).on("click", ".view-all-btn", function () { const t = $(this).data("target"); expanded[t] = !expanded[t]; render(); });
  $(document).on("click", ".scroll-arrow", function () { $(this).siblings(".shelf-ledge")[0]?.scrollBy({ left: $(this).hasClass("left") ? -500 : 500, behavior: "smooth" }); });

  $("#more-menu-btn").on("click", (e) => { e.stopPropagation(); $("#more-menu").toggleClass("hidden"); });
  $(document).on("click", () => $("#more-menu").addClass("hidden"));

  $("#category-tabs").on("click", ".genre-pill", function () { $("#category-tabs .genre-pill").removeClass("active"); $(this).addClass("active"); cat = $(this).data("cat"); render(); });
  $("#stats-tabs").on("click", ".genre-pill", function () { $("#stats-tabs .genre-pill").removeClass("active"); $(this).addClass("active"); statsTab = $(this).data("stab"); renderStats(); });
  $("#shelf-search, #rating-filter, #sort-select").on("input change", render);
  $("#clear-filters-btn").on("click", () => { $("#shelf-search").val(""); $("#rating-filter").val("all"); $("#sort-select").val("recent"); cat = "all"; $("#category-tabs .genre-pill").removeClass("active").first().addClass("active"); render(); });
  $("#view-toggle-btn").on("click", () => { viewMode = viewMode === "spine" ? "cover" : "spine"; localStorage.setItem("cineshelf_view", viewMode); render(); });
  $("#stats-btn").on("click", () => { $("#stats-modal").removeClass("hidden"); renderStats(); });

  $("#stats-modal-body").on("click", "#stats-load-btn", async () => {
    if (syncing) return;
    let pool = allItems().filter((x) => x.status === "Watched" && !meta[keyOf(x)]);
    if (statsTab === "movie") pool = pool.filter((x) => !x.isAnime && x.type === "Movie");
    if (statsTab === "tv") pool = pool.filter((x) => !x.isAnime && x.type === "TV Show");
    if (statsTab === "anime") pool = pool.filter((x) => x.isAnime);
    syncing = true; renderStats();
    await Promise.all(pool.slice(0, 25).map(fetchMeta));
    syncing = false; renderStats();
  });

  $("#book-modal-body").on("click", ".star-btn", function () {
    if (isPublic()) return;
    const p = Number($(this).data("star")), next = Math.round(Number(findItem(activeId, activeType)?.userStars) || 0) === p ? 0 : p;
    updateItem(activeId, activeType, { userStars: next });
    $("#book-modal-body .star-row").html(renderStars(next, false));
    render();
  });

  $("#book-modal-body").on("click", ".season-chip", function () {
    if (isPublic()) return;
    const s = Number($(this).data("season")), total = Number($(this).data("total"));
    const next = Number(findItem(activeId, activeType)?.season) === s ? s - 1 : s;
    updateItem(activeId, activeType, next === total ? { season: next, status: "Watched" } : { season: next });
    renderSeasons(seasonCache[activeId] || [], next);
    render();
    showToast(next === total ? "Series completed → Watched!" : `Saved: ${next} season${next === 1 ? "" : "s"} done`);
  });

  $("#book-modal-body").on("click", "#modal-toggle-status", function () {
    const next = $(this).data("next");
    updateItem(activeId, activeType, { status: next });
    render(); openBook(activeId, activeType); showToast(`Moved to ${next}!`);
  });

  $("#book-modal-body").on("click", "#modal-info-btn", () => {
    const item = findItem(activeId, activeType), mt = item.mediaType || (item.type === "TV Show" ? "tv" : "movie");
    const box = $("#modal-extra-details").removeClass("hidden").html('<p class="muted">Loading...</p>');
    api(`/${mt}/${item.id}`, { append_to_response: "credits,watch/providers,videos" }).then((d) => {
      const cast = d.credits?.cast?.slice(0, 4).map((c) => c.name).join(", ") || "N/A";
      const prov = (d["watch/providers"]?.results?.IN?.flatrate || []);
      const tr = (d.videos?.results || []).find((v) => v.site === "YouTube" && (v.type === "Trailer" || v.type === "Teaser"));
      box.html(`
        <p class="modal-overview" style="font-size:13px;">${d.overview || "No overview available."}</p>
        <div class="provider-pills">${prov.length ? prov.map((p) => `<span class="provider-pill">${p.logo_path ? `<img src="${IMG_SM + p.logo_path}" alt="">` : ""}${p.provider_name}</span>`).join("") : '<span class="muted">Not listed in India</span>'}</div>
        <p class="modal-meta"><strong>Cast:</strong> ${cast}</p>
        ${tr ? `<a href="https://www.youtube.com/watch?v=${tr.key}" target="_blank" class="btn btn-trailer btn-small" style="align-self:flex-start;">▶ Watch Trailer</a>` : ""}
      `);
    });
  });

  $("#book-modal-body").on("click", "#modal-delete-btn", () => {
    if (!confirm("Remove this title from your shelf?")) return;
    const item = findItem(activeId, activeType);
    localStorage.setItem(KEY, JSON.stringify(getShelf().filter((x) => !(String(x.id) === String(activeId) && x.type === activeType))));
    if (item && typeof deleteFromCloud === "function") deleteFromCloud(item.id, item.mediaType || (item.type === "TV Show" ? "tv" : "movie"));
    $("#book-modal").addClass("hidden"); render(); showToast("Removed from shelf");
  });

  $("#pick-random-btn").on("click", () => {
    const wl = allItems().filter((x) => x.status === "Watchlist");
    if (!wl.length) return showToast("Your Watchlist is empty!");
    const p = wl[Math.floor(Math.random() * wl.length)];
    $("#random-pick-result").removeClass("hidden").html(`<div class="random-box-content">${p.poster ? `<img src="${p.poster}" alt="">` : ""}<div><p class="random-label">Tonight's Pick</p><h3 style="font-family:Georgia,serif;">${p.title} (${p.year})</h3><p class="muted">★ ${p.rating}</p></div><button type="button" class="btn btn-secondary btn-small open-book" data-id="${p.id}" data-type="${p.type}" style="margin-left:auto;">Open</button></div>`);
  });

  $("#share-btn").on("click", async () => {
    if (!isLoggedIn()) return openLoginModal();
    $("#share-modal").removeClass("hidden");
    const p = await getMyProfile();
    if (p) {
      const url = `${location.origin}/movies.html?u=${p.username}`;
      $("#share-username").val(p.username); $("#share-public-toggle").prop("checked", p.is_public);
      $("#share-link-preview").text(p.is_public ? url : "Turn on 'Make my shelf public' to share.");
      $("#share-copy-btn").toggleClass("hidden", !p.is_public).data("url", url);
    }
  });
  $("#share-save-btn").on("click", async () => {
    try {
      const s = await saveMyProfile($("#share-username").val(), $("#share-public-toggle").is(":checked"));
      const url = `${location.origin}/movies.html?u=${s.username}`;
      $("#share-link-preview").text(s.is_public ? url : "Saved as private.");
      $("#share-copy-btn").toggleClass("hidden", !s.is_public).data("url", url);
      showToast("Saved!");
    } catch (e) { showToast(e.message); }
  });
  $("#share-copy-btn").on("click", function () { navigator.clipboard?.writeText($(this).data("url")); showToast("Link copied!"); });

  $("#bulk-open-btn").on("click", () => { if (!isLoggedIn()) return openLoginModal(); $("#bulk-status-msg").text(""); $("#bulk-modal").removeClass("hidden"); });
  $("#bulk-run-btn").on("click", async () => {
    const lines = $("#bulk-input").val().split("\n").map((s) => s.trim()).filter(Boolean);
    if (!lines.length) return;
    let added = 0; $("#bulk-status-msg").text("Adding...");
    for (const q of lines) {
      try {
        const hit = ((await api("/search/multi", { query: q })).results || []).find((x) => x.media_type === "movie" || x.media_type === "tv");
        if (!hit) continue;
        const type = hit.media_type === "tv" ? "TV Show" : "Movie";
        if (findOnShelf(hit.id, type)) continue;
        addToShelf({ id: hit.id, mediaType: hit.media_type, type, isAnime: detectAnime(hit), title: hit.title || hit.name, year: (hit.release_date || hit.first_air_date || "").slice(0, 4) || "N/A", rating: hit.vote_average ? hit.vote_average.toFixed(1) : "N/A", poster: hit.poster_path ? IMG + hit.poster_path : "", status: $("#bulk-status").val(), userStars: 0, season: 0 });
        added++;
      } catch {}
    }
    $("#bulk-input").val(""); $("#bulk-status-msg").text(`Added ${added}!`); render();
  });

  $("#export-btn").on("click", () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(getShelf(), null, 2)], { type: "application/json" }));
    a.download = "cineshelf-backup.json"; a.click(); showToast("Backup exported!");
  });

  $(document).on("keydown", (e) => {
    if (e.key === "Escape") return $(".modal, #more-menu").addClass("hidden");
    if (["input", "textarea", "select"].includes((e.target.tagName || "").toLowerCase())) return;
    if (e.key === "/") { e.preventDefault(); $("#shelf-search").focus(); }
    if (e.key.toLowerCase() === "v") $("#view-toggle-btn").click();
    if (e.key.toLowerCase() === "s") $("#stats-btn").click();
  });

  let rt; $(window).on("resize", () => { clearTimeout(rt); rt = setTimeout(() => Object.values(expanded).some(Boolean) && render(), 150); });
  window.onShelfSync = render;
  render();
});