const http = require("http");
const fs = require("fs");
const path = require("path");
const { Readable, pipeline } = require("stream");
const animex = require("./lib/animex");

const PORT = Number(process.env.PORT || 4175);
const HOST = process.env.HOST || "0.0.0.0";
const PUBLIC_DIR = path.join(__dirname, "public");
const HLS_DIST = path.join(__dirname, "node_modules", "hls.js", "dist", "hls.min.js");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".vtt": "text/vtt; charset=utf-8",
};

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}

function encodeProxyUrl(targetUrl, headersObj) {
  const params = new URLSearchParams();
  params.set("url", targetUrl);
  if (headersObj && Object.keys(headersObj).length > 0) {
    params.set("h", Buffer.from(JSON.stringify(headersObj), "utf8").toString("base64url"));
  }
  return `/api/proxy?${params.toString()}`;
}

function decodeHeadersParam(hParam) {
  if (!hParam) return {};
  try {
    const parsed = JSON.parse(Buffer.from(hParam, "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object") return {};
    const clean = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!k || v === undefined || v === null) continue;
      const lower = k.toLowerCase();
      if (lower === "host" || lower === "content-length" || lower === "connection") continue;
      clean[k] = String(v);
    }
    return clean;
  } catch {
    return {};
  }
}

function rewriteM3u8(text, baseUrl, headersObj) {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith("#")) {
        return line.replace(/URI="([^"]+)"/g, (_, uri) => {
          try {
            const abs = new URL(uri, baseUrl).toString();
            return `URI="${encodeProxyUrl(abs, headersObj)}"`;
          } catch {
            return `URI="${uri}"`;
          }
        });
      }
      try {
        const abs = new URL(trimmed, baseUrl).toString();
        return encodeProxyUrl(abs, headersObj);
      } catch {
        return line;
      }
    })
    .join("\n");
}

function srtToVtt(srtText) {
  const normalized = srtText.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const vttBody = normalized.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2");
  return `WEBVTT\n\n${vttBody}`;
}

async function handleProxy(req, res, urlObj) {
  const target = urlObj.searchParams.get("url");
  if (!target || !/^https?:\/\//i.test(target)) {
    res.writeHead(400, { "Content-Type": "text/plain" });
    res.end("Missing or invalid url parameter");
    return;
  }

  const customHeaders = decodeHeadersParam(urlObj.searchParams.get("h"));
  const forwardHeaders = {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    Accept: "*/*",
    ...customHeaders,
  };
  if (req.headers.range) {
    forwardHeaders.Range = req.headers.range;
  }

  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) controller.abort();
  });

  try {
    const upstream = await fetch(target, {
      headers: forwardHeaders,
      redirect: "follow",
      signal: controller.signal,
    });
    const finalUrl = upstream.url || target;
    const contentType = upstream.headers.get("content-type") || "";
    const lowerUrl = finalUrl.toLowerCase();

    const isM3u8 =
      lowerUrl.includes(".m3u8") ||
      lowerUrl.includes("master.txt") ||
      lowerUrl.includes("playlist.txt") ||
      contentType.includes("mpegurl") ||
      contentType.includes("x-mpegurl");

    if (isM3u8) {
      const text = await upstream.text();
      if (text.trimStart().startsWith("#EXTM3U")) {
        const rewritten = rewriteM3u8(text, finalUrl, customHeaders);
        res.writeHead(upstream.status, {
          "Content-Type": "application/vnd.apple.mpegurl; charset=utf-8",
          "Access-Control-Allow-Origin": "*",
          "Cache-Control": "no-store",
        });
        res.end(rewritten);
        return;
      }
    }

    if (lowerUrl.endsWith(".srt") || urlObj.searchParams.get("sub") === "vtt") {
      const text = await upstream.text();
      const vtt = text.trimStart().startsWith("WEBVTT") ? text : srtToVtt(text);
      res.writeHead(200, {
        "Content-Type": "text/vtt; charset=utf-8",
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "no-store",
      });
      res.end(vtt);
      return;
    }

    const outHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store",
    };
    if (contentType) outHeaders["Content-Type"] = contentType;
    const cl = upstream.headers.get("content-length");
    if (cl) outHeaders["Content-Length"] = cl;
    const cr = upstream.headers.get("content-range");
    if (cr) outHeaders["Content-Range"] = cr;
    const ar = upstream.headers.get("accept-ranges");
    if (ar) outHeaders["Accept-Ranges"] = ar;

    res.writeHead(upstream.status, outHeaders);
    if (upstream.body) {
      const nodeStream = Readable.fromWeb(upstream.body);
      pipeline(nodeStream, res, (err) => {
        if (err && err.name !== "AbortError" && err.code !== "ERR_STREAM_PREMATURE_CLOSE") {
          if (!res.destroyed) res.destroy();
        }
      });
    } else {
      res.end();
    }
  } catch (err) {
    if (err.name === "AbortError") return;
    if (!res.headersSent) {
      res.writeHead(502, { "Content-Type": "text/plain" });
    }
    if (!res.writableEnded) {
      res.end(`Proxy error: ${err.message}`);
    }
  }
}

