# Fix my logos

The easiest way to repair broken Imgur logos in an M3U playlist or XMLTV TV guide
(`.xml` or `.xml.gz`) is **[Fix my logos on Broadcast Atlas](https://broadcastatlas.com/fix-logos)**.
Everything runs in your browser without commands or uploading your file, and it can
also fill in missing logos by channel ID.

Broadcast Atlas uses this public collection in the same way as other users.
To change its logo, fix the picture here first. The site takes published changes
the next morning and serves its own saved copy, including a small version.
Human-made pictures in `made/<channel ID>[@<feed>].png` are a last choice after
`channels/` and `imgur/`; the daily public manifest indexes them too.

### Or use terminal commands

If you prefer the command line, replace `https://i.imgur.com/` with
`https://logos.broadcastatlas.com/imgur/`. Keep the file name exactly as it is,
including capital letters and extension. In your player, load the saved, fixed
file and keep your original as a backup.

On macOS, Linux, or Windows with Git Bash, these commands make a new copy
of an M3U playlist or XMLTV guide you already downloaded:

```sh
sed 's|https://i.imgur.com/|https://logos.broadcastatlas.com/imgur/|g' playlist.m3u > playlist-fixed.m3u
sed 's|https://i.imgur.com/|https://logos.broadcastatlas.com/imgur/|g' guide.xml > guide-fixed.xml
```

Change the input file name if yours is different. Extract `.gz` guide files
before using these commands. They replace only that exact HTTPS prefix; they
do not download anything or change stream addresses. A removed or not-yet-mirrored
logo cannot be repaired by replacing its prefix.

You can also [search by channel name or country and copy a logo address](https://logos.broadcastatlas.com/).
[Broadcast Atlas](https://broadcastatlas.com)'s own playlists already serve working logos.

<!-- coverage:start -->
Coverage: **22,754 / 22,755 (99.99%)** of Imgur logos not known to be unavailable; 20 confirmed missing, 0 taken down, 2 unsupported URLs excluded (see [unsupported.json](unsupported.json)). Unchecked URLs count toward the target. Announced only at 95% coverage.
<!-- coverage:end -->

## Add a new channel logo

Anyone can add a missing channel logo to `channels/` with a pull request — no
Git needed, right on GitHub's website. See [CONTRIBUTING.md](CONTRIBUTING.md)
for the step-by-step guide, or
[attach the picture in an issue](https://github.com/GoodyGoodyGoody/tv-logos/issues/new?template=add-logo.yml).

- Files are named by iptv-org channel ID (plus `@Feed` when needed), for
  example `channels/BBCOne.uk.png` or `channels/France3.fr@Alpes.png`.
- Live address: `https://logos.broadcastatlas.com/channels/<name>`.
- Rules: PNG, JPEG, or WebP (checked by file contents), at most 500 KB,
  100 to 2,000 pixels a side, no SVG and no animation, and only the channel's
  own current logo.

## Why this exists

Imgur has blocked UK users since September 30, 2025. This mirrors the original
channel logos referenced by iptv-org so existing references can keep working,
and hosts channel logos under `channels/` (by iptv-org ID and optional `@Feed`)
and `channels-other/` (for TV channels without an iptv-org ID).
To stay comfortably below GitHub Pages' 1 GB limit, large pictures in `imgur/`
may be losslessly repacked without changing a single pixel (checked
pixel-for-pixel); file names stay the same, and any picture that does not get
smaller stays as it is.

Seeded from stored originals and maintained twice daily (03:41 and 15:41 UTC) on GitHub's servers by
[Broadcast Atlas](https://broadcastatlas.com). The workflow reads iptv-org's
public logos and channels lists. It fetches at most 1,000 missing files per run
(both Imgur logos into `imgur/` and non-Imgur channel logos into `channels/`),
at most one request per second, backs off on 429 with a persisted cooldown, and
retries confirmed 404/410 removals at most weekly. It never changes a picture
that a person added or fixed in `channels/`, and never deletes or re-adds a
taken-down or removed file. Unchecked URLs count toward the
Imgur coverage target; only recent confirmed removals are excluded. Names and
countries are retained in the index.
Malformed Imgur addresses are skipped and listed in [unsupported.json](unsupported.json),
with their count shown above; they are excluded from the coverage target.
Only the default GitHub workflow token is used. The website
and its players do not depend on this repository. Old mirrored files stay here
even if iptv-org changes its references. The repository may be transferred to
iptv-org later; a transfer would require arranging redirects and checking the
published address before changing any links.

## Addresses and index

- Mirrored Imgur logos: `https://logos.broadcastatlas.com/imgur/`
- Channel logos (iptv-org ID): `https://logos.broadcastatlas.com/channels/`
- Channel logos (other TV channels): `https://logos.broadcastatlas.com/channels-other/`
- Search page: `https://logos.broadcastatlas.com/`
- GitHub raw prefix: `https://raw.githubusercontent.com/GoodyGoodyGoody/tv-logos/main/imgur/`
- [index.csv](index.csv): source address, filename, detected format, original
  dimensions when available (blank for fetched originals), byte count, SHA256,
  iptv-org channel identifiers, names and countries.
  Multiple values are separated by ` | `; CSV fields are quoted. Labels that start
  with spreadsheet formula characters have a leading apostrophe for safe viewing.
- [channels.csv](channels.csv): `channels/` and `channels-other/` logos with
  channel ID, feed, names, countries, byte count, SHA256, source address
  (`source_url`), and origin (`from the station` or `sent in`).
- [manifest.json](manifest.json): the same Imgur, `channels/`, and
  `channels-other/` records as JSON, without spreadsheet escaping.

The old `https://goodygoodygoody.github.io/tv-logos/` address forwards here for now.

The `logos.broadcastatlas.com` address works for every file in the index. GitHub Pages allows a
[published site up to 1 GB](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits);
our sync refuses an export above 980 MB before publication, including `channels/`, `channels-other/`, the page,
and index files. To make sure people's additions and fixes always fit, the automatic daily job stops adding new
logos once the collection is within 40 MB of the 980 MB limit (at 940 MB), says so in the run's output, and
leaves the rest pending. Its result reports the remaining MB; below 20 MB it prints a warning and still succeeds.
Pictures in `imgur/` are never resized or lossily re-encoded; lossless repacking
changes zero pixels. Pages also has a soft bandwidth limit of 100 GB/month; this is
a community mirror, without a service guarantee. jsDelivr's
[package limits](https://www.jsdelivr.com/documentation) make it unsuitable as
the default prefix for a large, growing collection. GitHub Pages needs no build
service or database: publish `main` from `/`, with the included `.nojekyll` file.

## Owners and takedowns

Logos are trademarks of their respective owners. They are hosted only so
existing references and iptv-org entries keep working; no ownership or endorsement is claimed.
Please send takedown requests to **info@broadcastatlas.com**, identifying the
logo address (Imgur or `logos.broadcastatlas.com/channels/...`);
[what to write is on Broadcast Atlas](https://broadcastatlas.com/takedown#logos). We honor requests
by removing the file and listing its path in [takedowns.json](takedowns.json),
which permanently prevents re-adding.
No requester details are published. Old Git history and third-party caches may
retain copies; contact us if removal from those is also needed.
