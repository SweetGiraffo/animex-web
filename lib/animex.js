const devalue = require("devalue");

const ANIMEX_BASE = "https://animex.one";
const GRAPHQL_BASE = "https://graphql.animex.one";
const AUTH_BASE = "https://auth.animex.one";
const PP_BASE = "https://pp.animex.one";
const PLYR_BASE = "https://plyr.animex.one";

const DEFAULT_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  Origin: ANIMEX_BASE,
  Referer: `${ANIMEX_BASE}/`,
};

const cache = new Map();

function getCached(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key, value, ttlMs = 60_000) {
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
  return value;
}

function parseSvelteDataText(text) {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) {
    throw new Error("Empty SvelteKit __data.json response");
  }
  const revivers = {
    Promise: (id) => ({ __promiseId: id }),
  };

  const first = JSON.parse(lines[0]);
  const nodeData =
    first?.nodes?.findLast((n) => n && n.type === "data" && Array.isArray(n.data))?.data ||
    first?.nodes?.[1]?.data;
  if (!Array.isArray(nodeData)) {
    throw new Error("Unexpected SvelteKit __data.json structure");
  }

  const root = devalue.unflatten(nodeData, revivers);
  const chunks = new Map();
  for (let i = 1; i < lines.length; i += 1) {
    try {
      const parsed = JSON.parse(lines[i]);
      if (parsed && parsed.type === "chunk" && parsed.id !== undefined && Array.isArray(parsed.data)) {
        chunks.set(parsed.id, devalue.unflatten(parsed.data, revivers));
      }
    } catch {
      // Ignore malformed trailing chunk
    }
  }

  if (chunks.size > 0 && root && typeof root === "object") {
    for (const [k, v] of Object.entries(root)) {
      if (v && typeof v === "object" && typeof v.__promiseId === "number" && chunks.has(v.__promiseId)) {
        root[k] = chunks.get(v.__promiseId);
      }
    }
  }
  return root;
}

async function fetchJson(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      ...DEFAULT_HEADERS,
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`HTTP ${res.status} from ${url}: ${body.slice(0, 200)}`);
  }
  return res.json();
}

