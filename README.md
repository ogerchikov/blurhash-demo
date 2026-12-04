# blurhash-demo

A browser-based demo that compares multiple image placeholder techniques side by side:

- BlurHash
- ThumbHash
- Blur-up LQIP
- Inline AVIF
- Color placeholder
- Shimmer placeholder

The demo supports per-image comparison rows, basic benchmark metrics,
and a separate demo of the proposed native image-preview API.

## Project Structure

- `index.html`: Main comparison page with interactive cards and per-image rows table.
- `app.js`: Runtime logic for placeholder generation, manifest loading, row selection, and benchmarks.
- `base.css`: Shared page, typography, and utility-link styles.
- `styles.css`: Main comparison styles.
- `gallery.css`: Grid and single-image gallery styles.
- `native-image-preview.html`: Native `previewsrc` / `HTMLImageElement.previewSrc` API demo.
- `native-image-preview.js`: Demo setup, implementation status, and final-image reload behavior.
- `single-image-preview.html`: Single-image gallery with previous and next controls.
- `single-image-preview.js`: Single-image navigation and preview playback.
- `bing-image-search.html`: Bing-inspired search results and image-detail preview demo.
- `bing-image-search.js`: Search filtering, detail navigation, and thumbnail-to-original handoff.
- `bing-image-search.css`: Responsive search results and detail-view styling.
- `progressive-images/`: Checked-in progressive JPEG, PNG, AVIF, and JPEG XL gallery assets.
- `scripts/generate-progressive-demo-assets.mjs`: Regenerates the static progressive gallery assets.
- `scripts/setup-image-encoders.mjs`: Installs verified project-local AVIF and JPEG XL encoders.
- `benchmark.html`: Isolated `previewsrc` + `src` versus progressive-image benchmark.
- `benchmark.js`: Sequential clean-pass timing and structured result collection.
- `scripts/generate-benchmark-assets.mjs`: Generates the selectable codec matrix.
- `scripts/benchmark-server.mjs`: Static server with deterministic rate-limited image streaming.
- `scripts/run-benchmark.mjs`: Fresh-browser-context clean and visual benchmark runner.
- `image-preview-demo-support.js`: Shared native detection and conditional polyfill loading.
- `image-preview-polyfill.js`: Fallback implementation loaded only when the native API is unavailable.
- `image-preview-v2.html`, `image-preview-v2.js`, `image-preview-v2.css`: Separate revised-proposal gallery.
- `image-preview-v2-polyfill.js`: Typed `preview` attribute core approximation.
- `image-preview-styling-polyfill.js`: Independent exploratory CSS-parts and phase-selector approximation.
- `image-preview-styling-adapter.js`: Explicit bridge between the two independent polyfills.
- `image-preview-v2-styling.js`: Demo-only styling controls and styling setup, separate from preview setup.
- `image-preview-v2-worker.js`: Demo-scoped simulated image-response latency for visible playback.
- `photos.json`: Precomputed manifest consumed by the app.
- `scripts/precompute-placeholders.mjs`: Node precompute script for generating `photos.json`.
- `images/`: Source images used by the demo.
- `scripts/generate-large-demo-images.mjs`: Regenerates three recognizable 6000x4000, ~10 MiB JPEG stress-test images.

## What The Main Page Shows

### Top Comparison Cards

Six techniques are rendered with synchronized replay:

- BlurHash
- ThumbHash
- Blur-up LQIP
- Inline AVIF
- Color placeholder
- Shimmer placeholder

Each card displays metrics:

- Payload
- Decode time
- First paint time
- Main-thread blocking estimate
- Similarity score (placeholder vs source)
- Time when full image is shown

### Per-Image Rows Table

The section below the cards renders one row per image found in `./images` (or from `photos.json` fallback):

- Original image
- BlurHash preview
- ThumbHash preview
- LQIP preview
- AVIF preview
- Color preview
- Shimmer preview
- Benchmarks at a glance (first paint, block estimate, similarity)

Rows are clickable: selecting a row updates the top comparison cards to that image.

## Data Source

