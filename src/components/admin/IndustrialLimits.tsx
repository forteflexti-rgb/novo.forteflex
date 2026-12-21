import React,{useState,useEffect} from 'react'
import type {CatalogData} from '../../types'
import {supabase} from '../../lib/supabase'
import {todayBrt} from '../../lib/periods'
import {approvedRules,simulateStops,type Revision,type Bucket} from '../../lib/irog/stopPolicies'
import {summarize,adjusted,type Entry} from '../../lib/irog/industrialLimits'

const labels={machine:'Meta da máquina (kg)',badge:'Meta por matrícula (kg)',shift:'Meta por turno (kg)',product:'Tolerância de perda (%)',hour:'Custo da parada (R$/h)'}
type Kind=keyof typeof labels
type Rule={kind:Kind,subject:string,amount:number,cost:number|null,enabled:boolean,note:string,revision:number,author_name:string,created_at:string}
type Data={events:Entry[],losses:Entry[],history:Rule[],shifts:string[],rules:Revision[],stops:Bucket[]}
const field='block w-full bg-white border rounded-lg p-2 mt-1'
const panel='bg-white border rounded-xl p-4 space-y-3'
const fmt=(n:number)=>n.toLocaleString('pt-BR',{maximumFractionDigits:2})
const cash=(n:number)=>n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})
export function IndustrialLimits({catalog}:{catalog:CatalogData}){
 const machines=catalog.machines.filter(m=>m.active)
 const [machine,M]=useState(machines.find(m=>m.code==='101')?.id??machines[0]?.id??'')
 const [month,T]=useState(todayBrt().slice(0,7))
 return <div className="space-y-4 text-sm text-slate-700">
 <div className={panel}><h2 className="font-bold text-lg">Simulações mensais • Iniflex</h2>
 <p>Somente para análise administrativa. Os cenários não alteram as metas oficiais, o IROG, a remuneração ou os lançamentos.</p>
 <div className="grid sm:grid-cols-2 gap-3"><label>Máquina<select className={field} value={machine} onChange={e=>M(e.target.value)}>{machines.map(m=><option key={m.id} value={m.id}>{m.code} · {m.name}</option>)}</select></label>
 <label>Mês de produção<input className={field} type="month" value={month} onChange={e=>T(e.target.value)}/></label></div></div>
 {month&&machine&&<Scenario key={machine+month} machine={machine} month={month} catalog={catalog}/>}</div>
}
function Scenario({machine,month,catalog}:{machine:string,month:string,catalog:CatalogData}){
 const [data,D]=useState<Data>(),[busy,B]=useState(true),[msg,F]=useState(''),[version,V]=useState(0)
 const [kind,K]=useState<Kind>('machine'),[subject,S]=useState('')
 const params={p_machine:machine,p_month:month+'-01'}
 useEffect(()=>{
 let live=true
 if(!supabase){F('Banco indisponível');B(false);return}
 supabase.rpc('production_scenario',{p_machine:machine,p_month:month+'-01'}).then(({data,error})=>{
 if(live){D(data);F(error?.message??'');B(false)}
 })
 return ()=>{live=false}
 },[machine,month,version])
 if(busy)return <p>Processando cenário…</p>
 const refresh=<button type="button" className="underline" onClick={()=>{B(true);V(version+1)}}>Reconsultar</button>
 if(!data)return <p>{msg} {refresh}</p>
 const {events,losses,history,shifts}=data
 const badges=new Map(events.filter(e=>e.badge).map(e=>[e.badge!,e.badge+' · '+e.person]))
 const names=new Map(catalog.products.map(p=>[p.id,p.sku+' · '+p.name]))
 const options=kind==='product'?catalog.products.filter(p=>p.active).map(p=>p.id):kind==='badge'?[...badges.keys()]:kind==='shift'?shifts:null
 const title=(k:Kind,id:string)=>(k==='product'?names.get(id):k==='badge'?badges.get(id):id)??(id||'Sem produto')
 const recent=history.filter((r,i)=>history.findIndex(h=>h.kind===r.kind&&h.subject===r.subject)===i)
 const active=recent.filter(r=>r.enabled)
 const current=recent.find(r=>r.kind===kind&&r.subject===subject)
 const {products,total,invalid,unmatched,sum}=summarize(events,losses)
 const stop=simulateStops(data.stops,approvedRules(data.rules))
 const rate=active.find(r=>r.kind==='hour')
 return <>
 <section className={panel}><h3 className="font-bold">Acumulado importado · {fmt(total)} kg líquidos</h3>
 <p>{events.length} apontamentos • {losses.length} perdas • Última produção em {events.map(e=>e.day).sort().at(-1)?.split('-').reverse().join('/')??'—'} · {refresh}</p>
 <p>Sem matrícula confirmada por nome e código no ERP: {fmt(sum('badge',null))} kg. Sem turno único: {fmt(sum('shift',null))} kg. Turno estimado apenas quando o intervalo inteiro cabe em uma única escala. O mês segue a data da produção.</p>
 {!!invalid&&<p className="text-red-700">{invalid} pesos inválidos excluídos. Resultados parciais.</p>}
 {active.filter(r=>r.kind!=='hour'&&r.kind!=='product').map(r=>{
 const kg=r.kind==='machine'?total:sum(r.kind as 'badge'|'shift',r.subject)
 return <p key={r.revision}>{labels[r.kind]} {title(r.kind,r.subject)} · {kg>0?fmt(kg)+' de '+fmt(r.amount)+' kg · '+fmt(100*kg/r.amount)+'%':'Sem produção atribuída · meta '+fmt(r.amount)+' kg'}</p>
 })}
 {!active.length&&<p>Nenhum parâmetro ativo neste mês.</p>}</section>
 <form className={panel} key={JSON.stringify([kind,subject,current?.revision])} onSubmit={async e=>{
 e.preventDefault()
 if(!supabase){F('Banco indisponível');return}
 const f=new FormData(e.currentTarget)
 const enabled=f.get('action')==='on'
 if(!window.confirm((enabled?'Aprovar':'Desativar')+' o parâmetro de simulação de '+month+'?'))return
 B(true)
 const {data:next,error}=await supabase.rpc('production_scenario',{...params,p_edit:{kind,subject,revision:current?.revision??0,enabled,note:f.get('note'),amount:enabled?Number(f.get('amount')):current?.amount,cost:enabled?(f.get('cost')?Number(f.get('cost')):null):current?.cost}})
 if(!error)D(next)
 F(error?.message??'Histórico atualizado.');B(false)
 }}>
 <h3 className="font-bold">Parâmetros do mês</h3>
 <div className="grid sm:grid-cols-2 gap-3">
 <label>Indicador<select className={field} value={kind} onChange={e=>{K(e.target.value as Kind);S('');F('')}}>{Object.entries(labels).map(([id,l])=><option value={id} key={id}>{l}</option>)}</select></label>
 {options&&<label>Referência<select className={field} required value={subject} onChange={e=>{S(e.target.value);F('')}}><option value="">{options.length?'Selecione':'Sem referências disponíveis'}</option>{options.map(id=><option key={id} value={id}>{title(kind,id)}</option>)}</select></label>}
 <label>{labels[kind]}<input className={field} required name="amount" type="number" step="any" min={kind==='product'?0:0.000001} max={kind==='product'?100:999999999} defaultValue={current?.amount}/></label>
 {kind==='product'&&<label>Custo da perda (R$/kg) · opcional<input className={field} name="cost" type="number" step="any" min="0.000001" defaultValue={current?.cost??''}/></label>}
 <label>Justificativa<input name="note" required minLength={5} maxLength={500} className={field}/></label>
 <label>Ação<select className={field} name="action"><option value="on">Aprovar nova versão</option>{current?.enabled&&<option value="off">Desativar</option>}</select></label></div>
 <button className="bg-slate-900 text-white rounded-lg p-2">Confirmar parâmetro</button> <span role="status">{msg}</span>
 </form>
 <section className={panel}><h3 className="font-bold">Perdas e custos estimados</h3>
 <p>Perda conciliada ÷ (produção líquida + perda conciliada). {unmatched} de {losses.length} registros aguardam conferência por produto, OP e dia. Custos consideram somente perdas conciliadas.</p>
 <div className="overflow-auto max-h-96"><table className="text-left w-full [&_td]:p-2 [&_th]:p-2"><thead><tr>{['Produto','Líquido (kg)','Perda (kg)','Pendente (kg)','Índice','Limite','Avaliação','Custo'].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>
 {[...products].map(([id,r])=>{
 const rule=active.find(a=>a.kind==='product'&&a.subject===id)
 const pct=r.good>0?100*r.lost/(r.good+r.lost):null
 const check=r.pending>0||invalid||pct===null
 return <tr className="border-t" key={id}><td>{title('product',id)}</td><td>{fmt(r.good)}</td><td>{fmt(r.lost)}</td><td>{fmt(r.pending)}</td><td>{check?'—':fmt(pct)+'%'}</td><td>{rule?fmt(rule.amount)+'%':'—'}</td><td>{check?'Conferir':!rule?'Sem limite':pct>rule.amount?'Acima':'Dentro'}</td><td>{rule?.cost&&r.lost?cash(rule.cost*r.lost):'—'}</td></tr>
 })}</tbody></table></div>
 {!losses.length&&<p>Sem perdas importadas no período.</p>}
 <p>Paradas · {stop.count} registros · {fmt(stop.machine)} min com redução de disponibilidade pelas regras aprovadas atuais · {stop.machine&&rate?cash(rate.amount*stop.machine/60):'Custo indisponível'}</p>
 <p>Fora da estimativa: {stop.invalid} inconsistentes, {stop.longCount} acima de 24 h, {fmt(stop.unclassified)} min sem regra e {fmt(stop.excluded)} min excluídos por regra.</p></section>
 <Efficiency/>
 <details className={panel}><summary>Histórico de versões ({history.length})</summary>{history.map(r=><p key={r.revision}>#{r.revision} · {new Date(r.created_at).toLocaleString('pt-BR')} · {r.author_name} · {labels[r.kind]} {title(r.kind,r.subject)} · {fmt(r.amount)} {r.cost&&cash(r.cost)+'/kg'} · {r.enabled?'Aprovação':'Desativação'} · {r.note}</p>)}</details>
 </>
}
function Efficiency(){
 const [values,set]=useState(['','','',''])
 const result=adjusted(...values.map(v=>v===''?NaN:Number(v)) as [number,number,number,number])
 return <details className={panel}><summary>IEO ajustado · exercício manual</summary>
 <p>Use dados do mesmo operador e período. Mantendo desempenho e qualidade, multiplicamos o IEO pelo tempo líquido dividido pelo tempo líquido após o abono. Nenhuma parada é atribuída automaticamente.</p>
 <div className="grid sm:grid-cols-4 gap-2">{['IEO original (%)','Tempo líquido (min)','Trabalhado (min)','Abono justificado (min)'].map((l,i)=><label key={l}>{l}<input type="number" className={field} min={0} value={values[i]} onChange={e=>set(values.map((v,j)=>i===j?e.target.value:v))}/></label>)}</div>
 <strong>{result==null?'Preencha os campos. O abono não pode superar o tempo ocioso.':'IEO simulado: '+fmt(result)+'%'}</strong></details>
}
