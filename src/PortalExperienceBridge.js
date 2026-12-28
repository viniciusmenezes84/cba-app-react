import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { QRCodeSVG } from 'qrcode.react';
import { gatewayPost, portalPost, readSession } from './cbaApi';
import { buildRoundRecap } from './roundRecap';
import FinanceOverview from './FinanceOverview';
import { individualTotals,brl } from './financeReport';
import {
  Activity, AlertTriangle, BarChart3, BellRing, BookOpen, CalendarDays,
  Check, CheckCircle2, Copy, CreditCard, DollarSign, Edit3,
  FileText, MapPin, PartyPopper, Plus, RefreshCw, Search,
  Send, Share2, ShieldCheck, Star, Trash2, Trophy, UserCheck, Users, WalletCards, X
} from 'lucide-react';

const RoundRecapModal = React.lazy(() => import('./RoundRecapModal'));

const MONTHS = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];

const cx = (...values) => values.filter(Boolean).join(' ');
const money = value => Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtDate = value => {
  if (!value) return '--';
  const raw = String(value).slice(0, 10);
  const [y,m,d] = raw.split('-');
  return y && m && d ? `${d}/${m}/${y}` : '--';
};
const todayBahia = () => new Intl.DateTimeFormat('en-CA', { timeZone:'America/Bahia', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date());
const normalize = value => String(value || '').trim().toLowerCase();

function Panel({ children, className='' }) {
  return <div className={cx('rounded-3xl border border-slate-700/80 bg-slate-900/75 shadow-xl',className)}>{children}</div>;
}
function Pill({ children, tone='slate' }) {
  const tones = {
    slate:'border-slate-700 bg-slate-800 text-slate-300',
    emerald:'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
    rose:'border-rose-500/30 bg-rose-500/10 text-rose-300',
    amber:'border-amber-500/30 bg-amber-500/10 text-amber-300',
    blue:'border-blue-500/30 bg-blue-500/10 text-blue-300'
  };
  return <span className={cx('inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-wide',tones[tone] || tones.slate)}>{children}</span>;
}
function Empty({ icon:Icon=Activity, title, text, action }) {
  return <Panel className="p-8 sm:p-12 text-center"><Icon className="w-12 h-12 mx-auto text-slate-600"/><h3 className="text-lg font-black text-white mt-3">{title}</h3><p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">{text}</p>{action && <div className="mt-5">{action}</div>}</Panel>;
}
function Modal({ open, title, onClose, children, wide=false }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = e => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown',onKey);
    return () => document.removeEventListener('keydown',onKey);
  },[open,onClose]);
  if (!open) return null;
  return createPortal(<div className="fixed inset-0 z-[220] bg-slate-950/85 backdrop-blur-sm p-3 sm:p-5 flex items-end sm:items-center justify-center" onMouseDown={e=>{if(e.target===e.currentTarget)onClose?.();}}>
    <div className={cx('w-full max-h-[94vh] rounded-t-3xl sm:rounded-3xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden flex flex-col',wide?'sm:max-w-4xl':'sm:max-w-xl')}>
      <div className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-800"><h3 className="font-black text-white text-lg">{title}</h3><button onClick={onClose} className="w-10 h-10 rounded-xl bg-slate-800 text-slate-300 flex items-center justify-center"><X className="w-5 h-5"/></button></div>
      <div className="overflow-y-auto flex-1 p-4 sm:p-6">{children}</div>
    </div>
  </div>,document.body);
}

function Header({ icon:Icon, kicker, title, text, children }) {
  return <div className="rounded-3xl border border-slate-700 bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950/30 p-5 sm:p-7 shadow-2xl">
    <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
      <div><div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1 text-[10px] font-black uppercase tracking-[.18em] text-emerald-300"><Icon className="w-4 h-4"/>{kicker}</div><h2 className="text-2xl sm:text-3xl font-black text-white mt-3">{title}</h2><p className="text-sm text-slate-400 mt-1 max-w-2xl">{text}</p></div>
      {children}
    </div>
  </div>;
}

function financeStatus(due, period) {
  if (!period) return { label:'Não preparado',tone:'slate' };
  if (!due) return { label:'Sem lançamento',tone:'slate' };
  if (due.status === 'exempt') return { label:'Isento',tone:'blue' };
  const paid=Number(due.amount_paid||0), amount=Number(due.amount_due||0);
  if (amount > 0 && paid >= amount) return { label:'Pago',tone:'emerald' };
  if (paid > 0 && paid < amount) return { label:'Parcial',tone:'amber' };
  return { label: String(period.due_date||'') < todayBahia() ? 'Vencido' : 'A vencer', tone:String(period.due_date||'') < todayBahia()?'rose':'slate' };
}

