import type { IrogFactoryOverview } from '../types';

export const cards = {
  IROG: 'IROG', DISP: 'Disponibilidade', PERF: 'Performance', QUAL_PESO: 'Qualidade em peso',
  PROD_KGH: 'Produtividade (kg/h)', IND_PERDA: 'Índice de perdas',
  KG: 'Produção (kg)', LOSS: 'Perdas (kg)', STOP: 'Paradas registradas (min)',
};
export type Card = keyof typeof cards;
export const options = Object.keys(cards) as Card[];
export const initialCards = options.slice(0,4);

export function restoreCards(raw:string|null):Card[] {
  try {
    const saved:unknown=JSON.parse(raw??'null');
    if(Array.isArray(saved)){
      const valid = [...new Set(saved.filter((c):c is Card=>options.includes(c)))];
      if(valid.length) return valid;
    }
  } catch { /* Preferências inválidas */ }
  return initialCards;
}

export function cardValue(code:Card,f:IrogFactoryOverview['factory']) {
  const format=(v:number|null,unit='')=>v==null || !Number.isFinite(v)?'Pendente':
    v.toLocaleString('pt-BR',{maximumFractionDigits:2})+unit;
  switch(code){
    case 'IROG': return format(f.irogPercent,'%');
    case 'DISP': return format(f.availabilityPercent,'%');
    case 'PERF': return format(f.performancePercent,'%');
    case 'QUAL_PESO': return format(f.qualityPercent,'%');
    case 'PROD_KGH': return format(f.observedRunMinutes && f.observedRunMinutes>0 ? f.producedQuantity*60/f.observedRunMinutes:null);
    case 'IND_PERDA': return format(f.producedQuantity>0?100*f.lossQuantity/f.producedQuantity:null,'%');
    case 'KG': return format(f.producedQuantity);
    case 'LOSS': return format(f.lossQuantity);
    case 'STOP': return f.downtimeMinutes>0?format(f.downtimeMinutes):'Sem registro';
  }
}
