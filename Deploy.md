# Deploying papr to the web

papr builds to a plain static site. Deploying means running `bun run build` and serving the
`build/` folder from a static host over HTTPS. There is no server, database, or account system to
set up.

The recommended host is **GitHub Pages, deployed through GitHub Actions**. The reasons, the steps,
and an alternative are below.

Checked on 2026-11-16 against the build from 2026-11-14 (195 MB, 1,019 files). Host limits change;
re-check them before relying on the table in section 3.

## 1. What deploying does not do

**Your documents do not follow the app.** papr stores everything in the browser (IndexedDB and
OPFS), and browsers keep that storage separate for each site address and each device.

- The deployed site starts empty.
- Projects created at `localhost` stay on the laptop, under `localhost`.
- Nothing syncs between devices or browsers.

To move a project to the deployed site:

1. Open the project locally and choose **Project backup (.zip)** from its export menu.
2. Open the deployed site and click **⤒ Import** on the dashboard. The backup is restored as a new
   project.

Repeat the same export and import to carry a project between devices later.

## 2. What the host must handle

| Requirement | Why |
| --- | --- |
| Files up to about 87 MiB | Three build files exceed 25 MiB (listed below). |
| Serving from the domain root | The app uses root-absolute paths: `/busytex/`, `/excalidraw-assets/`, `/typst-assets/`, service worker scope `/`, manifest `start_url` `/`. It breaks under a subpath such as `username.github.io/papr/`. |
| SPA fallback | Unknown paths such as `/project/<id>` and `/settings` must return `index.html` (`adapter-static` runs with `fallback: 'index.html'`). |
| HTTPS | The service worker and `navigator.storage.persist()` need a secure context. |
| `service-worker.js` and `manifest.webmanifest` at the root, unrewritten | The service worker must control the whole origin. |

The host does not need to set cross-origin isolation headers (COOP/COEP); nothing in the app uses
`SharedArrayBuffer`.

The three large files:

| File | Size |
| --- | --- |
| `busytex/texlive-basic.data` | 86.6 MiB |
| `busytex/busytex.wasm` | 31.0 MiB |
| `_app/immutable/workers/assets/typst_ts_web_compiler_bg-*.wasm` | 27.0 MiB |

## 3. Choosing a host

| Host | Fits? | Why |
| --- | --- | --- |
| Cloudflare Pages | No | Hard cap of 25 MiB per file. The deploy fails on the three files above. |
| Netlify | Risky | No official per-file cap was found, but community guidance says files over about 10 MB are poorly supported. |
| GitHub Pages (via Actions) | Yes, with two workarounds | Free, 100 GB/month soft bandwidth cap, and CI already runs on GitHub Actions. |
| Small VPS with Caddy | Yes | No limits and real rewrites, but costs about $5/month and needs maintaining. |

One thing is unconfirmed for GitHub Pages: there is no documented per-file limit for the Actions
deploy path. The well-known 100 MB limit applies to git pushes, and this route never pushes the
build to git, so the 86.6 MiB file should fit. The first deploy is the real test.

## 4. Deploying to GitHub Pages

### 4.1 Create the repository

No git remote is configured yet, and the working branch is `master`.

1. Create a **public** repository on GitHub. Pages on the free plan needs a public repo.
2. Add it as the remote and push `master`.

### 4.2 Serve from the domain root

Pick one:

- **User site.** Name the repository `<username>.github.io`. The site is served at
  `https://<username>.github.io/`.
- **Custom domain.** Keep any repository name (for example `papr`), then set the domain under
  Settings → Pages → Custom domain and point DNS at GitHub as that page instructs.

A project repository without a custom domain is served at `https://<username>.github.io/<repo>/`,
which breaks the root-absolute paths.

### 4.3 Add the deploy workflow

Save this as `.github/workflows/deploy.yml`:

```yaml
name: Deploy

on:
  push:
    branches: [master]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

# One deploy at a time; let a running deploy finish.
concurrency:
  group: pages
  cancel-in-progress: false

jobs:
  build:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v4

      - name: Install bun
        uses: oven-sh/setup-bun@v2
        with:
          bun-version: '1.3.7'

      # sync-busytex-assets is a no-op when static/busytex/ is complete, so
      # restoring it skips the ~504 MB engine tarball download.
      - name: Cache LaTeX engine assets
        uses: actions/cache@v4
        with:
          path: static/busytex
          key: busytex-${{ hashFiles('scripts/sync-busytex-assets.ts') }}

      - name: Install dependencies
        run: bun install --frozen-lockfile

      - name: Build
        run: bun run build

      # GitHub Pages has no rewrites; 404.html is its SPA fallback.
      - name: SPA fallback
        run: cp build/index.html build/404.html

      - name: Upload site
        uses: actions/upload-pages-artifact@v3
        with:
          path: build

  deploy:
    needs: build
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - name: Deploy to GitHub Pages
        id: deployment
        uses: actions/deploy-pages@v4
```

