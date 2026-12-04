// The splash screen tells the rest of the app when it is gone, so the Events banner never opens underneath it.
let state: 'idle' | 'showing' | 'done' = 'idle';
const DONE_EVENT = 'sm:splash-done';

export function setSplashState(v: 'showing' | 'done') {
  if (state === 'done') return;
  state = v;
  if (v === 'done') { try { window.dispatchEvent(new Event(DONE_EVENT)); } catch { /* ignore */ } }
}

/** Runs `cb` once the splash has finished (right away if no splash is shown). Returns an unsubscribe. */
export function afterSplash(cb: () => void): () => void {
  if (state !== 'showing') { cb(); return () => {}; }
  const h = () => cb();
  window.addEventListener(DONE_EVENT, h, { once: true });
  return () => window.removeEventListener(DONE_EVENT, h);
}
