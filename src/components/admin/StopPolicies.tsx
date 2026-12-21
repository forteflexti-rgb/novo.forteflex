import React,{useEffect,useState} from 'react';
import {supabase} from '../../lib/supabase';
import {todayBrt} from '../../lib/periods';
import {approvedRules,simulateStops,type Rule,type Revision,type Bucket} from '../../lib/irog/stopPolicies';
import type {CatalogData} from '../../types';

const field='block mt-1 w-full rounded-lg border border-slate-300 p-2 bg-white text-sm';
const panel='bg-white rounded-xl border p-4 space-y-3';
const button='rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50 hover:bg-slate-50';
const machineLabels={reduce:'Reduz a disponibilidade',exclude:'Exclui do tempo programado'};
const operatorLabels={review:'Exige análise individual',exclude:'Desconsidera a parada',full:'Considera o tempo integral',excess:'Considera só o excedente de setup'};
const states={draft:'Rascunho',approved:'Aprovada',withdrawn:'Retirada'};
const fmt=(v:number)=>v.toLocaleString('pt-BR',{maximumFractionDigits:2});
async function request<T>(machine:string, action:string,args:object={}):Promise<T>{
  if(!supabase) throw Error('Conexão indisponível.');
  const {data,error}=await supabase.rpc('stop_policies',{p_machine:machine,p_action:action,p_args:args});
  if(error || !Array.isArray(data)) throw Error(error?.code==='40001'?'Outra pessoa alterou a regra. Recarregue o histórico antes de continuar.':'Não foi possível concluir. Confira a conexão, as permissões e os cadastros.');
  return data as T;
}

export function StopPolicies({catalog}:{catalog:CatalogData}){
  const machines=catalog.machines.filter(m=>m.active);
  const [machine,select]=useState(machines.find(m=>m.code.trim()==='101')?.id||machines[0]?.id||'');
  return <div className="space-y-4 text-slate-800 text-sm">
    <section className={panel}>
      <h3 className="font-bold text-lg">Regras de parada e setup</h3>
      <p>Defina o impacto por máquina e motivo. A aprovação libera a regra apenas para simulação. Os índices oficiais e os lançamentos do Iniflex permanecem inalterados.</p>
      <label className="block max-w-lg">Máquina
        <select className={field} value={machine} onChange={e=>select(e.target.value)}>
          {machines.map(m=><option key={m.id} value={m.id}>{m.code} · {m.name}</option>)}
        </select>
      </label>
    </section>
    {machines.some(m=>m.id===machine)?<MachineRules key={machine} machine={machine} catalog={catalog}/>:<p>Selecione uma máquina ativa.</p>}
  </div>
}

