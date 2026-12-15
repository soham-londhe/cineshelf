$(document).ready(function () {
  function renderShelf() {
    const rawItems = getShelf();
    const watchedCount = rawItems.filter((i) => i.status === "Watched").length;
    const watchlistCount = rawItems.filter((i) => i.status === "Watchlist").length;
    const moviesCount = rawItems.filter((i) => i.type === "Movie").length;
    const tvCount = rawItems.filter((i) => i.type === "TV Show").length;

    $("#total-count").text(rawItems.length);
    $("#watched-count").text(watchedCount);
    $("#watchlist-count").text(watchlistCount);
    $("#movies-count").text(moviesCount);
    $("#tv-count").text(tvCount);

    // Keep original array index so Toggle & Delete always update the right item
    let list = rawItems.map((item, idx) => ({ item: item, index: idx }));
    const sortMode = $("#sort-select").val();

    if (sortMode === "az") {
      list.sort((a, b) => a.item.title.localeCompare(b.item.title));
    } else {
      list.reverse();
    }

    const tvWatchlist = $("#tv-watchlist").empty();
    const tvWatched = $("#tv-watched").empty();
    const mWatchlist = $("#movies-watchlist").empty();
    const mWatched = $("#movies-watched").empty();

    let counts = { tw: 0, td: 0, mw: 0, md: 0 };

    list.forEach(function (entry) {
      const item = entry.item;
      const index = entry.index;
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

  $("#sort-select").on("change", renderShelf);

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

  // Export Backup (.json file)
  $("#export-btn").on("click", function () {
    const data = JSON.stringify(getShelf(), null, 2);
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "cineshelf-backup.json";
    a.click();
    URL.revokeObjectURL(url);
  });

  // Import Backup (.json file)
  $("#import-btn").on("click", function () {
    $("#import-file").click();
  });

  $("#import-file").on("change", function (e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function (event) {
      try {
        const imported = JSON.parse(event.target.result);
        if (Array.isArray(imported)) {
          saveShelf(imported);
          renderShelf();
          alert("Backup restored successfully!");
        }
      } catch (err) {
        alert("Invalid backup file.");
      }
    };
    reader.readAsText(file);
  });

  renderShelf();
});