/* No services, analytics or framework. Public metadata stays in the browser. */
"use strict";
const input = document.querySelector("#search");
const statusLine = document.querySelector("#status");
const results = document.querySelector("#results");
const fold = (value) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
let channels = [];
function render() {
  const query = fold(input.value.trim());
  const found = query ? channels.filter(row => row.search.includes(query)) : [];
  statusLine.textContent = query ? `${found.length} matching logos${found.length > 50 ? "; showing the first 50. Narrow your search." : "."}` : `${channels.length} logos. Enter a channel name to begin.`;
  results.replaceChildren();
  for (const row of found.slice(0, 50)) {
    const li = document.createElement("li");
    const img = document.createElement("img");
    img.src = row.url; img.alt = ""; img.loading = "lazy";
    const title = document.createElement("strong");
    title.textContent = row.channel_names.join(" / ") || row.file;
    const detail = document.createElement("small");
    detail.textContent = `${row.countries.join(" / ")} · ${row.channel_ids.join(" / ")}`;
    const link = document.createElement("a");
    link.href = row.url; link.textContent = row.url;
    const button = document.createElement("button");
    button.type = "button"; button.textContent = "Copy logo URL";
    button.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(row.url); button.textContent = "Copied"; }
      catch { button.textContent = "Select and copy the address above"; }
    });
    li.append(img, title, detail, link, document.createElement("br"), button);
    results.append(li);
  }
}
input.addEventListener("input", render);
fetch("manifest.json").then(response => {
  if (!response.ok) throw new Error("Index unavailable");
  return response.json();
}).then(manifest => {
  const coverage = manifest.coverage;
  const line = document.querySelector("#coverage");
  if (line) line.textContent = coverage && coverage.percent != null ?
    `${coverage.status === "ready" ? "Coverage" : "Being filled"}: ${coverage.mirrored} mirrored, ${coverage.percent}% coverage. ${coverage.missing ?? 0} confirmed missing. ${coverage.unsupported ?? 0} unsupported URLs excluded (unsupported.json). Announced only at 95%.` :
    "Being filled. Coverage awaits the next catalog refresh.";
  const combined = [...(manifest.entries || []), ...(manifest.channels || []), ...(manifest.channels_other || [])];
  channels = combined.map(row => ({ ...row,
    channel_ids: row.channel_ids || (row.channel_id ? [row.channel_id] : []),
    url: new URL(row.file, location.href).href,
    search: fold([...(row.channel_names || []), ...(row.countries || []), ...(row.channel_ids || []), row.channel_id || "", row.feed || "", row.file].join(" ")),
  }));
  input.disabled = false; render();
}).catch(() => { statusLine.textContent = "The index could not be loaded. Please try again later, or download index.csv."; });