function MachineRules({machine,catalog}:{machine:string;catalog:CatalogData}){
  const reasons=catalog.downtimeReasons.filter(r=>r.active);
  const sectors=catalog.sectors.filter(s=>s.active);
  const [reason,choose]=useState(reasons[0]?.id??'');
  const [history,setHistory]=useState<Revision[]>([]);
  const [ready,setReady]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,say]=useState('');
  const [reload,refresh]=useState(0);
  useEffect(()=>{
    let active=true;
    setReady(false);
    say('');
    request<Revision[]>(machine,'list').then(rows=>{
      if(active){setHistory(rows);setReady(true)}
    }).catch(e=>{if(active)say(e.message)});
    return ()=>{active=false};
  },[machine,reload]);
  const versions=history.filter(h=>h.reason===reason);
  const latest=versions[0];
  const approved=approvedRules(history);
  const selected=reasons.find(r=>r.id===reason);
  const [edit,setEdit]=useState<Rule>();
  const form=edit??latest;
  const base:Rule={reason,machine_rule:form?.machine_rule??'reduce',operator_rule:form?.operator_rule??'review',
    setup_minutes:form?.setup_minutes??0,department:form?.department??'',note:form?.note??''};
  const change=(update:Partial<Rule>)=>{setEdit({...base,...update});say('')};
  async function save(action:Revision['state']){
    if(!selected||busy||!ready)return;
    if(action!=='draft'&&!window.confirm((action==='approved'?'Aprovar para simulações':'Retirar das simulações')+' · '+selected.name+'?'))return;
    setBusy(true);say('');
    try{
      const rows=await request<Revision[]>(machine,action,{...base,revision:latest?.revision??0});
      setHistory(rows);setEdit(undefined);
      say(action==='draft'?'Rascunho salvo. Confira antes de aprovar.':action==='approved'?'Regra aprovada para simulação.':'Regra retirada da simulação.');
    }catch(e){say((e as Error).message)}finally{setBusy(false)}
  }
  const current=approved.get(reason);
  return <>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span role="status">{notice || (ready?reasons.filter(r=>approved.has(r.id)).length+' de '+reasons.length+' motivos ativos com regra aprovada':'Carregando regras…')}</span>
      <button className={button} disabled={busy} onClick={()=>{if(!edit||window.confirm('Descartar a edição local e recarregar?')){setEdit(undefined);refresh(n=>n+1)}}}>Recarregar histórico</button>
    </div>
    {ready && <>
      <div className="grid gap-4 xl:grid-cols-2">
        <form className={panel} onSubmit={e=>{e.preventDefault();void save('draft')}}>
          <fieldset className="space-y-3" disabled={busy}>
            <label className="block">Motivo da parada
              <select className={field} value={reason} onChange={e=>{
                if(edit&&!window.confirm('Descartar a edição local deste motivo?'))return;
                choose(e.target.value);setEdit(undefined);say('')
              }}>
                {reasons.map(r=><option key={r.id} value={r.id}>{r.code} · {r.name} · {approved.has(r.id)?'Aprovada':'Sem aprovação'}</option>)}
              </select>
            </label>
            {selected?<p className="text-xs text-slate-600">Cadastro atual · {selected.is_planned?'Programada':'Não programada'} · {latest?states[latest.state]:'Sem regra'}</p>:<p>Cadastre um motivo ativo.</p>}
            <label className="block">Setor responsável pela análise
              <select required value={base.department} className={field} onChange={e=>change({department:e.target.value})}>
                <option value="">Selecione o setor</option>
                {sectors.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label className="block">Impacto na máquina
              <select className={field} value={base.machine_rule} onChange={e=>change({machine_rule:e.target.value as Rule['machine_rule']})}>
                {Object.entries(machineLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label className="block">Impacto no operador
              <select className={field} value={base.operator_rule} onChange={e=>change({operator_rule:e.target.value as Rule['operator_rule'],setup_minutes:0})}>
                {Object.entries(operatorLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            {base.operator_rule==='excess'&&<label className="block">Setup padrão em minutos por ocorrência
              <input className={field} required type="number" min="1" max="1440" step="1" value={base.setup_minutes||''} onChange={e=>change({setup_minutes:Number(e.target.value)})}/>
            </label>}
            <label className="block">Justificativa
              <textarea required minLength={3} maxLength={500} className={field} value={base.note} onChange={e=>change({note:e.target.value})}/>
            </label>
            <div className="flex gap-2 flex-wrap">
              <button disabled={!selected||!edit||base.note.trim().length<3} className={button}>Salvar rascunho</button>
              {edit&&<button className={button} type="button" onClick={()=>setEdit(undefined)}>Cancelar edição</button>}
              {!edit&&latest?.state==='draft'&&<button className="rounded-lg px-3 py-2 font-semibold bg-teal-800 text-white" type="button" onClick={()=>save('approved')}>Aprovar regra</button>}
              {!edit&&latest?.state==='approved'&&<button className={button} type="button" onClick={()=>save('withdrawn')}>Retirar aprovação</button>}
            </div>
          </fieldset>
        </form>
        <section className={panel}>
          <h4 className="font-bold">Histórico do motivo</h4>
          <p className="bg-teal-50 text-teal-900 rounded-lg p-3">{current?'Simulação com a revisão '+current.revision+'. Rascunhos não substituem a aprovação.':'Sem regra aprovada para simulação.'}</p>
          <div className="max-h-96 overflow-auto">
            {versions.map(v=><article key={v.revision} className="border-b py-3 space-y-1">
              <b>{states[v.state]} · revisão {v.revision}</b>
              <p>{v.author_name} · {new Date(v.created_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})} (Brasília)</p>
              <p>{v.department_name} · {machineLabels[v.machine_rule]}</p>
              <p>Operador · {operatorLabels[v.operator_rule]} {v.setup_minutes>0?'('+v.setup_minutes+' min)':''}</p>
              <p className="break-words">{v.note}</p>
            </article>)}
          </div>
        </section>
      </div>
      <Simulation machine={machine} rules={approved} catalog={catalog}/>
    </>}
  </>
}

function Simulation({machine,rules,catalog}:{machine:string;rules:Map<string,Revision>;catalog:CatalogData}){
  const today=todayBrt();
  const [start,from]=useState(today.slice(0,8)+'01');
  const [end,to]=useState(today);
  const [data,setData]=useState<Bucket[]>();
  const [busy,setBusy]=useState(false);
  const [error,warn]=useState('');
  const active=new Map([...rules].filter(([id,v])=>catalog.downtimeReasons.some(r=>r.active&&r.id===id)&&catalog.sectors.some(s=>s.active&&s.id===v.department)));
  const result=simulateStops(data??[],active);
  const byReason=[...new Set(data?.map(b=>b.reason))].map(id=>({
    id, name:catalog.downtimeReasons.find(r=>r.id===id)?.name??'Motivo não identificado',
    rule:id?active.get(id):undefined,
    totals:simulateStops(data?.filter(b=>b.reason===id)??[],active)
  })).sort((a,b)=>b.totals.minutes-a.totals.minutes);
  return <section className={panel}>
    <h4 className="font-bold">Simulação das paradas do Iniflex</h4>
    <p>Aplique as regras aprovadas nesta tela às ocorrências do período, inclusive anteriores à aprovação. Selecione até 366 dias. A simulação soma a duração inteira por data de produção, sem descontar sobreposições ou intervalos de turno. Não atribui responsabilidade a pessoas.</p>
    <form className="flex flex-wrap items-end gap-3" onSubmit={async e=>{
      e.preventDefault();setBusy(true);warn('');setData(undefined);
      try{setData(await request<Bucket[]>(machine,'preview',{start,end}))}
      catch(e){warn((e as Error).message)}finally{setBusy(false)}
    }}>
      <label>Início<input type="date" required disabled={busy} value={start} max={end} className={field} onChange={e=>{from(e.target.value);setData(undefined)}}/></label>
      <label>Fim<input type="date" required disabled={busy} value={end} min={start} max={today} className={field} onChange={e=>{to(e.target.value);setData(undefined)}}/></label>
      <button className={button} disabled={busy}>{busy?'Consultando…':'Simular período'}</button>
    </form>
    {error&&<p role="alert">{error}</p>}
    {data&&(result.count===0?<p className="bg-amber-50 p-3">Sem registros importados. Confira a aba Paradas do PPCP026. Isso não comprova ausência de paradas.</p>:<>
      <p>{result.count} ocorrência(s) · {fmt(result.minutes)} minutos simulados · {result.invalid} em aberto ou com duração inválida</p>
      {result.longCount>0&&<p className="rounded-lg bg-amber-50 p-3">{result.longCount} parada(s) acima de 24 horas · {fmt(result.longMinutes)} min fora da simulação. Confira o calendário de turnos e os horários.</p>}
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="rounded-lg p-3 bg-slate-50"><b>Máquina</b><p>{fmt(result.machine)} min reduzem a disponibilidade · {fmt(result.excluded)} min excluídos do tempo programado</p></div>
        <div className="rounded-lg p-3 bg-slate-50"><b>Operador</b><p>{fmt(result.operator)} min considerados · {fmt(result.excused)} min desconsiderados · {fmt(result.review)} min para análise</p></div>
      </div>
      {result.unclassified>0&&<p className="bg-amber-50 p-3">{fmt(result.unclassified)} min sem regra aplicável. Esses minutos ainda não entram no impacto da máquina ou do operador.</p>}
      <div className="overflow-x-auto"><table className="w-full text-left">
        <thead><tr>{['Motivo','Setor de análise','Registros','Minutos simulados','Acima de 24 h (min)','Redução da máquina (min)','Considerados para o operador (min)'].map(h=><th className="p-2" key={h}>{h}</th>)}</tr></thead>
        <tbody>{byReason.map(({id,name,rule,totals})=><tr className="border-t" key={id??'missing'}>
          <th className="p-2">{name}</th><td className="p-2">{rule?rule.department_name+' · rev. '+rule.revision:'Sem regra'}</td>
          <td className="p-2">{totals.count}</td><td className="p-2">{fmt(totals.minutes)}</td><td className="p-2">{fmt(totals.longMinutes)}</td>
          <td className="p-2">{rule&&totals.minutes?fmt(totals.machine):'—'}</td>
          <td className="p-2">{!rule||!totals.minutes?'—':rule.operator_rule==='review'?'Analisar':fmt(totals.operator)}</td>
        </tr>)}</tbody>
      </table></div>
    </>)}
  </section>
}
