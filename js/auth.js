let sb = (typeof supabase !== "undefined" && typeof SUPABASE_URL !== "undefined" && SUPABASE_URL)
  ? supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;
let currentUser = null;
window.publicShelfState = null;

function isLoggedIn() { return Boolean(currentUser); }
function openLoginModal() { $("#auth-msg").text(""); $("#auth-modal").removeClass("hidden"); }

const toDbRow = (x, uid) => ({
  user_id: uid, tmdb_id: Number(x.id),
  media_type: x.mediaType || (x.type === "TV Show" ? "tv" : "movie"),
  title: x.title, year: /^\d{4}$/.test(String(x.year)) ? Number(x.year) : null,
  rating: isNaN(Number(x.rating)) ? null : Number(x.rating), poster: x.poster || "",
  status: x.status || "Watchlist", user_stars: Number(x.userStars) || 0,
  note: x.isAnime ? "anime" : "", current_season: Number(x.season) || 0,
  current_episode: Number(x.episode) || 1, updated_at: x.updatedAt || new Date().toISOString()
});

const fromDbRow = (r) => ({
  id: Number(r.tmdb_id), mediaType: r.media_type,
  type: r.media_type === "tv" ? "TV Show" : "Movie", title: r.title,
  year: r.year ? String(r.year) : "N/A",
  rating: r.rating !== null ? Number(r.rating).toFixed(1) : "N/A",
  poster: r.poster || "", overview: "", status: r.status || "Watchlist",
  userStars: Number(r.user_stars) || 0, isAnime: r.note === "anime",
  season: r.current_season || 0, episode: r.current_episode || 1, updatedAt: r.updated_at || ""
});

async function syncToCloud(items) {
  if (!sb || !currentUser || !items.length || window.publicShelfState) return;
  const { error } = await sb.from("shelf_items").upsert(items.map((x) => toDbRow(x, currentUser.id)), { onConflict: "user_id,tmdb_id,media_type" });
  if (error) showToast(error.message);
}

async function deleteFromCloud(tmdbId, mediaType) {
  if (!sb || !currentUser || window.publicShelfState) return;
  await sb.from("shelf_items").delete().eq("user_id", currentUser.id).eq("tmdb_id", Number(tmdbId)).eq("media_type", mediaType);
}

async function pullFromCloud() {
  if (!sb || !currentUser) return;
  const { data, error } = await sb.from("shelf_items").select("*");
  if (error) return showToast(error.message);
  localStorage.setItem(KEY, JSON.stringify(data.map(fromDbRow)));
  if (window.onShelfSync) window.onShelfSync();
}

async function getMyProfile() {
  if (!sb || !currentUser) return null;
  const { data } = await sb.from("shelf_profiles").select("*").eq("user_id", currentUser.id).maybeSingle();
  return data;
}

async function saveMyProfile(username, isPublic) {
  const clean = username.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
  if (clean.length < 3) throw new Error("Username must be 3+ letters/numbers.");
  const { data, error } = await sb.from("shelf_profiles").upsert({ user_id: currentUser.id, username: clean, is_public: Boolean(isPublic), updated_at: new Date().toISOString() }).select().single();
  if (error) throw new Error(error.code === "23505" ? "Username already taken." : error.message);
  return data;
}

async function loadPublicShelf(username) {
  if (!sb) return null;
  const slug = username.trim().toLowerCase();
  const { data: p } = await sb.from("shelf_profiles").select("user_id, username").eq("username", slug).eq("is_public", true).maybeSingle();
  if (!p) return { notFound: true, username: slug, items: [] };
  const { data: rows } = await sb.from("shelf_items").select("*").eq("user_id", p.user_id);
  return { notFound: false, username: p.username, items: (rows || []).map(fromDbRow) };
}

const updateAuthBtn = () => currentUser
  ? $("#auth-btn").text(`${currentUser.email.split("@")[0]} • Logout`).removeClass("btn-primary").addClass("btn-secondary")
  : $("#auth-btn").text("Login").removeClass("btn-secondary").addClass("btn-primary");

$(function () {
  $("body").append(`<div id="auth-modal" class="modal hidden"><div class="modal-box" style="max-width:380px;">
    <button type="button" id="close-auth-btn" class="modal-close">&times;</button>
    <h2 style="margin-bottom:10px;">CineShelf Account</h2>
    <input type="email" id="auth-email" class="note-input" placeholder="Email" style="padding:10px;margin-bottom:10px;" />
    <input type="password" id="auth-password" class="note-input" placeholder="Password (6+ chars)" style="padding:10px;margin-bottom:12px;" />
    <div class="show-actions"><button type="button" id="login-submit" class="btn btn-primary btn-small">Login</button><button type="button" id="signup-submit" class="btn btn-secondary btn-small">Sign Up</button></div>
    <p id="auth-msg" class="muted" style="margin-top:8px;"></p>
  </div></div>`);

  $("#auth-btn").on("click", async () => {
    if (!sb) return showToast("Add Supabase keys in js/config.js");
    if (!currentUser) return openLoginModal();
    await sb.auth.signOut(); currentUser = null; localStorage.removeItem(KEY);
    updateAuthBtn(); window.onShelfSync?.(); showToast("Logged out");
  });

  $("#close-auth-btn").on("click", () => $("#auth-modal").addClass("hidden"));
  $("#login-submit").on("click", async () => {
    const { data, error } = await sb.auth.signInWithPassword({ email: $("#auth-email").val().trim(), password: $("#auth-password").val() });
    if (error) return $("#auth-msg").text(error.message);
    currentUser = data.user; updateAuthBtn(); $("#auth-modal").addClass("hidden"); await pullFromCloud(); showToast("Logged in!");
  });

  $("#signup-submit").on("click", async () => {
    const email = $("#auth-email").val().trim(), password = $("#auth-password").val();
    if (!email || password.length < 6) return $("#auth-msg").text("Enter valid email & 6+ char password.");
    const { data, error } = await sb.auth.signUp({ email, password });
    if (error) return $("#auth-msg").text(error.message);
    if (!data.session) return $("#auth-msg").text("Check your email to confirm your account!");
    currentUser = data.user; updateAuthBtn(); $("#auth-modal").addClass("hidden"); await pullFromCloud(); showToast("Account created!");
  });

  if (sb) {
    const pub = new URLSearchParams(location.search).get("u");
    if (pub && location.pathname.includes("movies")) loadPublicShelf(pub).then((r) => { window.publicShelfState = r; window.onShelfSync?.(); });
    sb.auth.getSession().then(async ({ data }) => {
      if (data?.session?.user) { currentUser = data.session.user; updateAuthBtn(); if (!pub) await pullFromCloud(); }
      else { localStorage.removeItem(KEY); window.onShelfSync?.(); }
    });
  }
});