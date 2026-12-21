import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import type { CatalogData } from '../types';
export async function mail(action: string, args: object = {}) {
  const { data, error } = await supabase!.rpc('portal_mail', { action, args });
  if (error) throw new Error(error.message);
  return data;
}
type Item = {
  id: string;
  sender: string;
  author: string;
  attached?: boolean;
  body: string;
  sent: string;
  kind: string;
  mine: boolean;
  unread: boolean;
  receipts: { name: string; seen: string | null }[];
};
const field = 'rounded-lg border border-slate-300 bg-white p-3 min-w-0 w-full text-sm';
const primary = 'rounded-lg bg-blue-700 text-white px-4 py-2 disabled:opacity-50';
const date = (s: string) => new Date(s).toLocaleString('pt-BR');
const kinds: Record<string, string> = {
  direct: 'Mensagem privada',
  sector: 'Comunicado de setor',
  all: 'Enviar a todos',
};
export default function Communication({ catalog }: { catalog: CatalogData | null }) {
  const { user } = useAuth();
  const p = user!.permissions,
    admin = user!.role === 'admin';
  const [folder, F] = useState('inbox'),
    [search, S] = useState(''),
    [offset, O] = useState(0),
    [refresh, R] = useState(0);
  const [items, I] = useState<Item[]>([]),
    [people, P] = useState<{ id: string; name: string }[]>([]);
  const [kind, K] = useState(''),
    [target, T] = useState(''),
    [body, B] = useState(''),
    [busy, W] = useState(false),
    [error, E] = useState(''),
    [notice, N] = useState('');
  const [nonce, A] = useState(''),
    [loading, L] = useState(true);
  useEffect(() => {
    let alive = true;
    const load = () =>
      mail('list', { folder, search, offset })
        .then((d) => {
          if (alive) {
            I(d.items || []);
            P(d.people || []);
          }
        })
        .catch((e) => {
          if (alive) {
            I([]);
            P([]);
            E(e.message);
          }
        })
        .finally(() => {
          if (alive) L(false);
        });
    L(true);
    const delay = setTimeout(load, 200),
      timer = setInterval(() => {
        if (!document.hidden) load();
      }, 30000);
    return () => {
      alive = false;
      clearTimeout(delay);
      clearInterval(timer);
    };
  }, [folder, search, offset, refresh]);
  function compose(k: string, to = '') {
    K(k);
    T(to);
    B('');
    A(crypto.randomUUID());
    E('');
    N('');
    window.scrollTo(0, 0);
  }
  async function run(id?: string) {
    W(true);
    E('');
    N('');
    try {
      await (id ? mail('read', { id }) : mail('send', { kind, target, body: body.trim(), nonce }));
      if (!id) {
        K('');
        B('');
        F('sent');
        S('');
        O(0);
        N('Mensagem enviada.');
      }
      R((x) => x + 1);
      window.dispatchEvent(new Event('mail:change'));
    } catch (e: any) {
      E(e.message);
    } finally {
      W(false);
    }
  }
  return (
    <div className="space-y-4 text-sm text-slate-800">
      <div className="flex flex-wrap gap-2">
        {Object.entries(kinds)
          .filter(([k]) =>
            k === 'direct'
              ? p.direct !== false
              : admin || (k === 'sector' && p.announce_sector && user?.sector_id),
          )
          .map(([k, label]) => (
            <button
              className={primary}
              disabled={!!kind}
              key={k}
              onClick={() => compose(k, k === 'sector' && !admin ? user!.sector_id! : '')}
            >
              {label}
            </button>
          ))}
      </div>
      {error && (
        <p role="alert" className="text-red-800">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-green-800">
          {notice}
        </p>
      )}
      {kind && (
        <form
          className="bg-white border rounded-xl p-5 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run();
          }}
        >
          <fieldset disabled={busy} className="space-y-3">
            <legend className="font-bold">{kinds[kind]}</legend>
            {kind === 'all' ? (
              <p>Todos os demais usuários ativos com comunicação habilitada receberão este comunicado.</p>
            ) : kind === 'sector' && !admin ? (
              <p>Destinatários do seu setor</p>
            ) : (
              <select
                className={field}
                aria-label="Destinatário"
                required
                value={target}
                onChange={(e) => T(e.target.value)}
              >
                <option value="">Selecione {kind === 'direct' ? 'a pessoa' : 'o setor'}</option>
                {(kind === 'direct' ? people : catalog?.sectors || []).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            )}
            <textarea
              className={field}
              rows={4}
              required
              maxLength={4000}
              placeholder="Escreva sua mensagem"
              value={body}
              onChange={(e) => B(e.target.value)}
            />
            <button className={primary} disabled={!body.trim()}>
              Enviar
            </button>
            <button type="button" className="ml-4" onClick={() => K('')}>
              Cancelar
            </button>
          </fieldset>
        </form>
      )}
      <div className="flex flex-wrap gap-1 items-center">
        {[
          ['inbox', 'Entrada'],
          ['unread', 'Não lidas'],
          ['news', 'Comunicados'],
          ['sent', 'Enviadas'],
        ].map(([id, label]) => (
          <button
            key={id}
            className={id === folder ? primary : 'px-3 py-2'}
            onClick={() => {
              F(id);
              O(0);
            }}
          >
            {label}
          </button>
        ))}
        <input
          type="search"
          className={field + ' sm:max-w-xs sm:ml-auto'}
          placeholder="Buscar por remetente ou texto"
          value={search}
          onChange={(e) => {
            S(e.target.value);
            O(0);
          }}
        />
      </div>
      {loading ? (
        <p>Atualizando…</p>
      ) : !items.length ? (
        <p className="bg-white border p-6 rounded-xl">Nenhuma mensagem nesta página.</p>
      ) : (
        items.slice(0, 30).map((m) => (
          <article
            key={m.id}
            className={
              'bg-white rounded-xl border p-5 space-y-3 ' + (m.unread ? 'border-l-4 border-l-blue-600' : '')
            }
          >
            <header className="flex flex-wrap justify-between gap-2">
              <strong>
                {m.mine ? 'Você' : m.author} · {kinds[m.kind]}
              </strong>
              <span className="text-slate-500">{date(m.sent)}</span>
            </header>
            <p className="whitespace-pre-wrap break-words">{m.body}</p>
            {m.attached && <ChatImage key={m.id} id={m.id} />}
            {m.mine ? (
              <details>
                <summary className="cursor-pointer text-blue-800">
                  {m.kind === 'direct' ? m.receipts[0]?.name + ' · ' : ''}
                  {m.receipts.filter((x) => x.seen).length} de {m.receipts.length} confirmaram leitura
                </summary>
                {m.receipts.map((x, i) => (
                  <p key={i}>
                    {x.name} · {x.seen ? date(x.seen) : 'Pendente'}
                  </p>
                ))}
              </details>
            ) : (
              <div className="flex gap-4 text-blue-800">
                {m.unread && (
                  <button disabled={busy} onClick={() => run(m.id)}>
                    Confirmar leitura
                  </button>
                )}
                {p.direct !== false && people.some((v) => v.id === m.sender) && (
                  <button disabled={!!kind} onClick={() => compose('direct', m.sender)}>
                    Responder em privado
                  </button>
                )}
              </div>
            )}
          </article>
        ))
      )}
      <div className="flex justify-between">
        <button disabled={!offset} className="disabled:opacity-40" onClick={() => O(offset - 30)}>
          Anterior
        </button>
        <span>Página {1 + offset / 30}</span>
        <button disabled={items.length <= 30} className="disabled:opacity-40" onClick={() => O(offset + 30)}>
          Próxima
        </button>
      </div>
    </div>
  );
}

