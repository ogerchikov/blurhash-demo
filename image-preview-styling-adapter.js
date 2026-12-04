import { imagePreviewV2 } from "./image-preview-v2-polyfill.js";

const renderers = new WeakMap();
imagePreviewV2.subscribe((state) => renderers.get(state.image)?.(state));

// Explicit opt-in bridge; neither polyfill imports the other.
export function connectImagePreviewStyling(image, render) {
  if (imagePreviewV2.nativeSupport) {
    throw new Error("Native Image.preview exposes no preview lifecycle for the styling approximation.");
  }
  renderers.set(image, render);
  render(imagePreviewV2.useExternalRenderer(image));
  imagePreviewV2.observe(image);
}
