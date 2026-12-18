export type Badge = {code:string|null; last_day:string; records:number; names:number};
export type PilotStatus = {
  roster: Badge[] | null;
  sync: {successes:number;empty:number;failures:number;lastSuccess:string|null;lastAttempt:string|null;lastStatus:string|null};
  lastProduction:string|null;
  lastStop:string|null;
  lastRaw:string|null;
  lastManual:string|null;
};

export function stopDiagnosis(status:PilotStatus, now=Date.now()) {
  const {lastRaw,lastProduction,lastStop,sync}=status;
  const rawDay=lastRaw ? new Date(Date.parse(lastRaw)-3*3600000).toISOString().slice(0,10) : null;
  const issues:string[]=[];
  if(sync.lastStatus==='failed') issues.push('A última consulta de paradas falhou.');
  if(!sync.lastSuccess) issues.push('Sem consulta bem-sucedida de paradas nos últimos sete dias.');
  else if(now-Date.parse(sync.lastSuccess)>45*60000) issues.push('A consulta de paradas está atrasada.');
  if(sync.successes>0 && sync.successes===sync.empty)
    issues.push('Todas as consultas bem-sucedidas voltaram vazias. Verifique os registros no PPCP026 do Iniflex.');
  if(rawDay && (!lastStop || rawDay>lastStop))
    issues.push('Há retorno de parada mais recente que o registro do portal. Confira a importação e a data de produção.');
  if(lastProduction && (!lastStop || lastProduction>lastStop))
    issues.push('Há produção posterior à última parada importada. Confirme se houve paradas antes de avaliar a disponibilidade.');
  return {rawDay,issues};
}

export function matchingAccount(name:string,accounts:{id:string;name:string;code:string|null}[]) {
  const key=(s:string)=>s.trim().replace(/\s+/g,' ').toLocaleUpperCase('pt-BR');
  const matches=accounts.filter(a=>key(a.name)===key(name));
  return key(name) && matches.length===1 && !matches[0].code ? matches[0].id : '';
}
