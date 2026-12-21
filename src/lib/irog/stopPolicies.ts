export type Rule = {
  reason:string;
  machine_rule:'reduce'|'exclude';
  operator_rule:'review'|'exclude'|'full'|'excess';
  setup_minutes:number;
  department:string;
  note:string;
};
export type Revision = Rule & {
  revision:number;
  state:'draft'|'approved'|'withdrawn';
  department_name:string;
  author_name:string;
  created_at:string;
};
export type Bucket={reason:string|null; minutes:number|null; occurrences:number};

export function approvedRules(history:Revision[]) {
  // The RPC returns newest first. Drafts leave the previous approval in effect.
  const seen=new Set<string>(), active=new Map<string,Revision>();
  for(const row of history){
    if(row.state==='draft'||seen.has(row.reason)) continue;
    seen.add(row.reason);
    if(row.state==='approved') active.set(row.reason,row);
  }
  return active;
}

export function simulateStops(buckets:Bucket[],rules:ReadonlyMap<string,Rule>){
  const total={count:0,longCount:0,longMinutes:0,invalid:0,minutes:0,unclassified:0,machine:0,excluded:0,operator:0,review:0,excused:0};
  for(const b of buckets){
    const n=b.occurrences;
    total.count+=n;
    if(b.minutes==null || !Number.isFinite(b.minutes) || b.minutes<=0){total.invalid+=n;continue}
    const min=b.minutes*n;
    if(b.minutes>1440){total.longCount+=n;total.longMinutes+=min;continue}
    total.minutes+=min;
    const rule=b.reason && rules.get(b.reason);
    if(!rule){total.unclassified+=min;continue}
    total[rule.machine_rule==='reduce'?'machine':'excluded']+=min;
    if(rule.operator_rule==='review') total.review+=min;
    else {
      const charged=rule.operator_rule==='full'?min:rule.operator_rule==='excess'?Math.max(0,b.minutes-rule.setup_minutes)*n:0;
      total.operator+=charged;
      total.excused+=min-charged;
    }
  }
  return total;
}
