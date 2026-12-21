export type Entry={product:string|null,op:string|null,day:string,kg:number|null,badge?:string|null,shift?:string|null,person?:string}
export function summarize(events:Entry[],losses:Entry[]){
 const keys=new Set<string>()
 const key=(r:Entry)=>JSON.stringify([r.product,r.op,r.day])
 const products=new Map<string,{good:number,lost:number,pending:number}>()
 let invalid=0,total=0,unmatched=0
 const valid=(x:Entry)=>x.kg!=null&&Number.isFinite(x.kg)&&x.kg>=0
 for(const r of events){
 if(!valid(r)){invalid++;continue}
 total+=r.kg!
 if(r.product&&r.op&&r.kg!>0)keys.add(key(r))
 }
 for(const r of losses){
 if(!valid(r)){invalid++;continue}
 const id=r.product??''
 const row=products.get(id)??{good:0,lost:0,pending:0}
 if(keys.has(key(r)))row.lost+=r.kg!
 else{row.pending+=r.kg!;unmatched++}
 products.set(id,row)
 }
 for(const r of events)if(valid(r)&&products.has(r.product??''))products.get(r.product??'')!.good+=r.kg!
 const sum=(field:'badge'|'shift',subject:string|null)=>events.reduce((n,r)=>valid(r)&&(r[field]??null)===subject?n+r.kg!:n,0)
 return {products,total,invalid,unmatched,sum}
}
export function adjusted(base:number,scheduled:number,worked:number,excused:number){
 if(![base,scheduled,worked,excused].every(Number.isFinite)||base<0||worked<=0||excused<0||worked+excused>scheduled)return null
 return base*scheduled/(scheduled-excused)
}