function FinanceView({ data }) {
  const f=data.finance || {};
  // A autorização efetiva vem do backend, nunca de um parâmetro de tela.
  const isAdmin=['ADMIN','SUPER_ADMIN'].includes(String(data.user?.role).toUpperCase()) && f.accessScope==='all';
  const ownAthleteId=f.ownerAthleteId || '';
  const [year,setYear]=useState(f.currentYear || new Date().getFullYear());
  const [athleteId,setAthleteId]=useState(isAdmin ? (ownAthleteId || data.athletes?.[0]?.id || '') : ownAthleteId);
  const [filter,setFilter]=useState('todos');
  const [monthFilter,setMonthFilter]=useState('todos');
  const [search,setSearch]=useState('');
  const [copy,setCopy]=useState(false);
  const [copyError,setCopyError]=useState('');
  const [financeTab,setFinanceTab]=useState(isAdmin?'overview':'individual');
  const periods=(f.periods||[]).filter(p=>Number(p.year)===Number(year));
  const periodByMonth=new Map(periods.map(p=>[Number(p.month),p]));
  const targetAthleteId=isAdmin ? athleteId : ownAthleteId;
  const duesForAthlete=(f.dues||[]).filter(d=>d.athlete_id===targetAthleteId);
  const dueByPeriod=new Map(duesForAthlete.map(d=>[d.period_id,d]));
  const months=MONTHS.map((label,i)=>{const period=periodByMonth.get(i+1); const due=period?dueByPeriod.get(period.id):null; return {month:i+1,label,period,due,status:financeStatus(due,period)};});
  const yearDebt=months.reduce((sum,m)=>sum+(m.due&&!['exempt','isento'].includes(normalize(m.due.status))?Math.max(0,Number(m.due.amount_due||0)-Number(m.due.amount_paid||0)):0),0);
  const paidCount=months.filter(m=>m.status.label==='Pago'||m.status.label==='Isento').length;
  const recordedCount=months.filter(m=>Boolean(m.due)).length;
  const ownTotals=individualTotals(duesForAthlete,periods,todayBahia());
  const monthlyDues=useMemo(()=>{
    if(!isAdmin) return [];
    const selectedPeriod=monthFilter==='todos' ? null : periodByMonth.get(Number(monthFilter));
    return (data.athletes||[]).map(a=>{
      const own=(f.dues||[]).filter(d=>d.athlete_id===a.id);
      const relevant=selectedPeriod?own.filter(d=>d.period_id===selectedPeriod.id):own.filter(d=>periods.some(p=>p.id===d.period_id));
      const due=selectedPeriod?relevant[0]:null;
      const status=selectedPeriod ? financeStatus(due,selectedPeriod) : null;
      const outstanding=relevant.reduce((sum,d)=>sum+(['exempt','isento'].includes(normalize(d.status))?0:Math.max(0,Number(d.amount_due||0)-Number(d.amount_paid||0))),0);
      const settled=relevant.filter(d=>['Pago','Isento'].includes(financeStatus(d,periods.find(p=>p.id===d.period_id)).label)).length;
      const totalPaid=relevant.reduce((sum,d)=>sum+Number(d.amount_paid||0),0);
      const category=selectedPeriod ? (status?.label==='Pago'?'pago':status?.label==='Parcial'?'parcial':status?.label==='Isento'?'isento':status?.label==='Vencido'?'pendente':status?.label==='A vencer'?'pendente':'sem_registro') : (relevant.length===0?'sem_registro':outstanding>0?'pendente':'pago');
      return {...a,outstanding,settled,totalPaid,category,status,hasRecords:relevant.length>0};
    }).filter(a=>(filter==='todos'||filter===a.category) && normalize(a.name).includes(normalize(search)))
      .sort((a,b)=>b.outstanding-a.outstanding||a.name.localeCompare(b.name));
  },[isAdmin,data.athletes,f.dues,periods,monthFilter,filter,search]);

  const pixPayload=typeof f.pixCode==='string' ? f.pixCode.trim() : '';
  const pixPreview=pixPayload.length>58 ? `${pixPayload.slice(0,38)}…${pixPayload.slice(-14)}` : pixPayload;
  const copyPix=async()=>{
    if(!pixPayload)return;
    try{
      await navigator.clipboard.writeText(pixPayload);
      setCopyError('');
      setCopy(true);
      window.setTimeout(()=>setCopy(false),2200);
    }catch{
      setCopy(false);
      setCopyError('Não foi possível copiar automaticamente. Abra o código completo para copiá-lo manualmente.');
    }
  };

  return <div className="space-y-5 pb-24 md:pb-8">
    <Header icon={DollarSign} kicker="Financeiro" title={isAdmin ? "Finanças do CBA" : "Minhas finanças"} text={isAdmin ? "Gestão financeira completa do clube." : "Consulte somente seus pagamentos e pendências."}>
      <select value={year} onChange={e=>setYear(Number(e.target.value))} className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm font-black text-white outline-none">
        {(f.years||[f.currentYear]).map(y=><option key={y} value={y}>{y}</option>)}
      </select>
    </Header>

    {isAdmin && <div className="flex gap-2" role="group" aria-label="Abas de finanças">{[['overview','Visão geral'],['individual','Por jogador']].map(([key,label])=><button key={key} aria-pressed={financeTab===key} onClick={()=>setFinanceTab(key)} className={cx('flex-1 sm:flex-none rounded-xl px-5 py-3 text-sm font-black',financeTab===key?'bg-emerald-500 text-slate-950':'bg-slate-800 text-slate-300')}>{label}</button>)}</div>}
    {isAdmin && financeTab==='overview'?<FinanceOverview finance={f} year={year} today={todayBahia()}/>:<>
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">{[['Total pago',ownTotals.paid],['Vencido',ownTotals.overdue],['A vencer',ownTotals.future],['Falta pagar',ownTotals.overdue+ownTotals.future]].map(([label,value])=><Panel key={label} className="p-4"><p className="text-xs text-slate-400">{label}</p><p className="text-xl font-black text-white mt-2">{brl(value)}</p></Panel>)}</div>
    <Panel className="p-4 sm:p-5"><div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
      <div><Pill tone={isAdmin?'amber':'emerald'}>{isAdmin?'Gestão administrativa':'Meu histórico financeiro'}</Pill><h3 className="text-lg font-black text-white mt-2">{isAdmin?'Todos os pagamentos, atleta por atleta':'Apenas seus pagamentos individuais'}</h3><p className="text-xs text-slate-400 mt-1">{isAdmin?'Consulte quem pagou, quem está pendente, valores e competências.':'Você pode acompanhar somente as suas mensalidades. Valores gerais do clube e pagamentos de outros atletas são restritos aos administradores.'}</p></div>
      <p className="text-sm font-black text-slate-300">{isAdmin?'Ano '+year:!ownAthleteId?'Conta sem atleta vinculado':recordedCount ? money(yearDebt)+' de pendência pessoal' : 'Nenhuma mensalidade lançada para você'}</p>
    </div></Panel>
    {!periods.length && <Empty icon={CalendarDays} title={`Exercício ${year} ainda não preparado`} text="Nenhuma competência foi criada para este ano. Isso não gera dívida automaticamente."/>}

    {periods.length>0 && <>
      {isAdmin && <Panel className="p-4"><div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between"><div><p className="text-xs font-black uppercase tracking-wider text-slate-500">Consultar atleta</p><p className="text-sm text-slate-400 mt-1">A situação abaixo é individual.</p></div><select value={targetAthleteId} onChange={e=>setAthleteId(e.target.value)} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm font-bold text-white">{(data.athletes||[]).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></div></Panel>}
      <Panel className="p-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-4"><div><h3 className="text-xl font-black text-white">{isAdmin?'Histórico do atleta selecionado':'Meu histórico de pagamentos'}</h3><p className="text-xs text-slate-400 mt-1">{recordedCount} competências lançadas · {paidCount} quitadas ou isentas · pendência pessoal {money(yearDebt)}</p></div></div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-2.5">{months.map(m=><div key={m.month} className="rounded-2xl border border-slate-700 bg-slate-950/70 p-3"><div className="flex items-start justify-between gap-2"><p className="text-xs font-black text-white">{m.label}</p><Pill tone={m.status.tone}>{m.status.label}</Pill></div>{m.due&&<div className="mt-3 text-[10px] text-slate-500"><p>Devido: <strong className="text-slate-300">{money(m.due.amount_due)}</strong></p><p>Pago: <strong className="text-slate-300">{money(m.due.amount_paid)}</strong></p>{m.due.paid_at&&<p>Último pagamento: {new Date(m.due.paid_at).toLocaleDateString('pt-BR')}</p>}</div>}</div>)}</div>
      </Panel>
    </>}

    <div className="grid gap-4">
      {isAdmin ? <Panel className="p-5"><div className="flex flex-col gap-3 mb-4"><div><h3 className="text-lg font-black text-white">Gestão de pagamentos</h3><p className="text-xs text-slate-500">Visualização administrativa de todos os atletas, com identificação de quem pagou e quem não pagou.</p></div><div className="flex flex-col sm:flex-row gap-2"><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar atleta..." aria-label="Buscar atleta" className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"/><select value={monthFilter} onChange={e=>{setMonthFilter(e.target.value);setFilter('todos');}} aria-label="Competência para filtrar" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm font-bold text-white"><option value="todos">Ano inteiro</option>{periods.map(p=><option key={p.id} value={String(p.month)}>{MONTHS[Number(p.month)-1]} / {year}</option>)}</select></div><div className="flex flex-wrap gap-1.5">{[['todos','Todos'],['pago','Pagos / em dia'],['pendente','Pendentes'],...(monthFilter==='todos'?[]:[['parcial','Parciais'],['isento','Isentos']]),['sem_registro','Sem lançamento']].map(([key,label])=><button key={key} onClick={()=>setFilter(key)} className={cx('rounded-xl px-3 py-2.5 text-xs font-black min-h-10',filter===key?'bg-emerald-500 text-slate-950':'bg-slate-800 text-slate-300')}>{label}</button>)}</div></div><p className="text-[11px] font-bold text-slate-500 mb-3">{monthlyDues.length} atleta(s) nesta visão · clique para consultar o histórico completo.</p><div className="space-y-2 max-h-[400px] overflow-y-auto">{monthlyDues.map(a=><button key={a.id} onClick={()=>setAthleteId(a.id)} className={cx('w-full rounded-2xl border p-3 flex items-center justify-between gap-3 text-left min-h-14',targetAthleteId===a.id?'border-emerald-500/50 bg-emerald-950/20':'border-slate-800 bg-slate-950/50')}><div className="min-w-0"><p className="font-black text-white truncate">{a.name}</p><p className="text-[10px] text-slate-400">{monthFilter==='todos'?a.hasRecords?`${a.settled} quitadas/isentas · ${money(a.totalPaid)} pagos`:'Sem mensalidades lançadas':`${a.status?.label||'Sem lançamento'} · pago ${money(a.totalPaid)}`}</p></div><div className="shrink-0 text-right"><Pill tone={a.category==='pago'||a.category==='isento'?'emerald':a.category==='sem_registro'?'slate':'rose'}>{a.category==='sem_registro'?'Sem lançamento':a.category==='pago'?'Pago':a.category==='pendente'?'Pendente':a.category==='isento'?'Isento':'Parcial'}</Pill><p className={cx('text-xs font-black mt-1',a.outstanding?'text-rose-300':'text-slate-400')}>{a.outstanding?money(a.outstanding):'Sem pendência'}</p></div></button>)}{!monthlyDues.length&&<p className="text-sm text-slate-500 py-6 text-center">Nenhum atleta encontrado para esse filtro.</p>}</div></Panel> : <Panel className="p-5"><h3 className="text-lg font-black text-white">Minha situação</h3><p className="text-sm text-slate-400 mt-2">{!ownAthleteId?'Sua conta não possui um atleta vinculado. Solicite a vinculação a um administrador.':!recordedCount?'Nenhuma mensalidade individual lançada neste exercício.':yearDebt>0?`Você possui ${money(yearDebt)} pendente em ${year}.`:`Suas mensalidades registradas para ${year} estão em dia.`}</p></Panel>}

    </div>
    <Panel className="w-full max-w-3xl mx-auto p-4 sm:p-5 bg-gradient-to-br from-slate-900 to-emerald-950/20">
      <div className="mb-4">
        <Pill tone="emerald">PIX CBA</Pill>
        <h3 className="text-lg font-black text-white mt-2">Pagamento por PIX</h3>
        <p className="text-xs text-slate-400 mt-1">Copie o código PIX ou escaneie o QR Code com o aplicativo do seu banco.</p>
      </div>
      {!pixPayload ? (
        <div className="rounded-2xl border border-slate-700 bg-slate-950/70 p-5 text-sm text-slate-400">
          O código PIX ainda não foi cadastrado. Solicite os dados de pagamento à administração do CBA.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_228px] sm:items-start">
          <div className="min-w-0 rounded-2xl border border-slate-700 bg-slate-950/70 p-4">
            <p className="text-xs font-black uppercase tracking-wide text-slate-400">PIX copia e cola</p>
            <p className="mt-2 text-xs text-slate-500">Código abreviado para facilitar a leitura:</p>
            <code className="mt-2 block break-all rounded-xl border border-slate-800 bg-slate-900 p-3 text-xs leading-5 text-slate-300" title="Use o botão abaixo para copiar o código completo">{pixPreview}</code>
            <button type="button" onClick={copyPix} className="mt-3 flex w-full min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-3 text-sm font-black text-slate-950 hover:bg-emerald-400">
              {copy?<Check className="w-4 h-4"/>:<Copy className="w-4 h-4"/>}
              {copy?'Código copiado':'Copiar código PIX'}
            </button>
            <div role="status" aria-live="polite" className="mt-2 min-h-4 text-xs text-emerald-300">
              {copy?'Código completo copiado para a área de transferência.':copyError}
            </div>
            <details className="mt-2 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2.5">
              <summary className="cursor-pointer text-xs font-bold text-slate-300">Ver código completo</summary>
              <textarea readOnly aria-label="Código PIX completo para copiar manualmente" value={pixPayload} rows={4} className="mt-3 block w-full resize-none break-all rounded-lg border border-slate-700 bg-slate-950 p-2.5 text-xs leading-5 text-slate-300 outline-none focus:border-emerald-500" onFocus={event=>event.target.select()}/>
            </details>
          </div>
          <div className="flex flex-col items-center rounded-2xl border border-slate-700 bg-slate-950/70 p-3">
            <p className="text-xs font-black uppercase tracking-wide text-slate-400">QR Code PIX</p>
            <div className="mt-3 flex w-full max-w-[228px] items-center justify-center rounded-xl bg-white p-1" role="img" aria-label="QR Code PIX do CBA para pagamento">
              <QRCodeSVG value={pixPayload} size={212} level="M" marginSize={4} bgColor="#ffffff" fgColor="#08111f" className="h-auto w-full"/>
            </div>
            <p className="mt-3 text-center text-xs leading-5 text-slate-400">Escaneie com o app do seu banco. Se estiver usando o celular, prefira <strong className="text-slate-200">Copiar código PIX</strong>.</p>
          </div>
        </div>
      )}
    </Panel>
    </>}

  </div>;
}

function compactNames(names) {
  const list=names||[]; return { visible:list.slice(0,6), rest:Math.max(0,list.length-6) };
}
function SummaryTile({ icon:Icon, label, value, detail, tone='text-white', className='' }) {
  return <Panel className={cx('min-w-0 p-4 sm:p-5',className)}><div className="flex items-center justify-between gap-2"><span className="text-[10px] font-black uppercase tracking-wider text-slate-400">{label}</span><Icon className={cx('h-5 w-5 shrink-0',tone)}/></div><p className={cx('mt-3 text-2xl font-black sm:text-3xl',tone)}>{value}</p><p className="mt-1 text-xs text-slate-500">{detail}</p></Panel>;
}
function DateBadge({ value, tone='emerald' }) {
  const [year,month,day]=String(value||'').slice(0,10).split('-');
  const valid=Boolean(year&&month&&day);
  return <div className={cx('flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl border sm:h-20 sm:w-20',tone==='amber'?'border-amber-400/30 bg-amber-500/10':'border-emerald-400/30 bg-emerald-500/10')} aria-label={valid?fmtDate(value):'Data não informada'}><span className="text-[10px] font-black uppercase text-slate-400">{valid?MONTHS[Number(month)-1]||'--':'--'}</span><strong className="text-2xl font-black text-white">{valid?day:'--'}</strong></div>;
}
function AttendeePreview({ names, label='Confirmados' }) {
  const {visible,rest}=compactNames(names);
  return <div><p className="text-[10px] font-black uppercase tracking-wider text-slate-500">{label} · {(names||[]).length}</p><div className="mt-2 flex flex-wrap gap-1.5">{visible.length?visible.map(name=><span key={name} className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-bold text-slate-300">{name}</span>):<span className="text-xs text-slate-500">Ninguém confirmou ainda.</span>}{rest>0&&<span className="rounded-lg bg-slate-800 px-2 py-1 text-[11px] font-black text-emerald-300">+{rest} outros</span>}</div></div>;
}
const CBA_GYM_NAME = 'Ginásio da Vila Militar - Dendezeiros';
const CBA_GYM_MAP_URL = 'https://www.google.com/maps/place/Academia+de+Pol%C3%ADcia+Militar+da+Bahia/@-12.9301372,-38.5094415,130m/data=!3m1!1e3!4m10!1m2!2m1!1svila+militar+dendezeiros!3m6!1s0x71605929528a4bb:0xa5a7cd48de968379!8m2!3d-12.9297899!4d-38.5092146!15sChh2aWxhIG1pbGl0YXIgZGVuZGV6ZWlyb3OSARtkZXBhcnRtZW50X29mX3B1YmxpY19zYWZldHngAQA!16s%2Fg%2F11fhky1q2k?entry=ttu&g_ep=EgoyMDI2MDkyMS4wIKXMDSoASAFQAw%3D%3D';
const isCbaGym = location => /vila militar|dendezeiros|academia de pol[ií]cia militar/i.test(String(location||''));
function GameLocationLink({ location }) {
  if (!isCbaGym(location)) return null;
  return <a href={CBA_GYM_MAP_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 min-h-10 text-xs font-black text-emerald-300 underline underline-offset-4 hover:text-emerald-200" aria-label="Abrir localização do Ginásio da Vila Militar no Google Maps"><MapPin className="w-4 h-4"/>Abrir no Google Maps ↗</a>;
}

function GameForm({ item, onClose, onSaved }) {
  const [form,setForm]=useState({date:item?.date||'',time:item?.time||'',location:item?.location||CBA_GYM_NAME});
  const [busy,setBusy]=useState(false);
  const submit=async e=>{e.preventDefault();setBusy(true);try{await gatewayPost(item?'updateGame':'createGame',{id:item?.id,data:form.date,horario:form.time,local:form.location});onSaved();onClose();}catch(err){window.alert(err.message);}finally{setBusy(false);}};
  return <form onSubmit={submit} className="space-y-4">{[['Data','date','date'],['Horário','time','time'],['Local','location','text']].map(([label,key,type])=><label key={key} className="block"><span className="text-[10px] uppercase font-black text-slate-500">{label}</span><input type={type} value={form[key]} onChange={e=>setForm({...form,[key]:e.target.value})} className="mt-1.5 w-full rounded-2xl border border-slate-700 bg-slate-950 p-3.5 text-white outline-none" required/></label>)}<GameLocationLink location={form.location}/><button disabled={busy} className="w-full rounded-2xl bg-emerald-500 text-slate-950 py-3.5 font-black">{busy?'Salvando...':item?'Atualizar jogo':'Criar jogo'}</button></form>;
}

export function GamesView({ data, refresh, players = [] }) {
  const isAdmin=String(data.user?.role).toUpperCase()==='ADMIN';
  const [view,setView]=useState('proximos');
  const [formGame,setFormGame]=useState(undefined);
  const [cancelGame,setCancelGame]=useState(null);
  const [roundRecap,setRoundRecap]=useState(null);
  const [reason,setReason]=useState('');
  const [busy,setBusy]=useState(false);
  const games=data.games||[];
  const today=todayBahia();
  const upcoming=games.filter(g=>!g.cancelledAt&&g.date>=today).sort((a,b)=>`${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  const history=games.filter(g=>!g.cancelledAt&&g.date<today).sort((a,b)=>`${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
  const cancelled=games.filter(g=>g.cancelledAt).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  const next=upcoming[0];
  const list=view==='proximos'?upcoming.slice(1):view==='historico'?history:cancelled;
  const session=readSession();
  const ownName=data.user?.name||session?.name||'';
  const joinedUpcoming=upcoming.filter(g=>(g.confirmed||[]).includes(ownName)).length;
  const attend=async g=>{setBusy(true);try{await gatewayPost('handleAttendanceUpdate',{itemId:g.id,actionType:(g.confirmed||[]).includes(ownName)?'withdraw':'confirm',type:'game'});await refresh();}catch(e){window.alert(e.message);}finally{setBusy(false);}};
  const cancel=async()=>{if(!cancelGame||!reason.trim())return;setBusy(true);try{await portalPost('cancelGame',{id:cancelGame.id,reason});setCancelGame(null);setReason('');await refresh();}catch(e){window.alert(e.message);}finally{setBusy(false);}};
  const restore=async g=>{setBusy(true);try{await portalPost('restoreGame',{id:g.id});await refresh();}catch(e){window.alert(e.message);}finally{setBusy(false);}};
  const del=async g=>{if(!window.confirm('Excluir definitivamente este jogo?'))return;setBusy(true);try{await gatewayPost('deleteGame',{id:g.id});await refresh();}catch(e){window.alert(e.message);}finally{setBusy(false);}};

  return <div className="space-y-5 pb-24 md:pb-8">
    <Header icon={CalendarDays} kicker="Jogos" title="Calendário de jogos" text="Veja o próximo encontro, acompanhe as confirmações e consulte os jogos anteriores.">
      {isAdmin&&<button type="button" onClick={()=>setFormGame(null)} className="flex min-h-11 items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-5 py-3 font-black text-slate-950"><Plus className="h-4 w-4"/>Novo jogo</button>}
    </Header>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
      <SummaryTile icon={CalendarDays} label="Agendados" value={upcoming.length} detail="Próximos jogos" tone="text-emerald-300"/>
      <SummaryTile icon={UserCheck} label="Minha agenda" value={joinedUpcoming} detail="Com sua confirmação" tone="text-blue-300"/>
      <SummaryTile icon={Trophy} label="Realizados" value={history.length} detail="No histórico" tone="text-amber-300" className="col-span-2 sm:col-span-1"/>
    </div>
    {view==='proximos'&&next&&<Panel className="overflow-hidden border-emerald-500/30 bg-gradient-to-br from-emerald-950/50 via-slate-900 to-slate-900 p-5 sm:p-6">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 flex-1"><div className="flex items-start gap-4"><DateBadge value={next.date}/><div className="min-w-0"><Pill tone="emerald">Próximo jogo</Pill><h3 className="mt-2 text-xl font-black text-white sm:text-2xl">{fmtDate(next.date)} · {next.time||'Horário a definir'}</h3><p className="mt-1 flex items-center gap-1.5 text-sm text-slate-300"><MapPin className="h-4 w-4 shrink-0"/>{next.location||'Local a definir'}</p><GameLocationLink location={next.location}/></div></div></div>
        <div className="rounded-2xl border border-slate-700 bg-slate-950/60 p-4 lg:min-w-[220px]"><p className="text-xs font-bold text-slate-400">Quem já confirmou</p><p className="mt-1 text-3xl font-black text-white">{(next.confirmed||[]).length}</p><button type="button" disabled={busy} onClick={()=>attend(next)} className={cx('mt-3 min-h-11 w-full rounded-xl px-4 py-2.5 text-sm font-black disabled:opacity-50',(next.confirmed||[]).includes(ownName)?'border border-rose-500/30 bg-rose-500/10 text-rose-300':'bg-emerald-500 text-slate-950')}>{(next.confirmed||[]).includes(ownName)?'Desistir do jogo':'Confirmar presença'}</button></div>
      </div><div className="mt-5 flex flex-col gap-3 border-t border-slate-700/70 pt-4 sm:flex-row sm:items-end sm:justify-between"><AttendeePreview names={next.confirmed}/>{isAdmin&&<div className="flex gap-2"><button type="button" onClick={()=>setFormGame(next)} className="flex min-h-10 items-center gap-2 rounded-xl bg-slate-800 px-3 text-xs font-black text-slate-200"><Edit3 className="h-4 w-4"/>Editar jogo</button><button type="button" onClick={()=>setCancelGame(next)} className="flex min-h-10 items-center gap-2 rounded-xl bg-amber-950/30 px-3 text-xs font-black text-amber-300"><X className="h-4 w-4"/>Cancelar jogo</button></div>}</div>
    </Panel>}
    <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar jogos">{[['proximos','Próximos',upcoming.length],['historico','Histórico',history.length],['cancelados','Cancelados',cancelled.length]].map(([key,label,count])=><button key={key} type="button" aria-pressed={view===key} onClick={()=>setView(key)} className={cx('min-h-10 rounded-xl px-3.5 py-2 text-xs font-black',view===key?'bg-white text-slate-950':'bg-slate-800 text-slate-300')}>{label} · {count}</button>)}</div>
    {view==='proximos'&&next&&list.length>0&&<div><h3 className="mb-3 text-lg font-black text-white">Depois deste jogo</h3><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{list.map(renderGame)}</div></div>}
    {view!=='proximos'&&list.length>0&&<div><h3 className="mb-3 text-lg font-black text-white">{view==='historico'?'Jogos realizados':'Jogos cancelados'}</h3><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{list.map(renderGame)}</div></div>}
    {view==='proximos'&&!next&&<Empty icon={CalendarDays} title="Nenhum jogo agendado" text={history.length?'Veja o último encontro no Histórico enquanto aguarda a próxima data.':'Assim que a próxima partida for marcada, a data e as confirmações aparecerão aqui.'} action={(history.length>0||isAdmin)&&<div className="flex flex-wrap justify-center gap-2">{history.length>0&&<button type="button" onClick={()=>setView('historico')} className="min-h-11 rounded-xl bg-slate-800 px-4 py-2.5 font-black text-white">Ver histórico</button>}{isAdmin&&<button type="button" onClick={()=>setFormGame(null)} className="min-h-11 rounded-xl bg-emerald-500 px-4 py-2.5 font-black text-slate-950">Criar jogo</button>}</div>}/>}
    {view!=='proximos'&&!list.length&&<Empty icon={CalendarDays} title={view==='historico'?'Nenhum jogo realizado':'Nenhum jogo cancelado'} text="Quando houver registros nesta categoria, eles aparecerão aqui."/>}
    <Modal open={formGame!==undefined} title={formGame?'Editar jogo':'Novo jogo'} onClose={()=>setFormGame(undefined)}><GameForm item={formGame||null} onClose={()=>setFormGame(undefined)} onSaved={refresh}/></Modal>
    <Modal open={Boolean(cancelGame)} title="Cancelar jogo" onClose={()=>{setCancelGame(null);setReason('');}}><p className="mb-4 text-sm text-slate-400">O jogo será mantido no histórico, junto com as confirmações.</p><textarea value={reason} onChange={e=>setReason(e.target.value)} placeholder="Motivo do cancelamento..." className="min-h-28 w-full rounded-2xl border border-slate-700 bg-slate-950 p-3.5 text-white"/><button disabled={busy||!reason.trim()} onClick={cancel} className="mt-4 w-full rounded-2xl bg-amber-500 py-3.5 font-black text-slate-950 disabled:opacity-40">Confirmar cancelamento</button></Modal>
    {roundRecap&&<Suspense fallback={null}><RoundRecapModal recap={roundRecap} onClose={()=>setRoundRecap(null)}/></Suspense>}
  </div>;

  function renderGame(g) {
    const confirmed=g.confirmed||[];
    const future=!g.cancelledAt&&g.date>=today;
    const recap=!future&&!g.cancelledAt ? buildRoundRecap(players,g.date,data.roundMatches||[]) : null;
    return <Panel key={g.id} className="flex min-w-0 flex-col p-4 sm:p-5"><div className="flex items-start gap-3"><DateBadge value={g.date}/><div className="min-w-0 flex-1"><Pill tone={g.cancelledAt?'rose':future?'emerald':'slate'}>{g.cancelledAt?'Cancelado':future?'Agendado':'Realizado'}</Pill><h4 className="mt-2 text-lg font-black text-white">{fmtDate(g.date)} · {g.time||'--'}</h4><p className="mt-1 text-xs text-slate-400">{g.location||'Local a definir'}</p><GameLocationLink location={g.location}/></div></div><div className="mt-4 border-t border-slate-700/70 pt-3"><AttendeePreview names={confirmed}/></div>{g.cancelledAt&&<div className="mt-3 rounded-xl border border-rose-500/20 bg-rose-950/20 p-3 text-xs text-rose-300">{g.cancelReason||'Sem motivo informado'}</div>}{recap&&<p className="mt-3 text-xs text-slate-400">{recap.players} atletas com súmula · {recap.totals.pts} pontos registrados no dia</p>}{!future&&!g.cancelledAt&&!recap&&<p className="mt-3 text-xs text-slate-500">Sem súmula registrada para esta data.</p>}<div className="mt-auto flex flex-wrap gap-2 pt-4">{recap&&<button type="button" onClick={()=>setRoundRecap(recap)} className="flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-orange-500 px-3 py-2.5 text-xs font-black text-slate-950"><Share2 className="h-4 w-4"/>Ver resumo da rodada</button>}{future&&<button type="button" disabled={busy} onClick={()=>attend(g)} className={cx('min-h-10 flex-1 rounded-xl px-3 py-2.5 text-xs font-black disabled:opacity-50',confirmed.includes(ownName)?'bg-rose-950/30 text-rose-300':'bg-emerald-500 text-slate-950')}>{confirmed.includes(ownName)?'Desistir':'Confirmar'}</button>}{isAdmin&&!g.cancelledAt&&<><button type="button" aria-label={`Editar jogo de ${fmtDate(g.date)}`} onClick={()=>setFormGame(g)} className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-800 text-slate-300"><Edit3 className="h-4 w-4"/></button><button type="button" aria-label={`Cancelar jogo de ${fmtDate(g.date)}`} onClick={()=>setCancelGame(g)} className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-950/30 text-amber-300"><X className="h-4 w-4"/></button></>}{isAdmin&&g.cancelledAt&&<><button type="button" disabled={busy} onClick={()=>restore(g)} className="min-h-10 flex-1 rounded-xl bg-emerald-950/30 py-2.5 text-xs font-black text-emerald-300">Reativar</button><button type="button" aria-label={`Excluir jogo de ${fmtDate(g.date)}`} onClick={()=>del(g)} className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-950/30 text-rose-300"><Trash2 className="h-4 w-4"/></button></>}</div></Panel>;
  }
}

function bahiaDateTimeInput(value) {
  if(!value)return '';
  try{
    const parts=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bahia',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(new Date(value));
    const map=Object.fromEntries(parts.map(p=>[p.type,p.value]));
    return `${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}`;
  }catch{return String(value).slice(0,16);}
}
function EventForm({ item, onClose, onSaved }) {
  const [form,setForm]=useState({
    name:item?.name||'',
    startsAt:bahiaDateTimeInput(item?.startsAt),
    deadline:item?.deadline||'',
    location:item?.location||'',
    value:item?.value??'',
    description:item?.description||''
  });
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  // datetime-local contém a data/hora civil escolhida pelo organizador em Salvador.
  // O prazo é uma data civil; ele pode ser no próprio dia do evento, mas nunca depois.
  const eventDate=form.startsAt ? form.startsAt.slice(0,10) : '';
  const deadlineInvalid=Boolean(eventDate && form.deadline && form.deadline > eventDate);
  const dateError=deadlineInvalid
    ? `O prazo de confirmação deve ser até ${fmtDate(eventDate)}, dia do evento. Escolha essa data ou uma anterior.`
    : '';
  const change=(key,value)=>{setForm(prev=>({...prev,[key]:value}));setError('');};
  const submit=async e=>{
    e.preventDefault();
    if(deadlineInvalid){setError(dateError);return;}
    if(!eventDate || !form.deadline){setError('Informe a data do evento e o prazo de confirmação.');return;}
    setBusy(true);setError('');
    try{
      const date=`${form.startsAt}:00-03:00`;
      await gatewayPost(item?'updateEvent':'createEvent',{
        id:item?.id,name:form.name,date,deadline:form.deadline,
        location:form.location,value:Number(form.value||0),description:form.description
      });
      await onSaved();
      onClose();
    }catch(err){
      const message=String(err?.message||'Não foi possível salvar o evento.');
      setError(message.includes('events_deadline_valid')
        ? 'O prazo de confirmação não pode ser posterior à data do evento.'
        : message);
    }finally{setBusy(false);}
  };
  const field=(label,key,type='text',extra={})=><label className="block min-w-0">
    <span className="text-[10px] uppercase font-black text-slate-500">{label}</span>
    <input type={type} value={form[key]} onChange={e=>change(key,e.target.value)}
      className="mt-1.5 w-full min-w-0 rounded-2xl border border-slate-700 bg-slate-950 p-3.5 text-white outline-none focus:border-emerald-500"
      required {...extra}/>
  </label>;
  return <form onSubmit={submit} className="space-y-4">
    {field('Nome do evento','name')}
    <div className="grid sm:grid-cols-2 gap-4">
      {field('Data e hora','startsAt','datetime-local')}
      <div>
        {field('Prazo de confirmação','deadline','date',{
          max:eventDate||undefined,'aria-invalid':deadlineInvalid,'aria-describedby':'event-deadline-hint'
        })}
        <p id="event-deadline-hint" className={`mt-1.5 text-xs ${deadlineInvalid?'text-rose-300':'text-slate-400'}`}>
          {dateError||'Escolha uma data até o dia do evento. O prazo não pode ser posterior ao evento.'}
        </p>
      </div>
    </div>
    {field('Local','location')}
    {field('Valor individual','value','number',{min:0,step:'0.01'})}
    <label className="block">
      <span className="text-[10px] uppercase font-black text-slate-500">Descrição</span>
      <textarea value={form.description} onChange={e=>change('description',e.target.value)}
        className="mt-1.5 w-full min-h-28 rounded-2xl border border-slate-700 bg-slate-950 p-3.5 text-white outline-none"
        required/>
    </label>
    {(error||dateError)&&<p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-950/30 p-3 text-sm text-rose-200">{error||dateError}</p>}
    <button disabled={busy||deadlineInvalid} className="w-full rounded-2xl bg-emerald-500 text-slate-950 py-3.5 font-black disabled:opacity-40">
      {busy?'Salvando...':item?'Atualizar evento':'Criar evento'}
    </button>
  </form>;
}
export function EventsView({ data, refresh }) {
  const isAdmin=String(data.user?.role).toUpperCase()==='ADMIN';
  const ownName=data.user?.name||'';
  const [view,setView]=useState('proximos');
  const [formEvent,setFormEvent]=useState(undefined);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState(null);
  const today=todayBahia();
  const events=data.events||[];
  const localDate=e=>bahiaDateTimeInput(e.startsAt).slice(0,10);
  const upcoming=events.filter(e=>localDate(e)>=today).sort((a,b)=>String(a.startsAt).localeCompare(String(b.startsAt)));
  const history=events.filter(e=>localDate(e)<today).sort((a,b)=>String(b.startsAt).localeCompare(String(a.startsAt)));
  const next=upcoming[0];
  const list=view==='proximos'?upcoming.slice(1):history;
  const myEvents=upcoming.filter(e=>(e.attendees||[]).includes(ownName)).length;
  const openEvents=upcoming.filter(e=>e.deadline&&today<=String(e.deadline).slice(0,10)).length;
  const attend=async e=>{
    const withdrawing=(e.attendees||[]).includes(ownName);
    setBusy(true);setNotice(null);
    try {
      await gatewayPost('handleAttendanceUpdate',{itemId:e.id,actionType:withdrawing?'withdraw':'confirm',type:'event'});
    } catch (error) {
      setNotice({ kind:'error', message:error?.message||'Não foi possível atualizar sua participação. Tente novamente.' });
      setBusy(false);
      return;
    }
    setNotice({ kind:'success', message:withdrawing?'Sua desistência foi registrada.':'Sua presença foi confirmada.' });
    try { await refresh(); }
    catch { setNotice({ kind:'error', message:'A alteração foi registrada, mas não foi possível atualizar a lista. Recarregue os eventos para conferir.' }); }
    finally { setBusy(false); }
  };
  const del=async e=>{if(!window.confirm(`Excluir o evento ${e.name}?`))return;setBusy(true);try{await gatewayPost('deleteEvent',{id:e.id});await refresh();}catch(err){window.alert(err.message);}finally{setBusy(false);}};
  const displayDateTime=value=>new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Bahia',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(value));
  const registrationOpen=e=>Boolean(e.deadline&&today<=String(e.deadline).slice(0,10)&&localDate(e)>=today);
  const action=e=><button type="button" disabled={!registrationOpen(e)||busy} onClick={()=>attend(e)} className={cx('min-h-11 w-full rounded-xl px-4 py-2.5 text-sm font-black disabled:opacity-50',registrationOpen(e)&&(e.attendees||[]).includes(ownName)?'border border-rose-500/30 bg-rose-950/30 text-rose-300':registrationOpen(e)?'bg-emerald-500 text-slate-950':'bg-slate-800 text-slate-400')}>{busy?'Atualizando...':!registrationOpen(e)?'Inscrições encerradas':(e.attendees||[]).includes(ownName)?'Desistir da participação':'Confirmar participação'}</button>;
  const adminActions=e=>isAdmin&&<div className="flex gap-1"><button type="button" aria-label={`Editar evento ${e.name}`} onClick={()=>setFormEvent(e)} className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-800 text-slate-300"><Edit3 className="h-4 w-4"/></button><button type="button" aria-label={`Excluir evento ${e.name}`} onClick={()=>del(e)} className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-950/30 text-rose-300"><Trash2 className="h-4 w-4"/></button></div>;

  return <div className="space-y-5 pb-24 md:pb-8">
    <Header icon={PartyPopper} kicker="Eventos" title="Eventos & confraternizações" text="Tudo sobre os próximos encontros: data, prazo de inscrição, local e participantes.">
      {isAdmin&&<button type="button" onClick={()=>setFormEvent(null)} className="flex min-h-11 items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-5 py-3 font-black text-slate-950"><Plus className="h-4 w-4"/>Novo evento</button>}
    </Header>
    {notice&&<div role={notice.kind==='error'?'alert':'status'} aria-live="polite" className={cx('rounded-xl border p-4 text-sm font-bold',notice.kind==='error'?'border-rose-500/30 bg-rose-950/30 text-rose-200':'border-emerald-500/30 bg-emerald-950/30 text-emerald-200')}>{notice.message}</div>}
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
      <SummaryTile icon={CalendarDays} label="Próximos" value={upcoming.length} detail="Eventos agendados" tone="text-amber-300"/>
      <SummaryTile icon={UserCheck} label="Minha agenda" value={myEvents} detail="Com sua confirmação" tone="text-blue-300"/>
      <SummaryTile icon={CheckCircle2} label="Inscrições" value={openEvents} detail="Abertas agora" tone="text-emerald-300" className="col-span-2 sm:col-span-1"/>
    </div>
    {view==='proximos'&&next&&<Panel className="overflow-hidden border-amber-500/30 bg-gradient-to-br from-amber-950/30 via-slate-900 to-slate-900 p-5 sm:p-6">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between"><div className="min-w-0 flex-1"><div className="flex items-start gap-4"><DateBadge value={localDate(next)} tone="amber"/><div className="min-w-0"><Pill tone={registrationOpen(next)?'amber':'slate'}>{registrationOpen(next)?'Inscrições abertas':'Inscrições encerradas'}</Pill><h3 className="mt-2 text-xl font-black text-white sm:text-2xl">{next.name}</h3><p className="mt-1 text-sm text-slate-300">{displayDateTime(next.startsAt)}</p></div></div><p className="mt-4 text-sm leading-6 text-slate-300">{next.description}</p></div><div className="grid grid-cols-2 gap-2 lg:min-w-[260px]"><div className="rounded-xl bg-slate-950/70 p-3"><p className="text-[10px] font-black uppercase text-slate-500">Participantes</p><p className="mt-1 text-xl font-black text-white">{(next.attendees||[]).length}</p></div><div className="rounded-xl bg-slate-950/70 p-3"><p className="text-[10px] font-black uppercase text-slate-500">Valor por pessoa</p><p className="mt-1 text-lg font-black text-amber-300">{money(next.value)}</p></div><div className="col-span-2">{action(next)}</div></div></div>
      <div className="mt-5 grid gap-4 border-t border-slate-700/70 pt-4 sm:grid-cols-2"><div className="space-y-2 text-xs text-slate-300"><p className="flex items-center gap-2"><MapPin className="h-4 w-4 shrink-0 text-amber-300"/>{next.location||'Local a definir'}</p><p className="flex items-center gap-2"><CalendarDays className="h-4 w-4 shrink-0 text-amber-300"/>Confirmações até {fmtDate(next.deadline)}</p><p className="text-slate-500">Estimativa das inscrições: {money((next.attendees||[]).length*Number(next.value||0))} · não representa pagamentos.</p></div><AttendeePreview names={next.attendees} label="Participantes confirmados"/></div>{isAdmin&&<div className="mt-4 flex justify-end">{adminActions(next)}</div>}
    </Panel>}
    <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar eventos">{[['proximos','Próximos',upcoming.length],['historico','Encerrados',history.length]].map(([key,label,count])=><button key={key} type="button" aria-pressed={view===key} onClick={()=>setView(key)} className={cx('min-h-10 rounded-xl px-3.5 py-2 text-xs font-black',view===key?'bg-white text-slate-950':'bg-slate-800 text-slate-300')}>{label} · {count}</button>)}</div>
    {view==='proximos'&&next&&list.length>0&&<div><h3 className="mb-3 text-lg font-black text-white">Próximos na agenda</h3><div className="grid gap-4 md:grid-cols-2">{list.map(renderEvent)}</div></div>}
    {view==='historico'&&list.length>0&&<div><h3 className="mb-3 text-lg font-black text-white">Eventos realizados</h3><div className="grid gap-4 md:grid-cols-2">{list.map(renderEvent)}</div></div>}
    {view==='proximos'&&!next&&<Empty icon={PartyPopper} title="Nenhum evento agendado" text={history.length?'Os eventos anteriores continuam disponíveis em Encerrados.':'Quando um novo encontro for marcado, seus detalhes e prazo de confirmação aparecerão aqui.'} action={(history.length>0||isAdmin)&&<div className="flex flex-wrap justify-center gap-2">{history.length>0&&<button type="button" onClick={()=>setView('historico')} className="min-h-11 rounded-xl bg-slate-800 px-4 py-2.5 font-black text-white">Ver encerrados</button>}{isAdmin&&<button type="button" onClick={()=>setFormEvent(null)} className="min-h-11 rounded-xl bg-emerald-500 px-4 py-2.5 font-black text-slate-950">Criar evento</button>}</div>}/>}
    {view==='historico'&&!list.length&&<Empty icon={PartyPopper} title="Nenhum evento encerrado" text="Os eventos realizados aparecerão aqui."/>}
    <Modal open={formEvent!==undefined} title={formEvent?'Editar evento':'Novo evento'} onClose={()=>setFormEvent(undefined)}><EventForm item={formEvent||null} onClose={()=>setFormEvent(undefined)} onSaved={refresh}/></Modal>
  </div>;

  function renderEvent(e) {
    const attendees=e.attendees||[];
    const open=registrationOpen(e);
    return <Panel key={e.id} className="flex min-w-0 flex-col p-4 sm:p-5"><div className="flex items-start gap-3"><DateBadge value={localDate(e)} tone="amber"/><div className="min-w-0 flex-1"><Pill tone={open?'amber':'slate'}>{open?'Inscrições abertas':'Inscrições encerradas'}</Pill><h4 className="mt-2 break-words text-lg font-black text-white">{e.name}</h4><p className="mt-1 text-xs text-slate-400">{displayDateTime(e.startsAt)}</p></div>{adminActions(e)}</div><p className="mt-4 text-sm leading-6 text-slate-300">{e.description}</p><div className="mt-4 grid gap-2 rounded-xl bg-slate-950/60 p-3 text-xs text-slate-400"><p className="flex items-start gap-2"><MapPin className="h-4 w-4 shrink-0 text-amber-300"/>{e.location||'Local a definir'}</p><p className="flex items-start gap-2"><CalendarDays className="h-4 w-4 shrink-0 text-amber-300"/>Confirmações até {fmtDate(e.deadline)}</p></div><div className="mt-4 grid grid-cols-2 gap-2"><div className="rounded-xl bg-slate-950 p-3"><p className="text-lg font-black text-white">{attendees.length}</p><p className="text-[10px] font-black uppercase text-slate-500">Participantes</p></div><div className="rounded-xl bg-slate-950 p-3"><p className="text-lg font-black text-amber-300">{money(e.value)}</p><p className="text-[10px] font-black uppercase text-slate-500">Por pessoa</p></div></div><p className="mt-2 text-xs text-slate-500">Estimativa das inscrições: {money(attendees.length*Number(e.value||0))} · não representa pagamentos.</p><div className="mt-4"><AttendeePreview names={attendees} label="Participantes confirmados"/></div>{view==='proximos'&&<div className="mt-auto pt-4">{action(e)}</div>}</Panel>;
  }
}

function leaders(list,key,minGames=0) {
  const valid=list.filter(x=>Number(x[key]||0)>0 && Number(x.eligibleGames||0)>=minGames);
  if(!valid.length)return [];
  const max=Math.max(...valid.map(x=>Number(x[key]||0)));
  return valid.filter(x=>Number(x[key]||0)===max).sort((a,b)=>a.name.localeCompare(b.name));
}
function LeaderCard({ label, items, value, unit, icon:Icon, tone='text-emerald-300' }) {
  return <Panel className="p-4"><div className="flex items-center justify-between"><p className="text-[10px] uppercase tracking-wider font-black text-slate-500">{label}</p><Icon className={cx('w-5 h-5',tone)}/></div>{items.length?<><div className="mt-4 space-y-1">{items.map(p=><p key={p.id} className="text-lg font-black text-white truncate">{p.name}</p>)}</div><p className={cx('text-3xl font-black mt-3',tone)}>{value(items[0])}<span className="text-xs ml-1 text-slate-500">{unit}</span></p>{items.length>1&&<Pill tone="amber">Empate · {items.length} atletas</Pill>}</>:<p className="text-slate-600 font-black mt-6">Sem dados</p>}</Panel>;
}
function HallView({ data }) {
  const hall=data.hall||[]; const pts=leaders(hall,'pts'), reb=leaders(hall,'reb'), ast=leaders(hall,'ast'), blk=leaders(hall,'blk'), pres=leaders(hall,'presences');
  const eligiblePct=hall.filter(x=>x.eligibleGames>=5&&x.attendancePct>0); const bestPct=eligiblePct.length?Math.max(...eligiblePct.map(x=>x.attendancePct)):0; const pct=eligiblePct.filter(x=>Math.abs(x.attendancePct-bestPct)<0.001).sort((a,b)=>a.name.localeCompare(b.name));
  return <div className="space-y-5 pb-24 md:pb-8"><Header icon={Trophy} kicker="Hall da Fama" title="Recordes históricos do CBA" text="Somente atletas elegíveis participam dos recordes; empates são preservados em vez de escolher um vencedor arbitrariamente."/>
  <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3"><LeaderCard label="Cestinha" items={pts} value={x=>x.pts} unit="pts" icon={Star} tone="text-amber-300"/><LeaderCard label="Rei do garrafão" items={reb} value={x=>x.reb} unit="reb" icon={Trophy}/><LeaderCard label="Garçom" items={ast} value={x=>x.ast} unit="ast" icon={Users} tone="text-blue-300"/><LeaderCard label="Muralha" items={blk} value={x=>x.blk} unit="tocos" icon={ShieldCheck} tone="text-purple-300"/><LeaderCard label="Mais presente" items={pres} value={x=>x.presences} unit="presenças" icon={UserCheck} tone="text-cyan-300"/><LeaderCard label="Rei da assiduidade" items={pct} value={x=>`${x.attendancePct.toFixed(0)}%`} unit="mín. 5 encontros" icon={CheckCircle2} tone="text-emerald-300"/></div>
  <Panel className="p-6 sm:p-8 text-center"><Trophy className="w-12 h-12 text-amber-300 mx-auto"/><h3 className="text-xl font-black text-white mt-3">Lendas eternizadas</h3><p className="text-sm text-slate-500 mt-2 max-w-xl mx-auto">O mural permanente está pronto para receber homenagens formais, camisas aposentadas e histórias aprovadas pela diretoria.</p></Panel></div>;
}

function StatuteView({ data, refresh }) {
  const docs=data.statutes||[]; const isAdmin=String(data.user?.role).toUpperCase()==='ADMIN'; const [query,setQuery]=useState(''); const [selected,setSelected]=useState(docs.find(d=>d.is_current)||docs[0]||null); const [editing,setEditing]=useState(undefined); const [busy,setBusy]=useState(false);
  useEffect(()=>{if(selected&&!docs.some(d=>d.id===selected.id))setSelected(docs[0]||null);},[docs,selected]);
  const filtered=docs.filter(d=>normalize(d.title+' '+d.content).includes(normalize(query)));
  const save=async e=>{e.preventDefault();setBusy(true);try{await portalPost('saveStatute',{id:editing.id,title:editing.title,documentType:editing.document_type,documentDate:editing.document_date,isCurrent:editing.is_current,sortOrder:editing.sort_order,content:editing.content});setEditing(undefined);await refresh();}catch(err){window.alert(err.message);}finally{setBusy(false);}};
  const archive=async d=>{if(!window.confirm('Arquivar este documento?'))return;setBusy(true);try{await portalPost('archiveStatute',{id:d.id});await refresh();}catch(err){window.alert(err.message);}finally{setBusy(false);}};
  return <div className="space-y-5 pb-24 md:pb-8"><Header icon={BookOpen} kicker="Documentos" title="Estatuto e documentos oficiais" text="Conteúdo carregado do Supabase, com busca e manutenção sem precisar alterar o código do portal.">{isAdmin&&<button onClick={()=>setEditing({id:'',title:'',document_type:'minutes',document_date:'',is_current:false,sort_order:50,content:''})} className="rounded-2xl bg-emerald-500 px-5 py-3 font-black text-slate-950 flex items-center gap-2"><Plus className="w-4 h-4"/>Novo documento</button>}</Header>
  <Panel className="p-3"><div className="relative"><Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500"/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Buscar regra, convidado, mensalidade..." className="w-full rounded-2xl border border-slate-700 bg-slate-950 pl-10 pr-4 py-3 text-white outline-none"/></div></Panel>
  <div className="grid lg:grid-cols-[320px_minmax(0,1fr)] gap-4"><Panel className="p-2 h-fit"><div className="space-y-1">{filtered.map(d=><button key={d.id} onClick={()=>setSelected(d)} className={cx('w-full rounded-2xl p-3 text-left border',selected?.id===d.id?'border-emerald-500/40 bg-emerald-950/20':'border-transparent hover:bg-slate-800')}><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="font-black text-white truncate">{d.title}</p><p className="text-[10px] text-slate-500 mt-1">{d.document_date?fmtDate(d.document_date):'Documento vigente'}</p></div>{d.is_current&&<Pill tone="emerald">Vigente</Pill>}</div></button>)}</div></Panel>
  {selected?<Panel className="p-5 sm:p-7"><div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-800"><div><div className="flex gap-2 mb-2">{selected.is_current&&<Pill tone="emerald">Vigente</Pill>}<Pill>{selected.document_type==='regulation'?'Regulamento':'Documento'}</Pill></div><h3 className="text-2xl font-black text-white">{selected.title}</h3>{selected.document_date&&<p className="text-xs text-slate-500 mt-1">{fmtDate(selected.document_date)}</p>}</div>{isAdmin&&<div className="flex gap-2"><button onClick={()=>setEditing({...selected})} className="rounded-xl bg-slate-800 px-3 py-2 text-xs font-black text-white flex items-center gap-2"><Edit3 className="w-4 h-4"/>Editar</button><button onClick={()=>archive(selected)} className="w-10 h-10 rounded-xl bg-rose-950/30 text-rose-300 flex items-center justify-center"><Trash2 className="w-4 h-4"/></button></div>}</div><div className="mt-5 whitespace-pre-wrap text-sm sm:text-base leading-7 text-slate-300">{selected.content}</div></Panel>:<Empty icon={FileText} title="Nenhum documento encontrado" text="Tente outro termo de busca."/>}</div>
  <Modal open={editing!==undefined} title={editing?.id?'Editar documento':'Novo documento'} onClose={()=>setEditing(undefined)} wide><form onSubmit={save} className="space-y-4">{editing&&<><label className="block"><span className="text-[10px] uppercase font-black text-slate-500">Título</span><input value={editing.title} onChange={e=>setEditing({...editing,title:e.target.value})} className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-white" required/></label><div className="grid sm:grid-cols-3 gap-3"><label><span className="text-[10px] uppercase font-black text-slate-500">Tipo</span><select value={editing.document_type} onChange={e=>setEditing({...editing,document_type:e.target.value})} className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-white"><option value="regulation">Regulamento</option><option value="minutes">Ata</option><option value="document">Documento</option></select></label><label><span className="text-[10px] uppercase font-black text-slate-500">Data</span><input type="date" value={editing.document_date||''} onChange={e=>setEditing({...editing,document_date:e.target.value})} className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-white"/></label><label className="flex items-end"><span className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm font-bold text-slate-300"><input type="checkbox" checked={Boolean(editing.is_current)} onChange={e=>setEditing({...editing,is_current:e.target.checked})} className="mr-2"/>Documento vigente</span></label></div><label className="block"><span className="text-[10px] uppercase font-black text-slate-500">Conteúdo</span><textarea value={editing.content} onChange={e=>setEditing({...editing,content:e.target.value})} className="mt-1.5 w-full min-h-[360px] rounded-xl border border-slate-700 bg-slate-950 p-3 text-white font-mono text-sm" required/></label><button disabled={busy} className="w-full rounded-xl bg-emerald-500 py-3.5 font-black text-slate-950">{busy?'Salvando...':'Salvar documento'}</button></>}</form></Modal></div>;
}

function NotificationsView({ data, refresh }) {
  const [form,setForm]=useState({title:'',message:'',targetTab:'presenca'}); const [preview,setPreview]=useState(false); const [busy,setBusy]=useState(false); const [notice,setNotice]=useState('');
  const options=[['inicio','Início'],['presenca','Presença'],['relatorios','Relatórios'],['financas','Finanças'],['jogos','Jogos'],['eventos','Eventos'],['sorteio','Sorteio'],['dm','Departamento Médico'],['halldafama','Hall da Fama'],['estatuto','Estatuto']];
  const send=async()=>{setBusy(true);setNotice('');try{const r=await gatewayPost('sendPushNotificationToAll',{title:form.title,message:form.message,targetTab:form.targetTab});setNotice(r.message||'Aviso enviado.');setForm({title:'',message:'',targetTab:'presenca'});setPreview(false);await refresh();}catch(e){setNotice(e.message);}finally{setBusy(false);}};
  return <div className="space-y-5 pb-24 md:pb-8"><Header icon={BellRing} kicker="Comunicação" title="Central de comunicação" text="Crie o aviso, confira como ficará e saiba quantos dispositivos aceitaram ou falharam."/>
  <div className="grid xl:grid-cols-[.9fr_1.1fr] gap-4"><Panel className="p-5"><div className="flex items-center justify-between"><div><h3 className="text-lg font-black text-white">Novo push</h3><p className="text-xs text-slate-500 mt-1">Público potencial: {data.notificationAudience||0} contas ativas.</p></div><Send className="w-6 h-6 text-emerald-400"/></div><div className="space-y-4 mt-5"><label className="block"><span className="text-[10px] uppercase font-black text-slate-500">Título</span><input value={form.title} maxLength={150} onChange={e=>setForm({...form,title:e.target.value})} className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-white"/></label><label className="block"><span className="text-[10px] uppercase font-black text-slate-500">Mensagem</span><textarea value={form.message} maxLength={2500} onChange={e=>setForm({...form,message:e.target.value})} className="mt-1.5 w-full min-h-28 rounded-xl border border-slate-700 bg-slate-950 p-3 text-white"/></label><label className="block"><span className="text-[10px] uppercase font-black text-slate-500">Ao tocar, abrir</span><select value={form.targetTab} onChange={e=>setForm({...form,targetTab:e.target.value})} className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-white">{options.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>{notice&&<div className="rounded-xl border border-slate-700 bg-slate-800 p-3 text-xs font-bold text-slate-300">{notice}</div>}<button disabled={!form.title.trim()||!form.message.trim()} onClick={()=>setPreview(true)} className="w-full rounded-xl bg-emerald-500 py-3.5 font-black text-slate-950 disabled:opacity-40">Visualizar antes de enviar</button></div></Panel>
  <Panel className="p-5"><h3 className="text-lg font-black text-white">Histórico</h3><div className="mt-4 space-y-2 max-h-[560px] overflow-y-auto">{(data.notifications||[]).length?(data.notifications||[]).map(n=><div key={n.id} className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4"><div className="flex justify-between gap-3"><div className="min-w-0"><p className="font-black text-white truncate">{n.title}</p><p className="text-sm text-slate-400 mt-1">{n.message}</p></div><Pill>{n.target_tab||'--'}</Pill></div><div className="mt-3 flex flex-wrap gap-2 text-[10px] font-black"><span className="text-emerald-300">{n.push_accepted||0} aceitos</span><span className="text-rose-300">{n.push_failed||0} falhas</span><span className="text-slate-600">{new Date(n.created_at).toLocaleString('pt-BR')}</span></div></div>):<p className="text-sm text-slate-500">Nenhum aviso enviado.</p>}</div></Panel></div>
  <Modal open={preview} title="Confirmar envio" onClose={()=>setPreview(false)}><div className="rounded-2xl border border-slate-700 bg-slate-950 p-4"><Pill tone="emerald">Prévia</Pill><h4 className="text-lg font-black text-white mt-3">{form.title}</h4><p className="text-sm text-slate-400 mt-2">{form.message}</p><p className="text-[10px] text-slate-500 mt-4">Destino: {options.find(x=>x[0]===form.targetTab)?.[1]}</p></div><div className="mt-4 rounded-xl border border-amber-500/20 bg-amber-950/20 p-3 text-xs font-bold text-amber-300">O aviso será registrado para o CBA e enviado aos dispositivos com push cadastrado. Público de contas ativas: {data.notificationAudience||0}.</div><button disabled={busy} onClick={send} className="mt-4 w-full rounded-xl bg-emerald-500 py-3.5 font-black text-slate-950">{busy?'Enviando...':'Enviar agora'}</button></Modal></div>;
}

// Render Finance directly from the active React route, not via the legacy DOM observer.
export function FinancePage({ refreshKey = 0 }) {
  const [data,setData]=useState(null);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    let current=true;
    setLoading(true);setError('');
    portalPost('bootstrap').then(result=>{
      if(!current)return;
      if(!result?.finance || !result?.user) throw new Error('Dados financeiros indisponíveis.');
      setData(result);
    }).catch(e=>{if(current){setData(null);setError(e?.message||'Falha ao carregar os dados financeiros.');}})
      .finally(()=>{if(current)setLoading(false);});
    return ()=>{current=false;};
  },[refreshKey,attempt]);
  return <section data-cba-finance-2027="true" aria-label="Finanças CBA">
    {loading?<Panel className="p-10 text-center"><RefreshCw className="w-6 h-6 animate-spin text-emerald-400 mx-auto"/><p className="text-sm font-bold text-slate-500 mt-3">Atualizando dados financeiros...</p></Panel>:
      error?<div role="alert"><Empty icon={AlertTriangle} title="Não foi possível carregar Finanças" text={error} action={<button onClick={()=>setAttempt(n=>n+1)} className="rounded-xl bg-slate-800 px-4 py-2.5 text-white font-black">Tentar novamente</button>}/></div>:
        data?<FinanceView data={data}/>:null}
  </section>;
}

const VIEWS = {
  halldafama: HallView,
  estatuto: StatuteView,
  notificacoes: NotificationsView,
};
const TITLES = {
  halldafama:'Hall da Fama', estatuto:'Estatuto', notificacoes:'Avisos'
};
const HEADING_MATCH = {
  halldafama:'Hall da Fama', estatuto:'Estatuto e Documentos Oficiais', notificacoes:'Disparar Push'
};

export default function PortalExperienceBridge() {
  const [tab,setTab]=useState(null); const [mountNode,setMountNode]=useState(null); const [data,setData]=useState(null); const [error,setError]=useState(''); const [loading,setLoading]=useState(false);

  const refresh=useCallback(async()=>{setLoading(true);setError('');try{setData(await portalPost('bootstrap'));}catch(e){setError(e?.message||'Falha ao carregar os dados do portal.');}finally{setLoading(false);}},[]);
  useEffect(()=>{if(tab&&VIEWS[tab])refresh();},[tab,refresh]);

  useEffect(()=>{
    let node=null, hiddenRoot=null;
    const sync=()=>{
      let activeKey=null;
      for(const [key,title] of Object.entries(TITLES)){
        const button=document.querySelector(`button[title="${title}"]`);
        if(button?.className?.includes('scale-110')){activeKey=key;break;}
      }
      setTab(activeKey);
      if(!activeKey||!VIEWS[activeKey]){
        if(hiddenRoot?.isConnected)hiddenRoot.style.display='';
        if(node?.isConnected)node.style.display='none';
        return;
      }
      const wanted=HEADING_MATCH[activeKey];
      const heading=[...document.querySelectorAll('h2,h3')].find(el=>el.textContent?.trim().includes(wanted));
      const legacyRoot=heading?.closest('.space-y-8') || heading?.closest('[class*="space-y-8"]');
      const anchor=legacyRoot;
      if(!anchor?.parentElement)return;
      if(hiddenRoot&&hiddenRoot!==legacyRoot&&hiddenRoot.isConnected)hiddenRoot.style.display='';
      hiddenRoot=legacyRoot;
      if(!node||!node.isConnected){
        node=document.createElement('div');
        node.dataset.portalExperienceV3='true';
        anchor.insertAdjacentElement('afterend',node);
        setMountNode(node);
      }
      if(legacyRoot)legacyRoot.style.display='none';
      node.style.display='';
    };
    sync();
    const observer=new MutationObserver(sync);
    observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});
    return()=>{observer.disconnect();if(hiddenRoot?.isConnected)hiddenRoot.style.display='';if(node?.isConnected)node.remove();};
  },[]);

  if(!tab||!mountNode||!VIEWS[tab])return null;
  const View=VIEWS[tab];
  if(error)return createPortal(<Empty icon={AlertTriangle} title="Não foi possível carregar" text={error} action={<button onClick={refresh} className="rounded-xl bg-slate-800 px-4 py-2.5 text-white font-black">Tentar novamente</button>}/>,mountNode);
  if(!data||loading)return createPortal(<Panel className="p-10 text-center"><RefreshCw className="w-6 h-6 animate-spin text-emerald-400 mx-auto"/><p className="text-sm font-bold text-slate-500 mt-3">Atualizando dados do CBA...</p></Panel>,mountNode);
  return createPortal(<View data={data} refresh={refresh}/>,mountNode);
}
