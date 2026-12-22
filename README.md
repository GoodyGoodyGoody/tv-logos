# Fix my logos

If your playlist or TV guide has broken Imgur logos, replace
`https://i.imgur.com/` with `https://logos.broadcastatlas.com/imgur/`.
Keep the file name exactly as it is, including capital letters and extension.
In your player, load the saved, fixed file. Keep your original as a backup.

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
Being filled: **21,576 / 23,437 (92.05%)** of Imgur logos not known to be unavailable; 24 confirmed missing, 0 taken down, 2 unsupported URLs excluded (see [unsupported.json](unsupported.json)). Unchecked URLs count toward the target. Announced only at 95% coverage.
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
and hosts new community-added logos under `channels/`.
Full-size originals are copied byte-for-byte, without resizing or re-encoding.

Seeded from stored originals and maintained twice daily (03:41 and 15:41 UTC) on GitHub's servers by
[Broadcast Atlas](https://broadcastatlas.com). The workflow reads iptv-org's
public logos and channels lists. It fetches at most 1,000 missing files per run,
at most one request per second, stops on 429 with a persisted cooldown, and
retries confirmed 404/410 removals at most weekly. It never changes `channels/`
and never deletes or re-adds a taken-down file. Unchecked URLs count toward the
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
- Community-added channel logos: `https://logos.broadcastatlas.com/channels/`
- Search page: `https://logos.broadcastatlas.com/`
- GitHub raw prefix: `https://raw.githubusercontent.com/GoodyGoodyGoody/tv-logos/main/imgur/`
- [index.csv](index.csv): source address, filename, detected format, original
  dimensions when available (blank for fetched originals), byte count, SHA256,
  iptv-org channel identifiers, names and countries.
  Multiple values are separated by ` | `; CSV fields are quoted. Labels that start
  with spreadsheet formula characters have a leading apostrophe for safe viewing.
- [manifest.json](manifest.json): the same Imgur records plus community `channels/` logos as JSON, without spreadsheet escaping.

The old `https://goodygoodygoody.github.io/tv-logos/` address forwards here for now.

The `logos.broadcastatlas.com` address works for every file in the index. GitHub Pages allows a
[published site up to 1 GB](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits);
our sync refuses an export above 980 MB before publication, including `channels/`, the page,
and index files. Near the limit, a run saves the originals that fit in its own
order, then stops fetching and leaves the rest pending. Its result reports
the remaining MB; below 20 MB it prints a warning and still succeeds.
Logos are never resized or re-encoded. Pages also has a soft bandwidth limit of 100 GB/month; this is
a community mirror, without a service guarantee. jsDelivr's
[package limits](https://www.jsdelivr.com/documentation) make it unsuitable as
the default prefix for a large, growing collection. GitHub Pages needs no build
service or database: publish `main` from `/`, with the included `.nojekyll` file.

## Owners and takedowns

Logos are trademarks of their respective owners. They are hosted only so
existing references and iptv-org entries keep working; no ownership or endorsement is claimed.
Please send takedown requests to **info@broadcastatlas.com**, identifying the
logo address (Imgur or `logos.broadcastatlas.com/channels/...`). We honor requests
by removing the file and listing its path in [takedowns.json](takedowns.json),
which permanently prevents re-adding.
No requester details are published. Old Git history and third-party caches may
retain copies; contact us if removal from those is also needed.
