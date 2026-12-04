import { installImagePreviewStyles, styleImagePreview } from "./image-preview-styling-polyfill.js";
import { connectImagePreviewStyling } from "./image-preview-styling-adapter.js";

const styling = document.getElementById("stylingInput");
const blur = document.getElementById("blurInput");
const transitions = document.getElementById("transitionInput");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

export function initializeDemoStyling({ nativeSupport, replay, updateStatus }) {
  installImagePreviewStyles();
  if (nativeSupport) {
    styling.checked = false;
    styling.disabled = true;
  }
  for (const control of [styling, blur, transitions]) {
    control.addEventListener("change", replay);
  }
  reducedMotion.addEventListener("change", updateStatus);
}

export function configureDemoStyling({ nativeSupport, progressive }) {
  const enabled = styling.checked && !progressive && !nativeSupport;
  document.documentElement.classList.toggle("no-preview-blur", !blur.checked);
  document.documentElement.classList.toggle("no-preview-transitions", !transitions.checked);
  blur.disabled = transitions.disabled = !enabled;
  return enabled;
}

export function demoCrossfadeStatus() {
  if (!styling.checked) return "CSS phase crossfades are not active in this rendering mode.";
  if (reducedMotion.matches) return "Crossfades are disabled by your system/browser reduced-motion preference.";
  if (!transitions.checked) return "Crossfades are disabled by the CSS transitions control.";
  return "";
}

export function styleDemoImage(image) {
  styleImagePreview(image, { connectPreview: connectImagePreviewStyling });
}
