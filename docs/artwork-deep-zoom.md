# Artwork Deep Zoom — staged implementation

Status: foundation only, not enabled in the storefront or Admin. Based on PR #24 (new artwork editor). No database, live uploads or dependencies changed.

## Goal
Accept a high-resolution photograph; keep only derived assets after a successful durable save. Preserve artwork proportions, orientation and colour appearance. Download only a thumbnail or detail image initially, and visible high-resolution tiles on demand. No artificial upscaling. The artist retains originals independently.

The new server module prepares private WebP thumbnails (480 px), detail images (1800 px) and a DZI pyramid (up to 6000 px, 512 px tiles with overlap) from a bounded in-memory raster upload. It checks all expected tile files and total derived size, removes failed staging output, and does not persist the source upload. These limits and quality values are initial candidates, not benchmarks or a guarantee of savings. A source may be smaller than its derived pyramid.

## Remaining integration before merge
- [ ] Inspect browser compression and API JSON size limits. Use a dedicated authenticated, same-origin, bounded binary upload path; do not inflate entire originals into Base64 JSON or store them in SQLite. Protect against CSRF, decompression bombs, concurrent memory/disk exhaustion; implement bounded queue, quotas, abandoned staging cleanup and Studio/preview isolation.
- [ ] Tie private bundle IDs to product image identity/revision, not just mutable index. Preserve product_images legacy records, mainImageIndex, existing URLs, duplication, reordering and replacement semantics. Atomically commit references only after verified files are durable; on failure leave previous images intact. Back up SQLite plus referenced media coherently; rollback and garbage collection must be reference-safe. Existing photos remain unchanged unless an explicit new upload succeeds. No deletion of artist's local originals.
- [ ] Serve manifest/tiles through visibility-checked routes, never static public staging directories. Check hidden/auth/preview before conditional cache hits. Validate indices, revision, level and tile coordinates. Correct MIME, nosniff, TDM policy, cache versioning and scraping limits. Tiles can be reconstructed; no promise of copy prevention.
- [ ] Audit OpenSeadragon package/license/lockfile and add local lazy-loaded viewer, no CDN. Use DZI WebP, fit without crop, keyboard and touch pinch/pan, reduced motion, fallback to current lightbox on missing pyramid or failure. Do not fetch tiles until zoom opens. Preserve dark/light Atelier and bilingual copy.
- [ ] Admin upload progress, explicit errors/retry, ordinary legacy image fallback, no need to re-upload existing images; show actual dimensions and derived bytes. Keep title/description editor and shipping disclosure from #24.
- [ ] Test malformed/oversize input, multipage, EXIF orientation, wide/portrait/square, colour reference samples, full pyramid edges, failed write/rollback, concurrent uploads, hidden/archived, cache revocation limits, reorder/duplicate/delete, old DB and coherent backup restore.
- [ ] Measure storage, upload peak RSS, processing latency, cold/warm network bytes, mobile/desktop zoom and colour fidelity on synthetic high-detail images; verify actual Debian sharp build supports tile output. Compare JPEG vs WebP if colour/texture warrants it.
- [ ] Run audit, locked installs, server/client tests/build and safe functional web preview at the established Bancarella preview address with synthetic data. No live payments, customer data or live deploy. Explicit approval before merge/deploy.

Technical references checked 2026-12-14 (documentation publication dates unspecified): https://sharp.pixelplumbing.com/api-output/#tile and https://openseadragon.github.io/examples/tilesource-dzi/.
