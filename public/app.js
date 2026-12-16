/* AnimeX YouTube UI — Client SPA */

const STORAGE_KEYS = {
  watchlist: "animex_yt_watchlist_v1",
  liked: "animex_yt_liked_v1",
  history: "animex_yt_history_v1",
  autoplay: "animex_yt_autoplay_v1",
  defaultAudio: "animex_yt_default_audio_v1",
  defaultServer: "animex_yt_default_server_v1",
  ambientMode: "animex_yt_ambient_v1",
};

function getSettings() {
  return {
    defaultAudio: localStorage.getItem(STORAGE_KEYS.defaultAudio) || "dub",
    defaultServer: localStorage.getItem(STORAGE_KEYS.defaultServer) || "yuki",
    autoplay: localStorage.getItem(STORAGE_KEYS.autoplay) !== "false",
    ambientMode: localStorage.getItem(STORAGE_KEYS.ambientMode) !== "false",
  };
}

function saveSetting(key, value) {
  localStorage.setItem(key, String(value));
}

function formatVideoTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

const HOME_CHIPS = [
  { id: "all", label: "All" },
  { id: "recent", label: "Recently Added" },
  { id: "trending", label: "Trending" },
  { id: "seasonal", label: "Popular This Season" },
  { id: "Action", label: "Action" },
  { id: "Fantasy", label: "Fantasy" },
  { id: "Adventure", label: "Adventure" },
  { id: "Comedy", label: "Comedy" },
  { id: "Drama", label: "Drama" },
  { id: "Romance", label: "Romance" },
  { id: "Sci-Fi", label: "Sci-Fi" },
  { id: "Sports", label: "Sports" },
  { id: "movies", label: "Movies" },
  { id: "upcoming", label: "Coming Soon" },
];

const state = {
  homeData: null,
  activeChip: "all",
  activeHls: null,
  ambientRaf: null,
  searchDebounce: null,
  searchIndex: -1,
  searchItems: [],
  toastTimer: null,
};

const appView = document.getElementById("app-view");
const guideToggleBtn = document.getElementById("guide-toggle-btn");
const guideBackdrop = document.getElementById("yt-guide-backdrop");
const searchForm = document.getElementById("yt-search-form");
const searchInput = document.getElementById("yt-search-input");
const searchClear = document.getElementById("yt-search-clear");
const searchDropdown = document.getElementById("yt-search-dropdown");
const notifBtn = document.getElementById("yt-notif-btn");
const notifPopover = document.getElementById("yt-notif-popover");
const notifBadge = document.getElementById("yt-notif-badge");
const randomBtn = document.getElementById("yt-random-btn");
const dialogEl = document.getElementById("yt-dialog");
const dialogTitle = document.getElementById("yt-dialog-title");
const dialogBody = document.getElementById("yt-dialog-body");
const dialogClose = document.getElementById("yt-dialog-close");
const toastEl = document.getElementById("yt-toast");

/* ------------------------------------------------------------
   Storage & Utilities
   ------------------------------------------------------------ */
function readList(key) {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeList(key, items) {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore quota errors
  }
}

function isInList(key, id) {
  return readList(key).some((x) => String(x.id) === String(id) || x.routeId === id);
}

function toggleInList(key, item, addedMsg, removedMsg) {
  const list = readList(key);
  const idx = list.findIndex((x) => String(x.id) === String(item.id) || x.routeId === item.routeId);
  if (idx >= 0) {
    list.splice(idx, 1);
    writeList(key, list);
    showToast(removedMsg);
    return false;
  }
  list.unshift({
    id: item.id,
    routeId: item.routeId,
    title: item.title,
    poster: item.poster,
    backdrop: item.backdrop,
    format: item.format,
    status: item.status,
    score: item.score,
    year: item.year,
    episodeCount: item.episodeCount,
    currentEpisode: item.currentEpisode,
    studios: item.studios || [],
    genres: item.genres || [],
    savedAt: Date.now(),
  });
  writeList(key, list.slice(0, 120));
  showToast(addedMsg);
  return true;
}

function recordHistory(anime, epNum, currentTime = 0, duration = 0) {
  const list = readList(STORAGE_KEYS.history).filter((x) => x.routeId !== anime.routeId);
  const pct = duration > 10 ? Math.min(100, Math.round((currentTime / duration) * 100)) : 8;
  list.unshift({
    id: anime.id,
    routeId: anime.routeId,
    title: anime.title,
    poster: anime.poster,
    backdrop: anime.backdrop,
    format: anime.format,
    status: anime.status,
    score: anime.score,
    year: anime.year,
    studios: anime.studios || [],
    currentEpisode: epNum,
    progressPct: pct,
    currentTime: Math.floor(currentTime),
    watchedAt: Date.now(),
  });
  writeList(STORAGE_KEYS.history, list.slice(0, 100));
}

function getHistoryProgress(routeId) {
  return readList(STORAGE_KEYS.history).find((x) => x.routeId === routeId) || null;
}

const DEFAULT_AVATAR =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="20" fill="#272727"/><circle cx="20" cy="15" r="6.5" fill="#8e8e8e"/><path d="M8.5 34c2.4-6 6.8-9 11.5-9s9.1 3 11.5 9" fill="#8e8e8e"/></svg>'
  );

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function decodeEntities(str) {
  const txt = document.createElement("textarea");
  txt.innerHTML = String(str ?? "");
  return txt.value;
}

function formatCommentHtml(raw) {
  const decoded = decodeEntities(raw);
  const parts = [];
  const regex = /!\[([^\]]*)\]\((https:\/\/[^)\s]+)\)/g;
  let lastIdx = 0;
  let match;
  while ((match = regex.exec(decoded)) !== null) {
    if (match.index > lastIdx) {
      parts.push(escapeHtml(decoded.slice(lastIdx, match.index)));
    }
    const alt = escapeHtml(match[1] || "GIF");
    const url = escapeHtml(match[2]);
    parts.push(`<img class="yt-comment-gif" src="${url}" alt="${alt}" loading="lazy">`);
    lastIdx = regex.lastIndex;
  }
  if (lastIdx < decoded.length) {
    parts.push(escapeHtml(decoded.slice(lastIdx)));
  }
  return parts.join("");
}

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 2600);
}

function formatRelativeTime(isoOrEpoch) {
  if (!isoOrEpoch) return "";
  const ms = typeof isoOrEpoch === "number" ? (isoOrEpoch < 1e12 ? isoOrEpoch * 1000 : isoOrEpoch) : Date.parse(isoOrEpoch);
  if (!Number.isFinite(ms)) return "";
  const diffSec = Math.round((ms - Date.now()) / 1000);
  const abs = Math.abs(diffSec);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (abs < 60) return rtf.format(diffSec, "second");
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), "hour");
  if (abs < 2592000) return rtf.format(Math.round(diffSec / 86400), "day");
  return new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function formatViews(pop, score) {
  if (pop && pop >= 1000) {
    const k = pop >= 1_000_000 ? `${(pop / 1_000_000).toFixed(1)}M` : `${Math.round(pop / 1000)}K`;
    return `${k} fans`;
  }
  if (score) return `${score}% rating`;
  return "AnimeX";
}

function formatDurationBadge(item) {
  if (item.currentEpisode) return `EP ${item.currentEpisode} • ${item.duration || 24}:00`;
  if (item.episodeCount) return `${item.episodeCount} eps`;
  if (item.format === "MOVIE") return "MOVIE";
  return `${item.duration || 24}:00`;
}

function verifiedSvg() {
  return `<svg class="yt-verified-icon" aria-hidden="true" viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
    <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10 10-4.5 10-10S17.5 2 12 2zM9.8 17.3l-4.2-4.1L7 11.8l2.8 2.7L17 7.4l1.4 1.4-8.6 8.5z"/>
  </svg>`;
}

async function apiGet(url) {
  const res = await fetch(url);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return res.json();
}

function cleanupPlayer() {
  if (state.ambientRaf) {
    cancelAnimationFrame(state.ambientRaf);
    state.ambientRaf = null;
  }
  if (state.activeHls) {
    try {
      state.activeHls.destroy();
    } catch {
      // ignore
    }
    state.activeHls = null;
  }
}

/* ------------------------------------------------------------
   YouTube Card & Component Renderers
   ------------------------------------------------------------ */
function renderSkeletonGrid(count = 12) {
  return `
    <div class="yt-page-pad">
      <div class="yt-skeleton-grid" aria-busy="true" aria-label="Loading anime">
        ${Array.from({ length: count })
          .map(
            () => `
          <div class="yt-skeleton-card">
            <div class="yt-skeleton-thumb"></div>
            <div class="yt-skeleton-line" style="inline-size: 85%;"></div>
            <div class="yt-skeleton-line" style="inline-size: 55%;"></div>
          </div>`
          )
          .join("")}
      </div>
    </div>
  `;
}

