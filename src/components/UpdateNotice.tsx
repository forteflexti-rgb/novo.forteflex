import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';

export function UpdateNotice() {
  const { user, recovery } = useAuth();
  const [version, setVersion] = useState('');
  const [dismissed, setDismissed] = useState('');
  useEffect(() => {
    if (!user || !import.meta.env.PROD) return;
    const selector = 'script[type="module"][src]';
    const current = document.querySelector(selector)?.getAttribute('src');
    const controller = new AbortController();
    let pending = false;
    async function check() {
      if (document.hidden || pending || !current) return;
      pending = true;
      try {
        const res = await fetch('/', { cache: 'no-store', signal: controller.signal });
        if (!res.ok || res.redirected) return;
        const html = new DOMParser().parseFromString(await res.text(), 'text/html');
        const next = html.querySelector(selector)?.getAttribute('src');
        if (next?.startsWith('/assets/index-') && next !== current) setVersion(next);
      } catch {
        // Check again when connectivity returns.
      } finally {
        pending = false;
      }
    }
    const timer = window.setInterval(check, 60000);
    document.addEventListener('visibilitychange', check);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [user]);
  if (!user || !version || dismissed === version || recovery || user.password_required_at) return null;
  return (
    <aside role="status" className="fixed top-3 left-1/2 -translate-x-1/2 z-[100] w-max max-w-[95vw] rounded-xl bg-teal-950 text-white shadow-xl px-4 py-3 text-sm">
      Nova versão disponível. Você pode continuar trabalhando.
      <button type="button" className="ml-4 font-semibold underline" onClick={() => setDismissed(version)}>Fechar</button>
    </aside>
  );
}