async function fetchSvelteData(routePath) {
  const clean = routePath.startsWith("/") ? routePath : `/${routePath}`;
  const url = `${ANIMEX_BASE}${clean.replace(/\/$/, "")}/__data.json`;
  const res = await fetch(url, { headers: DEFAULT_HEADERS });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}`);
  }
  const text = await res.text();
  return parseSvelteDataText(text);
}

function slugifyTitle(title) {
  return String(title || "anime")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function buildRouteId(item) {
  const anilistId = item?.anilistId || (typeof item?.id === "number" || /^\d+$/.test(String(item?.id || "")) ? item.id : null);
  const title =
    item?.titleEnglish ||
    item?.englishTitle ||
    item?.title?.english ||
    item?.title?.userPreferred ||
    item?.titleRomaji ||
    item?.romajiTitle ||
    item?.title?.romaji ||
    "anime";
  if (anilistId) {
    return `${slugifyTitle(title)}-${anilistId}`;
  }
  return String(item?.slug || item?.id || "anime");
}

function normalizeAnimeCard(item, sourceCategory = "") {
  if (!item) return null;
  const title =
    item.titleEnglish ||
    item.englishTitle ||
    item.title?.english ||
    item.title?.userPreferred ||
    item.titles?.en ||
    item.titleRomaji ||
    item.romajiTitle ||
    item.title?.romaji ||
    item.titles?.["x-jat"] ||
    "Untitled Anime";

  const poster =
    item.coverImage?.extraLarge ||
    item.coverImage?.large ||
    item.coverImage?.medium ||
    item.image ||
    "";
  const backdrop =
    item.backdropUrl ||
    item.bannerUrl ||
    item.bannerImage ||
    poster;

  const genres = Array.isArray(item.genres)
    ? item.genres.map((g) => (typeof g === "string" ? g : g?.name)).filter(Boolean)
    : [];

  const studios = Array.isArray(item.studios?.nodes)
    ? item.studios.nodes.map((s) => s.name).filter(Boolean)
    : [];

  const routeId = buildRouteId(item);
  const epNum = item.episode || (item.nextAiringEpisode?.episode ? Math.max(1, item.nextAiringEpisode.episode - 1) : null);

  return {
    id: String(item.anilistId || item.id || routeId),
    anilistId: item.anilistId ? Number(item.anilistId) : (/^\d+$/.test(String(item.id)) ? Number(item.id) : null),
    slug: item.slug || (typeof item.id === "string" && !/^\d+$/.test(item.id) ? item.id : null),
    routeId,
    title,
    romajiTitle: item.titleRomaji || item.romajiTitle || item.title?.romaji || "",
    poster,
    backdrop,
    color: item.color || item.coverImage?.color || "#ff0000",
    format: item.format || item.type || "TV",
    status: item.status || "",
    season: item.season || "",
    year: item.seasonYear || item.year || null,
    episodeCount: item.episodeCount || item.totalEpisodes || item.episodes || null,
    currentEpisode: epNum,
    duration: item.duration || 24,
    score: item.averageScore || item.meanScore || null,
    popularity: item.popularity || null,
    airingAt: item.airingAt || item.nextAiringEpisode?.airingAt || null,
    nextEpisode: item.nextAiringEpisode?.episode || null,
    isSub: item.isSub ?? true,
    isDub: item.isDub ?? false,
    subCount: item.subCount ?? null,
    dubCount: item.dubCount ?? null,
    trailerId: item.trailerId || null,
    synopsis: (item.synopsis || item.description || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
    genres,
    studios,
    sourceCategory,
  };
}

async function getHomeData() {
  const cached = getCached("home");
  if (cached) return cached;

  const [ssrRes, recentRes, forumsRes, commentsRes] = await Promise.allSettled([
    fetchSvelteData("/home"),
    fetchJson(`${GRAPHQL_BASE}/api/recent?page=1`),
    fetchJson(`${AUTH_BASE}/api/forums?page=1&sort=latest`),
    fetchJson(`${AUTH_BASE}/api/comments/latest?limit=8`),
  ]);

  const ssr = ssrRes.status === "fulfilled" ? ssrRes.value : {};
  const sections = ssr.sectionsData || {};

  const hero = (ssr.heroData || []).map((x) => normalizeAnimeCard(x, "Featured")).filter(Boolean);
  const recent = (recentRes.status === "fulfilled" ? recentRes.value?.results || [] : [])
    .map((x) => normalizeAnimeCard(x, "Recently Added"))
    .filter(Boolean);
  const trending = (sections.trendingAnime || []).map((x) => normalizeAnimeCard(x, "Trending")).filter(Boolean);
  const seasonal = (sections.seasonalAnime || []).map((x) => normalizeAnimeCard(x, "Popular This Season")).filter(Boolean);
  const movies = (sections.popularMovies || []).map((x) => normalizeAnimeCard(x, "Popular Movies")).filter(Boolean);
  const allTime = (sections.allTimePopular || []).map((x) => normalizeAnimeCard(x, "All-Time Popular")).filter(Boolean);
  const upcoming = (sections.upcomingAnime || []).map((x) => normalizeAnimeCard(x, "Coming Soon")).filter(Boolean);

  const posts = forumsRes.status === "fulfilled" ? forumsRes.value?.posts || [] : [];
  const comments = commentsRes.status === "fulfilled" ? commentsRes.value?.comments || [] : [];

  return setCached(
    "home",
    {
      hero,
      sections: {
        recent,
        trending,
        seasonal,
        movies,
        allTime,
        upcoming,
      },
      community: {
        posts,
        comments,
      },
    },
    60_000
  );
}

async function getRecentPage(page = 1) {
  const key = `recent:${page}`;
  const cached = getCached(key);
  if (cached) return cached;
  const data = await fetchJson(`${GRAPHQL_BASE}/api/recent?page=${encodeURIComponent(page)}`);
  return setCached(
    key,
    {
      page: data.page || page,
      hasNextPage: Boolean(data.hasNextPage),
      results: (data.results || []).map((x) => normalizeAnimeCard(x, "Recently Added")).filter(Boolean),
    },
    45_000
  );
}

async function getAnimeDetail(idSlug) {
  const key = `anime:${idSlug}`;
  const cached = getCached(key);
  if (cached) return cached;

  const ssr = await fetchSvelteData(`/anime/${encodeURIComponent(idSlug)}`);
  const info = ssr.animeInfo || {};
  const normalized = normalizeAnimeCard(info, "Anime");
  let episodes = [];
  if (info.slug) {
    try {
      episodes = await fetchJson(`${PP_BASE}/rest/api/episodes?id=${encodeURIComponent(info.slug)}`);
    } catch {
      episodes = [];
    }
  }

  const relations = (info.relations?.edges || [])
    .map((e) => {
      if (!e?.node) return null;
      const card = normalizeAnimeCard(e.node, e.relationType || "Related");
      return card ? { ...card, relationType: e.relationType || "RELATED" } : null;
    })
    .filter(Boolean);

  const recommendations = (info.recommendations || [])
    .map((r) => normalizeAnimeCard(r?.mediaRecommendation, "Recommended"))
    .filter(Boolean);

  const seasons = (info.seasons || [])
    .map((s) => normalizeAnimeCard(s, s.relation || "Season"))
    .filter(Boolean);

  const characters = (info.characters?.edges || []).slice(0, 18).map((edge) => ({
    id: edge.id,
    role: edge.role || "SUPPORTING",
    name: edge.node?.name?.userPreferred || edge.node?.name?.full || "Unknown",
    image: edge.node?.image?.large || "",
  }));

  return setCached(
    key,
    {
      anime: {
        ...normalized,
        clearLogoUrl: info.clearLogoUrl || info.logos?.[0]?.src || null,
        rawDescription: info.description || info.synopsis || "",
        source: info.source || null,
        studios: (info.studios?.nodes || []).map((s) => s.name).filter(Boolean),
      },
      episodes: Array.isArray(episodes) ? episodes : [],
      relations,
      recommendations,
      seasons,
      characters,
    },
    120_000
  );
}

async function getWatchData(idSlug, epNum = 1) {
  const ep = Number(epNum) || 1;
  const key = `watch:${idSlug}:${ep}`;
  const cached = getCached(key);
  if (cached) return cached;

  const ssr = await fetchSvelteData(`/watch/${encodeURIComponent(idSlug)}-episode-${ep}`);
  const info = ssr.anime || {};
  const anilistId = info.anilistId || info.id;

  const [episodesRes, commentsRes] = await Promise.allSettled([
    info.slug ? fetchJson(`${PP_BASE}/rest/api/episodes?id=${encodeURIComponent(info.slug)}`) : Promise.resolve([]),
    anilistId
      ? fetchJson(`${AUTH_BASE}/api/comments?artifact_id=${encodeURIComponent(anilistId)}&artifact_target=${ep}&page=1&limit=30`)
      : Promise.resolve({ comments: [] }),
  ]);

  const episodes = episodesRes.status === "fulfilled" && Array.isArray(episodesRes.value) ? episodesRes.value : [];
  const comments = commentsRes.status === "fulfilled" ? commentsRes.value?.comments || [] : [];

  const recommendations = (info.recommendations || [])
    .map((r) => normalizeAnimeCard(r?.mediaRecommendation, "Recommended"))
    .filter(Boolean);

  return setCached(
    key,
    {
      anime: normalizeAnimeCard(info, "Watch"),
      epNum: ep,
      episodes,
      comments,
      recommendations,
      zen: ssr.zen || null,
      plyrUrl: info.slug ? `${PLYR_BASE}/e/${encodeURIComponent(info.slug)}/${ep}` : null,
    },
    45_000
  );
}

async function getEpisodeSources({ slug, epNum, type = "sub", providerId = "yuki" }) {
  if (!slug) throw new Error("Missing anime slug");
  const url = `${PP_BASE}/rest/api/sources?id=${encodeURIComponent(slug)}&epNum=${encodeURIComponent(epNum)}&type=${encodeURIComponent(type)}&providerId=${encodeURIComponent(providerId)}`;
  return fetchJson(url);
}

async function getCommunityData(page = 1, sort = "latest") {
  const [forumsRes, commentsRes] = await Promise.allSettled([
    fetchJson(`${AUTH_BASE}/api/forums?page=${encodeURIComponent(page)}&sort=${encodeURIComponent(sort)}`),
    fetchJson(`${AUTH_BASE}/api/comments/latest?limit=20`),
  ]);
  return {
    posts: forumsRes.status === "fulfilled" ? forumsRes.value?.posts || [] : [],
    comments: commentsRes.status === "fulfilled" ? commentsRes.value?.comments || [] : [],
  };
}

async function searchAnime(q) {
  const clean = String(q || "").trim();
  if (!clean) return { items: [] };
  const key = `search:${clean.toLowerCase()}`;
  const cached = getCached(key);
  if (cached) return cached;

  const gql = `query ($filter: AnimeCatalogFilterInput!) {
    catalogAnime(filter: $filter) {
      items {
        id
        anilistId
        malId
        titleEnglish
        titleRomaji
        coverImage
        format
        status
        episodeCount
        seasonYear
        season
        color
        genres
        bannerImage
      }
    }
  }`;

  try {
    const res = await fetchJson(`${GRAPHQL_BASE}/graphql`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: gql, variables: { filter: { query: clean } } }),
    });
    const rawItems = res?.data?.catalogAnime?.items || [];
    const items = rawItems.map((x) => normalizeAnimeCard(x, "Search")).filter(Boolean);
    return setCached(key, { items }, 60_000);
  } catch {
    return getCatalog({ q: clean, page: 1 });
  }
}

async function getCatalog({ q = "", genre = "", format = "", sort = "TRENDING_DESC", page = 1 } = {}) {
  const p = Number(page) || 1;
  const key = `catalog:${q}:${genre}:${format}:${sort}:${p}`;
  const cached = getCached(key);
  if (cached) return cached;

  const limit = 24;
  const offset = (p - 1) * limit;
  const sortFieldMap = {
    TRENDING_DESC: "TRENDING",
    POPULARITY_DESC: "POPULARITY",
    SCORE_DESC: "AVERAGE_SCORE",
    UPDATED_AT_DESC: "CREATED_AT",
  };
  const animexFilter = { includeAdult: false };
  if (q) animexFilter.query = q;
  if (genre) animexFilter.genres = [genre];
  if (format) animexFilter.formatIn = [format];

  const animexGql = `query CatalogAnime($filter: AnimeCatalogFilterInput, $sort: [AnimeSortInput!], $limit: Int, $offset: Int) {
    catalogAnime(filter: $filter, sort: $sort, limit: $limit, offset: $offset) {
      items {
        id
        anilistId
        malId
        titleRomaji
        titleEnglish
        coverImage
        bannerImage
        backdropUrl
        description
        trailerId
        status
        format
        averageScore
        popularity
        nextAiringAt
        nextAiringEpisode
        episodeCount
        seasonYear
        season
        color
        genres
        subCount
        dubCount
      }
      hasNextPage
    }
  }`;

  try {
    const res = await fetchJson(`${GRAPHQL_BASE}/graphql`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: animexGql,
        variables: {
          filter: animexFilter,
          sort: [{ field: sortFieldMap[sort] || "TRENDING", direction: "DESC" }],
          limit,
          offset,
        },
      }),
    });
    const cat = res?.data?.catalogAnime;
    if (cat && Array.isArray(cat.items)) {
      const items = cat.items.map((x) => normalizeAnimeCard(x, "Catalog")).filter(Boolean);
      return setCached(key, { page: p, hasNextPage: Boolean(cat.hasNextPage), items }, 60_000);
    }
  } catch {
    // Fall back to AniList below
  }

  const validSorts = new Set(["TRENDING_DESC", "POPULARITY_DESC", "SCORE_DESC", "UPDATED_AT_DESC"]);
  const sortEnum = validSorts.has(sort) ? sort : "TRENDING_DESC";

  const variables = {
    page: p,
    perPage: limit,
    sort: [sortEnum],
  };
  if (q) variables.search = q;
  if (genre) variables.genre = genre;
  if (format) variables.format = format;

  const gql = `query ($page: Int, $perPage: Int, $search: String, $genre: String, $format: MediaFormat, $sort: [MediaSort]) {
    Page(page: $page, perPage: $perPage) {
      pageInfo { hasNextPage currentPage }
      media(type: ANIME, isAdult: false, search: $search, genre: $genre, format: $format, sort: $sort) {
        id
        idMal
        title { english romaji userPreferred }
        coverImage { extraLarge large color }
        bannerImage
        format
        status
        episodes
        duration
        season
        seasonYear
        averageScore
        popularity
        genres
        nextAiringEpisode { episode airingAt }
        studios(isMain: true) { nodes { name } }
      }
    }
  }`;

  const res = await fetchJson("https://graphql.anilist.co", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query: gql, variables }),
  });

  const pageData = res?.data?.Page || {};
  const items = (pageData.media || []).map((x) => normalizeAnimeCard(x, "Catalog")).filter(Boolean);
  return setCached(
    key,
    {
      page: p,
      hasNextPage: Boolean(pageData.pageInfo?.hasNextPage),
      items,
    },
    60_000
  );
}

async function getSchedule() {
  const cached = getCached("schedule");
  if (cached) return cached;

  const now = Math.floor(Date.now() / 1000);
  const end = now + 7 * 86400;
  const gql = `query ($start: Int, $end: Int) {
    Page(page: 1, perPage: 50) {
      airingSchedules(airingAt_greater: $start, airingAt_lesser: $end, sort: TIME) {
        airingAt
        episode
        media {
          id
          isAdult
          title { english romaji userPreferred }
          coverImage { extraLarge large color }
          bannerImage
          format
          status
          episodes
          duration
          season
          seasonYear
          averageScore
          popularity
          genres
          studios(isMain: true) { nodes { name } }
        }
      }
    }
  }`;

  const res = await fetchJson("https://graphql.anilist.co", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query: gql, variables: { start: now, end } }),
  });

  const schedules = (res?.data?.Page?.airingSchedules || []).filter((s) => s?.media && !s.media.isAdult);
  const dayMap = new Map();

  for (const entry of schedules) {
    const dt = new Date(entry.airingAt * 1000);
    const dayKey = dt.toISOString().slice(0, 10);
    const label = dt.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
    if (!dayMap.has(dayKey)) {
      dayMap.set(dayKey, { key: dayKey, label, items: [] });
    }
    const card = normalizeAnimeCard(
      {
        ...entry.media,
        airingAt: entry.airingAt,
        nextAiringEpisode: { episode: entry.episode, airingAt: entry.airingAt },
      },
      "Schedule"
    );
    if (card) {
      card.currentEpisode = entry.episode;
      dayMap.get(dayKey).items.push(card);
    }
  }

  return setCached("schedule", { days: Array.from(dayMap.values()) }, 180_000);
}

module.exports = {
  ANIMEX_BASE,
  GRAPHQL_BASE,
  AUTH_BASE,
  PP_BASE,
  PLYR_BASE,
  getHomeData,
  getRecentPage,
  getAnimeDetail,
  getWatchData,
  getEpisodeSources,
  getCommunityData,
  searchAnime,
  getCatalog,
  getSchedule,
  normalizeAnimeCard,
};
