export const FINANCE_MONTHS = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
export const cents = v => Math.round(Number(v || 0) * 100);
export const brl = v => (v / 100).toLocaleString('pt-BR', {style:'currency',currency:'BRL'});
const exempt = d => ['exempt','isento'].includes(String(d.status).toLowerCase());
export function individualTotals(dues, periods, today) {
  const byId = new Map(periods.map(p=>[p.id,p]));
  return dues.reduce((s,d)=>{
    const p=byId.get(d.period_id); if(!p) return s;
    const paid=cents(d.amount_paid), remaining=exempt(d)?0:Math.max(0,cents(d.amount_due)-paid);
    s.paid+=paid; s.expected+=exempt(d)?0:cents(d.amount_due);
    if(p.due_date && p.due_date < today) s.overdue+=remaining; else s.future+=remaining;
    return s;
  },{paid:0,expected:0,overdue:0,future:0});
}
export function financeReport(finance,year,today) {
  const periods=(finance.periods||[]).filter(p=>Number(p.year)===Number(year));
  const entries=(finance.entries||[]).filter(e=>String(e.occurred_on).slice(0,4)===String(year));
  const rows=FINANCE_MONTHS.map((label,i)=>{
    const month=i+1, prefix=String(year)+'-'+String(month).padStart(2,'0');
    const totals=individualTotals(finance.dues||[],periods.filter(p=>Number(p.month)===month),today);
    const list=entries.filter(e=>String(e.occurred_on).startsWith(prefix));
    const revenue=list.filter(e=>e.kind==='revenue').reduce((s,e)=>s+cents(e.amount),0);
    const expense=list.filter(e=>e.kind==='expense').reduce((s,e)=>s+cents(e.amount),0);
    const yieldValue=list.filter(e=>e.kind==='revenue'&&String(e.category).toLowerCase()==='rendimento').reduce((s,e)=>s+cents(e.amount),0);
    return {...totals,month,label,revenue,expense,yieldValue,remaining:totals.overdue+totals.future};
  });
  const total=rows.reduce((s,r)=>{for(const k of Object.keys(s))s[k]+=r[k];return s;},{paid:0,expected:0,overdue:0,future:0,revenue:0,expense:0,yieldValue:0,remaining:0});
  const snapshots=(finance.bankSnapshots||[]).filter(s=>String(s.date).slice(0,4)===String(year)&&s.date<=today).sort((a,b)=>b.date.localeCompare(a.date)||Number(a.opening)-Number(b.opening));
  const latest=snapshots[0]||null;
  const opening=snapshots.find(s=>s.date===String(year)+'-01-01'&&s.opening===true)||null;
  const movementsThrough=entries.filter(e=>latest && e.occurred_on<=latest.date);
  const computed=opening && latest ? cents(opening.balance)+movementsThrough.reduce((s,e)=>s+(e.kind==='revenue'?1:-1)*cents(e.amount),0):null;
  // Jan 1 opening is the balance before any movement that day.
  const difference=computed===null||latest.opening?null:cents(latest.balance)-computed;
  const events=(finance.eventBudgets||[]).filter(e=>Number(e.year)===Number(year)).map(e=>{
    const actual=entries.filter(x=>String(x.event_name||'').trim().toLowerCase()===String(e.name).trim().toLowerCase());
    const income=actual.filter(x=>x.kind==='revenue').reduce((s,x)=>s+cents(x.amount),0);
    const expense=actual.filter(x=>x.kind==='expense').reduce((s,x)=>s+cents(x.amount),0);
    return {...e,income,expense,net:income-expense};
  });
  return {rows,total,entries,snapshots,latest,opening,computed,difference,events};
}
