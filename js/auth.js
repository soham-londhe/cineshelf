let sb = null;
let currentUser = null;
window.publicShelfState = null;

if (typeof supabase !== "undefined" && typeof SUPABASE_URL !== "undefined" && SUPABASE_URL) {
  sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
}

function isLoggedIn() {
  return Boolean(currentUser);
}

function openLoginModal() {
  $("#auth-msg").text("");
  $("#auth-modal").removeClass("hidden");
}

function toDbRow(item, userId) {
  return {
    user_id: userId,
    tmdb_id: Number(item.id),
    media_type: item.mediaType || (item.type === "TV Show" ? "tv" : "movie"),
    title: item.title,
    year: /^\d{4}$/.test(String(item.year)) ? Number(item.year) : null,
    rating: isNaN(Number(item.rating)) ? null : Number(item.rating),
    poster: item.poster || "",
    status: item.status || "Watchlist",
    user_stars: Number(item.userStars) || 0,
    note: item.isAnime ? "anime" : "",
    current_season: Number(item.season) || 0,
    current_episode: Number(item.episode) || 1,
    updated_at: item.updatedAt || new Date().toISOString()
  };
}

function fromDbRow(r) {
  return {
    id: Number(r.tmdb_id),
    mediaType: r.media_type,
    type: r.media_type === "tv" ? "TV Show" : "Movie",
    title: r.title,
    year: r.year ? String(r.year) : "N/A",
    rating: r.rating !== null ? Number(r.rating).toFixed(1) : "N/A",
    poster: r.poster || "",
    overview: "",
    status: r.status || "Watchlist",
    userStars: Number(r.user_stars) || 0,
    isAnime: r.note === "anime",
    season: r.current_season || 0,
    episode: r.current_episode || 1,
    updatedAt: r.updated_at || ""
  };
}

async function syncToCloud(items) {
  if (!sb || !currentUser || !items.length || window.publicShelfState) return;
  const rows = items.map((item) => toDbRow(item, currentUser.id));
  const { error } = await sb.from("shelf_items").upsert(rows, { onConflict: "user_id,tmdb_id,media_type" });
  if (error) { console.error("Sync error:", error); showToast(error.message); }
}

async function deleteFromCloud(tmdbId, mediaType) {
  if (!sb || !currentUser || window.publicShelfState) return;
  await sb.from("shelf_items")
    .delete()
    .eq("user_id", currentUser.id)
    .eq("tmdb_id", Number(tmdbId))
    .eq("media_type", mediaType);
}

async function pullFromCloud() {
  if (!sb || !currentUser) return;
  const { data, error } = await sb.from("shelf_items").select("*");
  if (error) { console.error("Pull error:", error); return showToast(error.message); }

  localStorage.setItem(KEY, JSON.stringify(data.map(fromDbRow)));
  if (window.onShelfSync) window.onShelfSync();
}

async function getMyProfile() {
  if (!sb || !currentUser) return null;
  const { data } = await sb.from("shelf_profiles").select("*").eq("user_id", currentUser.id).maybeSingle();
  return data;
}

async function saveMyProfile(username, isPublic) {
  if (!sb || !currentUser) throw new Error("Log in first");
  const clean = username.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
  if (clean.length < 3) throw new Error("Username must be at least 3 letters/numbers.");
  const { data, error } = await sb
    .from("shelf_profiles")
    .upsert({ user_id: currentUser.id, username: clean, is_public: Boolean(isPublic), updated_at: new Date().toISOString() })
    .select()
    .single();
  if (error) throw new Error(error.code === "23505" ? "That username is already taken." : error.message);
  return data;
}

async function loadPublicShelf(username) {
  if (!sb) return null;
  const slug = username.trim().toLowerCase();
  const { data: profile, error } = await sb
    .from("shelf_profiles")
    .select("user_id, username")
    .eq("username", slug)
    .eq("is_public", true)
    .maybeSingle();

  if (error || !profile) return { notFound: true, username: slug, items: [] };

  const { data: rows } = await sb.from("shelf_items").select("*").eq("user_id", profile.user_id);
  return { notFound: false, username: profile.username, items: (rows || []).map(fromDbRow) };
}

