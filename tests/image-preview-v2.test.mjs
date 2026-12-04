import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let server;
let browser;
let base;
let photo;
let demoStyles;

before(async () => {
  photo = await readFile(path.join(root, "benchmark-assets", "beach", "preview.jpg"));
  demoStyles = (await readFile(path.join(root, "image-preview-v2.html"), "utf8"))
    .match(/<style type="text\/image-preview-css">([\s\S]*?)<\/style>/)[1];
  server = http.createServer(async (request, response) => {
    try {
      const pathname = new URL(request.url, "http://localhost").pathname;
      if (pathname === "/styling-fixture" || pathname === "/preview-fixture") {
        const module = pathname === "/styling-fixture"
          ? "image-preview-styling-polyfill.js" : "image-preview-v2-polyfill.js";
        response.setHeader("Content-Type", "text/html");
        response.end(`<!doctype html><body><script type="module">import * as implementation from "/${module}"; window.implementation = implementation;</script>`);
        return;
      }
      if (pathname === "/fixture") {
        response.setHeader("Content-Type", "text/html");
        response.end('<!doctype html><body><script type="module">import * as core from "/image-preview-v2-polyfill.js"; import * as styling from "/image-preview-styling-polyfill.js"; import {connectImagePreviewStyling} from "/image-preview-styling-adapter.js"; window.modules = {core, styling: {...styling, styleImagePreview(image) { styling.styleImagePreview(image, {connectPreview: connectImagePreviewStyling}); }}};</script>');
        return;
      }
      const filename = path.resolve(root, `.${decodeURIComponent(pathname)}`);
      if (!filename.startsWith(`${root}${path.sep}`)) {
        response.writeHead(403).end();
        return;
      }
      const types = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html",
        ".json": "application/json", ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };
      response.setHeader("Content-Type", types[path.extname(filename)] || "application/octet-stream");
      response.end(await readFile(filename));
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  await new Promise((resolve) => server?.close(resolve));
});

async function fixture(t) {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route("https://cdn.jsdelivr.net/npm/blurhash/+esm", async (route) =>
    route.fulfill({ contentType: "text/javascript",
      body: await readFile(path.join(root, "node_modules", "blurhash", "dist", "index.mjs")) }));
  await page.route("https://cdn.jsdelivr.net/npm/thumbhash/+esm", async (route) =>
    route.fulfill({ contentType: "text/javascript",
      body: await readFile(path.join(root, "node_modules", "thumbhash", "thumbhash.js")) }));
  await page.goto(`${base}/fixture`);
  await page.waitForFunction(() => window.modules);
  return page;
}

async function addImage(page, preview = "#ccd8e0", styled = false, className = "photo") {
  await page.evaluate(({ preview, styled, className }) => {
    const frame = document.createElement("div");
    frame.style.cssText = "position:relative;width:200px;height:120px";
    const image = new Image(200, 120);
    image.id = "test-image";
    image.className = className;
    image.style.cssText = "width:100%;height:100%;object-fit:cover";
    image.preview = preview;
    frame.append(image);
    document.body.append(frame);
    if (styled) window.modules.styling.styleImagePreview(image);
    image.src = "/main.jpg";
  }, { preview, styled, className });
}

async function installDemoStyles(page) {
  await page.evaluate((css) => {
    const style = document.createElement("style");
    style.type = "text/image-preview-css";
    style.textContent = css;
    document.head.append(style);
    window.modules.styling.installImagePreviewStyles();
  }, demoStyles);
}

test("reflection and typed preview parsing", async (t) => {
  const page = await fixture(t);
  const result = await page.evaluate(() => {
    const { parsePreview } = window.modules.core;
    const image = new Image();
    const source = document.createElement("source");
    image.preview = "not a URL";
    source.preview = "#123456";
    return {
      reflected: image.preview, source: source.preview,
      rejected: ["photo.jpg", "currentColor", "Canvas", "var(--x)", "light-dark(red, blue)", "",
        "color(from currentColor srgb r g b)", "color(from Canvas srgb r g b)"]
        .map(parsePreview),
      comma: parsePreview('url("data:image/png;base64,abc")'),
    };
  });

  assert.equal(result.reflected, "not a URL");
  assert.equal(result.source, "#123456");
  assert.deepEqual(result.rejected, Array(8).fill(null));
  assert.equal(result.comma.value, "data:image/png;base64,abc");
});

test("previewset is not installed and authored previewset values are ignored", async (t) => {
  const page = await fixture(t);
  let requests = 0;
  await page.route("**/ignored.jpg", (route) => {
    requests += 1;
    return route.fulfill({ contentType: "image/jpeg", body: photo });
  });
  await page.route("**/main.jpg", () => {});
  await addImage(page, "red");
  await page.waitForFunction(() => document.querySelector("#test-image").style.content.includes("red"));
  const support = await page.evaluate(() => {
    document.querySelector("#test-image").setAttribute("previewset", 'url("/ignored.jpg") 1x');
    return [HTMLImageElement.prototype, HTMLSourceElement.prototype]
      .map((prototype) => "previewset" in prototype);
  });
  await page.waitForTimeout(100);
  assert.deepEqual(support, [false, false]);
  assert.equal(requests, 0);
  assert.match(await page.$eval("#test-image", (image) => image.style.content), /red/);
});

test("styling operates independently without installing preview attributes or fetching the preview polyfill", async (t) => {
    const page = await browser.newPage();
    t.after(() => page.close());
    const requests = [];
    page.on("request", (request) => requests.push(new URL(request.url()).pathname));
    let main;
    await page.route("**/main.jpg", (route) => { main = route; });
    await page.goto(`${base}/styling-fixture`);
    await page.waitForFunction(() => window.implementation);
    assert.equal(await page.evaluate(() => "preview" in HTMLImageElement.prototype), false);
    await page.evaluate(() => {
      const frame = document.createElement("div");
      frame.style.cssText = "position:relative;width:200px;height:120px";
      const image = new Image(200, 120);
      image.id = "standalone";
      image.decoding = "async";
      image.src = "/main.jpg";
      frame.append(image);
      document.body.append(frame);
      window.implementation.styleImagePreview(image);
    });
    await page.waitForSelector('img[data-image-preview-phase="waiting"]');
    await main.fulfill({ contentType: "image/jpeg", body: photo });
    await page.waitForSelector('img[data-image-preview-phase="image"]');
    await page.$eval("#standalone", (image) => image.removeAttribute("src"));
    await page.waitForSelector('img[data-image-preview-phase="none"]');
    assert.equal(requests.includes("/image-preview-v2-polyfill.js"), false);
    assert.equal(requests.includes("/image-preview-styling-adapter.js"), false);
  });

  test("preview attributes operate independently without loading styling or creating styling parts", async (t) => {
    const page = await browser.newPage();
    t.after(() => page.close());
    const requests = [];
    page.on("request", (request) => requests.push(new URL(request.url()).pathname));
    await page.route("**/main.jpg", () => {});
    await page.goto(`${base}/preview-fixture`);
    await page.waitForFunction(() => window.implementation);
    await page.evaluate(() => {
      const image = new Image(200, 120);
      image.id = "standalone";
      image.preview = "red";
      image.src = "/main.jpg";
      document.body.append(image);
    });
    await page.waitForFunction(() => document.querySelector("#standalone").style.content.includes("svg"));
    assert.equal(await page.locator("[data-image-preview-compositing]").count(), 0);
    assert.equal(requests.includes("/image-preview-styling-polyfill.js"), false);
    assert.equal(requests.includes("/image-preview-styling-adapter.js"), false);
  });

test("core preserves main-image state and clears preview on load/error", async (t) => {
  const page = await fixture(t);
  let main;
  await page.route("**/main.jpg", (route) => { main = route; });
  await addImage(page);
  await page.waitForFunction(() => document.querySelector("#test-image").style.content.includes("svg"));
  const state = await page.$eval("#test-image", (image) => ({
    complete: image.complete, width: image.naturalWidth, src: image.getAttribute("src"),
  }));
  assert.deepEqual(state, { complete: false, width: 0, src: "/main.jpg" });
  await main.fulfill({ contentType: "image/jpeg", body: photo });
  await page.waitForFunction(() => {
    const image = document.querySelector("#test-image");
    return image.complete && image.naturalWidth > 0 && !image.style.content;
  });
  await page.$eval("#test-image", (image) => { image.preview = "red"; });
  await page.waitForTimeout(50);
  assert.equal(await page.$eval("#test-image", (image) => image.style.content), "");
  let failed;
  await page.route("**/failed.jpg", (route) => { failed = route; });
  await page.$eval("#test-image", (image) => { image.src = "/failed.jpg"; });
  await page.waitForFunction(() => document.querySelector("#test-image").style.content.includes("svg"));
  await failed.fulfill({ status: 404, body: "" });
  await page.waitForFunction(() => !document.querySelector("#test-image").style.content);
});

test("stale URL preview cannot replace a newer color; failed preview is cleared", async (t) => {
  const page = await fixture(t);
  let slow;
  await page.route("**/main.jpg", () => {});
  await page.route("**/slow.jpg", (route) => { slow = route; });
  const requested = page.waitForRequest("**/slow.jpg");
  await addImage(page, 'url("/slow.jpg")');
  await requested;
  await page.$eval("#test-image", (image) => { image.preview = "red"; });
  await page.waitForFunction(() => document.querySelector("#test-image").style.content.includes("red"));
  await slow.fulfill({ contentType: "image/jpeg", body: photo }).catch(() => {});
  assert.match(await page.$eval("#test-image", (image) => image.style.content), /red/);
  await page.route("**/broken.jpg", (route) => route.fulfill({ status: 404, body: "" }));
  await page.$eval("#test-image", (image) => {
    image.preview = 'url("/broken.jpg")';
  });
  await page.waitForFunction(() => !document.querySelector("#test-image").style.content);
});

test("picture owns its preview and never inherits an img fallback", async (t) => {
  const page = await fixture(t);
  await page.route("**/main.jpg", () => {});
  const requested = page.waitForRequest("**/main.jpg");
  await page.evaluate(() => {
    const picture = document.createElement("picture");
    picture.innerHTML = '<source srcset="/main.jpg" media="(min-width: 1px)"><img id="test-image" src="/unused.jpg" preview="red" width="100" height="100">';
    document.body.append(picture);
  });
  await requested;
  await page.waitForTimeout(50);
  assert.equal(await page.$eval("#test-image", (image) => image.style.content), "");
  await page.$eval("source", (source) => { source.preview = "blue"; });
  await page.waitForFunction(() => document.querySelector("#test-image").style.content.includes("blue"));
  await page.$eval("source", (source) => { source.media = "(min-width: 99999px)"; });
  await page.waitForFunction(() => !document.querySelector("#test-image").style.content.includes("blue"));
});

test("styling independently translates parts and releases outgoing preview", async (t) => {
  const page = await fixture(t);
  let main;
  await page.route("**/main.jpg", (route) => { main = route; });
  await page.evaluate(() => {
    const style = document.createElement("style");
    style.type = "text/image-preview-css";
    style.textContent = `
      .photo::preview { filter: blur(4px); transition: opacity 100ms, display 100ms allow-discrete; }
      .photo:not(:image-phase(image))::image { opacity: 0; }
      .photo::image { transition: opacity 100ms; }
    `;
    document.head.append(style);
    window.modules.styling.installImagePreviewStyles();
  });
  await addImage(page, "red", true);
  await page.waitForSelector('img[data-image-preview-phase="preview"]');
  assert.equal(await page.$eval('[data-image-preview-part="preview"]',
    (part) => getComputedStyle(part).filter), "blur(4px)");
  assert.equal(await page.$eval("#test-image", (image) => image.style.content), "");
  assert.equal(await page.locator("img").count(), 1);
  await main.fulfill({ contentType: "image/jpeg", body: photo });
  await page.waitForSelector('img[data-image-preview-phase="image"]');
  await page.waitForFunction(() =>
    !document.querySelector('[data-image-preview-part="preview"]').style.background);
  assert.equal(await page.$eval('[data-image-preview-part="preview"]',
    (part) => getComputedStyle(part).display), "none");
});

test("final image pixels remain unchanged by plus-lighter styling", async (t) => {
  const page = await fixture(t);
  let main;
  await page.route("**/main.jpg", (route) => { main = route; });
  await page.evaluate(() => {
    const style = document.createElement("style");
    style.type = "text/image-preview-css";
    style.textContent = `
      .photo::image-placeholder, .photo::preview, .photo::image {
        mix-blend-mode: plus-lighter;
      }
      .photo::preview {
        transition: opacity 100ms, display 100ms allow-discrete;
      }
      .photo::image { transition: opacity 100ms; }
      .photo:not(:image-phase(image))::image { opacity: 0; }
    `;
    document.head.append(style);
    window.modules.styling.installImagePreviewStyles();
  });

  await addImage(page, "red", true);
  await page.$eval("#test-image", (image) => {
    const frame = image.closest("div");
    frame.style.background = "#d9e0eb";
  });
  await page.waitForSelector('img[data-image-preview-phase="preview"]');
  await main.fulfill({ contentType: "image/jpeg", body: photo });
  await page.waitForSelector('img[data-image-preview-phase="image"]');
  await page.waitForFunction(() =>
    getComputedStyle(document.querySelector("#test-image")).opacity === "1"
    && getComputedStyle(document.querySelector('[data-image-preview-part="preview"]')).display === "none");
  const styled = await page.locator("#test-image").screenshot();
  await page.$eval("#test-image", (image) => { image.style.mixBlendMode = "normal"; });
  const reference = await page.locator("#test-image").screenshot();
  const [styledPixels, referencePixels] = await Promise.all(
    [styled, reference].map((buffer) => sharp(buffer).removeAlpha().raw().toBuffer()),
  );
  assert.equal(styledPixels.length, referencePixels.length);
  const averageDifference = styledPixels.reduce((total, value, index) =>
    total + Math.abs(value - referencePixels[index]), 0) / styledPixels.length;
  assert.ok(averageDifference < 1, `Final-image pixel difference: ${averageDifference.toFixed(2)}/255`);
});

test("crossfade paints gradual intermediate pixels, not just changing opacity values", { timeout: 15000 }, async (t) => {
    const page = await fixture(t);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await installDemoStyles(page);
    const blue = await sharp({
      create: { width: 200, height: 120, channels: 3, background: "#0000ff" },
    }).png().toBuffer();
    let main;
    await page.route("**/main.jpg", (route) => { main = route; });
    await addImage(page, "red", true, "proposal-photo");
    await page.waitForFunction(() =>
      getComputedStyle(document.querySelector('[data-image-preview-part="preview"]')).opacity === "1");
    const frame = page.locator("[data-image-preview-compositing]");
    const centerPixel = async () => {
      const screenshot = await page.screenshot({ clip: await frame.boundingBox(), animations: "allow", timeout: 5000 });
      return [...await sharp(screenshot).extract({ left: 100, top: 60, width: 1, height: 1 })
        .removeAlpha().raw().toBuffer()];
    };
    assert.deepEqual(await centerPixel(), [255, 0, 0]);
    await main.fulfill({ contentType: "image/png", body: blue });
    await page.waitForSelector('img[data-image-preview-phase="image"]');
    await page.evaluate(() => {
      for (const animation of document.querySelector("[data-image-preview-compositing]")
        .getAnimations({ subtree: true })) {
        animation.pause();
        animation.currentTime = 200;
      }
    });
    const middle = await centerPixel();
    assert.ok(middle[0] > 90 && middle[0] < 170 && middle[2] > 90 && middle[2] < 170,
      `Expected purple halfway through red-to-blue crossfade, got ${middle}`);
});

test("async decoding keeps the preview until final pixels are ready for a crossfade", async (t) => {
  const page = await fixture(t);
  await installDemoStyles(page);
  let main;
  await page.route("**/main.jpg", (route) => { main = route; });
  await addImage(page, "red", true, "proposal-photo");
  await page.$eval("#test-image", (image) => {
    image.decoding = "async";
    const decode = image.decode.bind(image);
    image.decode = () => new Promise((resolve, reject) => {
      window.finishDecoding = () => decode().then(resolve, reject);
    });
  });
  await page.waitForSelector('img[data-image-preview-phase="preview"]');
  await main.fulfill({ contentType: "image/jpeg", body: photo });
  await page.waitForFunction(() => window.finishDecoding);
  assert.equal(await page.$eval("#test-image", (image) => image.dataset.imagePreviewPhase), "preview");
  await page.evaluate(() => window.finishDecoding());
  await page.waitForSelector('img[data-image-preview-phase="image"]');
});

test("demo crossfades waiting to preview and preview to image with overlapping layers", async (t) => {
  const page = await fixture(t);
  await installDemoStyles(page);
  let main;
  let preview;
  await page.route("**/main.jpg", (route) => { main = route; });
  await page.route("**/preview.jpg", (route) => { preview = route; });
  await page.evaluate(() => {
    window.phaseSamples = {};
    window.modules.core.imagePreviewV2.subscribe(({ image, phase }) => {
      if (image.id !== "test-image" || !["preview", "image"].includes(phase)) return;
      const start = performance.now();
      requestAnimationFrame(function sample(time) {
        if (time - start < 70) {
          requestAnimationFrame(sample);
          return;
        }
        const group = image.nextElementSibling;
        window.phaseSamples[phase] = {
          placeholder: Number(getComputedStyle(group.children[0]).opacity),
          preview: Number(getComputedStyle(group.children[1]).opacity),
          image: Number(getComputedStyle(image).opacity),
          previewDisplay: getComputedStyle(group.children[1]).display,
          previewContent: group.children[1].style.content,
        };
      });
    });
  });
  await addImage(page, 'url("/preview.jpg")', true, "proposal-photo");
  await page.waitForFunction(() => {
    const placeholder = document.querySelector('[data-image-preview-part="placeholder"]');
    return placeholder && getComputedStyle(placeholder).opacity === "1"
      && document.querySelector("#test-image").dataset.imagePreviewPhase === "waiting";
  });
  await preview.fulfill({ contentType: "image/jpeg", body: photo });
  await page.waitForFunction(() => window.phaseSamples.preview);
  const first = await page.evaluate(() => window.phaseSamples.preview);
  assert.ok(first.placeholder > 0 && first.placeholder < 1, JSON.stringify(first));
  assert.ok(first.preview > 0 && first.preview < 1, JSON.stringify(first));
  assert.ok(Math.abs(first.placeholder + first.preview - 1) < 0.1, JSON.stringify(first));
  await page.waitForFunction(() =>
    getComputedStyle(document.querySelector('[data-image-preview-part="preview"]')).opacity === "1");
  await main.fulfill({ contentType: "image/jpeg", body: photo });
  await page.waitForFunction(() => window.phaseSamples.image);
  const second = await page.evaluate(() => window.phaseSamples.image);
  assert.ok(second.preview > 0 && second.preview < 1, JSON.stringify(second));
  assert.ok(second.image > 0 && second.image < 1, JSON.stringify(second));
  assert.ok(Math.abs(second.preview + second.image - 1) < 0.1, JSON.stringify(second));
  assert.notEqual(second.previewDisplay, "none");
  assert.ok(second.previewContent.includes("preview.jpg"));
  await page.waitForFunction(() =>
    !document.querySelector('[data-image-preview-part="preview"]').style.content);
});

test("demo crossfades waiting directly to image when no preview is provided", async (t) => {
  const page = await fixture(t);
  await installDemoStyles(page);
  let main;
  await page.route("**/main.jpg", (route) => { main = route; });
  await addImage(page, "", true, "proposal-photo");
  await page.waitForFunction(() =>
    document.querySelector("#test-image").dataset.imagePreviewPhase === "waiting"
    && getComputedStyle(document.querySelector('[data-image-preview-part="placeholder"]')).opacity === "1");
  await page.evaluate(() => {
    window.modules.core.imagePreviewV2.subscribe(({ image, phase }) => {
      if (image.id !== "test-image" || phase !== "image") return;
      const start = performance.now();
      requestAnimationFrame(function sample(time) {
        if (time - start < 70) return requestAnimationFrame(sample);
        window.directSample = {
          waiting: Number(getComputedStyle(image.nextElementSibling.children[0]).opacity),
          image: Number(getComputedStyle(image).opacity),
        };
      });
    });
  });
  await main.fulfill({ contentType: "image/jpeg", body: photo });
  await page.waitForFunction(() => window.directSample);
  const sample = await page.evaluate(() => window.directSample);
  assert.ok(sample.waiting > 0 && sample.waiting < 1, JSON.stringify(sample));
  assert.ok(sample.image > 0 && sample.image < 1, JSON.stringify(sample));
  assert.ok(Math.abs(sample.waiting + sample.image - 1) < 0.1, JSON.stringify(sample));
});

test("interrupted crossfade does not clear a reactivated preview", async (t) => {
  const page = await fixture(t);
  await installDemoStyles(page);
  let main;
  await page.route("**/main.jpg", (route) => { main = route; });
  await page.route("**/replacement.jpg", () => {});
  await page.route("**/preview.jpg", (route) => route.fulfill({ contentType: "image/jpeg", body: photo }));
  await addImage(page, 'url("/preview.jpg")', true, "proposal-photo");
  await page.waitForFunction(() =>
    getComputedStyle(document.querySelector('[data-image-preview-part="preview"]')).opacity === "1");
  await main.fulfill({ contentType: "image/jpeg", body: photo });
  await page.waitForSelector('img[data-image-preview-phase="image"]');
  await page.$eval("#test-image", (image) => { image.src = "/replacement.jpg"; });
  await page.waitForSelector('img[data-image-preview-phase="preview"]');
  await page.waitForTimeout(600);
  const active = await page.$eval('[data-image-preview-part="preview"]', (part) => ({
    content: part.style.content,
    opacity: getComputedStyle(part).opacity,
    display: getComputedStyle(part).display,
  }));
  assert.ok(active.content.includes("preview.jpg"));
  assert.equal(active.opacity, "1");
  assert.notEqual(active.display, "none");
});

test("crossfades are immediate with disabled transitions or reduced motion", async (t) => {
  for (const mode of ["disabled", "reduced-motion"]) {
    await t.test(mode, async (t) => {
      const page = await fixture(t);
      if (mode === "reduced-motion") await page.emulateMedia({ reducedMotion: "reduce" });
      else await page.evaluate(() => document.documentElement.classList.add("no-preview-transitions"));
      await installDemoStyles(page);
      let main;
      await page.route("**/main.jpg", (route) => { main = route; });
      await addImage(page, "red", true, "proposal-photo");
      await page.waitForSelector('img[data-image-preview-phase="preview"]');
      await page.evaluate(() => {
        window.modules.core.imagePreviewV2.subscribe(({ image, phase }) => {
          if (image.id !== "test-image" || phase !== "image") return;
          window.immediateSample = {
            opacity: getComputedStyle(image).opacity,
            display: getComputedStyle(image.nextElementSibling.children[1]).display,
            animations: image.parentElement.getAnimations({ subtree: true }).length,
          };
        });
      });
      await main.fulfill({ contentType: "image/jpeg", body: photo });
      await page.waitForFunction(() => window.immediateSample);
      assert.deepEqual(await page.evaluate(() => window.immediateSample), {
        opacity: "1", display: "none", animations: 0,
      });
    });
  }
});

test("revised gallery loads all formats without changing the original API", async (t) => {
  const page = await fixture(t);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/images/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 200));
    await route.continue();
  });
  await page.goto(`${base}/image-preview-v2.html`);
  await page.waitForFunction(() =>
    document.querySelector("#galleryStatus").textContent.startsWith("All "));
  for (const value of ["thumbhash", "lqip", "avif", "color", "none", "progressive-jpeg"]) {
    await page.selectOption("#previewFormatSelect", value);
    await page.waitForFunction(() =>
      document.querySelector("#galleryStatus").textContent.startsWith("All "));
  }
  assert.equal(await page.evaluate(() => "previewSrc" in HTMLImageElement.prototype), false);
  assert.deepEqual(errors, []);
});

