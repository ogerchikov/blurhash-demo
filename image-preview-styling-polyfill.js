const entries = new WeakMap();
const phaseAttribute = "data-image-preview-phase";

export function compileImagePreviewStyles(css) {
  return css
    .replace(/:image-phase\(\s*(none|waiting|preview|image)\s*\)/g,
      `[${phaseAttribute}="$1"]`)
    .replace(/::image-placeholder\b/g,
      ' + [data-image-preview-group] > [data-image-preview-part="placeholder"]')
    .replace(/::preview\b/g,
      ' + [data-image-preview-group] > [data-image-preview-part="preview"]')
    .replace(/::image-group\b/g, " + [data-image-preview-group]")
    .replace(/::image\b/g, "");
}

export function installImagePreviewStyles(root = document) {
  for (const source of root.querySelectorAll('style[type="text/image-preview-css"]')) {
    if (source.dataset.compiled) continue;
    const style = document.createElement("style");
    style.textContent = compileImagePreviewStyles(source.textContent);
    source.after(style);
    source.dataset.compiled = "true";
  }
}

function render({ image, phase, preview }) {
  const entry = entries.get(image);
  if (!entry) return;
  const token = ++entry.version;
  clearTimeout(entry.cleanup);
  if (phase === "image" && image.decoding === "async") {
    // load does not guarantee that asynchronously decoded pixels can be painted.
    // Keep outgoing content until the real image can participate in the fade.
    image.decode().then(() => {
      if (entry.version === token) commit(image, entry, phase, preview, token);
    }, (error) => {
      if (entry.version !== token) return;
      console.warn("Image preview styling: final image decode failed", error);
      commit(image, entry, "none", null, token);
    });
    return;
  }
  commit(image, entry, phase, preview, token);
}

function commit(image, entry, phase, preview, token) {
  // Commit the outgoing style before changing phase, even on a fast cached load.
  getComputedStyle(image).opacity;
  getComputedStyle(entry.preview).opacity;
  image.setAttribute(phaseAttribute, phase);
  // Do not retain decoration over broken-image/alternative-text rendering.
  entry.group.hidden = phase === "none";
  if (phase === "preview") {
    entry.preview.style.background = preview.kind === "color" ? preview.value : "";
    if (preview.kind === "url") entry.preview.style.content = `url(${JSON.stringify(preview.value)})`;
    else entry.preview.style.removeProperty("content");
  }
  if (phase !== "preview") {
    const release = () => {
      if (entry.version !== token) return;
      entry.preview.style.removeProperty("content");
      entry.preview.style.removeProperty("background");
    };
    const style = getComputedStyle(entry.preview);
    const times = (value) => value.split(",").map((time) =>
      Number.parseFloat(time) * (time.trim().endsWith("ms") ? 1 : 1000));
    const durations = times(style.transitionDuration);
    const delays = times(style.transitionDelay);
    const lifetime = Math.max(0, ...durations.map((duration, index) =>
      duration + delays[index % delays.length]));
    entry.cleanup = setTimeout(release, phase === "none" ? 0 : lifetime + 50);
  }
}

export function styleImagePreview(image, { connectPreview } = {}) {
  if (entries.has(image)) return;
  const parent = image.parentElement;
  if (!parent || parent.localName === "picture" || getComputedStyle(parent).position === "static") {
    throw new Error("Style polyfill images require a dedicated positioned frame (wrap <picture> inside that frame).");
  }
  // Isolate all image content on transparency, not on the frame's background.
  const compositing = document.createElement("span");
  compositing.dataset.imagePreviewCompositing = "";
  const imageStyle = getComputedStyle(image);
  compositing.style.objectFit = imageStyle.objectFit;
  compositing.style.objectPosition = imageStyle.objectPosition;
  const group = document.createElement("span");
  group.dataset.imagePreviewGroup = "";
  group.setAttribute("aria-hidden", "true");
  const placeholder = document.createElement("span");
  placeholder.dataset.imagePreviewPart = "placeholder";
  const preview = document.createElement("span");
  preview.dataset.imagePreviewPart = "preview";
  group.append(placeholder, preview);
  image.before(compositing);
  compositing.append(image, group);
  entries.set(image, { group, preview, version: 0, cleanup: null });
  if (connectPreview) {
    connectPreview(image, render);
  } else {
    const update = () => render({
      image,
      phase: image.complete
        ? image.naturalWidth ? "image" : "none"
        : "waiting",
      preview: null,
    });
    image.addEventListener("load", update);
    image.addEventListener("error", update);
    new MutationObserver(update).observe(image, {
      attributes: true, attributeFilter: ["src", "srcset", "sizes"],
    });
    update();
  }
}

const defaults = document.createElement("style");
defaults.textContent = `
  [data-image-preview-compositing] {
    position: absolute; inset: 0; isolation: isolate;
  }
  [data-image-preview-group] {
    position: absolute; inset: 0; overflow: clip;
    pointer-events: none;
  }
  [data-image-preview-group][hidden] { display: none; }
  [data-image-preview-part] {
    position: absolute; inset: 0; display: block; opacity: 1;
    width: 100%; height: 100%; object-fit: inherit; object-position: inherit;
    mix-blend-mode: normal; transition: none; animation: none;
  }
  img:not([${phaseAttribute}="waiting"]) + [data-image-preview-group]
    > [data-image-preview-part="placeholder"],
  img:not([${phaseAttribute}="preview"]) + [data-image-preview-group]
    > [data-image-preview-part="preview"] {
    display: none !important; opacity: 0;
  }
  @starting-style {
    [data-image-preview-part] { opacity: 0; }
  }
`;
document.head.append(defaults);
