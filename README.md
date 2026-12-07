# Filler Badge + Canon Tab (Seanime plugin)

Makes filler episodes obvious in Seanime and lets you filter them out.

## What it does

- Prefixes filler episode titles with `[FILLER]` in the episode list
- Replaces Seanime's small brown "Filler" badge with a full-card overlay:
  - yellow wash/ring = filler episode
  - blue wash/ring = filler episode you've already watched
  - pill label on the card for filler episodes
- Adds **Canon Only** and **Fillers** filters to the episode list tabs
- Auto-fetches filler data from Seanime's own metadata provider the first time
  you open an anime, so you don't have to run **Metadata -> Fetch filler info**
  manually
- Works entirely from Seanime's built-in filler data (animefillerlist.com).
  No AniList API key, no external service.

## Install (normal way)

1. In Seanime, open **Extensions**.
2. Choose **Install from URL** (or the equivalent import/from-URL option).
3. Paste this manifest URL:

```
https://raw.githubusercontent.com/ItsDrnk/seanime-filler-badge/main/filler-badge.json
```

4. Approve the permission prompt (network access to `127.0.0.1` / `localhost`,
   used only to call your own Seanime server for filler data).

Seanime downloads the plugin code from the same repo, so future updates are
picked up from this manifest.

## Install (manual / dev)

1. Download `filler-badge.ts` somewhere permanent.
2. Download `filler-badge.json` and change:
   - `"payloadURI"` to the absolute path of the `.ts` file (forward slashes)
   - add `"isDevelopment": true`
3. Put the JSON in your Seanime **extensions** folder:
   - Windows: `%APPDATA%\Seanime\extensions\`
   - Otherwise: the `extensions` folder inside Seanime's data directory
4. Restart Seanime, or reload extensions.

## Configuration

Two constants near the top of the UI block in `filler-badge.ts`:

- `AUTO_FETCH_FILLER` (`true` by default) - fetch filler data when a new anime
  is opened. Costs roughly one AniList request per anime you haven't seen yet.
  Set to `false` to disable and use the manual metadata step instead.
- `SEANIME_SERVER` - `http://127.0.0.1:43211` by default. If you changed
  `server.port` in Seanime's `config.toml`, update this to match, otherwise the
  automatic filler fetch silently does nothing (badges still appear for anime
  that already have filler data cached).

## Updating

1. Edit `filler-badge.ts`
2. Bump `version` in `filler-badge.json`
3. Commit and push

Users reinstall from the manifest URL to pick up the new version.

## Notes

- Seanime's extension ID must be unique; this plugin uses `filler-badge`, and
  the manifest filename matches it (`filler-badge.json`).
- The plugin talks only to your local Seanime instance. It sends no data
  anywhere else.
