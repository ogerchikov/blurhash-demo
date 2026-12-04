import { loadPhotosManifest } from "./manifest.js";
import { galleryPreviewFormats } from "./gallery-preview-formats.js";
import { imagePreviewV2 } from "./image-preview-v2-polyfill.js";
import {
  initializeDemoStyling,
  configureDemoStyling,
  demoCrossfadeStatus,
  styleDemoImage,
} from "./image-preview-v2-styling.js";

const gallery = document.getElementById("photoGallery");
const status = document.getElementById("galleryStatus");
const format = document.getElementById("previewFormatSelect");
const delivery = document.getElementById("deliverySelect");
const transitionStatus = document.getElementById("transitionStatus");
const replay = document.getElementById("reloadGalleryButton");
const badge = document.getElementById("implementationBadge");
let records = [];
let version = 0;
let controller;
let demoDeliveryReady = false;
let deliveryError = "";

const urlValue = (url) => `url(${JSON.stringify(url)})`;

function updateTransitionStatus() {
  const progressive = galleryPreviewFormats[format.value]?.strategy === "progressive";
  const message = imagePreviewV2.nativeSupport || progressive
    ? "CSS phase crossfades are not active in this rendering mode."
    : demoCrossfadeStatus() || (delivery.value === "0"
          ? "400 ms crossfades enabled. Fast loading can skip unpainted phases."
          : `400 ms crossfades enabled; final responses delayed ${delivery.value} ms (demo only).`);
  transitionStatus.textContent = deliveryError ? `${message} ${deliveryError}` : message;
}

async function initializeDemoDelivery() {
  if (!("serviceWorker" in navigator) || !isSecureContext) {
    deliveryError = "Demo delay requires a service-worker-capable browser on localhost or HTTPS.";
    delivery.value = "0";
    return;
  }
  try {
    const workerUrl = new URL("./image-preview-v2-worker.js", location.href).href;
    await navigator.serviceWorker.register(workerUrl, {
      scope: new URL("./image-preview-v2.html", location.href).href,
    });
    await new Promise((resolve, reject) => {
      const check = () => {
        if (navigator.serviceWorker.controller?.scriptURL === workerUrl) {
          clearTimeout(timeout);
          navigator.serviceWorker.removeEventListener("controllerchange", check);
          resolve();
        }
      };
      const timeout = setTimeout(() => {
        navigator.serviceWorker.removeEventListener("controllerchange", check);
        reject(new Error("The demo delivery worker did not take control within 10 seconds."));
      }, 10000);
      navigator.serviceWorker.addEventListener("controllerchange", check);
      check();
    });
    demoDeliveryReady = true;
  } catch (error) {
    console.error("Image preview demo delay unavailable:", error);
    deliveryError = `Demo delay unavailable: ${error.message}`;
    delivery.value = "0";
  }
}

function previewFor(record) {
  switch (format.value) {
    case "blurhash": return `blurhash(${JSON.stringify(record.blurhash)})`;
    case "thumbhash": return `thumbhash(${JSON.stringify(record.thumbhashBase64)})`;
    case "lqip": return urlValue(record.lqip.dataUrl);
    case "avif": return urlValue(record.avif.dataUrl);
    case "color": return record.color.hex;
    default: return "";
  }
}

async function replayGallery() {
  const generation = ++version;
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;
  const progressive = galleryPreviewFormats[format.value]?.strategy === "progressive";
  const styled = configureDemoStyling({ nativeSupport: imagePreviewV2.nativeSupport, progressive });
  badge.textContent = progressive ? "Browser codec"
    : imagePreviewV2.nativeSupport ? "Native Image.preview"
      : styled ? "Core + CSS polyfills" : "Core polyfill";
  delivery.disabled = progressive || !demoDeliveryReady;
  updateTransitionStatus();
  gallery.setAttribute("aria-busy", "true");
  status.textContent = `Loading ${records.length} photos...`;
  let settled = 0;
  let failed = 0;
  const fragment = document.createDocumentFragment();
  const pending = records.map((record) => {
    const card = document.createElement("figure");
    card.className = "photo-card";
    const frame = document.createElement("div");
    frame.className = "photo-card-frame proposal-frame";
    frame.style.aspectRatio = `${record.width} / ${record.height}`;
    const image = new Image(record.width, record.height);
    image.className = styled ? "proposal-photo" : "";
    image.alt = record.id.replaceAll("-", " ");
    image.decoding = "async";
    const caption = document.createElement("figcaption");
    caption.className = "photo-card-caption";
    const name = document.createElement("strong");
    name.textContent = image.alt;
    const progress = document.createElement("output");
    progress.textContent = "Waiting...";
    const authoredValue = document.createElement("code");
    authoredValue.textContent = progressive ? "Direct progressive source"
      : format.value === "lqip" || format.value === "avif"
          ? 'preview: url("data:image/...")' : `preview: ${previewFor(record) || "(absent)"}`;
    caption.append(name, progress, authoredValue);
    frame.append(image);
    card.append(frame, caption);
    fragment.append(card);
    function settle(error) {
      if (generation !== version) return;
      settled += 1;
      failed += Number(error);
      progress.textContent = error ? "Final image failed or codec unsupported" : "Loaded";
      if (settled === records.length) {
        gallery.setAttribute("aria-busy", "false");
        status.textContent = failed
          ? `${settled - failed} photos loaded; ${failed} failed`
          : `All ${settled} photos loaded`;
      }
    }
    image.addEventListener("load", () => settle(false), { once: true, signal });
    image.addEventListener("error", () => settle(true), { once: true, signal });
    const source = new URL(progressive
      ? galleryPreviewFormats[format.value].getSource(record) : record.src, location.href);
    source.searchParams.set("replay", `${performance.timeOrigin}-${generation}`);
    if (!progressive && demoDeliveryReady && delivery.value !== "0") {
      source.searchParams.set("preview-demo-delay", delivery.value);
    }
    return { image, record, source: source.href, progress };
  });
  gallery.replaceChildren(fragment);
  for (const { image, record } of pending) {
    if (styled) styleDemoImage(image);
    if (!progressive) {
      const value = previewFor(record);
      if (value) image.preview = value;
    }
  }
  for (const { image, source, progress } of pending) {
    progress.textContent = "Loading full photo...";
    image.src = source;
  }
}

async function initialize() {
  initializeDemoStyling({
    nativeSupport: imagePreviewV2.nativeSupport,
    replay: replayGallery,
    updateStatus: updateTransitionStatus,
  });
  records = (await loadPhotosManifest()).images;
  document.getElementById("photoCount").textContent = `${records.length} photos`;
  if (imagePreviewV2.nativeSupport) {
    document.getElementById("implementationNote").textContent =
      "Native Image.preview detected. CSS approximation is disabled because the native core exposes no preview lifecycle. Native rendering timing applies.";
  }
  await initializeDemoDelivery();
  await replayGallery();
}

for (const control of [format, delivery]) {
  control.addEventListener("change", replayGallery);
}
replay.addEventListener("click", replayGallery);
try {
  await initialize();
} catch (error) {
  console.error(error);
  gallery.setAttribute("aria-busy", "false");
  status.textContent = `Gallery could not be loaded: ${error.message}`;
  replay.disabled = true;
}
