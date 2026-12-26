// ./src/adapters/capture.mjs
/**
 * Small viewport captures for the pixel probes (focus, contrast).
 *
 * `page.screenshot()` prepares and restores every frame around each capture, which dominates probes that take a
 * hundred of them. Chromium can capture the same region directly over CDP in about half the time with identical
 * pixels. That is only safe while nothing animates (the probes switch CSS animations off themselves), so callers say
 * whether the page still animates. Every other case, and every other browser, uses `page.screenshot()`.
 */

import { decodePng } from '../core/png.mjs';

export async function createCapturer(page) {
  let session = null;
  try {
    session = await page.context().newCDPSession(page);
  } catch {
    // Firefox and WebKit have no CDP session.
  }
  return {
    /** @param {{ x: number, y: number, width: number, height: number }} clip Viewport coordinates. */
    async capture(clip, { still = false, scroll } = {}) {
      if (session && still && scroll) {
        try {
          const { data } = await session.send('Page.captureScreenshot', {
            format: 'png',
            optimizeForSpeed: true,
            clip: { ...clip, x: clip.x + scroll.x, y: clip.y + scroll.y, scale: 1 }
          });
          const image = decodePng(Buffer.from(data, 'base64'));
          // A device scale factor other than 1 or a clamped clip would not match page.screenshot().
          if (image.width === clip.width * (scroll.scale ?? 1) && image.height === clip.height * (scroll.scale ?? 1)) return image;
        } catch {
          // Fall through to the portable capture.
        }
      }
      return decodePng(await page.screenshot({ type: 'png', clip, animations: 'disabled', caret: 'hide' }));
    },
    async close() {
      await session?.detach().catch(() => {});
    }
  };
}
