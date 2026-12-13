import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

const RESTORE_MS = 1500;

/**
 * Every page starts at its top. The scrolling box is <main>, which stays put while the page inside
 * it changes, so without this a page opened from halfway down the last one opened halfway down too.
 *
 * Going back returns to where the student was, once enough of the page has loaded to reach it.
 * A change after the "?" (a filter, a month, a tab) is the same page and is never moved.
 *
 * This sits before the page itself, so a page that opens at a particular part still can.
 */
export function PageScroll() {
  const { key, pathname } = useLocation();
  const action = useNavigationType();
  const places = useRef(new Map<string, number>());
  const current = useRef(key);
  const shown = useRef(pathname);

  useEffect(() => {
    const main = document.getElementById('content');
    if (!main) return;
    const remember = () => { places.current.set(current.current, main.scrollTop); };
    main.addEventListener('scroll', remember, { passive: true });
    return () => main.removeEventListener('scroll', remember);
  }, []);

  useLayoutEffect(() => {
    current.current = key;
    if (shown.current === pathname) return;
    shown.current = pathname;
    const main = document.getElementById('content');
    if (!main) return;
    // The window itself isn't meant to move, and never should stay moved.
    window.scrollTo({ top: 0, behavior: 'instant' });
    const target = action === 'POP' ? places.current.get(key) ?? 0 : 0;
    main.scrollTo({ top: 0, behavior: 'instant' });
    if (target === 0) return;
    const started = performance.now();
    let frame = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      for (const name of ['wheel', 'touchstart', 'pointerdown', 'keydown']) window.removeEventListener(name, stop);
    };
    const look = () => {
      // The page itself, or the student, has already chosen a place.
      if (main.scrollTop > 0) { stop(); return; }
      if (main.scrollHeight - main.clientHeight >= target || performance.now() - started > RESTORE_MS) {
        main.scrollTo({ top: target, behavior: 'instant' });
        stop();
        return;
      }
      frame = requestAnimationFrame(look);
    };
    for (const name of ['wheel', 'touchstart', 'pointerdown', 'keydown']) window.addEventListener(name, stop, { passive: true });
    frame = requestAnimationFrame(look);
    return stop;
  }, [action, key, pathname]);

  return null;
}
