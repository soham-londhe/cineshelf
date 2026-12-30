const KEY = "cineshelf_tmdb_v1";

function getShelf() {
  return JSON.parse(localStorage.getItem(KEY) || "[]");
}

function saveShelf(items) {
  localStorage.setItem(KEY, JSON.stringify(items));
  if (window.syncToCloud) syncToCloud(items);
}

function findOnShelf(id, type) {
  return getShelf().find((item) => item.id === id && item.type === type);
}

function addToShelf(item) {
  const list = getShelf();
  const i = list.findIndex((x) => x.id === item.id && x.type === item.type);

  if (i !== -1) {
    list[i].status = item.status;
    list[i].updatedAt = new Date().toISOString();
    if (item.isAnime) list[i].isAnime = true;
  } else {
    list.push({
      ...item,
      isAnime: Boolean(item.isAnime),
      userStars: 0,
      note: "",
      season: 0,
      episode: 1,
      updatedAt: new Date().toISOString()
    });
  }
  saveShelf(list);
}

$(function () {
  function applyTheme(mode) {
    $("body").toggleClass("light", mode === "light");
    $("#theme-btn").text(mode === "light" ? "🌙" : "☀️");
  }

  applyTheme(localStorage.getItem("cineshelf_theme") || "dark");

  $("#theme-btn").on("click", function () {
    const next = $("body").hasClass("light") ? "dark" : "light";
    localStorage.setItem("cineshelf_theme", next);
    applyTheme(next);
  });
});

function showToast(msg) {
  let toast = $("#toast");
  if (!toast.length) toast = $('<div id="toast" class="toast"></div>').appendTo("body");
  toast.text(msg).addClass("show");
  clearTimeout(window.toastTimer);
  window.toastTimer = setTimeout(() => toast.removeClass("show"), 2200);
}