The app requires `photos.json` and uses its `images` records for image discovery and placeholder values.
Both comparison pages validate the complete manifest at startup and report the exact invalid field before rendering data.

## Running The Demo

Serve the folder using any static web server, then open `index.html`.

Examples:

```powershell
# From repo root
npx serve .
```

or

```powershell
python -m http.server 8080
```

Then navigate to the local URL shown by your server.

### Bing-style Image Search Demo

Open `bing-image-search.html` for a search-results experience modeled after Bing Images. Selecting
a result opens an image detail surface with three selectable views. **Current Bing** displays the
image's dominant color until the original loads. **Proposed** supplies the image's BlurHash through
`Image.previewSrc`, using the native API or its polyfill, and replaces it with the original image.
A third view supplies the exact low-resolution thumbnail clicked on the results page through
`Image.previewSrc`. A configurable delay makes all loading states easy to inspect locally. Use
**Replay** to repeat the handoff, arrow keys or the on-screen controls to browse results, and Escape
to return to the results grid. The results grid also switches between dominant-color loading and
BlurHash through `Image.previewSrc`; **Animate preview handoff** enables or disables transitions
for both the landing page and detail viewer. **Replay loading** repeats the selected landing-page
strategy with fresh thumbnail requests.

### Native Image Preview Gallery

Open `native-image-preview.html` for a responsive gallery of every image listed in `photos.json`.
Each card preserves the photo dimensions from the manifest and uses a real `<img>` with
`previewsrc`. A labeled selector applies one preview format to the entire gallery:

- BlurHash using `data:image/blurhash,...`
- ThumbHash using `data:image/thumbhash;base64,...`
- LQIP / blur-up using the manifest's inline image data URL
- Inline AVIF using the manifest's AVIF preview data URL

Changing the format automatically replays the gallery, and **Replay loading** repeats the selected
preview by fetching the original image URL with reload cache semantics and displaying the response
through a temporary object URL. This keeps replay requests fresh without modifying the image URL.
The initial load assigns `previewsrc` and `src` together, as a production page would. The page
prefers a native `HTMLImageElement.previewSrc` implementation and loads
`image-preview-polyfill.js` only when the native API is absent.

The preview-engine badge reports **Native API** when `previewSrc` exists at page startup and
**Polyfill** otherwise. Support is checked before the fallback can install its own `previewSrc`
property. When the polyfill is active, the **Polyfill transition** checkbox toggles its opt-in
`ImagePreviewPolyfill.transitionsEnabled` flag and replays the gallery. The gallery app owns its
optional blur treatment entirely in CSS. It uses the transition scope already exposed by the
polyfill, adds `image-preview-loading` before assigning `previewsrc` and `src`, and removes that
class when the final image loads. It also applies `filter: blur(...)` to
`::view-transition-old(*)`. Its app-owned animation is appended to the polyfill's default fade
and blend animations, moving the old snapshot from blurred at `scale(1.04)` to sharp at
`scale(1)` while the new final-image snapshot appears. No blur behavior or application-specific
state is added to the polyfill. When polyfill transitions are disabled, the final image's `load`
handler keeps the existing `<img>` blurred for a committed frame, then removes the loading state
on the following frame. CSS transitions its `filter` and `transform` to the sharp, unscaled state.
This fallback creates no additional DOM elements.

The same selector also provides **Progressive JPEG**, **Adam7 interlaced PNG**,
**Progressive AVIF**, and **Progressive JPEG XL** modes. These
modes load one checked-in file directly, without `previewsrc`, blur, transitions, or an
intermediate blob fetch, allowing the browser to paint incremental scans or passes when its
network delivery and decoder support them. Replay uses a unique query parameter so GitHub Pages
can serve the static file while bypassing the browser's prior image entry. AVIF and JPEG XL
remain selectable when a browser cannot decode them so the gallery reports that compatibility
failure explicitly instead of substituting another codec.

Open `single-image-preview.html` for the same preview-format and transition controls with one
photo displayed at a time. Use **Previous** and **Next** to browse the manifest; the controls are
disabled at the beginning and end of the list.