function renderVideoCard(item, opts = {}) {
  const ep = opts.episode || item.currentEpisode || 1;
  const watchHref = `/watch/${encodeURIComponent(item.routeId)}/${ep}`;
  const channelHref = `/anime/${encodeURIComponent(item.routeId)}`;
  const hist = getHistoryProgress(item.routeId);
  const progressPct = opts.progressPct ?? hist?.progressPct ?? 0;
  const isLive = item.status === "RELEASING";
  const channelLabel = (item.studios && item.studios[0]) || item.format || "AnimeX";
  const timeText = item.airingAt
    ? formatRelativeTime(item.airingAt)
    : item.year
    ? `${item.season ? `${item.season} ` : ""}${item.year}`
    : item.status || "";
  const statsParts = [formatViews(item.popularity, item.score), timeText].filter(Boolean);
  const inWatchlist = isInList(STORAGE_KEYS.watchlist, item.id);
  const encodedItem = escapeHtml(JSON.stringify({
    id: item.id,
    routeId: item.routeId,
    title: item.title,
    poster: item.poster,
    backdrop: item.backdrop,
    format: item.format,
    status: item.status,
    score: item.score,
    year: item.year,
    episodeCount: item.episodeCount,
    currentEpisode: ep,
    studios: item.studios || [],
    genres: item.genres || [],
  }));

  const isPortraitFallback = !item.backdrop || item.backdrop === item.poster;
  const imgStyle = isPortraitFallback ? "object-position: 50% 22%;" : "";

  return `
    <article class="yt-card">
      <div class="yt-thumb-wrap">
        <img
          class="yt-thumb-img"
          src="${escapeHtml(item.backdrop || item.poster)}"
          alt="${escapeHtml(item.title)}"
          loading="lazy"
          style="${imgStyle}"
          onerror="if(this.dataset.fb!=='1'){this.dataset.fb='1';this.src='${escapeHtml(item.poster)}';}"
        >
        <span class="yt-thumb-badge ${isLive ? "is-live" : ""}">${escapeHtml(formatDurationBadge(item))}</span>
        ${
          progressPct > 0
            ? `<div class="yt-thumb-progress" aria-hidden="true"><div class="yt-thumb-progress-fill" style="inline-size:${progressPct}%"></div></div>`
            : ""
        }
        <div class="yt-thumb-hover-actions">
          <button
            type="button"
            class="yt-thumb-action-btn"
            data-watchlist-btn
            data-anime="${encodedItem}"
            title="${inWatchlist ? "Remove from Watch later" : "Watch later"}"
            aria-label="${inWatchlist ? "Remove from Watch later" : "Save to Watch later"}"
          >
            ${
              inWatchlist
                ? `<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="#3ea6ff"><path d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2z"/></svg>`
                : `<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M14.97 16.95 10 13.87V7h2v5.76l4.03 2.49-1.06 1.7zM12 3c-4.96 0-9 4.04-9 9s4.04 9 9 9 9-4.04 9-9-4.04-9-9-9m0-1c5.52 0 10 4.48 10 10s-4.48 10-10 10S2 17.52 2 12 6.48 2 12 2z"/></svg>`
            }
          </button>
        </div>
      </div>

      <div class="yt-card-body">
        <a href="${channelHref}" class="yt-channel-avatar-link" data-link aria-label="${escapeHtml(item.title)} channel">
          <img class="yt-channel-avatar" src="${escapeHtml(item.poster)}" alt="" loading="lazy">
        </a>
        <div class="yt-card-meta">
          <h3 class="yt-card-title">
            <a href="${watchHref}" class="yt-card-link" data-link>${escapeHtml(item.title)}</a>
          </h3>
          <div class="yt-card-subline">
            <span>${escapeHtml(channelLabel)}</span>
            ${verifiedSvg()}
          </div>
          <div class="yt-card-stats">${escapeHtml(statsParts.join(" • "))}</div>
        </div>
        <button
          type="button"
          class="yt-card-menu-btn"
          data-watchlist-btn
          data-anime="${encodedItem}"
          aria-label="Save ${escapeHtml(item.title)} to Watch later"
          title="Save to Watch later"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
            <path d="M12 16.5c.83 0 1.5.67 1.5 1.5s-.67 1.5-1.5 1.5-1.5-.67-1.5-1.5.67-1.5 1.5-1.5zM10.5 12c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5-.67-1.5-1.5-1.5-1.5.67-1.5 1.5zm0-6c0 .83.67 1.5 1.5 1.5s1.5-.67 1.5-1.5-.67-1.5-1.5-1.5-1.5.67-1.5 1.5z"/>
          </svg>
        </button>
      </div>
    </article>
  `;
}

function renderPostCard(post) {
  const avatarSrc = post.avatar_image ? post.avatar_image.replace(/^http:\/\//i, "https://") : DEFAULT_AVATAR;
  return `
    <article class="yt-post-card">
      <div class="yt-post-head">
        <img class="yt-post-avatar" src="${escapeHtml(avatarSrc)}" alt="${escapeHtml(post.nickname || post.username || "User")}" onerror="this.onerror=null;this.src='${DEFAULT_AVATAR}';">
        <div>
          <div class="yt-post-author">${escapeHtml(post.nickname || post.username || "Community Member")}</div>
          <div class="yt-post-time">${escapeHtml(formatRelativeTime(post.created_at))}</div>
        </div>
        <span class="yt-post-cat">${escapeHtml(post.category || "general")}</span>
      </div>
      <h3 class="yt-post-title">${escapeHtml(decodeEntities(post.title || "Community Post"))}</h3>
      <p class="yt-post-excerpt">${escapeHtml(decodeEntities(post.content || ""))}</p>
      <div class="yt-post-footer">
        <span>👍 ${Number(post.upvotes || 0)}</span>
        <span>💬 ${Number(post.commentCount || 0)} replies</span>
        <button
          type="button"
          class="yt-mini-pill"
          style="margin-inline-start:auto"
          data-open-post
          data-post-title="${escapeHtml(post.title || "Post")}"
          data-post-body="${escapeHtml(`${post.nickname || post.username || "Member"} • ${formatRelativeTime(post.created_at)}\n\n${post.content || ""}`)}"
        >Read post</button>
      </div>
    </article>
  `;
}

/* ------------------------------------------------------------
   Route Views
   ------------------------------------------------------------ */
async function renderHome() {
  document.title = "AnimeX";
  appView.innerHTML = renderSkeletonGrid(12);
  const home = state.homeData || (await apiGet("/api/home"));
  state.homeData = home;
  populateNotifications(home);

  const renderChipBar = () => `
    <div class="yt-chips-bar" role="toolbar" aria-label="Anime categories">
      ${HOME_CHIPS.map(
        (c) => `
        <button
          type="button"
          class="yt-chip ${state.activeChip === c.id ? "is-active" : ""}"
          aria-pressed="${state.activeChip === c.id}"
          data-chip="${escapeHtml(c.id)}"
        >${escapeHtml(c.label)}</button>`
      ).join("")}
    </div>
  `;

  const paintHomeBody = () => {
    const chip = state.activeChip;
    const { recent = [], trending = [], seasonal = [], movies = [], allTime = [], upcoming = [] } = home.sections || {};
    const posts = home.community?.posts || [];

    // Combined deduplicated pool for "All" or genre chips
    const poolMap = new Map();
    for (const item of [...seasonal, ...trending, ...recent, ...movies, ...allTime]) {
      if (item && !poolMap.has(item.routeId)) poolMap.set(item.routeId, item);
    }
    const allPool = Array.from(poolMap.values());

    let contentHtml = "";
    if (chip === "all") {
      contentHtml = `
        <div class="yt-page-pad">
          <div class="yt-section-header">
            <h1 class="yt-section-title">Recommended</h1>
            <a href="/catalog" class="yt-section-more" data-link>Browse catalog</a>
          </div>
          <div class="yt-grid">${allPool.slice(0, 12).map((x) => renderVideoCard(x)).join("")}</div>

          <hr class="yt-shelf-divider">
          <div class="yt-section-header">
            <h2 class="yt-section-title">Recently Added Episodes</h2>
            <a href="/recent" class="yt-section-more" data-link>View all</a>
          </div>
          <div class="yt-grid">${recent.slice(0, 8).map((x) => renderVideoCard(x)).join("")}</div>

          <hr class="yt-shelf-divider">
          <div class="yt-section-header">
            <h2 class="yt-section-title">Latest Community Posts</h2>
            <a href="/community" class="yt-section-more" data-link>Open community</a>
          </div>
          <div class="yt-posts-shelf">${posts.slice(0, 6).map(renderPostCard).join("")}</div>

          <hr class="yt-shelf-divider">
          <div class="yt-section-header">
            <h2 class="yt-section-title">Popular Movies</h2>
            <a href="/catalog?format=MOVIE" class="yt-section-more" data-link>More movies</a>
          </div>
          <div class="yt-grid">${movies.slice(0, 8).map((x) => renderVideoCard(x)).join("")}</div>

          <hr class="yt-shelf-divider">
          <div class="yt-section-header">
            <h2 class="yt-section-title">Coming Soon</h2>
            <a href="/schedule" class="yt-section-more" data-link>Airing schedule</a>
          </div>
          <div class="yt-grid">${upcoming.slice(0, 8).map((x) => renderVideoCard(x)).join("")}</div>
        </div>
      `;
    } else {
      let items = [];
      let heading = HOME_CHIPS.find((c) => c.id === chip)?.label || chip;
      if (chip === "recent") items = recent;
      else if (chip === "trending") items = trending;
      else if (chip === "seasonal") items = seasonal;
      else if (chip === "movies") items = movies;
      else if (chip === "upcoming") items = upcoming;
      else {
        items = allPool.filter((x) => (x.genres || []).some((g) => g.toLowerCase() === chip.toLowerCase()));
      }

      contentHtml = `
        <div class="yt-page-pad">
          <div class="yt-section-header">
            <h1 class="yt-section-title">${escapeHtml(heading)}</h1>
          </div>
          ${
            items.length
              ? `<div class="yt-grid">${items.map((x) => renderVideoCard(x)).join("")}</div>`
              : `<div class="yt-empty">No anime matched "${escapeHtml(heading)}" in the current feed. Try <a href="/catalog?genre=${encodeURIComponent(chip)}" data-link style="color:var(--yt-blue)">searching the full catalog</a>.</div>`
          }
        </div>
      `;
    }

    appView.innerHTML = renderChipBar() + contentHtml;
    appView.querySelectorAll("[data-chip]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeChip = btn.dataset.chip;
        paintHomeBody();
      });
    });
  };

  paintHomeBody();
}

async function renderRecent(page = 1) {
  document.title = "Recently Added - AnimeX";
  appView.innerHTML = renderSkeletonGrid(12);
  const data = await apiGet(`/api/recent?page=${page}`);
  appView.innerHTML = `
    <div class="yt-page-pad">
      <div class="yt-section-header">
        <h1 class="yt-section-title">Recently Added Episodes (Page ${data.page})</h1>
        <div class="yt-toolbar-group">
          ${page > 1 ? `<button type="button" class="yt-chip" id="recent-prev">Previous</button>` : ""}
          ${data.hasNextPage ? `<button type="button" class="yt-chip is-active" id="recent-next">Next page</button>` : ""}
        </div>
      </div>
      <div class="yt-grid">${(data.results || []).map((x) => renderVideoCard(x)).join("")}</div>
    </div>
  `;
  document.getElementById("recent-prev")?.addEventListener("click", () => renderRecent(page - 1));
  document.getElementById("recent-next")?.addEventListener("click", () => renderRecent(page + 1));
}

function renderLibrary(kind) {
  const map = {
    watchlist: { title: "Subscriptions & Watch Later", key: STORAGE_KEYS.watchlist, empty: "You haven't subscribed to or saved any anime yet." },
    history: { title: "Watch History", key: STORAGE_KEYS.history, empty: "Your watch history is empty. Start watching an episode!" },
    liked: { title: "Liked Anime", key: STORAGE_KEYS.liked, empty: "No liked anime yet." },
  };
  const cfg = map[kind] || map.watchlist;
  document.title = `${cfg.title} - AnimeX`;
  const items = readList(cfg.key);
  appView.innerHTML = `
    <div class="yt-page-pad">
      <div class="yt-section-header">
        <h1 class="yt-section-title">${escapeHtml(cfg.title)} (${items.length})</h1>
        ${
          items.length
            ? `<button type="button" class="yt-chip" id="clear-lib-btn">Clear all</button>`
            : ""
        }
      </div>
      ${
        items.length
          ? `<div class="yt-grid">${items.map((x) => renderVideoCard(x, { progressPct: x.progressPct })).join("")}</div>`
          : `<div class="yt-empty">${escapeHtml(cfg.empty)}</div>`
      }
    </div>
  `;
  document.getElementById("clear-lib-btn")?.addEventListener("click", () => {
    writeList(cfg.key, []);
    renderLibrary(kind);
    showToast(`Cleared ${cfg.title}`);
  });
}

async function renderCatalog() {
  document.title = "Catalog - AnimeX";
  const params = new URLSearchParams(window.location.search);
  const q = params.get("q") || "";
  const genre = params.get("genre") || "";
  const format = params.get("format") || "";
  const sort = params.get("sort") || "TRENDING_DESC";
  const page = Number(params.get("page") || 1);

  appView.innerHTML = renderSkeletonGrid(12);
  const apiParams = new URLSearchParams({ sort, page: String(page) });
  if (q) apiParams.set("q", q);
  if (genre) apiParams.set("genre", genre);
  if (format) apiParams.set("format", format);

  const data = await apiGet(`/api/catalog?${apiParams.toString()}`);
  const items = data.items || [];

  const genres = ["", "Action", "Adventure", "Comedy", "Drama", "Fantasy", "Horror", "Mystery", "Psychological", "Romance", "Sci-Fi", "Slice of Life", "Sports", "Supernatural", "Thriller"];
  const formats = ["", "TV", "MOVIE", "OVA", "ONA", "SPECIAL"];
  const sorts = [
    ["TRENDING_DESC", "Trending"],
    ["POPULARITY_DESC", "Most Popular"],
    ["SCORE_DESC", "Highest Rated"],
    ["UPDATED_AT_DESC", "Recently Updated"],
  ];

  appView.innerHTML = `
    <div class="yt-page-pad">
      <div class="yt-section-header">
        <h1 class="yt-section-title">${q ? `Catalog: "${escapeHtml(q)}"` : "Anime Catalog"}</h1>
      </div>
      <div class="yt-filter-bar">
        <select class="yt-select" id="cat-genre" aria-label="Filter by genre">
          ${genres.map((g) => `<option value="${escapeHtml(g)}" ${g === genre ? "selected" : ""}>${g || "All Genres"}</option>`).join("")}
        </select>
        <select class="yt-select" id="cat-format" aria-label="Filter by format">
          ${formats.map((f) => `<option value="${escapeHtml(f)}" ${f === format ? "selected" : ""}>${f || "All Formats"}</option>`).join("")}
        </select>
        <select class="yt-select" id="cat-sort" aria-label="Sort by">
          ${sorts.map(([v, lbl]) => `<option value="${v}" ${v === sort ? "selected" : ""}>${lbl}</option>`).join("")}
        </select>
        ${page > 1 ? `<button type="button" class="yt-chip" id="cat-prev">Previous</button>` : ""}
        ${data.hasNextPage ? `<button type="button" class="yt-chip is-active" id="cat-next">Next page</button>` : ""}
      </div>
      ${
        items.length
          ? `<div class="yt-grid">${items.map((x) => renderVideoCard(x)).join("")}</div>`
          : `<div class="yt-empty">No anime found for those filters.</div>`
      }
    </div>
  `;

  const applyFilter = (newPage = 1) => {
    const next = new URLSearchParams();
    if (q) next.set("q", q);
    const g = document.getElementById("cat-genre").value;
    const f = document.getElementById("cat-format").value;
    const s = document.getElementById("cat-sort").value;
    if (g) next.set("genre", g);
    if (f) next.set("format", f);
    if (s) next.set("sort", s);
    if (newPage > 1) next.set("page", String(newPage));
    navigate(`/catalog?${next.toString()}`);
  };

  document.getElementById("cat-genre").addEventListener("change", () => applyFilter(1));
  document.getElementById("cat-format").addEventListener("change", () => applyFilter(1));
  document.getElementById("cat-sort").addEventListener("change", () => applyFilter(1));
  document.getElementById("cat-prev")?.addEventListener("click", () => applyFilter(page - 1));
  document.getElementById("cat-next")?.addEventListener("click", () => applyFilter(page + 1));
}

async function renderSearch() {
  const params = new URLSearchParams(window.location.search);
  const q = params.get("q") || "";
  document.title = q ? `${q} - AnimeX` : "Search - AnimeX";
  appView.innerHTML = renderSkeletonGrid(6);
  const data = await apiGet(`/api/search?q=${encodeURIComponent(q)}`);
  const items = data.items || [];

  appView.innerHTML = `
    <div class="yt-page-pad">
      <div class="yt-section-header">
        <h1 class="yt-section-title">Search results for "${escapeHtml(q)}"</h1>
      </div>
      ${
        items.length
          ? `<div class="yt-search-results-list">
              ${items
                .map((item) => {
                  const href = `/watch/${encodeURIComponent(item.routeId)}/1`;
                  const chHref = `/anime/${encodeURIComponent(item.routeId)}`;
                  return `
                  <article class="yt-search-row">
                    <div class="yt-search-row-thumb-wrap">
                      <a href="${href}" data-link>
                        <img class="yt-search-row-thumb" src="${escapeHtml(item.backdrop || item.poster)}" alt="${escapeHtml(item.title)}" loading="lazy">
                      </a>
                      <span class="yt-thumb-badge">${escapeHtml(formatDurationBadge(item))}</span>
                    </div>
                    <div class="yt-search-row-meta">
                      <h2 class="yt-search-row-title"><a href="${href}" data-link>${escapeHtml(item.title)}</a></h2>
                      <div class="yt-card-stats" style="margin-bottom:8px;">
                        ${escapeHtml([formatViews(item.popularity, item.score), item.format, item.year].filter(Boolean).join(" • "))}
                      </div>
                      <div class="yt-card-subline" style="margin-bottom:8px;">
                        <a href="${chHref}" data-link style="display:inline-flex;align-items:center;gap:6px;">
                          <img src="${escapeHtml(item.poster)}" alt="" style="inline-size:24px;block-size:24px;border-radius:50%;object-fit:cover;">
                          <span>${escapeHtml((item.studios && item.studios[0]) || "Anime Channel")}</span>
                          ${verifiedSvg()}
                        </a>
                      </div>
                      <p class="yt-post-excerpt">${escapeHtml(item.synopsis || (item.genres || []).join(", "))}</p>
                    </div>
                  </article>`;
                })
                .join("")}
            </div>`
          : `<div class="yt-empty">No results found for "${escapeHtml(q)}".</div>`
      }
    </div>
  `;
}

async function renderSchedule() {
  document.title = "Airing Schedule - AnimeX";
  appView.innerHTML = renderSkeletonGrid(10);
  const data = await apiGet("/api/schedule");
  const groups = data.days || [];

  appView.innerHTML = `
    <div class="yt-page-pad">
      <div class="yt-section-header">
        <h1 class="yt-section-title">Airing Schedule (Next 7 Days)</h1>
      </div>
      ${
        groups.length
          ? groups
              .map(
                (day) => `
            <div class="yt-section-header">
              <h2 class="yt-section-title">${escapeHtml(day.label)}</h2>
            </div>
            <div class="yt-grid">
              ${day.items.map((x) => renderVideoCard(x, { episode: x.nextEpisode || x.currentEpisode || 1 })).join("")}
            </div>
            <hr class="yt-shelf-divider">
          `
              )
              .join("")
          : `<div class="yt-empty">No upcoming airing schedule entries available.</div>`
      }
    </div>
  `;
}

async function renderCommunity() {
  document.title = "Community - AnimeX";
  appView.innerHTML = renderSkeletonGrid(6);
  const data = await apiGet("/api/community");
  const posts = data.posts || [];
  const comments = data.comments || [];

  appView.innerHTML = `
    <div class="yt-page-pad">
      <div class="yt-section-header">
        <h1 class="yt-section-title">Community Posts</h1>
      </div>
      <div class="yt-posts-shelf">${posts.map(renderPostCard).join("")}</div>

      <hr class="yt-shelf-divider">
      <div class="yt-section-header">
        <h2 class="yt-section-title">Latest Episode Comments</h2>
      </div>
      <div style="max-inline-size:840px;">
        ${comments
          .map(
            (c) => `
          <div class="yt-comment-item">
            <img class="yt-comment-avatar" src="${escapeHtml((c.avatar_image || "").replace(/^http:\/\//i, "https://") || DEFAULT_AVATAR)}" alt="" onerror="this.onerror=null;this.src='${DEFAULT_AVATAR}';">
            <div>
              <div class="yt-comment-author">
                ${escapeHtml(c.nickname || c.username || "Viewer")}
                <span class="yt-comment-time">${escapeHtml(formatRelativeTime(c.dateAdded))} • ${escapeHtml(c.artifact_title || `Anime #${c.artifact_id}`)} Ep ${escapeHtml(c.artifact_target)}</span>
              </div>
              <div class="yt-comment-body ${c.isSpoil ? "is-spoiler" : ""}" ${c.isSpoil ? 'title="Click to reveal spoiler"' : ""}>${formatCommentHtml(c.content || "")}</div>
              <a href="/watch/${escapeHtml(`anime-${c.artifact_id}`)}/${escapeHtml(c.artifact_target || 1)}" data-link style="font-size:12px;color:var(--yt-blue);">Open Episode →</a>
            </div>
          </div>`
          )
          .join("")}
      </div>
    </div>
  `;
}

async function renderChannel(idSlug) {
  document.title = "Channel - AnimeX";
  appView.innerHTML = renderSkeletonGrid(8);
  const detail = await apiGet(`/api/anime/${encodeURIComponent(idSlug)}`);
  const { anime, episodes = [], relations = [], recommendations = [], characters = [] } = detail;
  document.title = `${anime.title} - AnimeX`;

  const subscribed = isInList(STORAGE_KEYS.watchlist, anime.id);
  const firstEp = episodes[0]?.number || 1;
  let activeTab = "videos";

  const draw = () => {
    const tabContent =
      activeTab === "videos"
        ? episodes.length
          ? `<div class="yt-grid">
              ${episodes
                .map((ep) => {
                  const epThumb = ep.img || anime.backdrop || anime.poster;
                  const epTitle = ep.titles?.en || `Episode ${ep.number}`;
                  return `
                  <article class="yt-card">
                    <div class="yt-thumb-wrap">
                      <img class="yt-thumb-img" src="${escapeHtml(epThumb)}" alt="${escapeHtml(epTitle)}" loading="lazy">
                      <span class="yt-thumb-badge">EP ${ep.number} • ${ep.length || 24}:00</span>
                    </div>
                    <div class="yt-card-body">
                      <div class="yt-card-meta">
                        <h3 class="yt-card-title">
                          <a href="/watch/${encodeURIComponent(anime.routeId)}/${ep.number}" class="yt-card-link" data-link>
                            Ep ${ep.number}: ${escapeHtml(epTitle)}
                          </a>
                        </h3>
                        <div class="yt-card-stats">${escapeHtml([ep.isFiller ? "Filler" : "Canon", ep.airDateUtc ? formatRelativeTime(ep.airDateUtc) : ""].filter(Boolean).join(" • "))}</div>
                      </div>
                    </div>
                  </article>`;
                })
                .join("")}
            </div>`
          : `<div class="yt-empty">No episode list published yet. <a href="/watch/${encodeURIComponent(anime.routeId)}/1" data-link style="color:var(--yt-blue)">Try opening Episode 1 player →</a></div>`
        : activeTab === "related"
        ? `<div class="yt-grid">${[...relations, ...recommendations].map((x) => renderVideoCard(x)).join("")}</div>`
        : `
          <div style="display:grid;gap:20px;max-inline-size:900px;">
            <div class="yt-description-box">
              <div class="yt-description-stats">
                <span>${escapeHtml([anime.format, anime.status, anime.season && `${anime.season} ${anime.year}`, anime.score && `${anime.score}% Score`].filter(Boolean).join(" • "))}</span>
              </div>
              <p class="yt-description-text">${escapeHtml(anime.synopsis || "No synopsis provided.")}</p>
              <p style="margin:12px 0 0;color:var(--yt-text-secondary);">Studios: ${escapeHtml((anime.studios || []).join(", ") || "N/A")} • Genres: ${escapeHtml((anime.genres || []).join(", ") || "N/A")}</p>
            </div>
            ${
              characters.length
                ? `<div>
                    <h2 class="yt-section-title" style="margin-bottom:12px;">Cast &amp; Characters</h2>
                    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px;">
                      ${characters
                        .map(
                          (ch) => `
                        <div class="yt-post-card" style="padding:10px;align-items:center;text-align:center;">
                          <img src="${escapeHtml(ch.image)}" alt="${escapeHtml(ch.name)}" style="inline-size:64px;block-size:64px;border-radius:50%;object-fit:cover;">
                          <div style="font-weight:500;font-size:13px;">${escapeHtml(ch.name)}</div>
                          <div style="font-size:11px;color:var(--yt-text-secondary);">${escapeHtml(ch.role)}</div>
                        </div>`
                        )
                        .join("")}
                    </div>
                  </div>`
                : ""
            }
          </div>
        `;

    appView.innerHTML = `
      <div class="yt-channel-banner">
        <img src="${escapeHtml(anime.backdrop || anime.poster)}" alt="${escapeHtml(anime.title)} banner">
      </div>
      <div class="yt-channel-header">
        <img class="yt-channel-hero-avatar" src="${escapeHtml(anime.poster)}" alt="${escapeHtml(anime.title)}">
        <div class="yt-channel-hero-info">
          <h1 class="yt-channel-hero-title">${escapeHtml(anime.title)}</h1>
          <div class="yt-channel-hero-stats">
            @${escapeHtml(anime.slug || anime.routeId)} • ${escapeHtml(formatViews(anime.popularity, anime.score))} • ${episodes.length || anime.episodeCount || "?"} episodes
          </div>
          <div class="yt-channel-hero-desc">${escapeHtml(anime.synopsis)}</div>
          <div class="yt-toolbar-group">
            <button type="button" id="ch-sub-btn" class="yt-subscribe-btn ${subscribed ? "is-subscribed" : ""}">
              ${subscribed ? "Subscribed" : "Subscribe"}
            </button>
            <a href="/watch/${encodeURIComponent(anime.routeId)}/${firstEp}" class="yt-action-pill" data-link>
              ▶ Play Episode ${firstEp}
            </a>
          </div>
        </div>
      </div>

      <div class="yt-channel-tabs" role="tablist">
        <button type="button" role="tab" class="yt-channel-tab ${activeTab === "videos" ? "is-active" : ""}" data-ch-tab="videos">Episodes (${episodes.length})</button>
        <button type="button" role="tab" class="yt-channel-tab ${activeTab === "related" ? "is-active" : ""}" data-ch-tab="related">Related &amp; Recommended</button>
        <button type="button" role="tab" class="yt-channel-tab ${activeTab === "about" ? "is-active" : ""}" data-ch-tab="about">About</button>
      </div>

      <div class="yt-channel-content">${tabContent}</div>
    `;

    appView.querySelectorAll("[data-ch-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeTab = btn.dataset.chTab;
        draw();
      });
    });

    document.getElementById("ch-sub-btn")?.addEventListener("click", (e) => {
      const nowSub = toggleInList(STORAGE_KEYS.watchlist, anime, "Subscribed to anime", "Unsubscribed");
      e.currentTarget.textContent = nowSub ? "Subscribed" : "Subscribe";
      e.currentTarget.classList.toggle("is-subscribed", nowSub);
    });
  };

  draw();
}

