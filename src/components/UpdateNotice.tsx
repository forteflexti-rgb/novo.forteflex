import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';

export function UpdateNotice() {
  const { user, recovery } = useAuth();
  const [available, setAvailable] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    if (!user || available || !import.meta.env.PROD) return;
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
        if (next?.startsWith('/assets/index-') && next !== current) setAvailable(true);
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
  }, [user, available]);
  if (!user || !available || recovery || user.password_required_at) return null;
  function requestUpdate() {
    if (!window.confirm('Já salvou seu trabalho? Atualizar agora descarta alterações e mensagens que ainda não foram salvas ou enviadas. Clique em Cancelar para continuar trabalhando.')) return;
    window.location.reload();
  }
  return (
    <aside role="status" className="fixed top-3 left-1/2 -translate-x-1/2 z-[100] w-max max-w-[95vw] rounded-xl bg-teal-950 text-white shadow-xl px-4 py-3 text-sm">
      {!dismissed && <p className="mb-2">Nova versão disponível. Salve seu trabalho antes de atualizar.</p>}
      <button className="font-semibold underline" onClick={requestUpdate}>Atualizar página</button>
      {!dismissed && <button className="ml-5" onClick={() => setDismissed(true)}>Mais tarde</button>}
    </aside>
  );
}
