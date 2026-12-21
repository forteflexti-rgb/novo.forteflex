import React, { useEffect, useRef, useState } from 'react';
import { MessagesSquare, Minus, ArrowLeft, Paperclip, Send } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { mail, ChatImage } from './Communication';
function OnlineDot() {
  return (
    <span role="img" aria-label="Online" title="Online" className="relative flex w-2.5 h-2.5 shrink-0">
      <span className="absolute inset-0 rounded-full bg-green-400 opacity-80 motion-safe:animate-ping" />
      <span className="relative w-full h-full rounded-full bg-green-500" />
    </span>
  );
}
type Contact = { online: boolean; id: string; name: string; username: string };
type Alert = { id: string; name: string; sender: string; total: number };
type Message = { kind: string; attached?: boolean; id: string; body: string; mine: boolean; sent: string; seen: string | null };
export default function Chat({ canSend }: { canSend: boolean }) {
  const admin = useAuth().user?.role === "admin";
  const [open, O] = useState(false),
    [peer, P] = useState(''),
    [contacts, C] = useState<Contact[]>([]),
    [alerts, A] = useState<Alert[]>([]),
    [messages, M] = useState<Message[]>([]);
  const [drafts, D] = useState<Record<string, string>>({}),
    [filter, F] = useState(''),
    [error, E] = useState(''),
    [offline, H] = useState(false),
    [busy, B] = useState(false),
    [revision, R] = useState(0);
  const notified = useRef(new Set<string>()),
    bottom = useRef<HTMLDivElement>(null),
    attempt = useRef({ peer: '', body: '', nonce: '' });
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const tab_id = crypto.randomUUID();
    let active = true;
    const pulse = async (connected: boolean) => {
      if (!supabase) return;
      try {
        await supabase.rpc('chat_heartbeat', { tab_id, connected });
      } catch {
        /* retry on next heartbeat */
      }
    };
    const beat = () => {
      if (active && navigator.onLine) void pulse(true);
    };
    const leave = () => {
      active = false;
      void pulse(false);
    };
    const resume = () => {
      active = true;
      beat();
    };
    const disconnect = () => H(true);
    beat();
    const timer = setInterval(beat, 15000);
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', resume);
    window.addEventListener('online', beat);
    window.addEventListener('offline', disconnect);
    document.addEventListener('visibilitychange', beat);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', resume);
      window.removeEventListener('online', beat);
      window.removeEventListener('offline', disconnect);
      document.removeEventListener('visibilitychange', beat);
      leave();
    };
  }, []);
  const [photos, setPhotos] = useState<Record<string,string>>({});
  const photo = photos[peer];
  const [failedFiles,setFailedFiles]=useState<Record<string,boolean>>({});
  const missingPhoto=failedFiles[peer]===true;
  function attach(target: string, value: string, failed=false) {
    setFailedFiles(prev=>({...prev,[target]:failed}));
    setPhotos(prev => ({ ...prev, [target]: value }));
    attempt.current.body = '';
  }
  async function prepare(file: File) {
    B(true);
    E('');
    try {
      if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 10485760)
        throw new Error();
      const source = new Image();
      const url=URL.createObjectURL(file);
      let encoded='';
      try {
        source.src=url;
        await source.decode();
        const canvas=document.createElement('canvas');
        const ctx=canvas.getContext('2d')!;
        for(const max of [1200,960,720]){
          const scale=Math.min(1,max/Math.max(source.naturalWidth,source.naturalHeight));
          canvas.width=Math.max(1,Math.round(source.naturalWidth*scale));
          canvas.height=Math.max(1,Math.round(source.naturalHeight*scale));
          ctx.fillStyle='#fff';
          ctx.fillRect(0,0,canvas.width,canvas.height);
          ctx.drawImage(source,0,0,canvas.width,canvas.height);
          encoded=canvas.toDataURL('image/jpeg',0.76).split(',')[1];
          if(encoded && encoded.length<=1048576) break;
        }
      } finally { URL.revokeObjectURL(url); }
      if(!encoded || encoded.length>1048576) throw new Error();
      attach(peer,encoded);
    } catch {
      attach(peer,'',true);
    } finally { B(false); }
  }
  const broadcast = peer === 'all' && admin;
  const [notice, setNotice] = useState('');
  const draft = drafts[peer] || '';
  function select(id: string) {
    if (!open) {
      setReady(false);
      C([]);
    }
    setNotice('');
    P(id);
    M([]);
    E('');
    F('');
    O(true);
  }
  function refresh() {
    R((n) => n + 1);
    window.dispatchEvent(new Event('mail:change'));
  }
  useEffect(() => {
    let alive = true,
      loading = false;
    let pending: AbortController | undefined;
    async function sync() {
      if (!alive || loading || document.hidden || !navigator.onLine) return;
      loading = true;
      const controller = new AbortController();
      pending = controller;
      const timeout = setTimeout(() => controller.abort(), 12000);
      try {
        const { data, error } = await supabase!.rpc('portal_chat', { peer: broadcast ? null : peer || null, expanded: open }).abortSignal(controller.signal);
        if (!alive) return;
        if (error) {
          if (error.code === 'PT401' || error.code === '42501' || error.code === 'P0001' || error.code?.startsWith('PGRST3')) {
            M([]);
            C([]);
            A([]);
          }
          throw error;
        }
        if (!navigator.onLine) return;
        H(false);
        const unread: Alert[] = data.alerts;
        A(unread);
        if (open) {
          setReady(true);
          C(data.contacts);
          if (peer && !broadcast && !data.contacts.some((c: Contact) => c.id === peer)) {
            select('');
            E('Contato indisponível. O histórico está em Mensagens.');
            return;
          }
          M(data.thread || []);
        }
        const incoming = unread.find((a) => !notified.current.has(a.id));
        if (incoming) {
          unread.forEach((a) => notified.current.add(a.id));
          window.dispatchEvent(new Event('mail:change'));
          if (!open) select(incoming.sender);
        }
      } catch {
        // Keep the last successful snapshot during transient network errors.
        if (alive) H(true);
      } finally {
        clearTimeout(timeout);
        pending = undefined;
        loading = false;
      }
    }
    sync();
    const timer = setInterval(sync, open ? 3000 : 6000);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('online', sync);
    window.addEventListener('mail:change', sync);
    return () => {
      alive = false;
      pending?.abort();
      window.removeEventListener('online', sync);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('mail:change', sync);
    };
  }, [open, peer, revision, broadcast]);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'nearest' });
  }, [messages.at(-1)?.id, open]);
  async function act(id?: string) {
    if (busy || offline || (!id && missingPhoto)) return;
    B(true);
    E('');
    try {
      if (id) await mail('read', { id });
      else {
        const body = draft.trim() || (photo ? 'Imagem' : '');
        if (!body) return;
        if (attempt.current.peer !== peer || attempt.current.body !== body)
          attempt.current = { peer, body, nonce: crypto.randomUUID() };
        if (broadcast && !window.confirm('Enviar a todos os demais usuários ativos com comunicação habilitada, inclusive os offline?')) return;
        await mail('send', { kind: broadcast ? 'all' : 'direct', image: photo || undefined, body, target: peer, nonce: attempt.current.nonce });
        if (broadcast) {
          select('');
          setNotice('Mensagem enviada a todos. Consulte as leituras em Mensagens → Enviadas.');
        }
        attach(peer, '');
        attempt.current.nonce = '';
        attempt.current.body = '';
        D((d) => ({ ...d, [peer]: '' }));
      }
      refresh();
    } catch (e: any) {
      E(e.message);
    } finally {
      B(false);
    }
  }
  const current = contacts.find((c) => c.id === peer);
  const other = alerts.find((a) => a.sender !== peer);
  const count = alerts.reduce((n, a) => n + a.total, 0);
  const badge = (n: number) =>
    n > 0 ? <span className="rounded-full bg-amber-300 text-slate-950 text-xs px-2 py-1">{n}</span> : null;
  return (
    <aside aria-label="Chat interno" className="fixed z-[60] bottom-3 right-3 text-sm text-slate-800">
      {!open ? (
        <button
          onClick={() => select('')}
          className="flex items-center gap-2 bg-teal-900 text-white rounded-full shadow-lg px-4 py-3"
        >
          <MessagesSquare size={18} />
          Chat {badge(count)}
        </button>
      ) : (
        <section className="w-[min(23rem,calc(100vw-1.5rem))] h-[min(32rem,85dvh)] rounded-2xl overflow-hidden border bg-white shadow-2xl flex flex-col">
          <header className="flex gap-3 bg-teal-900 text-white items-center p-3">
            {peer && (
              <button aria-label="Ver contatos" disabled={busy} onClick={() => select('')}>
                <ArrowLeft />
              </button>
            )}
            {current?.online && <OnlineDot />}
            <strong className="truncate flex-1">
              {broadcast ? 'Enviar a todos' : peer
                ? current?.name || alerts.find((a) => a.sender === peer)?.name || 'Conversa'
                : 'Contatos · ' + contacts.length}
            </strong>
            {badge(count)}
            <button aria-label="Minimizar chat" onClick={() => O(false)}>
              <Minus />
            </button>
          </header>
          {offline && <p className="p-3 text-red-800">Reconectando… As informações podem estar desatualizadas.</p>}
          {error && (
            <p role="alert" className="p-2 text-red-800">
              {error}
            </p>
          )}
          {!peer ? (
            <>
              {notice && <p role="status" className="p-2 text-teal-800">{notice}</p>}
              {admin && <button className="p-3 text-teal-900 bg-teal-50 font-bold text-left" onClick={() => select('all')}>Enviar a todos</button>}
              <input
                className="border rounded-lg m-3 p-2"
                type="search"
                placeholder="Buscar por nome ou usuário"
                value={filter}
                onChange={(e) => F(e.target.value)}
              />
              <div className="overflow-y-auto">
                {!offline && !ready && <p className="p-4 text-slate-500">Verificando conexões…</p>}
                {!offline && ready && !contacts.length && (
                  <p className="p-4 text-slate-500">Nenhum contato disponível.</p>
                )}
                {!!contacts.length &&
                  !contacts.some((c) =>
                    (c.name + ' ' + c.username).toLowerCase().includes(filter.toLowerCase()),
                  ) && <p className="p-4 text-slate-500">Nenhum contato encontrado.</p>}
                {contacts
                  .filter((c) => (c.name + ' ' + c.username).toLowerCase().includes(filter.toLowerCase()))
                  .sort(
                    (a, b) =>
                      Number(alerts.some((v) => v.sender === b.id)) -
                      Number(alerts.some((v) => v.sender === a.id)),
                  )
                  .map((c) => (
                    <button
                      key={c.id}
                      className="p-3 w-full text-left border-b hover:bg-teal-50 flex items-center"
                      onClick={() => select(c.id)}
                    >
                      {c.online ? <OnlineDot /> : <span className="w-2.5 h-2.5 rounded-full bg-slate-400" />}
                      <span className="flex-1 ml-3">
                        {c.name}
                        <small className="block text-slate-500">{c.username} · {c.online ? 'Online' : 'Offline'}</small>
                      </span>
                      {badge(alerts.find((a) => a.sender === c.id)?.total || 0)}
                    </button>
                  ))}
              </div>
            </>
          ) : (
            <>
              {broadcast && <p className="p-3 bg-teal-50">Todos os demais usuários ativos com comunicação habilitada receberão a mensagem, inclusive os offline.</p>}
              {current && !current.online && <p className="p-2 text-slate-600">Offline · A mensagem ficará disponível no próximo acesso.</p>}
              {other && (
                <button disabled={busy} className="bg-amber-50 p-2" onClick={() => select(other.sender)}>
                  Nova mensagem de {other.name} →
                </button>
              )}
              <div className="flex-1 min-h-0 overflow-y-auto bg-slate-100 p-3 space-y-2" role="log">
                {messages.length === 60 && <p className="text-xs text-center">Últimas 60 mensagens</p>}
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={
                      'rounded-xl p-3 w-fit max-w-[90%] shadow-sm ' +
                      (m.mine ? 'ml-auto bg-teal-100' : 'bg-white')
                    }
                  >
                    {m.kind === 'all' && <strong className="text-xs text-teal-800">Comunicado geral</strong>}
                    <p className="whitespace-pre-wrap break-words">{m.body}</p>
                    {m.attached && <ChatImage key={m.id} id={m.id} />}
                    <small className="block mt-1 text-slate-600">
                      {new Date(m.sent).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
                      {m.mine && m.seen ? ' · Lida' : ''}
                    </small>
                    {!m.mine && !m.seen && (
                      <button
                        disabled={busy}
                        className="text-teal-800 text-xs font-semibold"
                        onClick={() => act(m.id)}
                      >
                        Confirmar leitura
                      </button>
                    )}
                  </div>
                ))}
                <div ref={bottom} />
              </div>
              {missingPhoto && <div role="alert" className="p-3 text-red-800 bg-red-50">
                A imagem não foi anexada. Tente novamente com JPG, PNG ou WebP de até 10 MB.
                <button type="button" disabled={busy} className="block underline font-semibold" onClick={()=>attach(peer,'')}>Continuar sem imagem</button>
              </div>}
              {photo && <div className="flex items-center gap-3 px-3">
                <img className="h-16 max-w-32 object-contain" src={'data:image/jpeg;base64,'+photo} alt="Prévia" />
                <button disabled={busy} onClick={() => attach(peer,'')}>Remover imagem</button>
              </div>}
              {broadcast || (canSend && current) ? (
                <form
                  className="p-2 flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void act();
                  }}
                >
                  <label className="cursor-pointer flex flex-col items-center justify-center rounded-lg bg-teal-50 text-teal-900 font-semibold text-xs p-2 focus-within:ring" title="Anexar imagem">
                    <Paperclip size={20}/> Imagem
                    <input type="file" aria-label="Anexar imagem" className="sr-only" disabled={busy}
                      accept="image/jpeg,image/png,image/webp" onChange={e => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) void prepare(file);
                      }}/>
                  </label>
                  <textarea
                    onPaste={e=>{
                      const file=Array.from(e.clipboardData.files).find(f=>f.type.startsWith('image/'));
                      if(file && !busy){ e.preventDefault(); void prepare(file); }
                    }}
                    aria-label="Mensagem"
                    placeholder="Digite sua mensagem"
                    className="border rounded-lg p-2 flex-1 min-w-0 resize-none"
                    rows={2}
                    disabled={busy}
                    maxLength={4000}
                    value={draft}
                    onChange={(e) => D({ ...drafts, [peer]: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        void act();
                      }
                    }}
                  />
                  <button
                    aria-label="Enviar"
                    className="rounded-xl bg-teal-800 px-3 text-white disabled:opacity-40"
                    disabled={offline || busy || missingPhoto || (!draft.trim() && !photo)}
                  >
                    <Send size={18} />
                  </button>
                </form>
              ) : (
                <p className="p-2">Envio indisponível</p>
              )}
            </>
          )}
        </section>
      )}
    </aside>
  );
}