async function renderWatch(idSlug, epParam) {
  const epNum = Number(epParam) || 1;
  document.title = "Loading video... - AnimeX";
  appView.innerHTML = `<div class="yt-page-pad"><div class="yt-skeleton-thumb" style="max-inline-size:1000px;"></div></div>`;

  const data = await apiGet(`/api/watch/${encodeURIComponent(idSlug)}/${epNum}`);
  const { anime, episodes = [], comments = [], recommendations = [], zen, plyrUrl } = data;
  const currentEpObj = episodes.find((e) => Number(e.number) === epNum) || {};
  const epTitle = currentEpObj.titles?.en ? ` — ${currentEpObj.titles.en}` : "";
  document.title = `${anime.title} Episode ${epNum}${epTitle} - AnimeX`;

  recordHistory(anime, epNum, 0, 1440);

  const prefs = getSettings();
  let audioType = prefs.defaultAudio; // "dub" | "sub"
  let activeMode = prefs.defaultServer; // "yuki" | "sora" | "plyr" | "zen"
  let autoplay = prefs.autoplay;
  let ambientMode = prefs.ambientMode;
  let playbackRate = 1;
  let captionsEnabled = true;
  let activeMenuView = "main"; // "main" | "audio" | "defaultAudio" | "server" | "speed" | "quality" | "captions"
  let menuOpen = false;
  let theaterMode = false;
  let hlsLevels = [];
  let currentLevel = -1; // -1 = Auto
  let loadedTracks = [];
  let descCollapsed = true;
  const isLiked = isInList(STORAGE_KEYS.liked, anime.id);
  const isSub = isInList(STORAGE_KEYS.watchlist, anime.id);
  const zenUrl = zen?.data?.[0]?.player_url || null;
  const nextEp = episodes.find((e) => Number(e.number) === epNum + 1);

  if (activeMode === "zen" && !zenUrl) activeMode = "yuki";
  if (activeMode === "plyr" && !plyrUrl) activeMode = "yuki";

  appView.innerHTML = `
    <div class="yt-watch-layout" id="yt-watch-layout">
      <div class="yt-watch-primary">
        <div class="yt-player-stage">
          <canvas id="yt-ambient-canvas" class="yt-ambient-canvas" width="32" height="18" aria-hidden="true"></canvas>
          <div class="yt-player-frame is-paused" id="yt-player-frame"></div>
        </div>

        <h1 class="yt-watch-title">${escapeHtml(anime.title)} — Episode ${epNum}${escapeHtml(epTitle)}</h1>

        <div class="yt-watch-owner-row">
          <div class="yt-watch-channel">
            <a href="/anime/${encodeURIComponent(anime.routeId)}" data-link>
              <img class="yt-watch-channel-avatar" src="${escapeHtml(anime.poster)}" alt="${escapeHtml(anime.title)}">
            </a>
            <div>
              <a href="/anime/${encodeURIComponent(anime.routeId)}" class="yt-watch-channel-name" data-link>
                <span>${escapeHtml(anime.title)}</span>
                ${verifiedSvg()}
              </a>
              <div class="yt-watch-channel-subs">${escapeHtml(formatViews(anime.popularity, anime.score))}</div>
            </div>
            <button type="button" id="watch-sub-btn" class="yt-subscribe-btn ${isSub ? "is-subscribed" : ""}">
              ${isSub ? "Subscribed" : "Subscribe"}
            </button>
          </div>

          <div class="yt-watch-actions">
            <button type="button" id="watch-like-btn" class="yt-action-pill" aria-pressed="${isLiked}">
              👍 <span>${isLiked ? "Liked" : "Like"}</span>
            </button>
            <button type="button" id="watch-share-btn" class="yt-action-pill">
              ↗ Share
            </button>
            <a href="/anime/${encodeURIComponent(anime.routeId)}" class="yt-action-pill" data-link>
              Channel
            </a>
          </div>
        </div>

        <div class="yt-description-box">
          <div class="yt-description-stats">
            <span>${escapeHtml([anime.format, anime.year && `${anime.season || ""} ${anime.year}`, anime.score && `${anime.score}% score`].filter(Boolean).join(" • "))}</span>
            <span class="yt-description-tags">${(anime.genres || []).map((g) => `#${escapeHtml(g.replace(/\s+/g, ""))}`).join(" ")}</span>
          </div>
          <p id="yt-watch-desc" class="yt-description-text is-collapsed">${escapeHtml(currentEpObj.description || anime.synopsis || "Watch streaming anime on AnimeX YouTube UI.")}</p>
          <button type="button" id="yt-desc-toggle" class="yt-more-toggle">...more</button>
        </div>

        <section aria-label="Comments">
          <div class="yt-comments-header">
            <h2>${comments.length} Comments</h2>
          </div>
          ${
            comments.length
              ? comments
                  .map(
                    (c) => `
                  <div class="yt-comment-item">
                    <img class="yt-comment-avatar" src="${escapeHtml((c.avatar_image || "").replace(/^http:\/\//i, "https://") || DEFAULT_AVATAR)}" alt="" onerror="this.onerror=null;this.src='${DEFAULT_AVATAR}';">
                    <div>
                      <div class="yt-comment-author">
                        ${escapeHtml(c.nickname || c.username || "Viewer")}
                        <span class="yt-comment-time">${escapeHtml(formatRelativeTime(c.dateAdded))}</span>
                      </div>
                      <div class="yt-comment-body ${c.isSpoil ? "is-spoiler" : ""}">${formatCommentHtml(c.content || "")}</div>
                    </div>
                  </div>`
                  )
                  .join("")
              : `<p style="color:var(--yt-text-secondary);">No comments on this episode yet.</p>`
          }
        </section>
      </div>

      <aside class="yt-watch-secondary" aria-label="Episodes and Up Next">
        ${
          episodes.length
            ? `<div class="yt-playlist-panel">
                <div class="yt-playlist-head">
                  <h2>${escapeHtml(anime.title)}</h2>
                  <div class="yt-playlist-sub">Episode ${epNum} / ${episodes.length}</div>
                </div>
                <div class="yt-playlist-items">
                  ${episodes
                    .map((ep) => {
                      const active = Number(ep.number) === epNum;
                      return `
                      <a href="/watch/${encodeURIComponent(anime.routeId)}/${ep.number}" class="yt-playlist-row ${active ? "is-active" : ""}" data-link>
                        <span class="yt-playlist-idx">${active ? "▶" : ep.number}</span>
                        <div class="yt-playlist-thumb-wrap">
                          <img class="yt-playlist-thumb" src="${escapeHtml(ep.img || anime.backdrop || anime.poster)}" alt="" loading="lazy">
                        </div>
                        <div class="yt-playlist-info">
                          <div class="yt-playlist-title">Ep ${ep.number}: ${escapeHtml(ep.titles?.en || `Episode ${ep.number}`)}</div>
                          <div class="yt-playlist-meta">${ep.length || 24} min ${ep.isFiller ? "• Filler" : ""}</div>
                        </div>
                      </a>`;
                    })
                    .join("")}
                </div>
              </div>`
            : ""
        }

        <div>
          <h2 class="yt-section-title" style="font-size:16px;margin-bottom:12px;">Up next</h2>
          <div class="yt-upnext-list">
            ${recommendations
              .slice(0, 12)
              .map(
                (rec) => `
              <a href="/watch/${encodeURIComponent(rec.routeId)}/1" class="yt-upnext-card" data-link>
                <div class="yt-upnext-thumb-wrap">
                  <img class="yt-upnext-thumb" src="${escapeHtml(rec.backdrop || rec.poster)}" alt="${escapeHtml(rec.title)}" loading="lazy">
                  <span class="yt-thumb-badge">${escapeHtml(formatDurationBadge(rec))}</span>
                </div>
                <div class="yt-upnext-meta">
                  <div class="yt-upnext-title">${escapeHtml(rec.title)}</div>
                  <div class="yt-card-subline">${escapeHtml(rec.format || "TV")} ${verifiedSvg()}</div>
                  <div class="yt-card-stats">${escapeHtml(formatViews(rec.popularity, rec.score))}</div>
                </div>
              </a>`
              )
              .join("")}
          </div>
        </div>
      </aside>
    </div>
  `;

  // Wire buttons
  document.getElementById("yt-desc-toggle")?.addEventListener("click", (e) => {
    descCollapsed = !descCollapsed;
    document.getElementById("yt-watch-desc").classList.toggle("is-collapsed", descCollapsed);
    e.currentTarget.textContent = descCollapsed ? "...more" : "Show less";
  });

  document.getElementById("watch-sub-btn")?.addEventListener("click", (e) => {
    const now = toggleInList(STORAGE_KEYS.watchlist, anime, "Subscribed to anime", "Unsubscribed");
    e.currentTarget.textContent = now ? "Subscribed" : "Subscribe";
    e.currentTarget.classList.toggle("is-subscribed", now);
  });

  document.getElementById("watch-like-btn")?.addEventListener("click", (e) => {
    const now = toggleInList(STORAGE_KEYS.liked, anime, "Added to Liked anime", "Removed from Liked anime");
    e.currentTarget.setAttribute("aria-pressed", String(now));
    e.currentTarget.querySelector("span").textContent = now ? "Liked" : "Like";
  });

  document.getElementById("watch-share-btn")?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      showToast("Link copied to clipboard");
    } catch {
      showToast("Share URL ready in address bar");
    }
  });

  document.getElementById("yt-autoplay-btn")?.addEventListener("click", (e) => {
    autoplay = !autoplay;
    localStorage.setItem(STORAGE_KEYS.autoplay, String(autoplay));
    e.currentTarget.classList.toggle("is-active", autoplay);
    e.currentTarget.textContent = `Autoplay: ${autoplay ? "On" : "Off"}`;
  });

  const serverLabels = {
    yuki: "Yuki HLS",
    sora: "Sora HLS",
    plyr: "Plyr Embed",
    zen: "Zen Embed",
  };

  const renderSettingsMenu = (menuEl, video) => {
    if (!menuEl) return;
    menuEl.hidden = !menuOpen;
    document.getElementById("yt-player-frame")?.classList.toggle("is-menu-open", menuOpen);
    if (!menuOpen) return;

    const qualityText =
      currentLevel === -1
        ? "Auto"
        : hlsLevels[currentLevel]
        ? `${hlsLevels[currentLevel].height}p`
        : "Auto";

    const activeTrack = video ? Array.from(video.textTracks || []).find((t) => t.mode === "showing") : null;
    const captionsText = captionsEnabled && activeTrack ? activeTrack.label || "On" : "Off";

    if (activeMenuView === "main") {
      menuEl.innerHTML = `
        <button type="button" class="ytp-menuitem" data-menu-nav="audio">
          <span class="ytp-menuitem-label">Audio</span>
          <span class="ytp-menuitem-val">${audioType === "dub" ? "Dub" : "Sub"} ›</span>
        </button>
        <button type="button" class="ytp-menuitem" data-menu-nav="defaultAudio">
          <span class="ytp-menuitem-label">Default Audio</span>
          <span class="ytp-menuitem-val">${getSettings().defaultAudio === "dub" ? "Dub" : "Sub"} ›</span>
        </button>
        <button type="button" class="ytp-menuitem" data-menu-nav="server">
          <span class="ytp-menuitem-label">Server</span>
          <span class="ytp-menuitem-val">${serverLabels[activeMode] || activeMode} ›</span>
        </button>
        ${
          video
            ? `
          <button type="button" class="ytp-menuitem" data-toggle-ambient>
            <span class="ytp-menuitem-label">Ambient mode</span>
            <span class="ytp-menuitem-val">${ambientMode ? "On" : "Off"}</span>
          </button>
          <button type="button" class="ytp-menuitem" data-menu-nav="speed">
            <span class="ytp-menuitem-label">Playback speed</span>
            <span class="ytp-menuitem-val">${playbackRate === 1 ? "Normal" : `${playbackRate}x`} ›</span>
          </button>
          <button type="button" class="ytp-menuitem" data-menu-nav="quality">
            <span class="ytp-menuitem-label">Quality</span>
            <span class="ytp-menuitem-val">${escapeHtml(qualityText)} ›</span>
          </button>
          <button type="button" class="ytp-menuitem" data-menu-nav="captions">
            <span class="ytp-menuitem-label">Subtitles/CC</span>
            <span class="ytp-menuitem-val">${escapeHtml(captionsText)} ›</span>
          </button>`
            : ""
        }
      `;
    } else if (activeMenuView === "audio") {
      menuEl.innerHTML = `
        <button type="button" class="ytp-menu-header" data-menu-nav="main">‹ Audio</button>
        ${["dub", "sub"]
          .map(
            (opt) => `
          <button type="button" class="ytp-menuitem" data-set-audio="${opt}">
            <span>${opt === "dub" ? "Dub (English)" : "Sub (Japanese)"}</span>
            <span>${audioType === opt ? "✓" : ""}</span>
          </button>`
          )
          .join("")}
      `;
    } else if (activeMenuView === "defaultAudio") {
      const def = getSettings().defaultAudio;
      menuEl.innerHTML = `
        <button type="button" class="ytp-menu-header" data-menu-nav="main">‹ Default Audio</button>
        ${["dub", "sub"]
          .map(
            (opt) => `
          <button type="button" class="ytp-menuitem" data-set-default-audio="${opt}">
            <span>${opt === "dub" ? "Dub (Default)" : "Sub (Default)"}</span>
            <span>${def === opt ? "✓" : ""}</span>
          </button>`
          )
          .join("")}
      `;
    } else if (activeMenuView === "server") {
      const available = ["yuki", "sora", ...(plyrUrl ? ["plyr"] : []), ...(zenUrl ? ["zen"] : [])];
      menuEl.innerHTML = `
        <button type="button" class="ytp-menu-header" data-menu-nav="main">‹ Server</button>
        ${available
          .map(
            (srv) => `
          <button type="button" class="ytp-menuitem" data-set-server="${srv}">
            <span>${serverLabels[srv]}</span>
            <span>${activeMode === srv ? "✓" : ""}</span>
          </button>`
          )
          .join("")}
      `;
    } else if (activeMenuView === "speed") {
      const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2];
      menuEl.innerHTML = `
        <button type="button" class="ytp-menu-header" data-menu-nav="main">‹ Playback speed</button>
        ${speeds
          .map(
            (sp) => `
          <button type="button" class="ytp-menuitem" data-set-speed="${sp}">
            <span>${sp === 1 ? "Normal" : `${sp}x`}</span>
            <span>${playbackRate === sp ? "✓" : ""}</span>
          </button>`
          )
          .join("")}
      `;
    } else if (activeMenuView === "quality") {
      menuEl.innerHTML = `
        <button type="button" class="ytp-menu-header" data-menu-nav="main">‹ Quality</button>
        <button type="button" class="ytp-menuitem" data-set-quality="-1">
          <span>Auto</span>
          <span>${currentLevel === -1 ? "✓" : ""}</span>
        </button>
        ${hlsLevels
          .map(
            (lvl, idx) => `
          <button type="button" class="ytp-menuitem" data-set-quality="${idx}">
            <span>${lvl.height ? `${lvl.height}p` : `Level ${idx + 1}`}</span>
            <span>${currentLevel === idx ? "✓" : ""}</span>
          </button>`
          )
          .join("")}
      `;
    } else if (activeMenuView === "captions") {
      const textTracks = video ? Array.from(video.textTracks || []) : [];
      menuEl.innerHTML = `
        <button type="button" class="ytp-menu-header" data-menu-nav="main">‹ Subtitles/CC</button>
        <button type="button" class="ytp-menuitem" data-set-caption="-1">
          <span>Off</span>
          <span>${!captionsEnabled ? "✓" : ""}</span>
        </button>
        ${textTracks
          .map(
            (t, idx) => `
          <button type="button" class="ytp-menuitem" data-set-caption="${idx}">
            <span>${escapeHtml(t.label || `Track ${idx + 1}`)}</span>
            <span>${captionsEnabled && t.mode === "showing" ? "✓" : ""}</span>
          </button>`
          )
          .join("")}
      `;
    }

    menuEl.querySelectorAll("[data-toggle-ambient]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        ambientMode = !ambientMode;
        saveSetting(STORAGE_KEYS.ambientMode, ambientMode);
        const canvas = document.getElementById("yt-ambient-canvas");
        canvas?.classList.toggle("is-active", ambientMode && !video?.paused);
        renderSettingsMenu(menuEl, video);
      });
    });

    menuEl.querySelectorAll("[data-menu-nav]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        activeMenuView = btn.dataset.menuNav;
        renderSettingsMenu(menuEl, video);
      });
    });

    menuEl.querySelectorAll("[data-set-audio]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        audioType = btn.dataset.setAudio;
        menuOpen = false;
        activeMenuView = "main";
        loadPlayback();
      });
    });

    menuEl.querySelectorAll("[data-set-default-audio]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const nextDef = btn.dataset.setDefaultAudio;
        saveSetting(STORAGE_KEYS.defaultAudio, nextDef);
        audioType = nextDef;
        showToast(`Default audio set to ${nextDef.toUpperCase()}`);
        menuOpen = false;
        activeMenuView = "main";
        loadPlayback();
      });
    });

    menuEl.querySelectorAll("[data-set-server]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        activeMode = btn.dataset.setServer;
        saveSetting(STORAGE_KEYS.defaultServer, activeMode);
        menuOpen = false;
        activeMenuView = "main";
        loadPlayback();
      });
    });

    menuEl.querySelectorAll("[data-set-speed]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        playbackRate = Number(btn.dataset.setSpeed) || 1;
        if (video) video.playbackRate = playbackRate;
        activeMenuView = "main";
        renderSettingsMenu(menuEl, video);
      });
    });

    menuEl.querySelectorAll("[data-set-quality]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        currentLevel = Number(btn.dataset.setQuality);
        if (state.activeHls) state.activeHls.currentLevel = currentLevel;
        activeMenuView = "main";
        renderSettingsMenu(menuEl, video);
      });
    });

    menuEl.querySelectorAll("[data-set-caption]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const idx = Number(btn.dataset.setCaption);
        const tracks = video ? Array.from(video.textTracks || []) : [];
        if (idx === -1) {
          captionsEnabled = false;
          tracks.forEach((t) => (t.mode = "disabled"));
        } else {
          captionsEnabled = true;
          tracks.forEach((t, i) => (t.mode = i === idx ? "showing" : "disabled"));
        }
        document.getElementById("ytp-cc-btn")?.classList.toggle("is-cc-on", captionsEnabled && tracks.length > 0);
        activeMenuView = "main";
        renderSettingsMenu(menuEl, video);
      });
    });
  };

  const loadPlayback = async (attemptedFallback = false) => {
    cleanupPlayer();
    const frame = document.getElementById("yt-player-frame");
    if (!frame) return;

    hlsLevels = [];
    currentLevel = -1;

    if (activeMode === "plyr" || activeMode === "zen") {
      const src = activeMode === "zen" && zenUrl ? zenUrl : `${plyrUrl}?lang=${audioType}&autoplay=1&t=0`;
      frame.innerHTML = `
        <iframe class="yt-player-iframe" title="${escapeHtml(anime.title)} Player" src="${escapeHtml(src)}" allowfullscreen allow="autoplay; fullscreen"></iframe>
        <button type="button" id="ytp-embed-gear" class="ytp-embed-gear-btn">⚙ ${audioType.toUpperCase()} • ${serverLabels[activeMode]}</button>
        <div id="ytp-settings-menu" class="ytp-settings-menu" hidden></div>
      `;
      const embedGear = document.getElementById("ytp-embed-gear");
      const menuEl = document.getElementById("ytp-settings-menu");
      embedGear?.addEventListener("click", (e) => {
        e.stopPropagation();
        menuOpen = !menuOpen;
        activeMenuView = "main";
        renderSettingsMenu(menuEl, null);
      });
      return;
    }

    frame.innerHTML = `
      <video id="yt-video" class="yt-player-video" playsinline preload="metadata" crossorigin="anonymous"></video>
      <div id="ytp-bezel" class="ytp-bezel" aria-hidden="true"></div>
      <button type="button" id="yt-skip-chapter" class="yt-skip-btn" hidden>Skip Intro</button>
      <div class="ytp-gradient-bottom"></div>
      <div id="ytp-settings-menu" class="ytp-settings-menu" role="menu" hidden></div>
      <div class="ytp-chrome-bottom" id="ytp-chrome-bottom">
        <div class="ytp-progress-bar-container" id="ytp-progress-bar" role="slider" aria-label="Seek" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" tabindex="0">
          <div class="ytp-progress-track">
            <div class="ytp-progress-buffered" id="ytp-buffered" style="inline-size:0%"></div>
            <div class="ytp-progress-played" id="ytp-played" style="inline-size:0%">
              <span class="ytp-scrubber-dot"></span>
            </div>
          </div>
          <div class="ytp-hover-tooltip" id="ytp-tooltip" hidden>0:00</div>
        </div>
        <div class="ytp-chrome-controls">
          <div class="ytp-left-controls">
            <button type="button" class="ytp-btn" id="ytp-play-btn" aria-label="Play (k)">
              <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
            </button>
            ${
              nextEp
                ? `<a href="/watch/${encodeURIComponent(anime.routeId)}/${nextEp.number}" class="ytp-btn" data-link aria-label="Next episode" title="Next episode">
                    <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/></svg>
                   </a>`
                : ""
            }
            <div class="ytp-volume-area">
              <button type="button" class="ytp-btn" id="ytp-mute-btn" aria-label="Mute (m)">
                <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>
              </button>
              <input type="range" class="ytp-volume-slider" id="ytp-volume-slider" min="0" max="1" step="0.05" value="1" aria-label="Volume">
            </div>
            <div class="ytp-time-display" id="ytp-time-display">0:00 / 0:00</div>
          </div>
          <div class="ytp-right-controls">
            <button type="button" class="ytp-autoplay-btn" id="ytp-autoplay-btn" role="switch" aria-checked="${autoplay}" title="Autoplay is ${autoplay ? "on" : "off"}">
              <span class="ytp-autoplay-track">
                <span class="ytp-autoplay-thumb">
                  <svg aria-hidden="true" viewBox="0 0 24 24" width="11" height="11" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                </span>
              </span>
            </button>
            <button type="button" class="ytp-btn" id="ytp-cc-btn" aria-label="Subtitles/closed captions (c)" title="Subtitles/closed captions">
              <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M19 4H5c-1.11 0-2 .9-2 2v12c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm-8 7H9.5v-.5h-2v3h2V13H11v1c0 .55-.45 1-1 1H7c-.55 0-1-.45-1-1v-4c0-.55.45-1 1-1h3c.55 0 1 .45 1 1v1zm7 0h-1.5v-.5h-2v3h2V13H18v1c0 .55-.45 1-1 1h-3c-.55 0-1-.45-1-1v-4c0-.55.45-1 1-1h3c.55 0 1 .45 1 1v1z"/></svg>
            </button>
            <button type="button" class="ytp-btn" id="ytp-gear-btn" aria-label="Settings" title="Settings">
              <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>
            </button>
            <button type="button" class="ytp-btn" id="ytp-pip-btn" aria-label="Miniplayer" title="Picture-in-Picture">
              <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M19 7h-8v6h8V7zm2-4H3c-1.1 0-2 .9-2 2v14c0 1.1.9 1.98 2 1.98h18c1.1 0 2-.88 2-1.98V5c0-1.1-.9-2-2-2zm0 16.01H3V4.98h18v14.03z"/></svg>
            </button>
            <button type="button" class="ytp-btn" id="ytp-theater-btn" aria-label="Theater mode (t)" title="Theater mode">
              <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M19 6H5c-1.1 0-2 .9-2 2v8c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm0 10H5V8h14v8z"/></svg>
            </button>
            <button type="button" class="ytp-btn" id="ytp-fs-btn" aria-label="Full screen (f)" title="Full screen">
              <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg>
            </button>
          </div>
        </div>
      </div>
    `;

    const video = document.getElementById("yt-video");
    const skipBtn = document.getElementById("yt-skip-chapter");
    const playBtn = document.getElementById("ytp-play-btn");
    const muteBtn = document.getElementById("ytp-mute-btn");
    const volSlider = document.getElementById("ytp-volume-slider");
    const timeDisplay = document.getElementById("ytp-time-display");
    const progressBar = document.getElementById("ytp-progress-bar");
    const playedBar = document.getElementById("ytp-played");
    const bufferedBar = document.getElementById("ytp-buffered");
    const tooltip = document.getElementById("ytp-tooltip");
    const bezel = document.getElementById("ytp-bezel");
    const autoplayBtn = document.getElementById("ytp-autoplay-btn");
    const ccBtn = document.getElementById("ytp-cc-btn");
    const gearBtn = document.getElementById("ytp-gear-btn");
    const menuEl = document.getElementById("ytp-settings-menu");
    const pipBtn = document.getElementById("ytp-pip-btn");
    const theaterBtn = document.getElementById("ytp-theater-btn");
    const fsBtn = document.getElementById("ytp-fs-btn");

    const playSvg = `<svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>`;
    const pauseSvg = `<svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>`;
    const volOnSvg = `<svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>`;
    const volOffSvg = `<svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/></svg>`;

    const flashBezel = (svg) => {
      bezel.innerHTML = svg;
      bezel.classList.remove("is-animating");
      void bezel.offsetWidth;
      bezel.classList.add("is-animating");
    };

    const togglePlay = () => {
      if (video.paused) {
        video.play().catch(() => {});
        flashBezel(playSvg);
      } else {
        video.pause();
        flashBezel(pauseSvg);
      }
    };

    let hideTimer = null;
    const pokeControls = () => {
      frame.classList.add("is-controls-visible");
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        frame.classList.remove("is-controls-visible");
      }, 2400);
    };
    frame.addEventListener("mousemove", pokeControls);

    video.addEventListener("click", () => {
      if (menuOpen) {
        menuOpen = false;
        renderSettingsMenu(menuEl, video);
        return;
      }
      togglePlay();
    });

    video.addEventListener("play", () => {
      frame.classList.remove("is-paused");
      playBtn.innerHTML = pauseSvg;
      pokeControls();
    });

    video.addEventListener("pause", () => {
      frame.classList.add("is-paused");
      playBtn.innerHTML = playSvg;
    });

    playBtn.addEventListener("click", togglePlay);

    muteBtn.addEventListener("click", () => {
      video.muted = !video.muted;
      muteBtn.innerHTML = video.muted || video.volume === 0 ? volOffSvg : volOnSvg;
      volSlider.value = video.muted ? "0" : String(video.volume);
    });

    volSlider.addEventListener("input", () => {
      const v = Number(volSlider.value);
      video.volume = v;
      video.muted = v === 0;
      muteBtn.innerHTML = v === 0 ? volOffSvg : volOnSvg;
    });

    // Scrubbing
    let dragging = false;
    const seekFromEvent = (ev) => {
      const rect = progressBar.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      if (Number.isFinite(video.duration) && video.duration > 0) {
        video.currentTime = ratio * video.duration;
      }
    };
    progressBar.addEventListener("mousedown", (ev) => {
      dragging = true;
      seekFromEvent(ev);
    });
    window.addEventListener("mousemove", (ev) => {
      if (dragging) seekFromEvent(ev);
    });
    window.addEventListener("mouseup", () => {
      dragging = false;
    });
    progressBar.addEventListener("mousemove", (ev) => {
      const rect = progressBar.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      if (Number.isFinite(video.duration) && video.duration > 0) {
        tooltip.textContent = formatVideoTime(ratio * video.duration);
        tooltip.style.insetInlineStart = `${ratio * 100}%`;
        tooltip.hidden = false;
      }
    });
    progressBar.addEventListener("mouseleave", () => {
      tooltip.hidden = true;
    });

    autoplayBtn.addEventListener("click", () => {
      autoplay = !autoplay;
      saveSetting(STORAGE_KEYS.autoplay, autoplay);
      autoplayBtn.setAttribute("aria-checked", String(autoplay));
      autoplayBtn.title = `Autoplay is ${autoplay ? "on" : "off"}`;
      showToast(`Autoplay ${autoplay ? "enabled" : "disabled"}`);
    });

    ccBtn.addEventListener("click", () => {
      const tracks = Array.from(video.textTracks || []);
      if (!tracks.length) {
        showToast("No subtitle tracks available");
        return;
      }
      captionsEnabled = !captionsEnabled;
      tracks.forEach((t, idx) => (t.mode = captionsEnabled && idx === 0 ? "showing" : "disabled"));
      ccBtn.classList.toggle("is-cc-on", captionsEnabled);
    });

    gearBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      menuOpen = !menuOpen;
      activeMenuView = "main";
      renderSettingsMenu(menuEl, video);
    });

    pipBtn.addEventListener("click", async () => {
      try {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
        } else if (document.pictureInPictureEnabled) {
          await video.requestPictureInPicture();
        }
      } catch {
        showToast("Picture-in-Picture unavailable");
      }
    });

    theaterBtn.addEventListener("click", () => {
      theaterMode = !theaterMode;
      document.getElementById("yt-watch-layout")?.classList.toggle("is-theater", theaterMode);
    });

    fsBtn.addEventListener("click", () => {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      } else {
        frame.requestFullscreen?.().catch(() => {});
      }
    });

    if (!anime.slug) {
      if (plyrUrl) {
        activeMode = "plyr";
        return loadPlayback(true);
      }
      return;
    }

    try {
      const srcData = await apiGet(
        `/api/sources?slug=${encodeURIComponent(anime.slug)}&ep=${epNum}&type=${audioType}&provider=${activeMode}`
      );
      const stream = srcData.sources?.[0];
      if (!stream?.proxiedUrl) throw new Error("No stream returned");

      loadedTracks = (srcData.tracks || []).filter((t) => t.proxiedUrl && (t.lang || t.label));
      loadedTracks.forEach((t, idx) => {
        const trackEl = document.createElement("track");
        trackEl.kind = "captions";
        trackEl.label = t.label || t.lang || `Subtitles ${idx + 1}`;
        trackEl.srclang = (t.lang || "en").slice(0, 2).toLowerCase();
        trackEl.src = t.proxiedUrl;
        if (t.default || idx === 0) trackEl.default = true;
        video.appendChild(trackEl);
      });
      if (loadedTracks.length > 0 && captionsEnabled) {
        ccBtn.classList.add("is-cc-on");
      }

      if (window.Hls && window.Hls.isSupported()) {
        const hls = new window.Hls({ enableWorker: true });
        state.activeHls = hls;
        hls.loadSource(stream.proxiedUrl);
        hls.attachMedia(video);
        hls.on(window.Hls.Events.MANIFEST_PARSED, (_, parsed) => {
          hlsLevels = parsed?.levels || hls.levels || [];
          video.playbackRate = playbackRate;
          video.play().catch(() => {});
        });
        hls.on(window.Hls.Events.ERROR, (_, errData) => {
          if (errData?.fatal && !attemptedFallback) {
            if (activeMode === "yuki") {
              activeMode = "sora";
              loadPlayback(false);
            } else if (audioType === "dub") {
              audioType = "sub";
              activeMode = "yuki";
              showToast("Dub unavailable for this episode — switched to Sub");
              loadPlayback(true);
            }
          }
        });
      } else {
        video.src = stream.proxiedUrl;
      }

      const chapters = srcData.chapters || [];
      const ambientCanvas = document.getElementById("yt-ambient-canvas");
      const ambientCtx = ambientCanvas ? ambientCanvas.getContext("2d") : null;
      let lastAmbientSample = 0;

      const sampleAmbientLoop = (now) => {
        if (!document.getElementById("yt-video")) return;
        if (ambientMode && ambientCtx && !video.paused && !video.ended && video.readyState >= 2) {
          if (now - lastAmbientSample >= 160) {
            lastAmbientSample = now;
            try {
              ambientCtx.drawImage(video, 0, 0, ambientCanvas.width, ambientCanvas.height);
              ambientCanvas.classList.add("is-active");
            } catch {
              // Ignore cross-origin draw errors if any
            }
          }
        } else if (ambientCanvas && (!ambientMode || video.paused)) {
          ambientCanvas.classList.remove("is-active");
        }
        state.ambientRaf = requestAnimationFrame(sampleAmbientLoop);
      };
      state.ambientRaf = requestAnimationFrame(sampleAmbientLoop);

      let lastSavedAt = 0;
      const updateProgressUi = () => {
        const dur = video.duration || 0;
        const cur = video.currentTime || 0;
        timeDisplay.textContent = `${formatVideoTime(cur)} / ${formatVideoTime(dur)}`;
        if (dur > 0) {
          const pct = Math.min(100, (cur / dur) * 100);
          playedBar.style.inlineSize = `${pct}%`;
          progressBar.setAttribute("aria-valuenow", String(Math.round(pct)));
          if (video.buffered?.length > 0) {
            const bufEnd = video.buffered.end(video.buffered.length - 1);
            bufferedBar.style.inlineSize = `${Math.min(100, (bufEnd / dur) * 100)}%`;
          }
        }
      };

      video.addEventListener("loadedmetadata", updateProgressUi);
      video.addEventListener("progress", updateProgressUi);
      video.addEventListener("timeupdate", () => {
        updateProgressUi();
        const t = video.currentTime;
        if (Date.now() - lastSavedAt > 8000 && video.duration > 10) {
          lastSavedAt = Date.now();
          recordHistory(anime, epNum, t, video.duration);
        }
        const activeChap = chapters.find((c) => t >= c.start && t < c.end - 1);
        if (activeChap && skipBtn) {
          skipBtn.textContent = `Skip ${activeChap.title || "Intro"}`;
          skipBtn.hidden = false;
          skipBtn.onclick = () => {
            video.currentTime = activeChap.end;
          };
        } else if (skipBtn) {
          skipBtn.hidden = true;
        }
      });

      video.addEventListener("ended", () => {
        if (autoplay && nextEp) {
          navigate(`/watch/${encodeURIComponent(anime.routeId)}/${nextEp.number}`);
        }
      });
    } catch {
      if (activeMode === "yuki") {
        activeMode = "sora";
        return loadPlayback(attemptedFallback);
      }
      if (audioType === "dub" && !attemptedFallback) {
        audioType = "sub";
        activeMode = "yuki";
        showToast("Dub unavailable for this episode — switched to Sub");
        return loadPlayback(true);
      }
      if (plyrUrl) {
        activeMode = "plyr";
        return loadPlayback(true);
      }
      showToast("No playable stream found on selected server");
    }
  };

  loadPlayback(false);
}

/* ------------------------------------------------------------
   Masthead Search, Notifications, Guide & Navigation
   ------------------------------------------------------------ */
function populateNotifications(home) {
  const recent = (home?.sections?.recent || []).slice(0, 6);
  if (!recent.length) return;
  notifBadge.textContent = String(recent.length);
  notifBadge.hidden = false;
  notifPopover.innerHTML = `
    <div class="yt-notif-header">
      <span>Recent Episodes</span>
      <a href="/recent" data-link style="font-size:13px;color:var(--yt-blue);">View all</a>
    </div>
    ${recent
      .map(
        (item) => `
      <a href="/watch/${encodeURIComponent(item.routeId)}/${item.currentEpisode || 1}" class="yt-notif-item" data-link>
        <img class="yt-notif-thumb" src="${escapeHtml(item.backdrop || item.poster)}" alt="">
        <div style="min-inline-size:0;flex:1;">
          <div style="font-size:13px;font-weight:500;">${escapeHtml(item.title)} — Ep ${item.currentEpisode || 1}</div>
          <div style="font-size:12px;color:var(--yt-text-secondary);margin-top:4px;">${escapeHtml(formatRelativeTime(item.airingAt) || "New release")}</div>
        </div>
      </a>`
      )
      .join("")}
  `;
}

function updateActiveNav(pathname) {
  const isWatch = pathname.startsWith("/watch/");
  document.body.classList.toggle("is-watch-page", isWatch);
  document.body.classList.remove("guide-drawer-open");
  guideBackdrop.hidden = true;

  document.querySelectorAll(".yt-guide-item").forEach((el) => {
    const target = el.getAttribute("href");
    const active = target === pathname || (pathname === "/" && target === "/home");
    el.classList.toggle("is-active", active);
  });
}

async function renderRoute() {
  cleanupPlayer();
  notifPopover.hidden = true;
  searchDropdown.hidden = true;

  const url = new URL(window.location.href);
  const path = url.pathname;
  updateActiveNav(path);

  try {
    if (path === "/" || path === "/home") {
      await renderHome();
    } else if (path === "/recent") {
      await renderRecent(1);
    } else if (path === "/watchlist") {
      renderLibrary("watchlist");
    } else if (path === "/history") {
      renderLibrary("history");
    } else if (path === "/liked") {
      renderLibrary("liked");
    } else if (path === "/catalog") {
      await renderCatalog();
    } else if (path === "/search") {
      await renderSearch();
    } else if (path === "/schedule") {
      await renderSchedule();
    } else if (path === "/community") {
      await renderCommunity();
    } else if (path.startsWith("/anime/")) {
      const idSlug = decodeURIComponent(path.slice("/anime/".length));
      await renderChannel(idSlug);
    } else if (path.startsWith("/watch/")) {
      const parts = path.slice("/watch/".length).split("/").filter(Boolean);
      const raw = decodeURIComponent(parts[0] || "");
      let idSlug = raw;
      let ep = parts[1];
      const match = raw.match(/^(.*)-episode-(\d+)$/);
      if (match && !ep) {
        idSlug = match[1];
        ep = match[2];
      }
      await renderWatch(idSlug, ep || 1);
    } else {
      await renderHome();
    }
  } catch (err) {
    appView.innerHTML = `<div class="yt-empty">Failed to load view: ${escapeHtml(err.message)}</div>`;
  }
}

function navigate(href) {
  const url = new URL(href, window.location.origin);
  if (url.pathname + url.search !== window.location.pathname + window.location.search) {
    history.pushState({}, "", url.pathname + url.search);
  }
  window.scrollTo({ top: 0, behavior: "instant" });
  renderRoute();
}

// Global Click Delegation
document.addEventListener("click", (e) => {
  const watchBtn = e.target.closest("[data-watchlist-btn]");
  if (watchBtn) {
    e.preventDefault();
    e.stopPropagation();
    try {
      const item = JSON.parse(watchBtn.dataset.anime);
      toggleInList(STORAGE_KEYS.watchlist, item, "Saved to Watch later", "Removed from Watch later");
      if (window.location.pathname === "/watchlist") {
        renderLibrary("watchlist");
      }
    } catch {
      // ignore
    }
    return;
  }

  const postBtn = e.target.closest("[data-open-post]");
  if (postBtn) {
    dialogTitle.textContent = postBtn.dataset.postTitle || "Community Post";
    dialogBody.textContent = postBtn.dataset.postBody || "";
    dialogEl.showModal();
    return;
  }

  const spoiler = e.target.closest(".yt-comment-body.is-spoiler");
  if (spoiler) {
    spoiler.classList.toggle("is-revealed");
    return;
  }

  const link = e.target.closest("a[data-link]");
  if (link && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
    e.preventDefault();
    navigate(link.getAttribute("href"));
    return;
  }

  if (!e.target.closest(".yt-popover-wrap")) {
    notifPopover.hidden = true;
    notifBtn.setAttribute("aria-expanded", "false");
  }
  if (!e.target.closest("#yt-search-form")) {
    searchDropdown.hidden = true;
    searchInput.setAttribute("aria-expanded", "false");
  }
});

guideToggleBtn.addEventListener("click", () => {
  const isOverlayMode = document.body.classList.contains("is-watch-page") || window.innerWidth <= 792;
  if (isOverlayMode) {
    const open = document.body.classList.toggle("guide-drawer-open");
    guideBackdrop.hidden = !open;
    guideToggleBtn.setAttribute("aria-expanded", String(open));
  } else {
    const mini = document.body.classList.toggle("guide-mini");
    guideToggleBtn.setAttribute("aria-expanded", String(!mini));
  }
});

guideBackdrop.addEventListener("click", () => {
  document.body.classList.remove("guide-drawer-open");
  guideBackdrop.hidden = true;
  guideToggleBtn.setAttribute("aria-expanded", "false");
});

notifBtn.addEventListener("click", () => {
  const nextHidden = !notifPopover.hidden;
  notifPopover.hidden = nextHidden;
  notifBtn.setAttribute("aria-expanded", String(!nextHidden));
});

dialogClose.addEventListener("click", () => dialogEl.close());
dialogEl.addEventListener("click", (e) => {
  if (e.target === dialogEl) dialogEl.close();
});

document.getElementById("yt-open-settings-btn")?.addEventListener("click", () => {
  const s = getSettings();
  dialogTitle.textContent = "Playback Settings";
  dialogBody.innerHTML = `
    <div class="yt-settings-list">
      <div class="yt-setting-row">
        <div>
          <div class="yt-setting-title">Default Audio</div>
          <div class="yt-setting-desc">Automatically start episodes in Dub or Sub (falls back if unavailable).</div>
        </div>
        <select id="setting-default-audio" class="yt-select" aria-label="Default Audio">
          <option value="dub" ${s.defaultAudio === "dub" ? "selected" : ""}>Dub (English)</option>
          <option value="sub" ${s.defaultAudio === "sub" ? "selected" : ""}>Sub (Japanese)</option>
        </select>
      </div>
      <div class="yt-setting-row">
        <div>
          <div class="yt-setting-title">Default Server</div>
          <div class="yt-setting-desc">Preferred streaming source when opening an episode.</div>
        </div>
        <select id="setting-default-server" class="yt-select" aria-label="Default Server">
          <option value="yuki" ${s.defaultServer === "yuki" ? "selected" : ""}>Yuki HLS</option>
          <option value="sora" ${s.defaultServer === "sora" ? "selected" : ""}>Sora HLS</option>
          <option value="plyr" ${s.defaultServer === "plyr" ? "selected" : ""}>Plyr Embed</option>
          <option value="zen" ${s.defaultServer === "zen" ? "selected" : ""}>Zen Embed</option>
        </select>
      </div>
      <div class="yt-setting-row">
        <div>
          <div class="yt-setting-title">Autoplay Next Episode</div>
          <div class="yt-setting-desc">Automatically advance when the current episode finishes.</div>
        </div>
        <select id="setting-autoplay" class="yt-select" aria-label="Autoplay Next Episode">
          <option value="true" ${s.autoplay ? "selected" : ""}>On</option>
          <option value="false" ${!s.autoplay ? "selected" : ""}>Off</option>
        </select>
      </div>
      <div class="yt-setting-row">
        <div>
          <div class="yt-setting-title">Ambient Mode</div>
          <div class="yt-setting-desc">Softly glow video colors behind the player in dark mode.</div>
        </div>
        <select id="setting-ambient" class="yt-select" aria-label="Ambient Mode">
          <option value="true" ${s.ambientMode ? "selected" : ""}>On</option>
          <option value="false" ${!s.ambientMode ? "selected" : ""}>Off</option>
        </select>
      </div>
    </div>
  `;
  dialogEl.showModal();
  document.getElementById("setting-default-audio")?.addEventListener("change", (e) => {
    saveSetting(STORAGE_KEYS.defaultAudio, e.target.value);
    showToast(`Default audio set to ${e.target.value.toUpperCase()}`);
  });
  document.getElementById("setting-default-server")?.addEventListener("change", (e) => {
    saveSetting(STORAGE_KEYS.defaultServer, e.target.value);
    showToast("Default server updated");
  });
  document.getElementById("setting-autoplay")?.addEventListener("change", (e) => {
    saveSetting(STORAGE_KEYS.autoplay, e.target.value);
    showToast(`Autoplay ${e.target.value === "true" ? "enabled" : "disabled"}`);
  });
  document.getElementById("setting-ambient")?.addEventListener("change", (e) => {
    saveSetting(STORAGE_KEYS.ambientMode, e.target.value);
    showToast(`Ambient mode ${e.target.value === "true" ? "enabled" : "disabled"}`);
  });
});

randomBtn.addEventListener("click", async () => {
  const home = state.homeData || (await apiGet("/api/home"));
  state.homeData = home;
  const pool = [...(home.sections?.seasonal || []), ...(home.sections?.trending || [])];
  if (!pool.length) return;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  navigate(`/watch/${encodeURIComponent(pick.routeId)}/1`);
});

/* Search Live Autocomplete */
searchInput.addEventListener("input", () => {
  const q = searchInput.value.trim();
  searchClear.hidden = !q;
  clearTimeout(state.searchDebounce);
  if (q.length < 2) {
    searchDropdown.hidden = true;
    searchInput.setAttribute("aria-expanded", "false");
    return;
  }
  state.searchDebounce = setTimeout(async () => {
    try {
      const data = await apiGet(`/api/search?q=${encodeURIComponent(q)}`);
      state.searchItems = (data.items || []).slice(0, 8);
      state.searchIndex = -1;
      if (!state.searchItems.length) {
        searchDropdown.hidden = true;
        searchInput.setAttribute("aria-expanded", "false");
        return;
      }
      searchDropdown.innerHTML = state.searchItems
        .map(
          (item, i) => `
        <button type="button" role="option" aria-selected="false" class="yt-search-suggestion" data-sugg-idx="${i}">
          <img class="yt-search-suggestion-thumb" src="${escapeHtml(item.backdrop || item.poster)}" alt="">
          <span class="yt-search-suggestion-text">
            <span class="yt-search-suggestion-title">${escapeHtml(item.title)}</span>
            <span class="yt-search-suggestion-meta">${escapeHtml([item.format, item.year, (item.genres || []).slice(0, 2).join(", ")].filter(Boolean).join(" • "))}</span>
          </span>
        </button>`
        )
        .join("");
      searchDropdown.hidden = false;
      searchInput.setAttribute("aria-expanded", "true");
      searchDropdown.querySelectorAll("[data-sugg-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const picked = state.searchItems[Number(btn.dataset.suggIdx)];
          if (picked) {
            searchDropdown.hidden = true;
            navigate(`/watch/${encodeURIComponent(picked.routeId)}/1`);
          }
        });
      });
    } catch {
      // ignore autocomplete failure
    }
  }, 240);
});

searchClear.addEventListener("click", () => {
  searchInput.value = "";
  searchClear.hidden = true;
  searchDropdown.hidden = true;
  searchInput.focus();
});

searchForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const q = searchInput.value.trim();
  if (!q) return;
  searchDropdown.hidden = true;
  navigate(`/search?q=${encodeURIComponent(q)}`);
});

window.addEventListener("popstate", renderRoute);
renderRoute();
