# Adding a channel logo

Anyone can add a missing TV channel logo here. Once it is approved, your logo
will be hosted at:

`https://logos.broadcastatlas.com/channels/<filename>`

For example: `https://logos.broadcastatlas.com/channels/BBCOne.uk.png` or
`https://logos.broadcastatlas.com/channels/France3.fr@Alpes.png`.

## Rules for logos

- **Only the channel's own current logo.** Do not upload fan art, screenshots,
  placeholders, or unrelated images.
- **File type:** PNG, JPEG, or WebP (checked by file contents, not just the file
  name). No SVG (it can carry code) and no animation (no GIF, animated PNG, or
  animated WebP).
- **Size:** at most **500 KB**, and **100 to 2,000 pixels** on each side.
- **File name:** use the channel's exact **iptv-org channel ID**, plus `@Feed`
  when a specific feed has its own logo, followed by `.png`, `.jpg`, `.jpeg`, or
  `.webp` (lowercase):
  - `BBCOne.uk.png`
  - `France3.fr@Alpes.png`
  - You can look up the channel ID in the
    [iptv-org database](https://github.com/iptv-org/database) or in
    [iptv-org's channels list](https://iptv-org.github.io/api/channels.json).

## How to add a logo on GitHub (no Git needed)

1. Sign in to GitHub (a free account is enough).
2. Open the [`channels/`](channels/) folder in this repository.
3. Click **Add file** → **Upload files**. GitHub will create your own copy of
   the repository automatically if needed.
4. Drag and drop your renamed logo file (for example `BBCOne.uk.png`) into the
   upload box.
5. Scroll to the bottom, click **Propose changes**, and then click **Create pull
   request**.
6. An automatic check runs in a few seconds and tells you if anything needs to
   be fixed. A person looks at every picture before it is merged.

## Would you rather just attach the picture?

If you do not want to make a pull request, you can
[open a logo request issue](https://github.com/GoodyGoodyGoody/tv-logos/issues/new?template=add-logo.yml),
enter the iptv-org channel ID, and attach the picture there.

## Send the new address to iptv-org

After your pull request is merged and the logo is live at
`https://logos.broadcastatlas.com/channels/<filename>`, you can submit that
address to iptv-org:

1. Open the [iptv-org database issue chooser](https://github.com/iptv-org/database/issues/new/choose).
2. Choose **Add Logo** (or **Edit Logo** to replace a broken one).
3. Enter the channel ID (and feed if any) and paste your new
   `https://logos.broadcastatlas.com/channels/<filename>` address.

## Ownership and takedowns

Logos belong to their respective owners. They are hosted here only so TV
playlists, guides, and iptv-org entries have working logo addresses; no
ownership or endorsement is claimed.

If you own a logo and want it removed, email **info@broadcastatlas.com** with
the logo address. We remove the file and block it from being re-added.
[What to write](https://broadcastatlas.com/takedown#logos).
