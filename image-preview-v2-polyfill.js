const states = new WeakMap();
const tracked = new Set();
const listeners = new Set();
const nativeSupport = "preview" in HTMLImageElement.prototype;
let hashUtils;

function parseString(value) {
  const match = /^(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')$/s.exec(value.trim());
  if (!match) return null;
  return (match[1] ?? match[2]).replace(/\\(["'\\])/g, "$1");
}

export function parsePreview(value) {
  value = value.trim();
  const functionValue = /^(url|blurhash|thumbhash)\((.*)\)$/is.exec(value);
  if (functionValue) {
    const kind = functionValue[1].toLowerCase();
    const argument = functionValue[2].trim();
    const payload = parseString(argument)
      ?? (kind === "url" && !/[\s"'()\\]/.test(argument) ? argument : null);
    if (!payload) return null;
    if (kind === "blurhash" && (payload.length < 6 || payload.length > 166)) return null;
    if (kind === "thumbhash" && (payload.length > 40 || !/^[A-Za-z0-9+/]+={0,2}$/.test(payload))) return null;
    return { kind, value: payload };
  }
  // Restrict colors to self-contained literals rather than style-dependent keywords.
  if (
    /^(?:#[\da-f]{3,8}|[a-z]+|(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color)\([^()]*\))$/i.test(value)
    && !/\b(?:currentcolor|inherit|initial|unset|revert|revert-layer)\b/i.test(value)
    && CSS.supports("color", value)
  ) {
    const probe = document.createElement("span");
    probe.style.color = value;
    // System colors are valid CSS colors but are deliberately excluded here.
    if (/\b(?:accentcolor|accentcolortext|activetext|buttonborder|buttonface|buttontext|canvas|canvastext|field|fieldtext|graytext|highlight|highlighttext|linktext|mark|marktext|selecteditem|selecteditemtext|visitedtext|activeborder|activecaption|appworkspace|background|buttonhighlight|buttonshadow|captiontext|inactiveborder|inactivecaption|inactivecaptiontext|infobackground|infotext|menu|menutext|scrollbar|threeddarkshadow|threedface|threedhighlight|threedlightshadow|threedshadow|window|windowframe|windowtext)\b/i.test(value)) return null;
    return { kind: "color", value: probe.style.color };
  }
  return null;
}

function selectedOwner(image) {
  if (image.parentElement?.localName !== "picture") return image;
  const current = image.currentSrc;
  const knownTypes = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/svg+xml"]);
  for (const source of image.parentElement.children) {
    if (source === image) break;
    if (
      source.localName !== "source" || !source.srcset
      || (source.media && !matchMedia(source.media).matches)
    ) continue;
    // currentSrc can remain empty while the initial request is pending. For an
    // unknown codec, omit the preview rather than guessing the art-directed branch.
    const urls = [];
    let remaining = source.srcset.trim();
    while (remaining) {
      const token = /^\S+/.exec(remaining)[0];
      urls.push(token.replace(/,+$/, ""));
      remaining = remaining.slice(token.length).trimStart();
      if (!token.endsWith(",")) {
        const separator = remaining.indexOf(",");
        remaining = separator < 0 ? "" : remaining.slice(separator + 1).trimStart();
      }
    }
    if (!source.type || knownTypes.has(source.type.trim().toLowerCase())) return source;
    return current && urls.some((url) => new URL(url, source.baseURI).href === current)
      ? source : null;
  }
  return image;
}

function snapshot(image, state) {
  return { image, phase: state.phase, preview: state.displayed };
}

function notify(image, state) {
  for (const listener of listeners) listener(snapshot(image, state));
}

function restore(image, state) {
  if (!state.overridden) return;
  if (state.content) image.style.setProperty("content", state.content, state.priority);
  else image.style.removeProperty("content");
  state.overridden = false;
}

function paint(image, state) {
  restore(image, state);
  if (state.phase === "preview" && !state.renderer) {
    const preview = state.displayed;
    const url = preview.kind === "color"
      ? `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><path fill="${preview.value}" d="M0 0h1v1H0z"/></svg>`)}`
      : preview.value;
    state.content = image.style.getPropertyValue("content");
    state.priority = image.style.getPropertyPriority("content");
    image.style.setProperty("content", `url(${JSON.stringify(url)})`, "important");
    state.overridden = true;
  }
  notify(image, state);
}

function finish(image, failed = false) {
  const state = states.get(image);
  if (!state) return;
  state.version += 1;
  state.cancel?.();
  state.cancel = null;
  state.phase = failed ? "none" : "image";
  state.displayed = null;
  paint(image, state);
}

function stateFor(image) {
  let state = states.get(image);
  tracked.add(image);
  if (state) return state;
  state = { version: 0, phase: "none", displayed: null, renderer: false };
  states.set(image, state);
  image.addEventListener("load", () => finish(image));
  image.addEventListener("error", () => finish(image, true));
  return state;
}

async function update(image) {
  if (!image.isConnected) return;
  const state = stateFor(image);
  const owner = selectedOwner(image);
  if (!owner) {
    state.version += 1;
    state.cancel?.();
    state.cancel = null;
    state.owner = null;
    state.signature = null;
    state.displayed = null;
    state.phase = image.complete && image.naturalWidth ? "image" : "waiting";
    paint(image, state);
    return;
  }
  const sourceKey = [image.getAttribute("src"), image.getAttribute("srcset"),
    image.getAttribute("sizes"), image.currentSrc, owner.getAttribute("srcset")].join("\n");
  const branchChanged = state.owner && state.owner !== owner;
  const sourceChanged = state.sourceKey !== sourceKey;
  const signature = [sourceKey, owner.getAttribute("preview"),
    image.loading, state.intersecting, image.crossOrigin, image.referrerPolicy].join("\n");
  if (!branchChanged && state.signature === signature) return;
  state.signature = signature;
  const version = ++state.version;
  state.cancel?.();
  state.cancel = null;
  state.owner = owner;
  state.sourceKey = sourceKey;
  const hasSource = Boolean(image.getAttribute("src") || image.getAttribute("srcset")
    || (owner !== image && owner.srcset));
  if (!hasSource || image.complete) {
    finish(image, !hasSource || !image.naturalWidth);
    return;
  }
  if (branchChanged || sourceChanged) state.displayed = null;
  state.phase = state.displayed ? "preview" : "waiting";
  paint(image, state);
  if (image.loading === "lazy" && !state.intersecting) {
    lazyObserver.observe(image);
    return;
  }
  const candidate = parsePreview(owner.getAttribute("preview") || "");
  if (!candidate) {
    state.displayed = null;
    state.phase = "waiting";
    paint(image, state);
    return;
  }
  const obsolete = () => state.version !== version || !image.isConnected;
  try {
    let display = candidate;
    if (candidate.kind === "url") {
      const url = new URL(candidate.value, image.baseURI).href;
      if (url === (image.currentSrc || image.src)) {
        state.displayed = null;
        state.phase = "waiting";
        paint(image, state);
        return;
      }
      display = { kind: "url", value: url };
    } else if (candidate.kind !== "color") {
      hashUtils ||= import("./image-hash-utils.js");
      const utils = await hashUtils;
      if (obsolete()) return;
      const ratio = (Number(image.getAttribute("width")) || 32)
        / (Number(image.getAttribute("height")) || 32);
      display = { kind: "url", value: candidate.kind === "blurhash"
        ? utils.blurhashToRasterDataUrl(candidate.value,
          Math.max(1, Math.round(32 * Math.min(1, ratio))),
          Math.max(1, Math.round(32 / Math.max(1, ratio))))
        : utils.thumbhashToRasterDataUrl(utils.base64ToBytes(candidate.value)) };
    }
    if (display.kind === "url") {
      const resource = new Image();
      resource.decoding = "async";
      if (image.hasAttribute("crossorigin")) resource.crossOrigin = image.crossOrigin;
      resource.referrerPolicy = image.referrerPolicy;
      await new Promise((resolve, reject) => {
        state.cancel = () => {
          resource.removeAttribute("src");
          reject(new DOMException("Obsolete preview", "AbortError"));
        };
        resource.onload = resolve;
        resource.onerror = () => reject(new Error("Preview image could not be loaded."));
        resource.src = display.value;
      });
    }
    if (obsolete()) return;
    state.cancel = null;
    if (image.complete) {
      finish(image, !image.naturalWidth);
      return;
    }
    state.displayed = display;
    state.phase = "preview";
    paint(image, state);
  } catch (error) {
    if (obsolete() || error.name === "AbortError") return;
    state.cancel = null;
    state.displayed = null;
    state.phase = "waiting";
    paint(image, state);
    console.warn("Image.preview polyfill: preview unavailable", error);
  }
}

const lazyObserver = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    const state = states.get(entry.target);
    if (state) state.intersecting = true;
    lazyObserver.unobserve(entry.target);
    update(entry.target);
  }
});

export const imagePreviewV2 = Object.freeze({
  nativeSupport,
  observe(image) {
    if (!nativeSupport) update(image);
  },
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  useExternalRenderer(image) {
    const state = stateFor(image);
    state.renderer = true;
    restore(image, state);
    return snapshot(image, state);
  },
});

if (!nativeSupport) {
  for (const prototype of [HTMLImageElement.prototype, HTMLSourceElement.prototype]) {
    for (const name of ["preview"]) {
      if (name in prototype) continue;
      Object.defineProperty(prototype, name, {
        configurable: true,
        enumerable: true,
        get() { return this.getAttribute(name) ?? ""; },
        set(value) { this.setAttribute(name, String(value)); },
      });
    }
  }
  const refresh = () => {
    document.querySelectorAll("img").forEach(update);
    for (const image of tracked) {
      if (image.isConnected) continue;
      const state = states.get(image);
      state.version += 1;
      state.cancel?.();
      state.cancel = null;
      state.signature = null;
      state.displayed = null;
      state.phase = "none";
      paint(image, state);
      lazyObserver.unobserve(image);
      tracked.delete(image);
    }
  };
  let scheduled = false;
  const scheduleRefresh = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      refresh();
    });
  };
  new MutationObserver(scheduleRefresh).observe(document.documentElement, {
    subtree: true, childList: true, attributes: true,
    attributeFilter: ["preview", "src", "srcset", "sizes",
      "media", "type", "loading", "crossorigin", "referrerpolicy"],
  });
  window.addEventListener("resize", scheduleRefresh);
  // Includes media-query changes that do not resize the viewport (e.g. color scheme).
  let mediaQueries = [];
  const observeMedia = () => {
    for (const query of mediaQueries) query.removeEventListener("change", scheduleRefresh);
    mediaQueries = [...document.querySelectorAll("picture source[media]")]
      .map((source) => matchMedia(source.media));
    for (const query of mediaQueries) query.addEventListener("change", scheduleRefresh);
  };
  new MutationObserver(observeMedia).observe(document.documentElement, {
    subtree: true, childList: true, attributes: true, attributeFilter: ["media"],
  });
  observeMedia();
  scheduleRefresh();
}
