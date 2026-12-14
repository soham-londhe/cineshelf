$(document).ready(function () {
  function renderShelf() {
    const items = getShelf();
    const watchedCount = items.filter((i) => i.status === "Watched").length;
    const watchlistCount = items.filter((i) => i.status === "Watchlist").length;

    $("#total-count").text(items.length);
    $("#watched-count").text(watchedCount);
    $("#watchlist-count").text(watchlistCount);

    const tvWatchlist = $("#tv-watchlist").empty();
    const tvWatched = $("#tv-watched").empty();
    const mWatchlist = $("#movies-watchlist").empty();
    const mWatched = $("#movies-watched").empty();

    let counts = { tw: 0, td: 0, mw: 0, md: 0 };

    items.forEach(function (item, index) {
      const toggleLabel = item.status === "Watched" ? "Watchlist" : "Watched";
      const posterHTML = item.poster
        ? `<img src="${item.poster}" alt="${item.title}" />`
        : `<div class="no-poster">${item.title}</div>`;

      const card = `
        <article class="show-card">
          <div class="poster-wrap">
            ${posterHTML}
            <span class="type-pill">${item.type}</span>
            <span class="rating-pill">★ ${item.rating}</span>
          </div>
          <div class="show-body">
            <div>
              <h3 class="show-title">${item.title}</h3>
              <p class="show-year">${item.year}</p>
            </div>
            <div class="show-actions">
              <button class="btn btn-watched btn-small toggle-btn" data-index="${index}">${toggleLabel}</button>
              <button class="btn btn-delete btn-small delete-btn" data-index="${index}">Delete</button>
            </div>
          </div>
        </article>
      `;

      if (item.type === "TV Show" && item.status === "Watched") { tvWatched.append(card); counts.td++; }
      else if (item.type === "TV Show") { tvWatchlist.append(card); counts.tw++; }
      else if (item.status === "Watched") { mWatched.append(card); counts.md++; }
      else { mWatchlist.append(card); counts.mw++; }
    });

    if (counts.tw === 0) tvWatchlist.html('<p class="muted">No TV shows in your watchlist.</p>');
    if (counts.td === 0) tvWatched.html('<p class="muted">No watched TV shows yet.</p>');
    if (counts.mw === 0) mWatchlist.html('<p class="muted">No movies in your watchlist.</p>');
    if (counts.md === 0) mWatched.html('<p class="muted">No watched movies yet.</p>');
  }

  $("#tv-watchlist, #tv-watched, #movies-watchlist, #movies-watched").on("click", ".toggle-btn", function () {
    const index = $(this).data("index");
    const items = getShelf();
    items[index].status = items[index].status === "Watched" ? "Watchlist" : "Watched";
    saveShelf(items);
    renderShelf();
  });

  $("#tv-watchlist, #tv-watched, #movies-watchlist, #movies-watched").on("click", ".delete-btn", function () {
    const index = $(this).data("index");
    const items = getShelf();
    items.splice(index, 1);
    saveShelf(items);
    renderShelf();
  });

  renderShelf();
});