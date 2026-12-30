const PROXY = "/.netlify/functions/tmdb";
const IMG = "https://image.tmdb.org/t/p/w500";
const GENRES = { action: ["Action", 28, 10759], comedy: ["Comedy", 35, 35], drama: ["Drama", 18, 18], scifi: ["Sci-Fi", 878, 10765], crime: ["Crime", 80, 80], animation: ["Animation", 16, 16] };

const api = (path, params = {}) =>
  fetch(`${PROXY}?${new URLSearchParams({ path, ...params })}`).then((r) => {
    if (!r.ok) throw new Error("Request failed");
    return r.json();
  });

const detectAnime = (r) =>
  ((r.genre_ids || []).includes(16) || (r.genres || []).some((g) => g.id === 16)) && r.original_language === "ja";

$(function () {
  let movies = [], shows = [], anime = [], recs = [], activeItem = null;
  const err = (id) => $(id).html('<p class="muted">Could not load titles. Check your connection.</p>');

  const fmt = (r, mt, forceAnime = false) => {
    const mediaType = mt || r.media_type, date = r.release_date || r.first_air_date || "";
    return {
      id: r.id, mediaType, type: mediaType === "tv" ? "TV Show" : "Movie",
      isAnime: forceAnime || detectAnime(r), title: r.title || r.name || "Untitled",
      year: date ? date.slice(0, 4) : "N/A",
      rating: r.vote_average ? r.vote_average.toFixed(1) : "N/A",
      popularity: r.popularity || 0, poster: r.poster_path ? IMG + r.poster_path : "",
      overview: r.overview || "No overview available."
    };
  };

  function showRow(id, list, name) {
    const box = $(id).empty();
    if (!list.length) return box.html('<p class="muted">No results found.</p>');
    box.html(list.map((x, i) => {
      const saved = window.isLoggedIn?.() ? findOnShelf(x.id, x.type) : null;
      const badge = x.isAnime ? (x.mediaType === "tv" ? "Series" : "Film") : x.type;
      return `<article class="show-card">
        <div class="poster-wrap open-detail" data-list="${name}" data-i="${i}">
          ${x.poster ? `<img src="${x.poster}" alt="${x.title}" loading="lazy">` : `<div class="no-poster">${x.title}</div>`}
          <span class="type-pill">${badge}</span>
          <span class="rating-pill">★ ${x.rating}</span>
          ${saved ? `<span class="shelf-badge">✓ ${saved.status}</span>` : ""}
        </div>
        <div class="show-body">
          <div><h3 class="show-title open-detail" data-list="${name}" data-i="${i}">${x.title}</h3><p class="show-year">${x.year}</p></div>
          <div class="show-actions">
            <button class="btn btn-primary btn-small add-btn" data-list="${name}" data-i="${i}" data-status="Watchlist">+ Watchlist</button>
            <button class="btn btn-watched btn-small add-btn" data-list="${name}" data-i="${i}" data-status="Watched">✓ Watched</button>
          </div>
        </div>
      </article>`;
    }).join(""));
  }

  const refresh = () => { showRow("#movies-discover", movies, "movie"); showRow("#tv-discover", shows, "tv"); showRow("#anime-discover", anime, "anime"); };
  const pick = (el) => ({ movie: movies, tv: shows, anime }[$(el).data("list")][$(el).data("i")]);

  function loadAnime(mG, tvG) {
    Promise.all([
      api("/discover/tv", { with_genres: tvG && tvG !== 16 ? `16,${tvG}` : "16", with_original_language: "ja", sort_by: "popularity.desc" }),
      api("/discover/movie", { with_genres: mG && mG !== 16 ? `16,${mG}` : "16", with_original_language: "ja", sort_by: "popularity.desc" })
    ]).then(([t, m]) => {
      anime = [...(t.results || []).map((x) => fmt(x, "tv", true)), ...(m.results || []).map((x) => fmt(x, "movie", true))]
        .sort((a, b) => b.popularity - a.popularity).slice(0, 20);
      showRow("#anime-discover", anime, "anime");
    }).catch(() => err("#anime-discover"));
  }

  function loadTrending() {
    $("#feed-status").text("Trending This Week");
    $("#movies-discover, #tv-discover, #anime-discover").html('<p class="muted">Loading...</p>');
    api("/trending/movie/week").then((d) => { movies = (d.results || []).map((x) => fmt(x, "movie")); showRow("#movies-discover", movies, "movie"); }).catch(() => err("#movies-discover"));
    api("/trending/tv/week").then((d) => { shows = (d.results || []).map((x) => fmt(x, "tv")); showRow("#tv-discover", shows, "tv"); }).catch(() => err("#tv-discover"));
    loadAnime();
  }

  function loadGenre(key) {
    if (key === "all") return loadTrending();
    const [label, mId, tvId] = GENRES[key];
    $("#feed-status").text(`Popular ${label}`);
    $("#movies-discover, #tv-discover, #anime-discover").html('<p class="muted">Loading...</p>');
    api("/discover/movie", { with_genres: mId, sort_by: "popularity.desc" }).then((d) => { movies = (d.results || []).map((x) => fmt(x, "movie")); showRow("#movies-discover", movies, "movie"); }).catch(() => err("#movies-discover"));
    api("/discover/tv", { with_genres: tvId, sort_by: "popularity.desc" }).then((d) => { shows = (d.results || []).map((x) => fmt(x, "tv")); showRow("#tv-discover", shows, "tv"); }).catch(() => err("#tv-discover"));
    loadAnime(mId, tvId);
  }

  function search() {
    const q = $("#web-search-input").val().trim();
    if (!q) return;
    $(".genre-pill").removeClass("active");
    $("#feed-status").text(`Search results for "${q}"`);
    $("#movies-discover, #tv-discover, #anime-discover").html('<p class="muted">Searching...</p>');
    api("/search/multi", { query: q }).then((d) => {
      const res = d.results || [];
      movies = res.filter((x) => x.media_type === "movie" && !detectAnime(x)).map((x) => fmt(x, "movie"));
      shows = res.filter((x) => x.media_type === "tv" && !detectAnime(x)).map((x) => fmt(x, "tv"));
      anime = res.filter((x) => (x.media_type === "movie" || x.media_type === "tv") && detectAnime(x)).map((x) => fmt(x, x.media_type, true));
      refresh();
    }).catch(() => err("#movies-discover, #tv-discover, #anime-discover"));
  }

  function openModal(item) {
    activeItem = { ...item };
    $("#modal-content").html('<p class="muted">Loading...</p>');
    $("#detail-modal").removeClass("hidden");
    api(`/${item.mediaType}/${item.id}`, { append_to_response: "credits,watch/providers,videos,recommendations" }).then((d) => {
      activeItem.isAnime = activeItem.isAnime || detectAnime(d);
      const genres = (d.genres || []).map((g) => g.name).join(", ") || "N/A";
      const cast = d.credits?.cast?.slice(0, 5).map((c) => c.name).join(", ") || "N/A";
      const inProv = d["watch/providers"]?.results?.IN?.flatrate || [];
      const tr = (d.videos?.results || []).find((v) => v.site === "YouTube" && (v.type === "Trailer" || v.type === "Teaser"));
      const dir = d.credits?.crew?.find((p) => p.job === "Director")?.name || "N/A";
      const extra = item.mediaType === "tv" ? `${d.number_of_seasons || 0} Seasons • ${d.number_of_episodes || 0} Episodes` : `${d.runtime ? d.runtime + " min" : "N/A"} • Director: ${dir}`;
      recs = (d.recommendations?.results || []).slice(0, 4).map((x) => fmt(x, x.media_type || item.mediaType));

      $("#modal-content").html(`
        ${item.poster ? `<img src="${item.poster}" alt="${item.title}">` : ""}
        <div class="modal-info">
          <h2>${item.title} (${item.year})</h2>
          <p class="modal-meta">★ ${item.rating} • ${genres}</p>
          <p class="modal-meta">${extra}</p>
          <p class="modal-meta"><strong>Streaming (IN):</strong> ${inProv.length ? inProv.map((p) => p.provider_name).join(", ") : "Not listed in India"}</p>
          <p class="modal-meta"><strong>Cast:</strong> ${cast}</p>
          <p class="modal-overview">${d.overview || item.overview}</p>
          <div class="modal-actions">
            <button class="btn btn-primary modal-add" data-status="Watchlist">+ Watchlist</button>
            <button class="btn btn-watched modal-add" data-status="Watched">✓ Watched</button>
            ${tr ? `<a href="https://www.youtube.com/watch?v=${tr.key}" target="_blank" class="btn btn-trailer">▶ Trailer</a>` : ""}
          </div>
          ${recs.length ? `<div class="rec-section"><h4>More Like This</h4><div class="rec-grid">${recs.map((x, i) => `<div class="rec-card" data-i="${i}">${x.poster ? `<img src="${x.poster}" alt="${x.title}">` : `<div class="no-poster">${x.title}</div>`}<p>${x.title}</p></div>`).join("")}</div></div>` : ""}
        </div>
      `);
    }).catch(() => $("#modal-content").html('<p class="muted">Could not load details.</p>'));
  }

  $("#genreBar").on("click", ".genre-pill", function () { $(".genre-pill").removeClass("active"); $(this).addClass("active"); $("#web-search-input").val(""); loadGenre($(this).data("genre")); });
  $("#web-search-btn").on("click", search);
  $("#web-search-input").on("keydown", (e) => e.key === "Enter" && search());
  $("#trending-btn").on("click", () => { $("#web-search-input").val(""); $(".genre-pill").removeClass("active").first().addClass("active"); loadTrending(); });
  $("#movies-discover, #tv-discover, #anime-discover").on("click", ".add-btn", function () {
    if (!window.isLoggedIn?.()) return openLoginModal();
    const s = $(this).data("status"); addToShelf({ ...pick(this), status: s }); refresh(); showToast(`Saved to ${s}!`);
  });
  $("#movies-discover, #tv-discover, #anime-discover").on("click", ".open-detail", function () { openModal(pick(this)); });
  $("#modal-content").on("click", ".rec-card", function () { openModal(recs[$(this).data("i")]); });
  $("#modal-content").on("click", ".modal-add", function () {
    if (!window.isLoggedIn?.()) return openLoginModal();
    const s = $(this).data("status"); addToShelf({ ...activeItem, status: s }); refresh(); $("#detail-modal").addClass("hidden"); showToast(`Saved to ${s}!`);
  });
  $("#close-modal-btn").on("click", () => $("#detail-modal").addClass("hidden"));
  $("#detail-modal").on("click", function (e) { if (e.target === this) $(this).addClass("hidden"); });
  $(document).on("keydown", (e) => e.key === "Escape" && $("#detail-modal").addClass("hidden"));

  window.onShelfSync = refresh;
  loadTrending();
});