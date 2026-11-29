// Full screen and the installed web app: the Fullscreen API with the prefixes older Safari wants, a landscape lock
// where the browser allows one, and whether the page is already running as an installed app (the home screen's
// standalone display). iPhone Safari has no Fullscreen API for pages, so there the way to full screen is Add to Home
// Screen (public/manifest.webmanifest). Nothing here touches the journey.
type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitFullscreenEnabled?: boolean; webkitExitFullscreen?: () => Promise<void> | void };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
type Lockable = ScreenOrientation & { lock?: (o: string) => Promise<void> };

/** The checks set window.__noFullscreen to see the page as iPhone Safari shows it. */
const forcedOff = (): boolean => typeof window !== 'undefined' && !!(window as unknown as { __noFullscreen?: boolean }).__noFullscreen;

export function fullscreenAvailable(): boolean {
  const d = document as FsDoc;
  return !forcedOff() && !!(d.fullscreenEnabled || d.webkitFullscreenEnabled);
}
export function isFullscreen(): boolean { const d = document as FsDoc; return !!(d.fullscreenElement || d.webkitFullscreenElement); }
/** Running from the home screen (standalone or fullscreen display), where the browser's bars are already gone. */
export function isStandalone(): boolean {
  return !!(matchMedia?.('(display-mode: standalone)').matches || matchMedia?.('(display-mode: fullscreen)').matches || (navigator as Navigator & { standalone?: boolean }).standalone);
}
/** A touch phone or tablet with no way into full screen from the page: the home screen is the way. */
export function needsHomeScreen(): boolean {
  return !fullscreenAvailable() && !isStandalone() && (matchMedia?.('(pointer: coarse)').matches ?? false);
}

export async function enterFullscreen(): Promise<boolean> {
  const el = document.documentElement as FsEl;
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
    else return false;
  } catch { return false; }
  // a phone held sideways stays sideways; where the lock isn't allowed, it simply isn't locked
  try { if (innerWidth > innerHeight) await (screen.orientation as Lockable | undefined)?.lock?.('landscape'); } catch { /* not allowed here */ }
  return true;
}
export async function exitFullscreen(): Promise<void> {
  const d = document as FsDoc;
  try { (screen.orientation as Lockable | undefined)?.unlock?.(); } catch { /* nothing locked */ }
  try { if (d.exitFullscreen && d.fullscreenElement) await d.exitFullscreen(); else if (d.webkitExitFullscreen && d.webkitFullscreenElement) await d.webkitExitFullscreen(); } catch { /* already out */ }
}
/** Calls back when full screen is entered or left, by the button, the browser's own way out, or a swipe. */
export function onFullscreenChange(f: (on: boolean) => void): void {
  const g = () => f(isFullscreen());
  document.addEventListener('fullscreenchange', g); document.addEventListener('webkitfullscreenchange', g);
}