async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;

  if (pathname === "/api/home") {
    const data = await animex.getHomeData();
    return sendJson(res, 200, data);
  }

  if (pathname === "/api/recent") {
    const page = Number(urlObj.searchParams.get("page") || 1);
    const data = await animex.getRecentPage(page);
    return sendJson(res, 200, data);
  }

  if (pathname.startsWith("/api/anime/")) {
    const idSlug = decodeURIComponent(pathname.slice("/api/anime/".length));
    if (!idSlug) return sendJson(res, 400, { error: "Missing anime ID" });
    const data = await animex.getAnimeDetail(idSlug);
    return sendJson(res, 200, data);
  }

  if (pathname.startsWith("/api/watch/")) {
    const rest = pathname.slice("/api/watch/".length).split("/").filter(Boolean);
    const idSlug = decodeURIComponent(rest[0] || "");
    const epNum = Number(rest[1] || urlObj.searchParams.get("ep") || 1);
    if (!idSlug) return sendJson(res, 400, { error: "Missing anime ID" });
    const data = await animex.getWatchData(idSlug, epNum);
    return sendJson(res, 200, data);
  }

  if (pathname === "/api/sources") {
    const slug = urlObj.searchParams.get("slug");
    const epNum = urlObj.searchParams.get("ep") || "1";
    const type = urlObj.searchParams.get("type") || "sub";
    const providerId = urlObj.searchParams.get("provider") || "yuki";
    const raw = await animex.getEpisodeSources({ slug, epNum, type, providerId });
    const headers = raw.headers || {};
    const proxiedSources = (raw.sources || []).map((s) => ({
      ...s,
      proxiedUrl: encodeProxyUrl(s.url, headers),
    }));
    const proxiedTracks = (raw.tracks || []).map((t) => ({
      ...t,
      proxiedUrl: t.url ? encodeProxyUrl(t.url, headers) : "",
    }));
    return sendJson(res, 200, {
      ...raw,
      sources: proxiedSources,
      tracks: proxiedTracks,
    });
  }

  if (pathname === "/api/community") {
    const page = Number(urlObj.searchParams.get("page") || 1);
    const sort = urlObj.searchParams.get("sort") || "latest";
    const data = await animex.getCommunityData(page, sort);
    return sendJson(res, 200, data);
  }

  if (pathname === "/api/search" && typeof animex.searchAnime === "function") {
    const q = urlObj.searchParams.get("q") || "";
    const page = Number(urlObj.searchParams.get("page") || 1);
    const data = await animex.searchAnime(q, page);
    return sendJson(res, 200, data);
  }

  if (pathname === "/api/catalog" && typeof animex.getCatalog === "function") {
    const params = Object.fromEntries(urlObj.searchParams.entries());
    const data = await animex.getCatalog(params);
    return sendJson(res, 200, data);
  }

  if (pathname === "/api/schedule" && typeof animex.getSchedule === "function") {
    const data = await animex.getSchedule();
    return sendJson(res, 200, data);
  }

  return sendJson(res, 404, { error: "API route not found" });
}

function serveStatic(res, filePath) {
  fs.readFile(filePath, (err, buf) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || "/", `http://${req.headers.host || `${HOST}:${PORT}`}`);

  if (urlObj.pathname === "/api/proxy") {
    return handleProxy(req, res, urlObj);
  }

  if (urlObj.pathname.startsWith("/api/")) {
    try {
      await handleApi(req, res, urlObj);
    } catch (err) {
      sendJson(res, 500, { error: err.message || "Internal server error" });
    }
    return;
  }

  if (urlObj.pathname === "/vendor/hls.min.js") {
    return serveStatic(res, HLS_DIST);
  }

  let relPath = urlObj.pathname === "/" ? "/index.html" : urlObj.pathname;
  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, "");
  const fullPath = path.join(PUBLIC_DIR, safePath);

  if (fullPath.startsWith(PUBLIC_DIR) && fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
    return serveStatic(res, fullPath);
  }

  // SPA fallback for client routes (/home, /watch/..., /anime/..., /catalog, /schedule, /community)
  return serveStatic(res, path.join(PUBLIC_DIR, "index.html"));
});

server.listen(PORT, HOST, () => {
  console.log(`AnimeX YouTube UI running at http://${HOST}:${PORT}`);
});