test("gallery demonstrates actual image crossfades even on a fast local server", async (t) => {
  const page = await fixture(t);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    window.observedImageCrossfades = 0;
    new MutationObserver((records) => {
      for (const { target } of records) {
        if (target.dataset.imagePreviewPhase !== "image") continue;
        if (target.getAnimations().some((animation) => animation.transitionProperty === "opacity")) {
          window.observedImageCrossfades += 1;
        }
      }
    }).observe(document, {
      subtree: true, attributes: true, attributeFilter: ["data-image-preview-phase"],
    });
  });
  await page.route("**/images/**", (route) => route.fulfill({ contentType: "image/jpeg", body: photo }));
  await page.goto(`${base}/image-preview-v2.html`);
  await page.waitForFunction(() =>
    document.querySelector("#galleryStatus").textContent.startsWith("All "));
  assert.equal(await page.$eval("#deliverySelect", (control) => control.value), "800",
    await page.locator("#transitionStatus").textContent());
  assert.ok(await page.evaluate(() => window.observedImageCrossfades > 0),
    "A fast final-image load skipped every visible image crossfade.");
  assert.deepEqual(await page.evaluate(async () =>
    (await navigator.serviceWorker.getRegistrations()).map((registration) => registration.scope)),
  [`${base}/image-preview-v2.html`]);
  assert.ok(await page.$eval(".photo-card-frame img", (image) =>
    image.src.includes("preview-demo-delay=800") && image.naturalWidth > 0));

  await page.selectOption("#deliverySelect", "0");
  await page.waitForFunction(() =>
    document.querySelector("#galleryStatus").textContent.startsWith("All "));
  assert.equal(await page.$eval(".photo-card-frame img", (image) =>
    image.src.includes("preview-demo-delay")), false);
  await page.waitForFunction(() =>
    document.querySelector("#transitionStatus").textContent.includes("Fast loading"));

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.selectOption("#deliverySelect", "800");
  await page.evaluate(() => { window.observedImageCrossfades = 0; });
  await page.waitForFunction(() =>
    document.querySelector("#galleryStatus").textContent.startsWith("All "));
  assert.equal(await page.evaluate(() => window.observedImageCrossfades), 0);
  assert.match(await page.locator("#transitionStatus").textContent(), /reduced-motion/);
});

