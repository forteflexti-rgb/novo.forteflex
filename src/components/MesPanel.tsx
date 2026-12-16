import React, { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { CatalogData, UserProfile } from '../types';

const labels = {start:'Início', pause:'Pausa', resume:'Retomada', finish:'Encerramento'};
type Action = keyof typeof labels;
type Entry = { id:number; actor:string; operation_id:string; machine:string; order_number:string;
  step_code:string; action:Action; occurred_at:string; reason:string|null };
type Operation = { id:string; resource_id:string; resource_code:string; order_number:string; step_code:string };
const time = (value:string) => new Date(value).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
const btn = 'rounded-lg bg-teal-700 text-white px-4 py-2 font-semibold disabled:opacity-40';
const card = 'rounded-xl border border-slate-200 bg-white p-4 space-y-3';

export default function MesPanel({ user,catalog }:{user:UserProfile;catalog:CatalogData}) {
  const [operations,setOperations] = useState<Operation[]>([]);
  const [latest,setLatest] = useState<Entry[]>([]);
  const [history,setHistory] = useState<Entry[]>([]);
  const [selected,select] = useState('');
  const [reason,setReason] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [message,setMessage] = useState('');
  const generation = useRef(0);
  const admin = ['admin','ti'].includes(user.role);
  const load = useCallback(async () => {
    const key = ++generation.current;
    try {
      if (!supabase) throw Error();
      const [ops, state, log] = await Promise.all([
        supabase.from('production_order_operations').select('id,resource_id,resource_code,order_number,step_code')
          .eq('source','iniflex_api').in('status',['F','P']).is('actual_end',null).order('resource_code').order('order_number'),
        supabase.from('mes_execution_latest').select('*').eq('actor',user.id).order('id',{ascending:false}),
        supabase.from('mes_execution_log').select('*').order('id',{ascending:false}).limit(40),
      ]);
      if (key !== generation.current) return;
      if (ops.error || state.error || log.error) throw Error();
      const machines = new Set(catalog.machines.filter(m=>m.active && (admin || !user.sector_id ||
        m.sector_id===user.sector_id)).map(m=>m.id));
      setOperations(ops.data.filter(o=>machines.has(o.resource_id) && o.step_code!=null));
      setLatest(state.data); setHistory(log.data); setError('');
    } catch {
      if(key===generation.current) setError('Não foi possível atualizar o diário. Confira a conexão e atualize antes de registrar.');
    }
  },[user.id,user.sector_id,admin,catalog.machines]);
  useEffect(()=>{
    void load();
    const timer = window.setInterval(()=>void load(),30000);
    return ()=>{generation.current++;window.clearInterval(timer)};
  },[load]);
  const current = latest.find(e=>e.operation_id===selected);
  const open = latest.filter(e=>e.action!=='finish');
  const available = operations.filter(o=>!open.some(e=>e.operation_id===o.id));
  const active = current && current.action!=='finish';
  async function record(action:Action){
    if (!supabase || busy || !selected) return;
    if (action==='finish' && !window.confirm('Encerrar sua execução? A OP continuará sob controle do Iniflex.')) return;
    setBusy(true); setMessage('');
    try {
      const {error} = await supabase.rpc('mes_log_transition',{p_operation:selected,p_action:action,
        p_last:current?.id??0,p_reason:action==='pause'?reason.trim():null});
      setMessage(error ? 'Registro não confirmado. Confira o diário atualizado e a disponibilidade da OP.' :
        labels[action]+' registrado no diário.');
      setReason(''); if(action==='finish') select('');
    } catch { setMessage('Resposta indisponível. Confira o histórico antes de tentar novamente.'); }
    finally {await load();setBusy(false)}
  }
  return <div className="space-y-4 text-sm text-slate-800 max-w-5xl">
    <section className={card}>
      <div className="flex flex-wrap gap-2 justify-between items-center">
        <h2 className="text-xl font-bold">Diário de execução</h2>
        <button className="text-teal-800 font-semibold" disabled={busy} onClick={()=>void load()}>Atualizar</button>
      </div>
      <p>Registre sua atividade por máquina, OP e etapa. Pesos, perdas e paradas oficiais continuam no Iniflex. Horários de São Paulo.</p>
      {error && <p role="alert" className="text-red-800">{error}</p>}
      {message && <p role="status" className="font-semibold">{message}</p>}
      {user.permissions.can_create_records && <fieldset disabled={busy || !!error} className="space-y-3">
        <label className="block font-semibold">Minhas execuções e operações disponíveis
          <select className="mt-2 rounded-lg border p-3 w-full bg-white" value={selected}
            onChange={e=>{select(e.target.value);setReason('');setMessage('')}}>
            <option value="">Selecionar operação</option>
            {open.map(e=><option key={e.id} value={e.operation_id}>{e.action==='pause'?'Pausada':'Em execução'} · {e.machine} · OP {e.order_number} · Etapa {e.step_code}</option>)}
            {available.map(o=><option key={o.id} value={o.id}>{o.resource_code} · OP {o.order_number} · Etapa {o.step_code}</option>)}
          </select>
        </label>
        {active ? <>
          <p>{labels[current.action]} em {time(current.occurred_at)} {current.reason}</p>
          {current.action!=='pause' && <input className="w-full rounded-lg border p-3" aria-label="Motivo da pausa" placeholder="Motivo obrigatório para pausar" maxLength={240} value={reason} onChange={e=>setReason(e.target.value)}/>}
          <div className="flex flex-wrap gap-3">
            {current.action==='pause' ? <button className={btn} onClick={()=>record('resume')}>Retomar</button> :
              <button className={btn} disabled={!reason.trim()} onClick={()=>record('pause')}>Pausar</button>}
            <button className="rounded-lg border px-4 py-2" onClick={()=>record('finish')}>Encerrar execução</button>
          </div>
        </> : <button className={btn} disabled={!available.some(o=>o.id===selected)} onClick={()=>record('start')}>Iniciar execução</button>}
      </fieldset>}
    </section>
    <section className={card}>
      <h3 className="font-bold text-lg">{admin?'Atividade da equipe':'Minha atividade'} · últimos 40 registros</h3>
      {!history.length && !error && <p>Sem registros disponíveis.</p>}
      {history.map(e=><div key={e.id} className="border-t pt-2 break-words">
        <strong>{labels[e.action]} · {e.machine} · OP {e.order_number} · Etapa {e.step_code}</strong>
        <p>{time(e.occurred_at)} · {catalog.operators.find(o=>o.id===e.actor)?.full_name ?? (e.actor===user.id?user.full_name:'Operador')} {e.reason}</p>
      </div>)}
    </section>
  </div>
}
