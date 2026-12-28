const TMDB_PROXY = "/.netlify/functions/tmdb";
const IMG = "https://image.tmdb.org/t/p/w500";
const VIEW_KEY = "cineshelf_view";
const LOGO_KEY = "cineshelf_logos_v1";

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

$(function () {
  let viewMode = localStorage.getItem(VIEW_KEY) || "cover";
  let activeCategory = "all";
  let activeId = null;
  let activeType = null;
  const seasonCache = {};
  const expandedRows = {};
  const logoCache = JSON.parse(localStorage.getItem(LOGO_KEY) || "{}");
  const logoPending = new Set();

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
  `);

  function updateViewBtn() {
    $("#view-toggle-btn").text(viewMode === "spine" ? "🖼️ Cover View" : "📚 Spine View");
  }

  function updateClearBtn() {
    const hasFilter =
      ($("#shelf-search").val() || "").trim() !== "" ||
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
    if (viewMode === "spine") return Math.max(4, Math.floor((width - 24 + 5) / 57));
    const cardW = window.innerWidth <= 650 ? 120 : 148;
    const gap = 18;
    return Math.max(2, Math.floor((width - 24 + gap) / (cardW + gap)));
  }

  function logoKeyFor(item) {
    const mType = item.mediaType || (item.type === "TV Show" ? "tv" : "movie");
    return `${mType}_${item.id}`;
  }

  function saveLogoCache() {
    try { localStorage.setItem(LOGO_KEY, JSON.stringify(logoCache)); } catch {}
  }

  function fetchSpineLogo(item) {
    const k = logoKeyFor(item);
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
            `<div class="spine-logo-wrap"><img class="spine-logo" src="${logoCache[k]}" alt="${item.title}" /></div>`
          );
        }
      })
      .catch(() => {})
      .finally(() => logoPending.delete(k));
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
    const counts = [5, 4, 3, 2, 1].map((n) => rated.filter((x) => Number(x.userStars) === n).length);
    const max = Math.max(...counts, 1);
    chart.removeClass("hidden").html(
      [5, 4, 3, 2, 1].map((n, i) => `
        <div class="rating-bar-item">
          <div class="rating-bar-track">
            <div class="rating-bar-fill" style="height:${Math.round((counts[i] / max) * 100)}%"></div>
          </div>
          <span class="rating-bar-label">${n}★ (${counts[i]})</span>
        </div>
      `).join("")
    );
  }

  function getFiltered(list) {
    const q = ($("#shelf-search").val() || "").trim().toLowerCase();
    const minRate = $("#rating-filter").val();
    const sort = $("#sort-select").val();

    const out = list.filter((item) => {
      if (q && !item.title.toLowerCase().includes(q)) return false;
      const stars = Number(item.userStars) || 0;
      if (minRate === "5" && stars !== 5) return false;
      if (minRate === "4" && stars < 4) return false;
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
    const starBadge = stars ? `<span class="sleeve-badge">★ ${stars}</span>` : "";
    const kindBadge = showKindBadge
      ? `<span class="sleeve-badge kind">${item.type === "TV Show" ? "Series" : "Film"}</span>`
      : "";
    const tvProg = item.type === "TV Show" && Number(item.season) > 0 && item.status !== "Watched"
      ? `<span class="sleeve-badge progress">S${item.season}</span>`
      : "";

    return `
      <div class="sleeve-card open-book" data-id="${item.id}" data-type="${item.type}">
        ${img}
        ${kindBadge}
        ${starBadge}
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
    const cachedLogo = logoCache[logoKeyFor(item)];
    if (!cachedLogo && !(logoKeyFor(item) in logoCache)) fetchSpineLogo(item);

    const centerHtml = cachedLogo
      ? `<div class="spine-logo-wrap"><img class="spine-logo" src="${cachedLogo}" alt="${item.title}" /></div>`
      : `<span class="spine-title">${item.title}</span>`;

    return `
      <div class="book-spine ${clothClass(item.id)} ${isTv ? "tv-spine" : ""} open-book"
           data-id="${item.id}" data-type="${item.type}" title="${item.title} (${yearShort})">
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
    const loggedIn = window.isLoggedIn && isLoggedIn();

    if (!loggedIn) {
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

    const all = getShelf();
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
  }

  function getItem(id, type) {
    return getShelf().find((x) => String(x.id) === String(id) && x.type === type);
  }

  function updateItem(id, type, patch) {
    const shelf = getShelf();
    const idx = shelf.findIndex((x) => String(x.id) === String(id) && x.type === type);
    if (idx === -1) return null;
    shelf[idx] = { ...shelf[idx], ...patch };
    saveShelf(shelf);
    return shelf[idx];
  }

  function renderSeasonChips(totalSeasons, doneSeason) {
    const box = $("#modal-seasons").empty();
    if (!totalSeasons) return box.html('<span class="muted">Season data unavailable.</span>');
    for (let s = 1; s <= totalSeasons; s++) {
      const active = s <= doneSeason ? "active" : "";
      box.append(`<button type="button" class="season-chip ${active}" data-season="${s}" data-total="${totalSeasons}">S${s}</button>`);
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

    const stars = Number(item.userStars) || 0;
    const starHtml = [1, 2, 3, 4, 5].map((n) =>
      `<button type="button" class="star-btn ${n <= stars ? "active" : ""}" data-star="${n}">★</button>`
    ).join("");

    const kindLabel = item.isAnime ? (item.type === "TV Show" ? "Anime Series" : "Anime Film") : item.type;
    const nextStatus = item.status === "Watched" ? "Watchlist" : "Watched";
    const statusLabel = item.status === "Watched" ? "Move to Watchlist" : "✓ Mark Watched";
    const statusClass = item.status === "Watched" ? "btn-secondary" : "btn-watched";

    const seasonHtml = item.type === "TV Show" ? `
      <div>
        <p class="modal-label">Seasons Completed</p>
        <div id="modal-seasons" class="season-chips"></div>
      </div>` : "";

    $("#book-modal-body").html(`
      ${item.poster ? `<img src="${item.poster}" alt="${item.title}">` : ""}
      <div class="modal-info">
        <div>
          <h2>${item.title}</h2>
          <p class="modal-meta">${kindLabel} • ${item.year} • TMDB ★ ${item.rating}</p>
        </div>

        <div>
          <p class="modal-label">Your Rating</p>
          <div class="star-row">${starHtml}</div>
        </div>

        ${seasonHtml}

        <div id="modal-extra-details" class="extra-details hidden"></div>

        <div class="modal-actions" style="margin-top: auto; padding-top: 10px;">
          <button type="button" id="modal-toggle-status" class="btn ${statusClass} btn-small" data-next="${nextStatus}">${statusLabel}</button>
          <button type="button" id="modal-info-btn" class="btn btn-secondary btn-small">Info &amp; Trailer</button>
          <button type="button" id="modal-delete-btn" class="btn btn-delete btn-small">Remove</button>
        </div>
      </div>
    `);

    $("#book-modal").removeClass("hidden");
    if (item.type === "TV Show") loadSeasons(item.id, Number(item.season) || 0);
  }

  /* Events */
  $(document).on("click", "#gate-login-btn", () => {
    if (window.openLoginModal) openLoginModal();
  });

  $(document).on("click", ".scroll-arrow", function () {
    const ledge = $(this).siblings(".shelf-ledge")[0];
    if (!ledge) return;
    const dir = $(this).hasClass("left") ? -1 : 1;
    ledge.scrollBy({ left: dir * 500, behavior: "smooth" });
  });

  $("#category-tabs").on("click", ".genre-pill", function () {
    $("#category-tabs .genre-pill").removeClass("active");
    $(this).addClass("active");
    activeCategory = $(this).data("cat");
    render();
  });

  $("#clear-filters-btn").on("click", () => {
    $("#shelf-search").val("");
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

  $("#shelf-search, #rating-filter, #sort-select").on("input change", render);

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
        const streaming = inProv.length ? inProv.map((p) => p.provider_name).join(", ") : "Not listed in India";
        const trailer = (d.videos?.results || []).find((v) => v.site === "YouTube" && (v.type === "Trailer" || v.type === "Teaser"));
        const trailerHtml = trailer
          ? `<a href="https://www.youtube.com/watch?v=${trailer.key}" target="_blank" class="btn btn-trailer btn-small" style="align-self:flex-start;">▶ Watch Trailer</a>`
          : "";
        box.html(`
          <p class="modal-overview" style="font-size:13px;">${d.overview || "No overview available."}</p>
          <p class="modal-meta"><strong>Streaming (IN):</strong> ${streaming}</p>
          <p class="modal-meta"><strong>Cast:</strong> ${cast}</p>
          ${trailerHtml}
        `);
      })
      .catch(() => box.html('<p class="muted">Could not load details.</p>'));
  });

  $("#book-modal-body").on("click", ".star-btn", function () {
    const picked = Number($(this).data("star"));
    const item = getItem(activeId, activeType);
    const nextStars = Number(item.userStars) === picked ? 0 : picked;
    updateItem(activeId, activeType, { userStars: nextStars });
    $("#book-modal-body .star-btn").each(function () {
      $(this).toggleClass("active", Number($(this).data("star")) <= nextStars);
    });
    render();
  });

  $("#book-modal-body").on("click", ".season-chip", function () {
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
    const list = getShelf().filter((x) => x.status === "Watchlist");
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

  /* Bulk Add (Movies, TV Shows & Anime all use the same search) */
  $("#bulk-open-btn").on("click", () => {
    if (window.isLoggedIn && !isLoggedIn()) return openLoginModal();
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

  $(document).on("keydown", (e) => {
    if (e.key === "Escape") $("#book-modal, #bulk-modal").addClass("hidden");
  });

  window.onShelfSync = render;
  render();
});