const TMDB_PROXY = "/.netlify/functions/tmdb";
const IMG = "https://image.tmdb.org/t/p/w500";

const GENRES = {
  action:    ["Action", 28, 10759],
  comedy:    ["Comedy", 35, 35],
  drama:     ["Drama", 18, 18],
  scifi:     ["Sci-Fi", 878, 10765],
  crime:     ["Crime", 80, 80],
  animation: ["Animation", 16, 16]
};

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
  let movies = [];
  let shows = [];
  let anime = [];
  let recs = [];
  let activeItem = null;

  function format(r, forcedType, forceAnime = false) {
    const mediaType = forcedType || r.media_type;
    const date = r.release_date || r.first_air_date || "";
    const isAnime = forceAnime || detectAnime(r);
    return {
      id: r.id,
      mediaType,
      type: mediaType === "tv" ? "TV Show" : "Movie",
      isAnime,
      title: r.title || r.name || "Untitled",
      year: date ? date.slice(0, 4) : "N/A",
      rating: r.vote_average ? r.vote_average.toFixed(1) : "N/A",
      popularity: r.popularity || 0,
      poster: r.poster_path ? IMG + r.poster_path : "",
      overview: r.overview || "No overview available."
    };
  }

  function showLoadError(id) {
    $(id).html('<p class="muted">Could not load titles. Check your internet and try again.</p>');
  }

  function showRow(id, list, name) {
    const box = $(id).empty();
    if (!list.length) return box.html('<p class="muted">No results found.</p>');

    list.forEach((item, i) => {
      const saved = window.isLoggedIn && isLoggedIn() ? findOnShelf(item.id, item.type) : null;
      const badgeText = item.isAnime ? (item.mediaType === "tv" ? "Series" : "Film") : item.type;
      const img = item.poster
        ? `<img src="${item.poster}" alt="${item.title}">`
        : `<div class="no-poster">${item.title}</div>`;

      box.append(`
        <article class="show-card">
          <div class="poster-wrap open-detail" data-list="${name}" data-i="${i}">
            ${img}
            <span class="type-pill">${badgeText}</span>
            <span class="rating-pill">★ ${item.rating}</span>
            ${saved ? `<span class="shelf-badge">✓ ${saved.status}</span>` : ""}
          </div>
          <div class="show-body">
            <div>
              <h3 class="show-title open-detail" data-list="${name}" data-i="${i}">${item.title}</h3>
              <p class="show-year">${item.year}</p>
            </div>
            <div class="show-actions">
              <button class="btn btn-primary btn-small add-btn" data-list="${name}" data-i="${i}" data-status="Watchlist">+ Watchlist</button>
              <button class="btn btn-watched btn-small add-btn" data-list="${name}" data-i="${i}" data-status="Watched">✓ Watched</button>
            </div>
          </div>
        </article>
      `);
    });
  }

  function refresh() {
    showRow("#movies-discover", movies, "movie");
    showRow("#tv-discover", shows, "tv");
    showRow("#anime-discover", anime, "anime");
  }

  function loadAnime(mGenre = null, tvGenre = null) {
    const mWith = mGenre && mGenre !== 16 ? `16,${mGenre}` : "16";
    const tvWith = tvGenre && tvGenre !== 16 ? `16,${tvGenre}` : "16";

    Promise.all([
      tmdb("/discover/tv", { with_genres: tvWith, with_original_language: "ja", sort_by: "popularity.desc" }),
      tmdb("/discover/movie", { with_genres: mWith, with_original_language: "ja", sort_by: "popularity.desc" })
    ])
      .then(([tvRes, mRes]) => {
        const tvList = (tvRes.results || []).map((x) => format(x, "tv", true));
        const mList = (mRes.results || []).map((x) => format(x, "movie", true));
        anime = [...tvList, ...mList].sort((a, b) => b.popularity - a.popularity).slice(0, 20);
        showRow("#anime-discover", anime, "anime");
      })
      .catch(() => showLoadError("#anime-discover"));
  }

  function loadTrending() {
    $("#feed-status").text("Trending This Week");
    $("#movies-discover, #tv-discover, #anime-discover").html('<p class="muted">Loading...</p>');

    tmdb("/trending/movie/week")
      .then((d) => { movies = (d.results || []).map((x) => format(x, "movie")); showRow("#movies-discover", movies, "movie"); })
      .catch(() => showLoadError("#movies-discover"));

    tmdb("/trending/tv/week")
      .then((d) => { shows = (d.results || []).map((x) => format(x, "tv")); showRow("#tv-discover", shows, "tv"); })
      .catch(() => showLoadError("#tv-discover"));

    loadAnime();
  }

  function loadGenre(key) {
    if (key === "all") return loadTrending();
    const [label, mId, tvId] = GENRES[key];
    $("#feed-status").text(`Popular ${label}`);
    $("#movies-discover, #tv-discover, #anime-discover").html('<p class="muted">Loading...</p>');

    tmdb("/discover/movie", { with_genres: mId, sort_by: "popularity.desc" })
      .then((d) => { movies = (d.results || []).map((x) => format(x, "movie")); showRow("#movies-discover", movies, "movie"); })
      .catch(() => showLoadError("#movies-discover"));

    tmdb("/discover/tv", { with_genres: tvId, sort_by: "popularity.desc" })
      .then((d) => { shows = (d.results || []).map((x) => format(x, "tv")); showRow("#tv-discover", shows, "tv"); })
      .catch(() => showLoadError("#tv-discover"));

    loadAnime(mId, tvId);
  }

  function search() {
    const q = $("#web-search-input").val().trim();
    if (!q) return;

    $(".genre-pill").removeClass("active");
    $("#feed-status").text(`Search results for "${q}"`);
    $("#movies-discover, #tv-discover, #anime-discover").html('<p class="muted">Searching...</p>');

    tmdb("/search/multi", { query: q })
      .then((d) => {
        const res = d.results || [];
        movies = res.filter((x) => x.media_type === "movie" && !detectAnime(x)).map((x) => format(x, "movie"));
        shows = res.filter((x) => x.media_type === "tv" && !detectAnime(x)).map((x) => format(x, "tv"));
        anime = res
          .filter((x) => (x.media_type === "movie" || x.media_type === "tv") && detectAnime(x))
          .map((x) => format(x, x.media_type, true));
        refresh();
      })
      .catch(() => {
        showLoadError("#movies-discover");
        showLoadError("#tv-discover");
        showLoadError("#anime-discover");
      });
  }

  function openModal(item) {
    activeItem = { ...item };
    $("#modal-content").html('<p class="muted">Loading...</p>');
    $("#detail-modal").removeClass("hidden");

    tmdb(`/${item.mediaType}/${item.id}`, { append_to_response: "credits,watch/providers,videos,recommendations" })
      .then((d) => {
        activeItem.isAnime = activeItem.isAnime || detectAnime(d);
        const genres = (d.genres || []).map((g) => g.name).join(", ") || "N/A";
        const cast = d.credits?.cast?.slice(0, 5).map((c) => c.name).join(", ") || "N/A";
        const inProv = d["watch/providers"]?.results?.IN?.flatrate || [];
        const streaming = inProv.length ? inProv.map((p) => p.provider_name).join(", ") : "Not listed in India";

        const vids = d.videos?.results || [];
        const trailer = vids.find((v) => v.site === "YouTube" && (v.type === "Trailer" || v.type === "Teaser"));
        const trailerBtn = trailer ? `<a href="https://www.youtube.com/watch?v=${trailer.key}" target="_blank" class="btn btn-trailer">▶ Trailer</a>` : "";

        const director = d.credits?.crew?.find((p) => p.job === "Director")?.name || "N/A";
        const extra = item.mediaType === "tv"
          ? `${d.number_of_seasons || 0} Seasons • ${d.number_of_episodes || 0} Episodes`
          : `${d.runtime ? d.runtime + " min" : "N/A"} • Director: ${director}`;

        recs = (d.recommendations?.results || []).slice(0, 4).map((x) => format(x, x.media_type || item.mediaType));
        const recHtml = recs.length ? `
          <div class="rec-section">
            <h4>More Like This</h4>
            <div class="rec-grid">
              ${recs.map((x, i) => `
                <div class="rec-card" data-i="${i}">
                  ${x.poster ? `<img src="${x.poster}" alt="${x.title}">` : `<div class="no-poster">${x.title}</div>`}
                  <p>${x.title}</p>
                </div>`).join("")}
            </div>
          </div>` : "";

        $("#modal-content").html(`
          ${item.poster ? `<img src="${item.poster}" alt="${item.title}">` : ""}
          <div class="modal-info">
            <h2>${item.title} (${item.year})</h2>
            <p class="modal-meta">★ ${item.rating} • ${genres}</p>
            <p class="modal-meta">${extra}</p>
            <p class="modal-meta"><strong>Streaming (IN):</strong> ${streaming}</p>
            <p class="modal-meta"><strong>Cast:</strong> ${cast}</p>
            <p class="modal-overview">${d.overview || item.overview}</p>
            <div class="modal-actions">
              <button class="btn btn-primary modal-add" data-status="Watchlist">+ Watchlist</button>
              <button class="btn btn-watched modal-add" data-status="Watched">✓ Watched</button>
              ${trailerBtn}
            </div>
            ${recHtml}
          </div>
        `);
      })
      .catch(() => {
        $("#modal-content").html('<p class="muted">Could not load details. Check your internet and try again.</p>');
      });
  }

  const pick = (el) => {
    const listName = $(el).data("list");
    const list = listName === "tv" ? shows : listName === "anime" ? anime : movies;
    return list[$(el).data("i")];
  };

  $("#genreBar").on("click", ".genre-pill", function () {
    $(".genre-pill").removeClass("active");
    $(this).addClass("active");
    $("#web-search-input").val("");
    loadGenre($(this).data("genre"));
  });

  $("#web-search-btn").on("click", search);
  $("#web-search-input").on("keydown", (e) => { if (e.key === "Enter") search(); });

  $("#trending-btn").on("click", () => {
    $("#web-search-input").val("");
    $(".genre-pill").removeClass("active").first().addClass("active");
    loadTrending();
  });

  $("#movies-discover, #tv-discover, #anime-discover").on("click", ".add-btn", function () {
    if (window.isLoggedIn && !isLoggedIn()) return openLoginModal();
    const status = $(this).data("status");
    addToShelf({ ...pick(this), status });
    refresh();
    showToast("Saved to " + status + "!");
  });

  $("#movies-discover, #tv-discover, #anime-discover").on("click", ".open-detail", function () {
    openModal(pick(this));
  });

  $("#modal-content").on("click", ".rec-card", function () {
    openModal(recs[$(this).data("i")]);
  });

  $("#modal-content").on("click", ".modal-add", function () {
    if (window.isLoggedIn && !isLoggedIn()) return openLoginModal();
    if (!activeItem) return;
    const status = $(this).data("status");
    addToShelf({ ...activeItem, status });
    refresh();
    $("#detail-modal").addClass("hidden");
    showToast("Saved to " + status + "!");
  });

  $("#close-modal-btn").on("click", () => $("#detail-modal").addClass("hidden"));
  $("#detail-modal").on("click", function (e) {
    if (e.target === this) $("#detail-modal").addClass("hidden");
  });
  $(document).on("keydown", (e) => {
    if (e.key === "Escape") $("#detail-modal").addClass("hidden");
  });

  window.onShelfSync = refresh;
  loadTrending();
});