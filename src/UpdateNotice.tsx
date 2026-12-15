import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { bundleOf, refreshPortal } from './bundle';
import { unsavedWording } from './TemplateEditor';

/**
 * A tab that stays open keeps running the version it loaded. This looks for a newer release when the tab opens, when you
 * return to it and every five minutes, then offers a one-click refresh. It also refreshes by itself when you move to
 * another screen, unless there is unsaved wording.
 */
export function UpdateNotice() {
  const [stale, setStale] = useState(false);
  useEffect(() => {
    const running = bundleOf(document.documentElement.innerHTML);
    if (!running) return; // local development has no release file name
    const check = async () => {
      try {
        const latest = bundleOf(await (await fetch('/?check=' + Date.now(), { cache: 'no-store' })).text());
        if (latest && latest !== running) setStale(true);
      } catch { /* offline or busy: try again later */ }
    };
    const onVisible = () => { if (document.visibilityState === 'visible') void check(); };
    void check();
    const timer = window.setInterval(() => void check(), 300_000);
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, []);
  useEffect(() => {
    if (!stale) return;
    const onMove = () => { if (!unsavedWording.current) refreshPortal(); };
    window.addEventListener('hashchange', onMove);
    return () => window.removeEventListener('hashchange', onMove);
  }, [stale]);
  if (!stale) return null;
  return <div className="update-notice" role="status">
    <span>A new version of the portal is ready.</span>
    <button type="button" className="button small primary" onClick={refreshPortal}><RefreshCw size={14}/> Refresh now</button>
  </div>;
}
