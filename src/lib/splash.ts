/**
 * The opening animation: the ₹ tile pops in and draws itself, and a ring
 * orbits while the app gets your data. Its markup and styles are in
 * index.html (the #splash element), so it's on screen the moment the page
 * opens, before any of the app's code has loaded. The app only shows and
 * hides it from here.
 */

/** Let the ₹ finish drawing before it fades, so it never just flickers. */
const MIN_SHOWN_MS = 850;
/** How long the fade-out takes (matches the transition in index.html). */
const FADE_MS = 360;

let shownAt = 0; // performance.now() when it last appeared; 0 = with the page
let timer = 0;

const splash = () => document.getElementById("splash");

/** Bring it back, from the start of the animation (e.g. just after signing in). */
export function showSplash() {
  window.clearTimeout(timer);
  const el = splash();
  if (!el || !el.classList.contains("mm-splash--out")) return; // already showing
  // A fresh copy plays the animation from the beginning again.
  const fresh = el.cloneNode(true) as HTMLElement;
  fresh.classList.remove("mm-splash--out", "mm-splash--gone");
  el.replaceWith(fresh);
  shownAt = performance.now();
}

/** Fade it out, once it has been up long enough to finish drawing. */
export function hideSplash() {
  const el = splash();
  if (!el || el.classList.contains("mm-splash--out")) return;
  window.clearTimeout(timer);
  const wait = Math.max(0, shownAt + MIN_SHOWN_MS - performance.now());
  timer = window.setTimeout(() => {
    el.classList.add("mm-splash--out");
    // Out of the way entirely once faded, so its animations stop running.
    timer = window.setTimeout(() => el.classList.add("mm-splash--gone"), FADE_MS + 40);
  }, wait);
}