test("no-source and offscreen lazy images do not initiate preview requests", async (t) => {
  const page = await fixture(t);
  let requests = 0;
  await page.route("**/preview.jpg", (route) => {
    requests += 1;
    return route.fulfill({ contentType: "image/jpeg", body: photo });
  });
  await page.route("**/main.jpg", () => {});
  await page.evaluate(() => {
    const empty = new Image(100, 100);
    empty.id = "empty";
    empty.preview = 'url("/preview.jpg")';
    const lazy = new Image(100, 100);
    lazy.id = "lazy";
    lazy.loading = "lazy";
    lazy.style.cssText = "display:block;margin-top:10000px";
    lazy.preview = 'url("/preview.jpg")';
    lazy.src = "/main.jpg";
    document.body.append(empty, lazy);
  });
  await page.waitForTimeout(100);
  assert.equal(requests, 0);
  assert.equal(await page.$eval("#empty", (image) => image.style.content), "");
  await page.$eval("#lazy", (image) => image.scrollIntoView());
  await page.waitForFunction(() => document.querySelector("#lazy").style.content.includes("preview.jpg"));
  assert.equal(requests, 1);
  await page.$eval("#lazy", (image) => { image.removeAttribute("src"); });
  await page.waitForFunction(() => !document.querySelector("#lazy").style.content);
});

test("native Image.preview is detected before installation and left untouched", async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addInitScript(() => {
    Object.defineProperty(HTMLImageElement.prototype, "preview", {
      configurable: true, get() { return "native sentinel"; },
    });
  });
  await page.goto(`${base}/fixture`);
  await page.waitForFunction(() => window.modules);
  assert.deepEqual(await page.evaluate(() => ({
    native: window.modules.core.imagePreviewV2.nativeSupport,
    value: new Image().preview,
    previewset: "previewset" in HTMLImageElement.prototype,
  })), { native: true, value: "native sentinel", previewset: false });
});