function updateAuthBtn() {
  if (currentUser) {
    const shortName = currentUser.email.split("@")[0];
    $("#auth-btn").text(`${shortName} • Logout`).removeClass("btn-primary").addClass("btn-secondary");
  } else {
    $("#auth-btn").text("Login").removeClass("btn-secondary").addClass("btn-primary");
  }
}

$(function () {
  $("body").append(`
    <div id="auth-modal" class="modal hidden">
      <div class="modal-box" style="max-width: 380px;">
        <button type="button" id="close-auth-btn" class="modal-close">&times;</button>
        <h2 style="margin-bottom: 12px;">CineShelf Account</h2>
        <p class="muted" style="padding-bottom: 10px;">Log in to view and sync your shelf.</p>
        <input type="email" id="auth-email" class="note-input" placeholder="Email" style="padding:10px; margin-bottom:10px; font-size:14px;" />
        <input type="password" id="auth-password" class="note-input" placeholder="Password (6+ chars)" style="padding:10px; margin-bottom:14px; font-size:14px;" />
        <div class="show-actions">
          <button type="button" id="login-submit" class="btn btn-primary btn-small">Login</button>
          <button type="button" id="signup-submit" class="btn btn-secondary btn-small">Sign Up</button>
        </div>
        <p id="auth-msg" class="muted" style="margin-top:10px; padding:0;"></p>
      </div>
    </div>
  `);

  $("#auth-btn").on("click", async () => {
    if (!sb) return showToast("Add Supabase keys in js/config.js");
    if (currentUser) {
      await sb.auth.signOut();
      currentUser = null;
      localStorage.removeItem(KEY);
      updateAuthBtn();
      if (window.onShelfSync) window.onShelfSync();
      showToast("Logged out");
    } else {
      openLoginModal();
    }
  });

  $("#close-auth-btn").on("click", () => $("#auth-modal").addClass("hidden"));
  $("#auth-modal").on("click", function (e) { if (e.target === this) $(this).addClass("hidden"); });

  $("#login-submit").on("click", async () => {
    const email = $("#auth-email").val().trim();
    const password = $("#auth-password").val();
    if (!email || !password) return $("#auth-msg").text("Enter email and password.");
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) return $("#auth-msg").text(error.message);
    currentUser = data.user;
    updateAuthBtn();
    $("#auth-modal").addClass("hidden");
    await pullFromCloud();
    showToast("Logged in & synced!");
  });

  $("#signup-submit").on("click", async () => {
    const email = $("#auth-email").val().trim();
    const password = $("#auth-password").val();
    if (!email || password.length < 6) return $("#auth-msg").text("Enter valid email & 6+ char password.");
    const { data, error } = await sb.auth.signUp({ email, password });
    if (error) return $("#auth-msg").text(error.message);
    if (data.session) {
      currentUser = data.user;
      updateAuthBtn();
      $("#auth-modal").addClass("hidden");
      await pullFromCloud();
      showToast("Account created & synced!");
    } else {
      $("#auth-msg").text("Check your email to confirm your account!");
    }
  });

  if (sb) {
    const publicUser = new URLSearchParams(window.location.search).get("u");
    if (publicUser && window.location.pathname.includes("movies")) {
      loadPublicShelf(publicUser).then((res) => {
        window.publicShelfState = res;
        if (window.onShelfSync) window.onShelfSync();
      });
    }

    sb.auth.getSession().then(async ({ data }) => {
      if (data?.session?.user) {
        currentUser = data.session.user;
        updateAuthBtn();
        if (!publicUser) await pullFromCloud();
      } else {
        localStorage.removeItem(KEY);
        if (window.onShelfSync) window.onShelfSync();
      }
    });
  }
});