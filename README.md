# AnimeX Web

Standalone YouTube-themed web app mimicking `https://animex.one`, powered by AnimeX's live endpoints (`animex.one`, `graphql.animex.one`, `auth.animex.one`, `pp.animex.one`, `plyr.animex.one`) and AniList catalog/schedule.

## Features
- **Authentic YouTube Dark Mode (`#0f0f0f`)**: Fixed 56px YouTube masthead with live search suggestions, collapsible 240px/72px left guide sidebar, sticky category filter chips, and 16:9 thumbnail grid.
- **Home Feed (`/home`)**: Recommended mix, Recently Added Episodes, Latest Community Posts, Popular Movies, and Coming Soon — with Netflix hero removed.
- **YouTube Watch Page (`/watch/:idSlug/:ep`)**: 16:9 HLS.js player with proxied `.m3u8` + `.vtt` subtitles, Sub/Dub & server switcher (`Yuki HLS`, `Sora HLS`, `Plyr`, `Zen`), Skip Intro/Outro chapter button, Episode Playlist panel, Autoplay, Up Next, and real episode comments.
- **Channel Pages (`/anime/:idSlug`)**: YouTube channel banner, avatar, Subscribe button, and `Episodes` / `Related & Recommended` / `About` tabs.
- **Subscriptions, History & Liked**: Persisted in `localStorage` with red playback progress bars on thumbnails.

## Run Locally
```bash
npm install
npm start
```
Then open `http://127.0.0.1:4175/home`.
