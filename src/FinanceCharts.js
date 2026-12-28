import React, { useMemo } from 'react';
import { Bar } from 'react-chartjs-2';
import {
  Chart as ChartJS, BarController, BarElement, CategoryScale, LinearScale,
  LineController, LineElement, PointElement, Tooltip
} from 'chart.js';
import { brl } from './financeReport';

ChartJS.register(BarController, BarElement, CategoryScale, LinearScale, LineController, LineElement, PointElement, Tooltip);

const card = 'min-w-0 rounded-3xl border border-slate-700/80 bg-slate-900/75 p-4 sm:p-5 shadow-xl';
const colors = { paid:'#10b981', expected:'#818cf8', revenue:'#10b981', expense:'#fb7185' };
const formatAxis = value => Number(value).toLocaleString('pt-BR', {
  style:'currency', currency:'BRL', minimumFractionDigits:0, maximumFractionDigits:2
});

function barSeries(rows, key, label, month) {
  const color=colors[key];
  return {
    type:'bar', label, data:rows.map(r=>r[key]/100),
    backgroundColor:rows.map(r=>r.month===month?color:color+'a6'),
    borderColor:rows.map(r=>r.month===month?'#e2e8f0':color),
    borderWidth:rows.map(r=>r.month===month&&r[key]>0?1:0),
    borderRadius:5, borderSkipped:false, maxBarThickness:26,
    categoryPercentage:.76, barPercentage:.84, order:2
  };
}

export function financeChartData(rows, kind, month) {
  const labels=rows.map(r=>r.label);
  if(kind==='dues') return { labels, datasets:[
    barSeries(rows,'paid','Pago',month),
    {
      type:'line', label:'Previsto', data:rows.map(r=>r.expected/100),
      borderColor:colors.expected, backgroundColor:colors.expected, borderWidth:2,
      borderDash:[5,4], tension:0, pointRadius:rows.map(r=>r.month===month?4:2),
      pointHoverRadius:5, pointBackgroundColor:'#0f172a', pointBorderColor:colors.expected,
      pointBorderWidth:2, fill:false, order:1
    }
  ]};
  return {labels,datasets:[barSeries(rows,'revenue','Receitas',month),barSeries(rows,'expense','Despesas',month)]};
}

export function financeChartOptions(onSelectIndex) {
  return {
    responsive:true, maintainAspectRatio:false, animation:false,
    interaction:{mode:'index',intersect:false,axis:'x'},
    layout:{padding:{top:10,right:6,left:2,bottom:0}},
    onClick:(_event,active)=>{if(active.length)onSelectIndex(active[0].index);},
    plugins:{
      legend:{display:false},
      tooltip:{
        backgroundColor:'#020617', borderColor:'#334155', borderWidth:1,
        titleColor:'#f1f5f9', bodyColor:'#cbd5e1', padding:12,
        displayColors:true, boxPadding:5, cornerRadius:10,
        callbacks:{label:ctx=>ctx.dataset.label+': '+brl(Math.round(ctx.parsed.y*100))}
      }
    },
    scales:{
      y:{beginAtZero:true,suggestedMax:1,grace:'12%',grid:{color:'rgba(148,163,184,.15)',tickLength:0},border:{display:false},
        ticks:{color:'#94a3b8',font:{size:10},padding:7,maxTicksLimit:5,callback:formatAxis}},
      x:{grid:{display:false},border:{color:'#334155'},ticks:{color:'#94a3b8',font:{size:10},padding:8,autoSkip:true,minRotation:0,maxRotation:0}}
    }
  };
}

function LegendValue({color,label,value,line=false}) {
  return <div className="min-w-0">
    <div className="flex items-center gap-2 text-[11px] font-medium text-slate-400">
      {line?<span aria-hidden="true" className="w-5 border-t-2 border-dashed" style={{borderColor:color}}/>:<span aria-hidden="true" className="w-2.5 h-2.5 rounded-sm" style={{backgroundColor:color}}/>}
      {label}
    </div>
    <p className="mt-1 text-sm sm:text-base font-black tabular-nums text-slate-100 break-words">{brl(value)}</p>
  </div>;
}

