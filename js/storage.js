const KEY = "cineshelf_tmdb_v1";
const getShelf = () => JSON.parse(localStorage.getItem(KEY) || "[]");

function saveShelf(items) {
  localStorage.setItem(KEY, JSON.stringify(items));
  if (window.syncToCloud) syncToCloud(items);
}

const findOnShelf = (id, type) => getShelf().find((x) => x.id === id && x.type === type);

function addToShelf(item) {
  const list = getShelf(), i = list.findIndex((x) => x.id === item.id && x.type === item.type);
  if (i !== -1) {
    list[i].status = item.status;
    list[i].updatedAt = new Date().toISOString();
    if (item.isAnime) list[i].isAnime = true;
  } else {
    list.push({ ...item, isAnime: Boolean(item.isAnime), userStars: 0, note: "", season: 0, episode: 1, updatedAt: new Date().toISOString() });
  }
  saveShelf(list);
}

$(function () {
  const apply = (m) => { $("body").toggleClass("light", m === "light"); $("#theme-btn").text(m === "light" ? "🌙" : "☀️"); };
  apply(localStorage.getItem("cineshelf_theme") || "dark");
  $("#theme-btn").on("click", () => {
    const next = $("body").hasClass("light") ? "dark" : "light";
    localStorage.setItem("cineshelf_theme", next); apply(next);
  });
});

function showToast(msg) {
  const t = $("#toast").length ? $("#toast") : $('<div id="toast" class="toast"></div>').appendTo("body");
  t.text(msg).addClass("show");
  clearTimeout(window.toastTimer);
  window.toastTimer = setTimeout(() => t.removeClass("show"), 2200);
}