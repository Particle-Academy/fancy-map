# Changelog

Notable changes to `@particle-academy/fancy-map`.

**BREAKING** marks anything that can stop working on upgrade. This package is
pre-1.0, so breaking changes land in MINOR releases — read those entries before
upgrading.

> Entries below **1.0** were reconstructed from git history when this file was
> introduced, so they summarise commit subjects rather than consumer impact.
> Everything from the next release onward is written by hand, in the same commit
> as the change.

---

## [Unreleased]

## [0.3.0] - 2026-12-23

### Added

- **Map pins follow the kit's theme on both engines.** Set `--fancy-map-pin`
  (falls back to `--fancy-p-info-600`), `--fancy-map-pin-on` (border and icon)
  or `--fancy-map-pin-selected` (falls back to `--fancy-focus`). A marker's own
  `color` still wins, and with no token set the pins look as they did.
  Google paints on a canvas, so its pins read the tokens when they are drawn:
  after switching theme at run time, update the markers to repaint them.

### Fixed

- Setting `--fancy-map-pin` on the page had no effect with Leaflet, because each
  pin without a `color` set the default blue on itself.
- **Leaflet: a `view`, `fitTo`, `follow` or handle call that arrived while the map
  was still zooming was dropped.** It is now where the map ends up, and the
  camera in between is no longer reported to `onViewChange`.
- **Leaflet: in a hidden tab, where browsers stop animating, an animated camera
  change waited until the tab was shown.** Changes there are now made at once and
  reported, and a change under way when the tab is hidden is finished then.
- **Leaflet: unmounting the map during a zoom threw an uncaught error**
  (`reading '_leaflet_pos'`) a moment later.
- **Changing a marker's `label` did nothing after the marker was added.** The
  title and Leaflet's hover label now follow it, including when a label is added
  or removed. Google's title follows it too.
- **Giving a moved map another `provider` started the new engine at the first
  view** and left it there. It starts at the current view, markers and selection.
- **A blank map with "Map container is already initialized"** when a provider was
  replaced, or React StrictMode remounted the map, before Leaflet had loaded, in
  bundles that keep Leaflet in the same file. Providers get a new optional
  `signal` in `mount(host, opts)`. If you wrote your own, call
  `opts.signal?.throwIfAborted()` once your engine has loaded; without it, it
  behaves as before.

### Changed

- CI: re-pin org third-party allowlist to 0d0ec2d (renewed freshness overrides). No consumer action.

- **CI: the lab-certificate gate verifies against the lab's rotated key list.**
  The lab's first signing key is retired: certificates it already issued still
  verify, and nothing new it signs ever can. Consumers do nothing.

- **Releases need a lab-run certificate.** `publish.yml` gains a read-only
  `lab-certificate` job that every publishing job needs: a tag is published only
  when the fancy-labs lab has certified that exact version and commit. Consumers
  do nothing; this changes how releases are cut, not what the package does.
- Rebranded the display name to Fancy Dev Kit (README and package description). Package names, the npm scope, URLs and the `fancy-ui` MCP id are unchanged.
- **Docs:** `AGENTS.md` added: the guide to using this package (install, its entries on the Fancy MCP catalog server, API essentials, traps), and it ships in the package. `CONTRIBUTING.md` added for the contributor notes, with `CLAUDE.md` as a symlink to it. The README points to the MCP server and to `AGENTS.md`. No code changed; nothing to do.
- CI: re-pin org third-party allowlist to 2614224

### Fixed

- **`CHANGELOG.md` is now in the published tarball.** `files` did not whitelist it, so npm never shipped it — and this package puts breaking changes in MINOR releases and tells you in the README to read the entry before taking one. The instruction existed for the author, who has the file, and not for the consumer, who is the only one being instructed. Nothing for you to do; the file simply arrives from this release on.

### Security

- `source-map-js` is pinned forward to `^1.2.2` via `overrides`. Versions up to
  1.2.1 allow an event-loop denial of service through indexed source-map section
  offsets, and it arrives here transitively through the build toolchain.
  **Nothing for a consumer to do, and no runtime change**: an npm package does
  not ship a lockfile, so this governs builds OF this repo, not anything
  installed FROM it. Recorded rather than left silent because the override it
  sits beside — `shell-quote` `^1.9.0`, added for an earlier advisory — was
  carried with no note of why, and had drifted back inside the vulnerable range
  before anyone looked.

## 0.2.1 — 2026-08-18

### Added

- **Say so when Leaflet's stylesheet is missing.** `leaflet/dist/leaflet.css`
  has always been the consumer's to import (the README says so), but forgetting
  it fails silently and in a way that reads as a completely different bug: tiles
  are still fetched and painted, so a map-shaped thing appears. What actually
  went wrong is that `.leaflet-tile { position: absolute }` never applied, so
  every tile lays out in normal flow and stacks 256px apart. The tile transforms
  are all *correct*, which is exactly what makes it look like broken geometry
  rather than broken CSS.

  That misdiagnosis is not hypothetical — it cost the showcase a held-back map
  screen, filed as a stale-container-measurement bug that did not exist.

  `leafletProvider()` now checks once per page at mount and, if the stylesheet
  is absent, logs an error naming the exact import. `leafletStylesheetMissing()`
  is exported from `@particle-academy/fancy-map/leaflet` if you want to assert
  it yourself.

  **Nothing to do on upgrade** — if your map already renders, the check is
  silent. If it fires, it is telling you about a bug you already had.

## 0.2.0 — 2026-08-07

### Changed

- **BREAKING — Node 22 is no longer supported.** `engines.node` moves from `>=22` to `>=22`.

  **What you must do:** on Node 22 or newer, nothing. Note npm only *warns* on an `engines` mismatch while **pnpm fails the install**, so this surfaces differently depending on your package manager. Node 18 is end-of-life and 20 is maintenance-only.

- **BREAKING — React 18 is no longer supported.** `peerDependencies.react` / `react-dom` are now `^19.0.0`.

  **What you must do:** on React 19, nothing. On React 18, stay on the previous release, or upgrade your app to 19 first.

  React 18 support was a claim nothing tested — every build and test in this package ran against 19, so the 18 half of the old range was never executed. An untested compatibility claim is worse than an absent one, because it reads as support.

### Why

These are the kit 0.5 platform floors, applied across every package at once so a consumer never has to resolve a mix. **No API changed, nothing was removed, nothing was renamed** — only what the package requires.

## 0.1.2 — 2026-07-07

- Maintenance only (2 internal commits).

## 0.1.1 — 2026-07-07

### Fixed

- **google:** target @googlemaps/js-api-loader v2 functional API (setOptions + importLibrary)

## 0.1.0 — 2026-07-07

### Added

- fancy-map 0.1.0 — engine-agnostic Map (OSM/Leaflet + Google), live tracking, Human+ ready
