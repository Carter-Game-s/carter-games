# Entertainment metadata and playback

The Movies section retains the reviewed local catalog for playable media. New TMDB records provide metadata and links to legal viewing options; TMDB records do not create a playback source. Movie playback continues to accept only catalog entries validated by `src/lib/media/catalog.ts` (HTTPS MP4/WebM/HLS and the existing narrow embed allow-list). South Park items remain official external links.

## TMDB setup

Set `TMDB_API_READ_ACCESS_TOKEN` in the private Carter Games service environment. It is read only by the server metadata client and must never be exposed as `NEXT_PUBLIC_*`. On the production VPS, an administrator can run:

```sh
sudo python3 /opt/carter-games/infra/production/configure-tmdb-token.py
```

The script uses a hidden prompt, writes an atomic update to `/etc/carter-player-chat.env`, creates a root-only backup, and restarts only `carter-games-production.service`. It restores the prior environment file if the restart fails. The script does not display or log the token.

TMDB requires attribution. The entertainment UI displays the required notice and links to The Movie Database. TMDB states that commercial projects require a commercial license; obtain and configure the appropriate authorization before using the API for a commercial project. See [TMDB FAQ](https://developer.themoviedb.org/docs/faq) and [authentication](https://developer.themoviedb.org/docs/authentication-application).

## Playback rights

VidLink is intentionally not configured: its public documentation describes content aggregated from scraped third-party sources and does not establish licensing or distribution rights for Carter Games. The application does not embed it. TMDB watch-provider results link users to the provider guide; provider authentication, regional availability, age rules, and advertising remain under provider control. Official YouTube trailers are embedded only through YouTube's standard embed player.

## Persistence

Watchlist, recent-title history, watched-episode markers, and progress from the reviewed HTML video player remain available in local browser storage. When a visitor is signed in, those lists are merged with an account-owned SQLite row and synchronized to that account. No user media state is shared between accounts.

The Entertainment administrator section uses the existing administrator key enforcement and shared audit table. It manages section visibility and featured TMDB IDs, and provides an on-demand TMDB health check. It does not expose a generic stream URL editor.

## Approval queue

Administrators can fetch up to 60 TMDB popular movies and queue the original South Park television series by exact title and 1997 first-air year. Imports are unique by media type and TMDB ID. New records stay pending; re-fetch refreshes pending metadata while retaining approvals and rejections. Only approved imports are returned by public search, discovery, home collections, title details, and season endpoints. South Park's four official episode links are shown only after its show record is approved. TMDB credentials must be configured before the fetch actions work.

VidLink's published page documents /movie/{tmdbId} and /tv/{tmdbId}/{season}/{episode}, and describes its catalog as scraped from multiple websites. It does not establish licensing or distribution rights for the streams, so Carter Games does not embed it. Approved TMDB metadata and episode lists do not create a playback source; viewers are directed to official provider listings.
