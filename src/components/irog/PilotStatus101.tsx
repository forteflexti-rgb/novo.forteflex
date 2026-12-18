import React, {useEffect, useState} from 'react';
import {supabase} from '../../lib/supabase';
import {stopDiagnosis, type PilotStatus} from '../../lib/irog/pilotStatus';

export function PilotStatus101({children}:{children?:(data:PilotStatus)=>React.ReactNode}) {
  const [version,refresh]=useState(0);
  const [status,set]=useState<PilotStatus|null>();
  useEffect(()=>{
    let active=true;
    async function load(){
      try {
        const result=await supabase?.rpc('pilot_status_101');
        if(active) set(result?.error ? null : result?.data ?? null);
      } catch { if(active) set(null); }
    }
    load();
    return ()=>{active=false};
  },[version]);
  return <section className="rounded-xl border bg-white p-4 text-sm text-slate-800 space-y-2">
    <div className="flex flex-wrap justify-between gap-2">
      <h3 className="font-bold">{children?'Matrículas da extrusora 101':'Conferência das paradas · Extrusora 101'}</h3>
      <button type="button" className="text-teal-800 underline" disabled={status===undefined}
        onClick={()=>{set(undefined);refresh(v=>v+1)}}>Consultar novamente</button>
    </div>
    {status===undefined?'Consultando…':!status?'Consulta indisponível. Tente novamente.':
      children?children(status):<Stops data={status}/>}
  </section>
}

function Stops({data}:{data:PilotStatus}) {
  const {sync}=data;
  const {issues,rawDay}=stopDiagnosis(data);
  const day=(s:string|null)=>s?s.split('-').reverse().join('/'):'sem registro';
  return <>
    <p>Integração de todas as máquinas nos últimos 7 dias, independente do período selecionado</p>
    <p>{sync.successes} consultas concluídas · {sync.empty} delas vazias · {sync.failures} falhas</p>
    {sync.lastSuccess && <p>Último sucesso em {new Date(sync.lastSuccess).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})} (Brasília)</p>}
    <p className="font-semibold">Últimos registros da 101 em todo o histórico</p>
    <p>Produção {day(data.lastProduction)} · Início da parada na API {day(rawDay)} · Parada importada {day(data.lastStop)} · Parada manual {day(data.lastManual)}</p>
    {!!issues.length && <ul className="rounded-lg bg-amber-50 p-3 text-amber-950 list-disc list-inside">
      {issues.map(issue=><li key={issue}>{issue}</li>)}
    </ul>}
    <p>Retorno vazio não comprova ausência de paradas. Confira a aba Paradas do PPCP026 e a permissão do comando EXP_AP_PARADA_V1 na PINT002.</p>
  </>
}