function ChartPanel({rows,total,kind,month,onMonthChange}) {
  const dues=kind==='dues';
  const title=dues?'Mensalidades · previsto x pago':'Fluxo de caixa · entradas e saídas';
  const first=dues?'paid':'revenue',second=dues?'expected':'expense';
  const firstLabel=dues?'Pago':'Receitas',secondLabel=dues?'Previsto':'Despesas';
  const selected=rows.find(r=>r.month===month)||rows[0];
  const data=useMemo(()=>financeChartData(rows,kind,month),[rows,kind,month]);
  const options=useMemo(()=>financeChartOptions(index=>{if(rows[index])onMonthChange(rows[index].month);}),[rows,onMonthChange]);
  const empty=!rows.some(r=>r[first]!==0||r[second]!==0);
  const yearResult=total.revenue-total.expense;
  const ratio=total.expected>0?Math.round(total.paid/total.expected*100):null;
  return <section className={card} data-finance-chart={kind} aria-label={title}>
    <div className="flex items-start justify-between gap-3 flex-wrap">
      <div className="min-w-0"><h3 className="font-black text-white text-base sm:text-lg leading-tight">{title}</h3>
        <p className="text-[11px] text-slate-400 mt-1">{dues?'Por competência · valores anuais':'Por movimentação · valores anuais'}</p>
      </div>
      <span className={'rounded-lg border px-2.5 py-1 text-[11px] font-bold whitespace-nowrap '+(dues?'text-indigo-300 border-indigo-500/30 bg-indigo-500/10':yearResult<0?'text-rose-300 border-rose-500/30 bg-rose-500/10':'text-emerald-300 border-emerald-500/30 bg-emerald-500/10')}>
        {dues?(ratio===null?'Sem meta':ratio+'% arrecadado'):(yearResult<0?'Déficit':yearResult>0?'Superávit':'Equilíbrio')}
      </span>
    </div>
    <div className="grid grid-cols-2 gap-3 mt-5 mb-2">
      <LegendValue color={colors[first]} label={firstLabel} value={total[first]}/>
      <LegendValue color={colors[second]} label={secondLabel} value={total[second]} line={dues}/>
    </div>
    <div className="relative min-w-0 w-full h-64 sm:h-72">
      <Bar data={data} options={options} role="img" aria-label={title+' de janeiro a dezembro, em reais. Consulte a tabela de valores abaixo.'}/>
      {empty&&<div className="absolute inset-0 pointer-events-none flex items-center justify-center"><span className="rounded-lg bg-slate-950/90 border border-slate-700 px-3 py-2 text-sm text-slate-400">Sem valores registrados no ano</span></div>}
    </div>
    <div className="mt-4 rounded-xl border border-slate-700/60 bg-slate-950/50 px-3 py-3" aria-live="polite">
      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-2">{selected.label} · mês selecionado</p>
      <div className="grid grid-cols-2 gap-2 text-xs text-slate-400">
        <span>{firstLabel}<strong className="block text-sm sm:text-base mt-1 tabular-nums text-emerald-300">{brl(selected[first])}</strong></span>
        <span>{secondLabel}<strong className={'block text-sm sm:text-base mt-1 tabular-nums '+(dues?'text-indigo-300':'text-rose-300')}>{brl(selected[second])}</strong></span>
      </div>
      {!dues&&<p className="text-[11px] text-slate-400 mt-2">Resultado do mês: <strong className={selected.revenue>=selected.expense?'text-emerald-300':'text-rose-300'}>{brl(selected.revenue-selected.expense)}</strong></p>}
    </div>
    {!dues&&<p className="mt-3 text-xs text-slate-400">Resultado anual: <strong className={yearResult>=0?'text-emerald-300':'text-rose-300'}>{brl(yearResult)}</strong></p>}
    <details className="mt-3 text-xs text-slate-400">
      <summary className="cursor-pointer font-medium">Valores por mês</summary>
      <table className="w-full mt-2 tabular-nums"><thead><tr className="border-b border-slate-700"><th className="py-2 text-left">Mês</th><th className="text-right">{firstLabel}</th><th className="text-right">{secondLabel}</th></tr></thead>
        <tbody>{rows.map(r=><tr key={r.month} className={'border-b border-slate-800 '+(r.month===month?'text-white bg-slate-800/60':'')}><td className="py-2"><button type="button" onClick={()=>onMonthChange(r.month)} className="text-left font-medium hover:text-emerald-300" aria-label={'Selecionar '+r.label}>{r.label}</button></td><td className="text-right">{brl(r[first])}</td><td className="text-right">{brl(r[second])}</td></tr>)}</tbody>
      </table>
    </details>
  </section>;
}

export default function FinanceCharts({rows,total,month,onMonthChange}) {
  return <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 min-w-0">
    <ChartPanel rows={rows} total={total} kind="dues" month={month} onMonthChange={onMonthChange}/>
    <ChartPanel rows={rows} total={total} kind="cash" month={month} onMonthChange={onMonthChange}/>
  </div>;
}
