const TMDB_BASE = "https://api.themoviedb.org/3";
const IMG_BASE = "https://image.tmdb.org/t/p/w500";

const GENRE_MAP = {
  action:    { label: "Action",    movie: 28,  tv: 10759 },
  comedy:    { label: "Comedy",    movie: 35,  tv: 35 },
  drama:     { label: "Drama",     movie: 18,  tv: 18 },
  scifi:     { label: "Sci-Fi",    movie: 878, tv: 10765 },
  crime:     { label: "Crime",     movie: 80,  tv: 80 },
  animation: { label: "Animation", movie: 16,  tv: 16 }
};

$(document).ready(function () {
  let movieList = [];
  let tvList = [];
  let recList = [];
  let currentModalItem = null;

  function formatItem(raw, forcedType) {
    const mediaType = forcedType || raw.media_type;
    const isTV = mediaType === "tv";
    const date = raw.release_date || raw.first_air_date || "";

    return {
      id: raw.id,
      mediaType: mediaType,
      type: isTV ? "TV Show" : "Movie",
      title: raw.title || raw.name || "Untitled",
      year: date ? date.slice(0, 4) : "N/A",
      rating: raw.vote_average ? raw.vote_average.toFixed(1) : "N/A",
      poster: raw.poster_path ? IMG_BASE + raw.poster_path : "",
      overview: raw.overview || "No overview available."
    };
  }

  function renderRow(containerId, items, listName) {
    const row = $(containerId).empty();
    if (items.length === 0) {
      row.html('<p class="muted">No results found.</p>');
      return;
    }

    items.forEach(function (item, index) {
      const poster = item.poster
        ? `<img src="${item.poster}" alt="${item.title}" />`
        : `<div class="no-poster">${item.title}</div>`;

      row.append(`
        <article class="show-card">
          <div class="poster-wrap open-detail" data-list="${listName}" data-index="${index}">
            ${poster}
            <span class="type-pill">${item.type}</span>
            <span class="rating-pill">★ ${item.rating}</span>
          </div>
          <div class="show-body">
            <div>
              <h3 class="show-title open-detail" data-list="${listName}" data-index="${index}">${item.title}</h3>
              <p class="show-year">${item.year}</p>
            </div>
            <div class="show-actions">
              <button class="btn btn-primary btn-small add-btn" data-list="${listName}" data-index="${index}" data-status="Watchlist">+ Watchlist</button>
              <button class="btn btn-watched btn-small add-btn" data-list="${listName}" data-index="${index}" data-status="Watched">✓ Watched</button>
            </div>
          </div>
        </article>
      `);
    });
  }

  function loadTrending() {
    if (typeof TMDB_API_KEY === "undefined" || TMDB_API_KEY === "") {
      $("#feed-status").text("Missing API key in js/config.js.");
      return;
    }

    $("#feed-status").text("Trending This Week");

    fetch(`${TMDB_BASE}/trending/movie/week?api_key=${TMDB_API_KEY}`)
      .then((res) => res.json())
      .then((data) => {
        movieList = (data.results || []).map((r) => formatItem(r, "movie"));
        renderRow("#movies-discover", movieList, "movie");
      });

    fetch(`${TMDB_BASE}/trending/tv/week?api_key=${TMDB_API_KEY}`)
      .then((res) => res.json())
      .then((data) => {
        tvList = (data.results || []).map((r) => formatItem(r, "tv"));
        renderRow("#tv-discover", tvList, "tv");
      });
  }

  function loadByGenre(genreKey) {
    if (genreKey === "all") {
      loadTrending();
      return;
    }

    if (typeof TMDB_API_KEY === "undefined" || TMDB_API_KEY === "") {
      $("#feed-status").text("Missing API key in js/config.js.");
      return;
    }

    const genre = GENRE_MAP[genreKey];
    $("#feed-status").text(`Popular ${genre.label}`);

    fetch(`${TMDB_BASE}/discover/movie?api_key=${TMDB_API_KEY}&with_genres=${genre.movie}&sort_by=popularity.desc`)
      .then((res) => res.json())
      .then((data) => {
        movieList = (data.results || []).map((r) => formatItem(r, "movie"));
        renderRow("#movies-discover", movieList, "movie");
      });

    fetch(`${TMDB_BASE}/discover/tv?api_key=${TMDB_API_KEY}&with_genres=${genre.tv}&sort_by=popularity.desc`)
      .then((res) => res.json())
      .then((data) => {
        tvList = (data.results || []).map((r) => formatItem(r, "tv"));
        renderRow("#tv-discover", tvList, "tv");
      });
  }

  function openDetailModal(item) {
    currentModalItem = item;
    $("#modal-content").html('<p class="muted">Loading full details...</p>');
    $("#detail-modal").removeClass("hidden");

    fetch(`${TMDB_BASE}/${item.mediaType}/${item.id}?api_key=${TMDB_API_KEY}&append_to_response=credits,watch/providers,videos,recommendations`)
      .then((res) => res.json())
      .then((d) => {
        const genres = (d.genres || []).map((g) => g.name).join(", ") || "N/A";
        const cast = d.credits && d.credits.cast
          ? d.credits.cast.slice(0, 5).map((c) => c.name).join(", ")
          : "Not listed";

        const providers = d["watch/providers"] && d["watch/providers"].results && d["watch/providers"].results.IN;
        let streaming = "Not listed for streaming in India";
        if (providers && providers.flatrate && providers.flatrate.length > 0) {
          streaming = providers.flatrate.map((p) => p.provider_name).join(", ");
        }

        const videos = (d.videos && d.videos.results) || [];
        const trailer = videos.find((v) => v.site === "YouTube" && v.type === "Trailer")
          || videos.find((v) => v.site === "YouTube" && v.type === "Teaser");
        const trailerBtn = trailer
          ? `<a href="https://www.youtube.com/watch?v=${trailer.key}" target="_blank" rel="noopener" class="btn btn-trailer">▶ Watch Trailer</a>`
          : "";

        let extraInfo = "";
        if (item.mediaType === "tv") {
          extraInfo = `${d.number_of_seasons || 0} Seasons &bull; ${d.number_of_episodes || 0} Episodes &bull; ${d.status || "N/A"}`;
        } else {
          const director = d.credits && d.credits.crew ? d.credits.crew.find((p) => p.job === "Director") : null;
          extraInfo = `${d.runtime ? d.runtime + " min" : "N/A"} &bull; Director: ${director ? director.name : "N/A"}`;
        }

        recList = (d.recommendations && d.recommendations.results ? d.recommendations.results.slice(0, 4) : [])
          .map((r) => formatItem(r, r.media_type || item.mediaType));

        let recHtml = "";
        if (recList.length > 0) {
          const cards = recList.map((rec, i) => `
            <div class="rec-card" data-index="${i}">
              ${rec.poster ? `<img src="${rec.poster}" alt="${rec.title}" />` : `<div class="no-poster">${rec.title}</div>`}
              <p>${rec.title}</p>
            </div>
          `).join("");
          recHtml = `
            <div class="rec-section">
              <h4>More Like This</h4>
              <div class="rec-grid">${cards}</div>
            </div>
          `;
        }

        const poster = item.poster ? `<img src="${item.poster}" alt="${item.title}" />` : "";
        const tagline = d.tagline ? `<p class="muted"><em>"${d.tagline}"</em></p>` : "";

        $("#modal-content").html(`
          ${poster}
          <div class="modal-info">
            <h2>${item.title} (${item.year})</h2>
            ${tagline}
            <p class="modal-meta">★ ${item.rating} (${d.vote_count || 0} votes) &bull; ${genres}</p>
            <p class="modal-meta">${extraInfo}</p>
            <p class="modal-meta"><strong>Streaming (IN):</strong> ${streaming}</p>
            <p class="modal-meta"><strong>Cast:</strong> ${cast}</p>
            <p class="modal-overview">${d.overview || item.overview}</p>
            <div class="modal-actions">
              <button class="btn btn-primary modal-add" data-status="Watchlist">+ Add to Watchlist</button>
              <button class="btn btn-watched modal-add" data-status="Watched">✓ Mark as Watched</button>
              ${trailerBtn}
            </div>
            ${recHtml}
          </div>
        `);
      });
  }

  $("#genreBar").on("click", ".genre-pill", function () {
    $(".genre-pill").removeClass("active");
    $(this).addClass("active");
    $("#web-search-input").val("");
    loadByGenre($(this).data("genre"));
  });

  $("#web-search-btn").on("click", function () {
    const query = $("#web-search-input").val().trim();
    if (!query || typeof TMDB_API_KEY === "undefined") return;

    $(".genre-pill").removeClass("active");
    $("#feed-status").text(`Search results for "${query}"`);
    fetch(`${TMDB_BASE}/search/multi?api_key=${TMDB_API_KEY}&query=${encodeURIComponent(query)}`)
      .then((res) => res.json())
      .then((data) => {
        const results = data.results || [];
        movieList = results.filter((r) => r.media_type === "movie").map((r) => formatItem(r, "movie"));
        tvList = results.filter((r) => r.media_type === "tv").map((r) => formatItem(r, "tv"));
        renderRow("#movies-discover", movieList, "movie");
        renderRow("#tv-discover", tvList, "tv");
      });
  });

  $("#trending-btn").on("click", function () {
    $("#web-search-input").val("");
    $(".genre-pill").removeClass("active");
    $('.genre-pill[data-genre="all"]').addClass("active");
    loadTrending();
  });

  function getItem(listName, index) {
    return listName === "tv" ? tvList[index] : movieList[index];
  }

  $("#movies-discover, #tv-discover").on("click", ".add-btn", function () {
    const item = getItem($(this).data("list"), $(this).data("index"));
    const status = $(this).data("status");
    addToShelf(Object.assign({}, item, { status: status }));
    $(this).text("Saved!").prop("disabled", true);
  });

  $("#movies-discover, #tv-discover").on("click", ".open-detail", function () {
    const item = getItem($(this).data("list"), $(this).data("index"));
    openDetailModal(item);
  });

  $("#modal-content").on("click", ".rec-card", function () {
    const recItem = recList[$(this).data("index")];
    if (recItem) openDetailModal(recItem);
  });

  $("#modal-content").on("click", ".modal-add", function () {
    if (!currentModalItem) return;
    const status = $(this).data("status");
    addToShelf(Object.assign({}, currentModalItem, { status: status }));
    $("#detail-modal").addClass("hidden");
  });

  $("#close-modal-btn").on("click", function () {
    $("#detail-modal").addClass("hidden");
  });

  loadTrending();
});