### Revised `Image.preview` Gallery

Open `image-preview-v2.html` for a separate copy of the gallery following the revised
[Image Preview explainer](https://github.com/MicrosoftEdge/MSEdgeExplainers/pull/1436),
using the local explainer supplied for this change as its source. Existing `previewSrc`
polyfills, galleries, search demos, and benchmarks retain their original behavior.

The new core module, `image-preview-v2-polyfill.js`, installs string-reflecting `preview`
properties on `<img>` and `<source>` only when native `Image.preview`
is absent. It accepts explicit `url("...")` values, self-contained literal colors, and
illustrative `blurhash("...")` / `thumbhash("...")` bindings. Bare URLs and style-dependent
colors are not interpreted as previews. Compact bindings remain exploratory, not standardized.
Hash decoding reuses `image-hash-utils.js` and its existing CDN imports.
Color support includes named/hex colors and non-nested RGB, HSL, HWB, Lab/LCH,
OKLab/OKLCH, and `color(...)` functions; nested color expressions are not implemented.

Only the single `preview` value is supported; preview candidate lists are not implemented.
`<picture>` previews belong to the selected source;
a source without a preview never inherits the `<img>` declaration. Lazy previews wait for
viewport intersection. Superseded work is discarded, final-image failures clear previews,
and changing preview declarations after the final image loads does not hide that image.
Preview-only replacements retain the displayed preview while its replacement loads.

The optional `image-preview-styling-polyfill.js` module is separate from the core. The gallery
authors the explainer's `::image-group`, `::image-placeholder`, `::preview`, `::image`, and
`:image-phase(...)` syntax in `<style type="text/image-preview-css">`. Its explicit
`installImagePreviewStyles()` function translates these selectors, and
`styleImagePreview(image)` opts an image into decorative, accessibility-hidden overlay
parts inside a dedicated positioned frame. Simple selectors with a terminal part are
supported; this is not a general CSS parser or automatic stylesheet rewriter. The phase
attribute and subscription helpers are polyfill plumbing, not additions to the proposed API.
Neither polyfill imports the other. The preview module owns attribute reflection,
candidate selection, fetching, hash decoding, and its unstyled rendering fallback.
The styling module owns painting parts, CSS translation, decoding-aware crossfades,
and waiting/image phases based on ordinary image events when used alone.
`image-preview-styling-adapter.js` is the only module that connects preview lifecycle
notifications to the styling renderer; the demo explicitly opts into that bridge.
Demo styling controls live in `image-preview-v2-styling.js`, while preview values,
source assignment, and gallery playback remain in `image-preview-v2.js`.

Use the preview attribute polyfill alone by importing `image-preview-v2-polyfill.js`.
Use styling alone without installing any preview properties:

```js
import {
  installImagePreviewStyles,
  styleImagePreview,
} from "./image-preview-styling-polyfill.js";

installImagePreviewStyles();
styleImagePreview(image); // Dedicated positioned frame required.
```

To combine them, opt into the adapter explicitly:

```js
import { connectImagePreviewStyling } from "./image-preview-styling-adapter.js";

styleImagePreview(image, { connectPreview: connectImagePreviewStyling });
```

An additional transparent compositing wrapper isolates the real image and decorative
parts together, preventing `plus-lighter` from washing out the image against the frame's
background.
Waiting decoration also works with no preview. CSS owns blur and transitions, including
`prefers-reduced-motion`; the core does not install animations or View Transitions.
Phase changes crossfade over 400 ms with matching linear opacity transitions: waiting
decoration fades into a ready preview, and that preview fades into the final image.
For `decoding="async"` images, the styling approximation waits for `decode()` before
starting the final-image fade, retaining outgoing content so the animation is not
consumed while image pixels are still unavailable. This is styling-polyfill behavior,
not a change to the core proposal's native presentation timing.
Without a preview, waiting decoration fades directly into the final image. Outgoing
parts remain rendered through their discrete-display transition, then release their
preview content. Unavailable stages are skipped rather than delaying the final image;
errors show native fallback immediately. Disabled transitions and reduced-motion
preferences make the handoff immediate.
The controls independently toggle styling, preview blur, and transitions. The gallery
defaults to a clearly labeled **800 ms demo response delay** so fast local images do not
finish before an intermediate phase is painted. **None - normal loading** disables this
simulation; **1500 ms** leaves more time to inspect previews. A worker scoped specifically
to `image-preview-v2.html` delays only that demo's explicitly marked source-image requests,
leaving their real `<img>` URLs and events intact. It does not cache resources or change the
core polyfill's lifecycle. Delay requires localhost or HTTPS and service-worker support;
unavailable delivery simulation is reported visibly and normal loading remains available.
The transition status also reports when reduced-motion preferences suppress animation.
Progressive modes continue to load checked-in files directly with no preview styling or
simulated delay. Browser network throttling remains available for realistic network experiments.

**Approximation limits:** JavaScript cannot observe the browser's first native progressive
presentation decision. The polyfill therefore hands off on `load`, not at the core proposal's
potentially earlier progressive presentation threshold. It does not implement `image-reveal`.
CSS internal painting parts are simulated with sibling DOM overlays, not real pseudo-elements;
native isolated alpha blending, arbitrary host layout/padding, and exact outgoing-content
retention cannot be reproduced. Reserve image dimensions, use a dedicated positioned frame,
and keep clipping on that frame. The core-only path uses CSS `content` for preview rendering,
which can affect intrinsic sizing if space is not reserved.

`<picture>` selection is best-effort: while `currentSrc` is unavailable, the module recognizes
untyped sources and common JPEG/PNG/GIF/WebP/SVG MIME types. For other types it skips previews
unless the browser's `currentSrc` identifies that branch. Identical URLs across branches with
unsupported or ambiguous types cannot be reliably disambiguated in script. Intersection
eligibility also approximates the browser's private lazy-loading threshold. For source
replacement, this implementation permits the new preview to replace retained old content;
the explainer leaves that policy open. The combined CSS approximation is disabled in this
demo on native `Image.preview` browsers because the native core exposes no preview
lifecycle; standalone waiting/image styling does not require the preview API.

Browser coverage for the second implementation can be run with:

```powershell
npm run test:preview-v2
```

It uses the existing Playwright dependency and requires an installed Chromium
(`npx playwright install chromium` if missing).

On Windows x64, install the pinned project-local encoders and regenerate the checked-in
progressive gallery files after changing source images:

```powershell
npm run tools:setup-image-encoders
npm run demo:generate-progressive
```

The setup script verifies the release SHA-256 digests before extracting libavif 1.4.2 and libjxl
0.12.0 under the ignored `.image-tools/` directory. On other platforms, install `avifenc` and
`cjxl` on `PATH`, or provide `AVIFENC_PATH` and `CJXL_PATH`. The generator limits the longest edge
to 960 pixels and writes progressive JPEG and AVIF at quality 82, lossless Adam7 PNG, and
progressive JPEG XL at quality 82. These production defaults are intended for visual exploration
and are not byte- or quality-matched benchmark encodes.

### Progressive Image Benchmark

Generate the checked static asset matrix:

```powershell
npm install
npm run tools:setup-image-encoders
npm run demo:generate-progressive
npm run benchmark:generate
```

The generated `benchmark-assets/` directory and shared `progressive-images/` directory are tracked
so `benchmark.html` works when the repository is published with GitHub Pages. The page independently
selects:

- the source image;
- JPEG, PNG, WebP, AVIF, or JPEG XL for `previewsrc`;
- JPEG, PNG, WebP, AVIF, or JPEG XL for the final `src`;
- progressive JPEG, Adam7 PNG, progressive AVIF, or progressive JPEG XL;
- delivery mode, plus transfer rate and latency when controlled streaming is available.

JPEG, PNG, WebP, AVIF, and JPEG XL preview choices are available as both external files and inline
Base64 data URLs. JPEG XL compatibility depends on the browser and its enabled features; a decode
failure is reported rather than replaced with another codec. Configured bytes include the complete
inline data URL and its Base64 expansion. Observed body bytes come from Resource Timing, so an
inline preview adds no separate response body; its payload is reported separately as
**Inline preview payload**.

Run `npm run tools:setup-image-encoders` first on Windows x64, or install `avifenc` and `cjxl`
on `PATH`. Missing encoders remain visible in the generated manifest as unavailable; no other
codec is silently substituted. JPEG and PNG progressive assets are generated by Sharp, while
AVIF and JPEG XL use the verified project-local tools.

The **Auto-detect** delivery setting uses the controlled endpoint when available and otherwise
loads cache-busted static URLs directly. GitHub Pages therefore selects direct delivery
automatically. In direct mode, bandwidth and latency controls are disabled because the browser,
network, and GitHub CDN determine them. Configured and observed byte metrics, decode timing, and
final-image timing remain available.

For locally controlled delivery, start:

```powershell
npm run benchmark:serve
```

Then open `http://127.0.0.1:8080/benchmark.html`. The interactive page runs the preview and
progressive strategies sequentially to avoid direct
CPU and network contention. It records Resource Timing, configured and observed bytes, image
load, `decode()`, a two-animation-frame paint approximation, long tasks, compatibility, and
opt-in polyfill preview lifecycle marks. The polyfill marks are diagnostics for the polyfill,
not estimates of native `previewSrc` behavior. The controlled server shares the selected
bandwidth across the preview and final requests in one run. Codec choices use visible production
defaults and are not implicitly byte- or quality-matched across different codecs. Sequential and
progressive variants of the same codec use matching dimensions, normalized source pixels, encoder,
and quality settings. Progressive organization can still be slightly larger or smaller because
scan/layer structure changes entropy coding. For loading-strategy comparisons, select the same
final and progressive codec.

For repeatable clean passes, install Playwright's Chromium once and run:

```powershell
npx playwright install chromium
npm run benchmark:run -- --repeats=20 --image=portrait-closeup --preview=avif --final=webp --progressive=jpeg
```

To benchmark a deployed GitHub Pages site with browser-level network emulation:

```powershell
$env:BENCHMARK_BASE_URL = "https://YOUR-ACCOUNT.github.io/blurhash-demo"
npm run benchmark:run -- --delivery=direct --repeats=20 --rateKbps=1500 --latencyMs=100
```

Direct Playwright runs apply shared Chromium/CDP network emulation by default. Pass
`--emulateNetwork=false` to measure the natural connection and CDN behavior instead.

Results are written to `benchmark-results/clean-results.json`. Add `--visual` for a separate
10 fps filmstrip pass. Visual runs are explicitly labeled as perturbed and must not be used for
CPU comparisons. The runner calculates first-visible, useful, and final visual thresholds from
image-only frames using normalized pixel differences. Raw frames and samples remain available
for alternate SSIM-based analysis. The platform exposes no reliable intermediate-scan paint
event.

## Precompute `photos.json`

Run:

```powershell
npm run demo:generate-large-images
npm run precompute
```

The first command reproducibly generates the large stress-test source images. The second writes
`photos.json` from files in `images/`. Generated fields include:

- `blurhash`
- `thumbhashBase64`
- `lqip` object (`mimeType`, `width`, `height`, `dataUrl`)
- `avif` object (`mimeType`, `width`, `height`, `dataUrl`)
- `color` object (`r`, `g`, `b`, `hex`)
- `shimmer` object (`mimeType`, `width`, `height`, `dataUrl`)
- `bytes` metrics

## Notes And Behavior

- ThumbHash input is downscaled for encoding constraints.
- Shimmer is intentionally subtle and slower to resemble production usage.
- Reduced motion preference is respected for shimmer and scoped View Transitions.
- Similarity metric is a simple RGB mean-absolute-difference based percentage.

## Troubleshooting

- If no images appear, verify your server root includes `photos.json`, each record has a valid `src`, and the referenced image files exist.
- If placeholders look stale after updates, regenerate `photos.json` and hard refresh.