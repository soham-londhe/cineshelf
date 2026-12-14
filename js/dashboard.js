const TMDB_BASE = "https://api.themoviedb.org/3";
const IMG_BASE = "https://image.tmdb.org/t/p/w500";

$(document).ready(function () {
  let currentList = [];

  function formatItem(raw) {
    const isTV = raw.media_type === "tv";
    const date = raw.release_date || raw.first_air_date || "";

    return {
      id: raw.id,
      mediaType: raw.media_type,
      type: isTV ? "TV Show" : "Movie",
      title: raw.title || raw.name || "Untitled",
      year: date ? date.slice(0, 4) : "N/A",
      rating: raw.vote_average ? raw.vote_average.toFixed(1) : "N/A",
      poster: raw.poster_path ? IMG_BASE + raw.poster_path : "",
      overview: raw.overview || "No overview available."
    };
  }

  function renderGrid(items) {
    currentList = items;
    const grid = $("#discover-grid").empty();

    if (items.length === 0) {
      grid.html('<p class="muted">No movies or TV shows found.</p>');
      return;
    }

    items.forEach(function (item, index) {
      const poster = item.poster
        ? `<img src="${item.poster}" alt="${item.title}" />`
        : `<div class="no-poster">${item.title}</div>`;

      grid.append(`
        <article class="show-card">
          <div class="poster-wrap open-detail" data-index="${index}">
            ${poster}
            <span class="type-pill">${item.type}</span>
            <span class="rating-pill">★ ${item.rating}</span>
          </div>
          <div class="show-body">
            <div>
              <h3 class="show-title open-detail" data-index="${index}">${item.title}</h3>
              <p class="show-year">${item.year}</p>
            </div>
            <div class="show-actions">
              <button class="btn btn-primary btn-small add-btn" data-index="${index}" data-status="Watchlist">+ Watchlist</button>
              <button class="btn btn-watched btn-small add-btn" data-index="${index}" data-status="Watched">✓ Watched</button>
            </div>
          </div>
        </article>
      `);
    });
  }

  function fetchTMDB(url, heading) {
    if (typeof TMDB_API_KEY === "undefined" || TMDB_API_KEY === "") {
      $("#feed-status").text("Missing API key in js/config.js.");
      return;
    }

    $("#feed-status").text("Loading...");
    fetch(url)
      .then((res) => res.json())
      .then((data) => {
        const list = (data.results || [])
          .filter((r) => r.media_type === "movie" || r.media_type === "tv")
          .map(formatItem);
        $("#feed-status").text(heading);
        renderGrid(list);
      })
      .catch(() => $("#feed-status").text("Could not load TMDB data."));
  }

  // Search & Trending buttons
  $("#web-search-btn").on("click", function () {
    const query = $("#web-search-input").val().trim();
    if (query) {
      fetchTMDB(`${TMDB_BASE}/search/multi?api_key=${TMDB_API_KEY}&query=${encodeURIComponent(query)}`, `Results for "${query}"`);
    }
  });

  $("#trending-btn").on("click", function () {
    $("#web-search-input").val("");
    fetchTMDB(`${TMDB_BASE}/trending/all/week?api_key=${TMDB_API_KEY}`, "Trending This Week");
  });

  // Quick Add to Watchlist / Watched
  $("#discover-grid").on("click", ".add-btn", function () {
    const index = $(this).data("index");
    const status = $(this).data("status");
    addToShelf(Object.assign({}, currentList[index], { status: status }));
    $(this).text("Saved!").prop("disabled", true);
  });

  // Show Full TMDB Details Modal
  $("#discover-grid").on("click", ".open-detail", function () {
    const index = $(this).data("index");
    const item = currentList[index];

    $("#modal-content").html('<p class="muted">Loading full details...</p>');
    $("#detail-modal").removeClass("hidden");

    fetch(`${TMDB_BASE}/${item.mediaType}/${item.id}?api_key=${TMDB_API_KEY}&append_to_response=credits`)
      .then((res) => res.json())
      .then((d) => {
        const genres = (d.genres || []).map((g) => g.name).join(", ") || "N/A";
        const cast = d.credits && d.credits.cast
          ? d.credits.cast.slice(0, 5).map((c) => c.name).join(", ")
          : "Not listed";

        let extraInfo = "";
        if (item.mediaType === "tv") {
          extraInfo = `${d.number_of_seasons || 0} Seasons &bull; ${d.number_of_episodes || 0} Episodes &bull; Status: ${d.status || "N/A"}`;
        } else {
          const director = d.credits && d.credits.crew
            ? d.credits.crew.find((p) => p.job === "Director")
            : null;
          extraInfo = `${d.runtime ? d.runtime + " min" : "N/A"} &bull; Director: ${director ? director.name : "N/A"}`;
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
            <p class="modal-meta"><strong>Cast:</strong> ${cast}</p>
            <p class="modal-overview">${d.overview || item.overview}</p>
            <div class="modal-actions">
              <button class="btn btn-primary modal-add" data-index="${index}" data-status="Watchlist">+ Add to Watchlist</button>
              <button class="btn btn-watched modal-add" data-index="${index}" data-status="Watched">✓ Mark as Watched</button>
            </div>
          </div>
        `);
      });
  });

  $("#modal-content").on("click", ".modal-add", function () {
    const index = $(this).data("index");
    const status = $(this).data("status");
    addToShelf(Object.assign({}, currentList[index], { status: status }));
    $("#detail-modal").addClass("hidden");
  });

  $("#close-modal-btn").on("click", function () {
    $("#detail-modal").addClass("hidden");
  });

  // Load trending on startup
  fetchTMDB(`${TMDB_BASE}/trending/all/week?api_key=${TMDB_API_KEY}`, "Trending This Week");
});