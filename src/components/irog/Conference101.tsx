import React, {useState} from 'react';
import {LineChart, Line, ResponsiveContainer, XAxis, YAxis, Tooltip, ReferenceLine} from 'recharts';
import type {buildIrogOverview} from '../../lib/irog/overview';
import type {audit101} from '../../lib/irog/evidence101';

const measures = {irog:'IROG', availability:'Disponibilidade', performance:'Desempenho', quality:'Qualidade'};
const format = (n:number|null) => n == null ? '—' : n.toLocaleString('pt-BR',{maximumFractionDigits:2});
const date = (day:string) => day.split('-').reverse().join('/');
export function Conference101({report, audit, records, losses}:{
  report:ReturnType<typeof buildIrogOverview>;
  audit:ReturnType<typeof audit101>;
  records:number;
  losses:number;
}) {
  const [metric,choose] = useState<keyof typeof measures>('irog');
  const [reason,filter] = useState('');
  const daily = report.charts.dailyIrog;
  const selected = audit.review.filter(row => !reason || row.issue===reason);
  const [m] = report.machines;
  if (!m || !records) return <p>Sem produção da API para conferir neste período.</p>;
  const values = {irog:m.irogPercent,availability:m.availabilityPercent,performance:m.performancePercent,quality:m.qualityPercent};
  const high = daily.filter(r=>r.performance!=null && r.performance>100);
  return <section className="rounded-xl border border-slate-200 p-4 bg-white space-y-4 text-sm">
    <div className="flex flex-wrap items-center gap-3 justify-between">
      <h3 className="font-bold text-lg">Extrusora 101 · Indicadores da máquina</h3>
      <span className="bg-amber-50 text-amber-900 px-3 py-1 rounded-full font-semibold">Em conferência</span>
    </div>
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
      {(Object.keys(measures) as (keyof typeof measures)[]).map(k=>
        <button key={k} type="button" aria-pressed={metric===k} onClick={()=>choose(k)}
          className={'p-3 text-left rounded-xl '+(metric===k?'bg-teal-800 text-white':'bg-slate-100 hover:bg-teal-50')}>
          {measures[k]}<strong className="block text-xl">{values[k]==null?'—':format(values[k])+'%'}</strong>
        </button>)}
    </div>
    <p className="text-xs text-slate-600">{measures[metric]} por dia · Base de tempo do IROG por dia civil. O turno da equipe fecha às 06h. Valores acima de 100% exigem conferência.</p>
    <div className="h-52" aria-label={measures[metric]+' por dia'}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={daily} margin={{top:8,right:22,bottom:0,left:0}}>
          <XAxis dataKey="date" tickFormatter={d=>date(d).slice(0,5)} minTickGap={20} fontSize={11}/>
          <YAxis domain={[0,(v:number)=>Math.max(100,Math.ceil(v/10)*10)]} unit="%" fontSize={11}/>
          <Tooltip labelFormatter={d=>date(String(d))}/>
          <ReferenceLine y={100} stroke="#b45309" strokeDasharray="4 4"/>
          <Line dataKey={metric} name={measures[metric]} strokeWidth={2.5} stroke="#0f766e" unit="%" dot={{r:3}} isAnimationActive={false}/>
        </LineChart>
      </ResponsiveContainer>
    </div>
    <div className="grid gap-2 sm:grid-cols-3">
      <div className="bg-slate-50 rounded-lg p-3"><b>{audit.verified} de {records}</b><br/>Apontamentos com matrícula coerente na API</div>
      <div className="bg-slate-50 rounded-lg p-3"><b>{audit.matched} de {losses}</b><br/>Perdas compatíveis com operador, OP, data e horário</div>
      <div className="bg-amber-50 rounded-lg p-3"><b>{audit.review.length} para revisar · {format(audit.reviewKg)} kg</b><br/>Fora da atribuição individual automática</div>
    </div>
    <p>O peso total da máquina inclui todas as perdas registradas. O IEO fica pendente nos dias sem evidência suficiente. A conferência da matrícula não substitui o vínculo com a conta do portal.</p>
    {!!audit.missingDays.length && <p className="text-amber-900">Confirme se houve perda zero nos dias sem lançamento. A qualidade e o IROG da máquina podem estar superestimados. {audit.missingDays.map(date).join(', ')}.</p>}
    {!!audit.noTarget.length && <p>OPs sem meta individual válida · {audit.noTarget.join(', ')}</p>}
    {!!high.length && <p>Desempenho acima de 100% · {high.map(r=>date(r.date)+' ('+format(r.performance)+'%)').join(', ')}</p>}
    {!!audit.concurrent.size && <details><summary className="cursor-pointer font-semibold">Conferir OPs simultâneas · {audit.concurrent.size} dia(s)</summary>
      <p>Verifique bobinas e metas antes de concluir que um apontamento está duplicado.</p>
      {[...audit.concurrent].map(([day,ops])=><p key={day}>{date(day)} · {[...ops].join(', ')}</p>)}</details>}
    {!!audit.review.length && <details open><summary className="cursor-pointer font-bold">Perdas para conferência</summary>
      <select aria-label="Filtrar motivo da conferência" className="my-2 border rounded-lg p-2 max-w-full" value={reason} onChange={e=>filter(e.target.value)}>
        <option value="">Todos os motivos</option>
        {[...new Set(audit.review.map(x=>x.issue))].map(x=><option key={x}>{x}</option>)}
      </select>
      <div className="max-h-72 overflow-auto"><table className="w-full text-left text-xs">
        <thead className="sticky top-0 bg-slate-100"><tr>{['Dia','OP','kg','Motivo'].map(x=><th key={x} className="p-2">{x}</th>)}</tr></thead>
        <tbody>{selected.map(r=><tr key={r.id} className="border-b"><td className="p-2">{date(r.day)}</td><td>{r.order}</td><td>{format(r.kg)}</td><td>{r.issue}</td></tr>)}</tbody>
      </table></div></details>}
  </section>;
}