export function ChatImage({ id }: { id: string }) {
  const [revision, retry] = useState(0);
  const [photo, setPhoto] = useState<{id:string; url:string; loaded:boolean}>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let url = '';
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let attempts = 0;
    setPhoto(undefined);
    setFailed(false);
    async function load() {
      if (!active || controller) return;
      if (timer) clearTimeout(timer);
      setFailed(false);
      controller = new AbortController();
      const timeout = setTimeout(() => controller?.abort(), 15000);
      try {
        const {data,error} = await supabase!.rpc('portal_mail',{action:'image',args:{id}})
          .abortSignal(controller.signal);
        if (!active) return;
        if (error || typeof data !== 'string' || !data) throw Error();
        // PostgreSQL wraps Base64 on multiple lines.
        const raw = atob(data.replace(/\s/g,''));
        if (raw.length<4 || !raw.startsWith('\xff\xd8\xff')) throw Error();
        const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
        url = URL.createObjectURL(new Blob([bytes], {type:'image/jpeg'}));
        setPhoto({id,url,loaded:false});
      } catch {
        if (!active) return;
        if (++attempts < 3 && navigator.onLine) timer=setTimeout(load, attempts*1200);
        else setFailed(true);
      } finally {
        clearTimeout(timeout);
        controller=undefined;
      }
    }
    const reconnect=()=>{ if(!url && !controller){attempts=0;void load()} };
    window.addEventListener('online',reconnect);
    void load();
    return () => {
      active=false;
      window.removeEventListener('online',reconnect);
      if(timer) clearTimeout(timer);
      controller?.abort();
      if(url) URL.revokeObjectURL(url);
    };
  }, [id,revision]);
  const image=photo?.id===id ? photo : undefined;
  if(failed) return <div role="status" className="mt-2 rounded-lg border p-2">
    <p>Imagem anexada. Falha ao carregar.</p>
    <button type="button" className="text-teal-800 underline" onClick={()=>retry(n=>n+1)}>Tentar novamente</button>
  </div>;
  return <div className="mt-2">
    {!image?.loaded && <small role="status">Carregando imagem…</small>}
    {image && <>
      <a href={image.url} target="_blank" rel="noopener noreferrer">
        <img className="rounded-lg max-h-56 max-w-full object-contain" src={image.url}
          alt="Abrir imagem anexada" onError={()=>setFailed(true)}
          onLoad={()=>setPhoto({...image,loaded:true})}/>
      </a>
      {image.loaded && <a className="inline-block text-xs font-semibold underline mt-1" href={image.url} download="imagem.jpg">Baixar imagem</a>}
    </>}
  </div>;
}
