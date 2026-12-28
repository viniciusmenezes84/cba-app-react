import React, {useState} from 'react';
import {financeReport,brl,cents} from './financeReport';
import FinanceCharts from './FinanceCharts';
const card='rounded-3xl border border-slate-700/80 bg-slate-900/75 p-4 sm:p-5 shadow-xl';
const input='rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white';
function Metric({label,value,note,tone='text-white'}){return <div className={card}><p className="text-[10px] font-black uppercase tracking-wide text-slate-400">{label}</p><p className={`mt-2 text-xl sm:text-2xl font-black break-words ${tone}`}>{value}</p><p className="mt-1 text-xs text-slate-400">{note}</p></div>;}
export default function FinanceOverview({finance,year,today}){
  const [month,setMonth]=useState(Number(today.slice(5,7)));
  const r=financeReport(finance,year,today), m=r.rows[month-1];
  const selected=r.entries.filter(e=>Number(String(e.occurred_on).slice(5,7))===month);
  const balance=r.latest?brl(cents(r.latest.balance)):'Não informado';
  const difference=r.difference;
  return <div className="space-y-5">
    <div className="flex items-center justify-between gap-3"><h3 className="font-black text-white text-lg">Visão geral · {year}</h3><select aria-label="Mês de referência" className={input} value={month} onChange={e=>setMonth(Number(e.target.value))}>{r.rows.map(x=><option key={x.month} value={x.month}>{x.label}</option>)}</select></div>
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
      <Metric label="Saldo PagBank" value={balance} note={r.latest?'Informado em '+r.latest.date:'Cadastre na Administração'} />
      <Metric label="Arrecadar no mês" value={brl(m.remaining)} note={'Meta: '+brl(m.expected)} tone="text-amber-300"/>
      <Metric label="Recebido · competência" value={brl(m.paid)} note={m.label+' · mensalidades'} tone="text-emerald-300"/>
      <Metric label="Rendimento do mês" value={brl(m.yieldValue)} note={'No ano: '+brl(r.total.yieldValue)} tone="text-emerald-300"/>
    </div>
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
      <Metric label="Arrecadação anual" value={brl(r.total.paid)} note={'Previsto: '+brl(r.total.expected)}/>
      <Metric label="A receber no ano" value={brl(r.total.remaining)} note={'Vencido: '+brl(r.total.overdue)+' · A vencer: '+brl(r.total.future)} tone="text-amber-300"/>
      <Metric label="Receitas no mês" value={brl(m.revenue)} note={'Caixa anual: '+brl(r.total.revenue)} tone="text-emerald-300"/>
      <Metric label="Despesas no mês" value={brl(m.expense)} note={'Caixa anual: '+brl(r.total.expense)} tone="text-rose-300"/>
    </div>
    <div className={card}><div className="flex flex-wrap justify-between gap-3"><div><h3 className="font-black text-white">Conciliação e projeção</h3><p className="text-xs text-slate-400">O saldo real não é somado novamente às receitas.</p></div><span className={difference===null?'text-slate-400':difference===0?'text-emerald-300':'text-amber-300'}>{difference===null?'Aguardando conciliação':difference===0?'Conciliado':'Divergência: '+brl(difference)}</span></div><div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3"><div><p className="text-xs text-slate-400">Saldo de abertura</p><strong>{r.opening?brl(cents(r.opening.balance)):'Não informado'}</strong></div><div><p className="text-xs text-slate-400">Saldo calculado até o extrato</p><strong>{r.computed===null||r.latest?.opening?'—':brl(r.computed)}</strong></div><div><p className="text-xs text-slate-400">Resultado do mês · caixa</p><strong className={m.revenue>=m.expense?'text-emerald-300':'text-rose-300'}>{brl(m.revenue-m.expense)} · {m.revenue===m.expense?'Equilíbrio':m.revenue>m.expense?'Superávit':'Déficit'}</strong></div></div><p className="mt-3 text-xs text-slate-400">Projeção de recebimento da competência: {brl(m.paid+m.remaining)} se todos quitarem; não inclui receitas futuras não registradas.</p></div>
    <FinanceCharts rows={r.rows} total={r.total} month={month} onMonthChange={setMonth}/>
    <section className={card}><h3 className="font-black text-white">Eventos e confraternizações</h3><p className="text-xs text-slate-400 mt-1">Orçamento e realizado por evento no exercício selecionado.</p>{r.events.length?r.events.map(e=><div key={e.name} className="mt-3 rounded-xl bg-slate-950/60 border border-slate-800 p-3"><strong>{e.name}</strong><div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2 text-sm"><div>Receita prevista<br/>{brl(cents(e.incomeBudget))}</div><div>Despesa prevista<br/>{brl(cents(e.expenseBudget))}</div><div>Recebido<br/>{brl(e.income)}</div><div>Gasto<br/>{brl(e.expense)}</div></div><p className="mt-2 text-xs text-slate-400">Resultado realizado: {brl(e.net)}</p></div>):<p className="mt-3 text-sm text-slate-500">Nenhum orçamento cadastrado neste ano.</p>}</section>
    <section className={card}><h3 className="font-black text-white">Histórico de despesas · {year}</h3><details className="mt-2" open><summary className="cursor-pointer text-sm text-slate-400">{r.entries.filter(e=>e.kind==='expense').length} despesas registradas</summary><div className="overflow-x-auto mt-2"><table className="w-full text-sm text-left"><thead className="text-xs text-slate-400"><tr><th className="py-2 pr-3">Data</th><th className="pr-3">Descrição / categoria</th><th className="text-right pr-3">Valor</th><th>Comprovante</th></tr></thead><tbody>{r.entries.filter(e=>e.kind==='expense').map(e=><tr key={e.id} className="border-t border-slate-800"><td className="py-3 pr-3 whitespace-nowrap">{String(e.occurred_on).split('-').reverse().join('/')}</td><td className="pr-3">{e.description||e.category}{e.event_name&&<p className="text-xs text-slate-400">{e.event_name}</p>}</td><td className="text-right text-rose-300 pr-3 whitespace-nowrap">{brl(cents(e.amount))}</td><td>{/^https:\/\//i.test(e.receipt_url||'')?<a href={e.receipt_url} target="_blank" rel="noopener noreferrer" className="text-emerald-300 underline">Ver</a>:<span className="text-slate-500">—</span>}</td></tr>)}</tbody></table></div></details>{!selected.length&&<p className="text-xs text-slate-500 mt-2">Não há movimentações registradas no mês selecionado.</p>}</section>
    <p className="text-xs text-slate-500">Dados de consulta. Lançamentos e comprovantes são administrados em Administração → Financeiro.</p>
  </div>;
}
