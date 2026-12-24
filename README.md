# Shelf

A personal music collection app that runs entirely in the browser: a cover-first shelf,
Discogs search, Listen next, lists, your Discogs wishlist, and a vinyl-or-CD helper that weighs
what matters to you, your shelf and Discogs marketplace prices. Works on a phone and as a Home Screen app.

There is no server. The site is static files (GitHub Pages); everything personal stays
with you:

- **Discogs token**: entered in Settings, kept only in that browser's storage, sent only to `api.discogs.com`.
- **Your data** (collection, Listen next, lists, decisions): kept in the browser, and if you
  turn on sync, in `shelf.json` in a **private** GitHub repository of yours, written with a
  fine-grained token limited to that one repository. Sync refuses public repositories.
- **This repository** holds only code. No data, no tokens.
- The built page has a Content-Security-Policy that only allows connections to Discogs and GitHub.

## Discogs API terms

- "Data provided by Discogs." links next to Discogs data, and the required notice in the footer.
- Discogs data is cached in the browser (IndexedDB) for at most 6 hours, then fetched again or deleted.
- Covers are shown straight from `i.discogs.com`; their addresses are kept 6 hours at most. Images are never copied.
- Requests are paced under 60 a minute. Marketplace prices are shown in EUR, excluding shipping, and never estimated.

## Develop

```sh
npm install
npm run dev        # http://localhost:5178
npm test           # unit tests
npm run build      # static site in dist/
```

Pushing to `main` deploys to GitHub Pages (`.github/workflows/pages.yml`).

## Set up a device

1. Open the site, go to **Settings**.
2. Discogs: paste a personal access token from discogs.com → Settings → Developers.
3. Sync: enter your private data repository (`you/shelf-data`) and a fine-grained GitHub token
   with access to only that repository and *Contents: Read and write*.
4. On iPhone: Share → **Add to Home Screen**.