Notes on the workflow:

- **The `404.html` copy.** Deep links such as `/project/<id>` are served with the app's HTML and
  a 404 status. The service worker passes that response through unchanged
  (`src/service-worker.ts`, the navigation route), so the app boots normally. The 404 status only
  matters to crawlers and uptime monitors.
- **The cache.** Only `static/busytex/` (120 MB) needs caching. `vendor/` holds the downloaded
  tarball, which the build does not need once the runtime files are present.
- **The trigger.** As written, every push to `master` deploys. The existing `ci.yml` runs the full
  test gate separately and does not block this workflow. To deploy only on demand, remove the
  `push` trigger and keep `workflow_dispatch`.

### 4.4 Turn Pages on

In the repository, go to Settings → Pages → Source and choose **GitHub Actions**. Leave "Enforce
HTTPS" on.

### 4.5 Check the deployed site

- [ ] The root URL loads the dashboard.
- [ ] A deep link such as `/settings` loads when opened directly in a new tab.
- [ ] Settings shows storage as persisted (or explains why the browser declined).
- [ ] A Typst project compiles and shows a preview.
- [ ] A LaTeX project compiles. The first use downloads the engine (about 120 MB) with progress
      shown.
- [ ] After one online visit, the app still opens with the network off.
- [ ] A project backup exported locally imports on the deployed site.

## 5. Alternative: a VPS with Caddy

Build locally, copy `build/` to the server, and serve it with Caddy, which obtains the HTTPS
certificate automatically:

```
papr.example.com {
	root * /srv/papr
	encode zstd gzip
	try_files {path} /index.html
	file_server
}
```

Deploy by running `bun run build` and then syncing the folder, for example
`rsync -az --delete build/ user@server:/srv/papr/`.

`try_files` returns `index.html` with a 200 status for every missing path, including missing files
under `/tex-store/`. The LaTeX package resolver rejects HTML responses, so this is safe, but it is
slower than an honest 404. See `docs/release-prep.md` section 1 before hosting the real package
store this way.

## 6. Known gaps after deploying

These are tracked in `docs/release-prep.md` and do not block a personal deployment.

- **LaTeX packages beyond the bundled core are unavailable.** The default package store endpoint
  (`DEFAULT_TEX_STORE_ENDPOINT` in `src/lib/typeset/latex/constants.ts`) is still `/tex-store/`,
  the small dev fixture. Documents that need other packages report them as unavailable until the
  real store is built and published (release-prep section 1). Typst, notes, books, and diagrams
  are unaffected. The endpoint can also be changed per browser under Settings → Typesetting →
  Package store endpoint.
- **The PWA icon is the scaffold placeholder** (release-prep section 3).
- **Licensing.** papr is AGPL-3.0-or-later and ships the AGPL texlyre-busytex engine. A public
  deployment should link to the source; a public GitHub repository covers this (release-prep
  section 5).

## Sources for the host limits

