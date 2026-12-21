import React, {useEffect,useState} from 'react';
import {ArrowDown,ArrowUp,Trash2,Settings2} from 'lucide-react';
import type {CatalogData,IrogFactoryOverview} from '../../types';
import {api} from '../../lib/api';
import {useGlobalFilters} from '../../context/GlobalFiltersContext';
import {scopedQueryFilters} from '../GlobalFilterBar';
import {KpiCard} from '../ui/EnterprisePrimitives';
import {cards,options,initialCards,restoreCards,cardValue,type Card} from '../../lib/personalDashboard';

export function DashboardBuilderView({catalog,userId}:{catalog:CatalogData;userId:string}){
  const {filters}=useGlobalFilters();
  const storageKey='forteflex_dashboard_v2:'+userId;
  const [layout,setLayout]=useState<Card[]>(()=>{
    try{return restoreCards(localStorage.getItem(storageKey))}catch{return initialCards}
  });
  const [saved,setSaved]=useState(true);
  const [edit,setEdit]=useState(false);
  const [revision,refresh]=useState(0);
  const [result,setResult]=useState<{filters:typeof filters;revision:number;data:IrogFactoryOverview|null}>();
  useEffect(()=>{
    try{localStorage.setItem(storageKey,JSON.stringify(layout));setSaved(true)}
    catch{setSaved(false)}
  },[layout,storageKey]);
  useEffect(()=>{
    let active=true;
    setResult(undefined);
    api.getIrogOverview({...scopedQueryFilters('dashboard-builder',filters),includeDemo:false})
      .then(data=>{if(active)setResult({data,filters,revision})})
      .catch(()=>{if(active)setResult({data:null,filters,revision})});
    return ()=>{active=false};
  },[filters,catalog.machines,revision]);

  const ready=result?.filters===filters && result.revision===revision;
  const f=ready?result?.data?.factory:undefined;
  const available=options.filter(c=>!layout.includes(c));
  function move(i:number,step:number){
    const next=layout.slice();
    next.splice(i+step,0,...next.splice(i,1));
    setLayout(next);
  }
  const btn='rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium disabled:opacity-35 hover:bg-slate-100';
  return <section className="space-y-4 text-slate-800">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-lg font-semibold">Meus indicadores</h2>
        <p className="text-sm text-slate-600">Mesma base do IROG da fábrica · {saved?'Preferências salvas para sua conta neste navegador.':'Não foi possível salvar as preferências neste navegador.'}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className={btn} onClick={()=>refresh(n=>n+1)}>Atualizar dados</button>
        <button aria-expanded={edit} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white" onClick={()=>setEdit(!edit)}>
          <Settings2 size={16}/>{edit?'Concluir':'Personalizar'}
        </button>
      </div>
    </div>
    {edit && <div className="rounded-xl bg-white p-4 border space-y-3">
      <p className="text-sm">Adicione indicadores ou use as setas nos cartões para alterar a ordem. Mantenha pelo menos um cartão.</p>
      <div className="flex flex-wrap gap-2">{available.map(c=>
        <button key={c} className={btn} onClick={()=>setLayout([...layout,c])}>+ {cards[c]}</button>)}
        <button className={btn} onClick={()=>setLayout(initialCards)}>Restaurar padrão</button>
      </div>
    </div>}
    {!ready?<p role="status">Consultando indicadores…</p>:!f?<p role="alert">Falha na consulta. Use “Atualizar dados” para tentar novamente.</p>:
      <div role="status" className="text-sm">
        {f.recordsCount===0?'Sem apontamentos de produção no período selecionado.':f.recordsCount+' apontamentos de produção'}
        {f.producedQuantity>0 && !result?.data?.charts?.downtimeByReason.length &&
          <p className="mt-2 bg-amber-50 text-amber-950 rounded-lg p-3">Indicadores provisórios. Sem paradas registradas, confirme a disponibilidade e o IROG no Iniflex.</p>}
        {result?.data?.machines.some(m=>m.producedQuantity>0 && m.balance?.loss==null) &&
          <p className="mt-2 bg-amber-50 text-amber-950 rounded-lg p-3">Perdas incompletas. Confira a qualidade antes de comparar máquinas.</p>}
        {f.incompleteCount>0 && <p className="mt-2 bg-amber-50 text-amber-950 rounded-lg p-3">Cálculo incompleto em {f.incompleteCount} combinações de máquina e dia. Confira as pendências antes de usar o resultado.</p>}
      </div>}
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {layout.map((code,i)=><div key={code}>
        <KpiCard label={cards[code]} value={!f?'—':!f.recordsCount && code!=='STOP' && code!=='LOSS'?'Sem produção':cardValue(code,f)} tone="info"/>
        {edit && <div className="flex justify-end gap-1 mt-1">
          <button className={btn} disabled={!i} aria-label={'Mover antes '+cards[code]} onClick={()=>move(i,-1)}><ArrowUp size={16}/></button>
          <button className={btn} disabled={i===layout.length-1} aria-label={'Mover depois '+cards[code]} onClick={()=>move(i,1)}><ArrowDown size={16}/></button>
          <button className={btn} disabled={layout.length===1} aria-label={'Remover '+cards[code]} onClick={()=>setLayout(layout.filter(c=>c!==code))}><Trash2 size={16}/></button>
        </div>}
      </div>)}
    </div>
    {layout.includes('STOP') && <p className="text-sm">A ausência de registros de parada não confirma que a máquina funcionou sem interrupções.</p>}
  </section>
}