- [Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits)
- [Cloudflare Pages direct upload](https://developers.cloudflare.com/pages/get-started/direct-upload/index.md)
- [Netlify forum: maximum allowed object size](https://answers.netlify.com/t/what-is-the-maximum-allowed-object-size/145182/2)
- [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)

## 7. Planned: multi-device sync

**Status: proposal, written 2026-11-16. Nothing in this section is built.** Sections 1 to 6
describe the app as it is today, which has no sync. The route (7.3) is chosen; the assumptions
(7.4) and the build approach (7.5) are proposed and not yet confirmed.

### 7.1 Goal

Stop work on one device and pick it up on another: the same projects on two devices used at
different times of day, without exporting and importing by hand. Later, grow into live
collaboration.

### 7.2 What stands in the way today

- **No sync exists.** The only bridge is the zip backup (section 1), and import always creates a
  new copy of the project.
- **The spec currently rules it out.** FR-113 says no cloud or account UI, and `ARCHITECTURE.md`
  §14 lists cloud sync as out of scope for the MVP. NFR-07 does allow optional services that local
  use never depends on, so an off-by-default sync fits, but it needs a new DR and FRs.
- **The deferred plan in DR-008 covers less than sync needs.** Yjs plus a Hocuspocus server is for
  live co-editing of document text. It does not cover the binder tree, snapshots, diagrams, or
  PDFs and images.
- **Storage has no change tracking.** Document records have no modified time and deletions leave
  no trace, so two devices cannot tell which copy is newer.

### 7.3 Route chosen: a sync server

| Route | Works in | Cost | Outcome |
| --- | --- | --- | --- |
| 1. A synced folder (Dropbox, Syncthing or similar carries a folder papr mirrors projects into) | Desktop Chrome, Edge or Brave only | No server or login | Not chosen |
| 2. The user's own cloud storage through its API (Dropbox, Google Drive, an S3-style bucket) | Any browser | A "connect storage" screen and credentials | Not chosen |
| 3. A small sync server | Any browser | A server to run and secure | **Chosen** |

Route 3 was chosen because it is the one that can grow into live collaboration.

### 7.4 Proposed assumptions

- **Self-hosted, no public sign-up.** papr gets a "sync server URL" and a secret token in
  settings. Each user runs their own instance. A public hosted server is a separate, later
  decision. Most of the cost and security burden of a sync server comes from running a public one
  for strangers; this avoids it.
- **One box for everything.** The VPS from section 5 serves both the app and the sync server on
  one domain. Expect roughly $4.50 to $6 a month for a small VPS, about $12 a year for a domain,
  and optionally $1 to $4 a month for offsite backups. These figures come from a third-party cost
  guide and were not re-checked.
- **Basic server upkeep.** SSH keys only, a firewall, and automatic OS updates. Caddy handles
  HTTPS.
- **No end-to-end encryption in the first version.** It is the user's own server behind HTTPS.
  Adding it later is possible but would complicate live collaboration.
- **The app stays static.** The sync server is a separate program in the repository, not SvelteKit
  server routes. The "never add server-side logic" rule keeps applying to the app itself.
- **Every device keeps a full local copy.** Losing the server loses nothing.

**Effect on the hosting choice in section 3.** GitHub Pages cannot run a sync server. Once sync
exists, the VPS has to exist anyway, so it becomes the simpler host for the app too. Until then,
the GitHub Pages recommendation stands.

### 7.5 Two ways to build it (decision open)

**A. Record sync now, Yjs later (recommended).**

1. Add change tracking to storage: a modified time and deletion markers on every synced record.
2. Write a small Bun server with SQLite and files on disk, with push, pull and file endpoints
   behind the token.
3. Add sync to the app: push after saves, pull on open, and show sync state in the status bar.
4. Deploy on the VPS behind Caddy.
5. Later, as its own project: add Hocuspocus to the same server, move document text to Yjs as
   DR-008 describes, and add accounts and sharing.

The cost is that document text is "newest edit wins" until step 5. If the same scene is edited on
both devices before syncing, one version wins and the other is kept as a snapshot. For one person
alternating devices, that should be rare. Only the document-text part of the sync is replaced when
collaboration arrives.

**B. Yjs from the start.**

Move document text to Yjs now and run Hocuspocus as the server, so device sync and live
collaboration share one mechanism. Concurrent edits merge properly from day one. The cost is that
it changes the core editor, the data contract, export and snapshots all at once, and record sync
is still needed for everything that is not document text (binder tree, snapshots, diagrams,
files).

### 7.6 Not chosen: off-the-shelf backends

- **Dexie Cloud** fits papr's Dexie tables, but its server is proprietary and its licence bars
  hosting for others, which suits an AGPL project that users self-host badly.
  ([licence terms](https://dexie.org/cloud/server-software-license-terms),
  [pricing](https://dexie.org/cloud/pricing))
- **PocketBase** is open source and provides accounts and storage, but it is not a sync engine.
  The change tracking and merging would still have to be written in the app.

### 7.7 Next steps

1. Decide between approach A and approach B.
2. Confirm or correct the assumptions in 7.4.
3. Write the design, then fold it into the spec: a new DR and FRs in `ARCHITECTURE.md`, reworded
   NFR-07 and FR-113, a screen in `Design.md` for the sync settings, and matching updates to
   `CLAUDE.md`.
4. Build it one FR-cluster at a time.
