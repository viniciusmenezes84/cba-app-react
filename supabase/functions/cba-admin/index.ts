import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const OWNER_EMAIL = 'vinicius.m84@gmail.com';
const OWNER_ACCOUNT_ID = '66ea4f7f-f82f-40f5-a82d-cf178cbb84fb';
const OWNER_ATHLETE_ID = '7092ab86-f6c2-4c53-b9cf-e04c1b4bb296';
const PBKDF2_ITERATIONS = 310000;
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const fail = (message: string, code = 'ADMIN_ERROR', status = 400) => json({ result: 'error', code, message }, status);
const text = (v: unknown) => String(v ?? '').trim();
const lower = (v: unknown) => text(v).toLowerCase();
const num = (v: unknown, fallback = 0) => Number.isFinite(Number(v)) ? Number(v) : fallback;
const nowIso = () => new Date().toISOString();
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const bytesToHex = (bytes: Uint8Array) => Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
function b64urlEncode(bytes: Uint8Array) {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return bytesToHex(new Uint8Array(digest));
}
async function derivePassword(password: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}
async function hashPassword(password: string) {
  const salt = new Uint8Array(32); crypto.getRandomValues(salt);
  const hash = await derivePassword(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${b64urlEncode(salt)}$${b64urlEncode(hash)}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return fail('Use POST.', 'METHOD_NOT_ALLOWED', 405);

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  try {
    const p = await req.json();
    const action = text(p?.action);
    const token = text(p?.token);
    if (!action) return fail('Ação obrigatória.', 'INVALID_REQUEST');
    if (!/^[a-f0-9]{64}$/i.test(token)) return fail('Sessão inválida.', 'UNAUTHORIZED', 401);

    const tokenHash = await sha256Hex(token);
    const { data: session, error: sessionError } = await sb.from('app_sessions').select('account_id,expires_at').eq('token_hash', tokenHash).maybeSingle();
    if (sessionError) throw sessionError;
    if (!session || new Date(session.expires_at).getTime() <= Date.now()) return fail('Sessão expirada.', 'UNAUTHORIZED', 401);

    const { data: account, error: accountError } = await sb.from('accounts').select('id,email,role,status,athlete_id').eq('id', session.account_id).maybeSingle();
    if (accountError) throw accountError;
    if (!account || account.status !== 'approved' || !['ADMIN','SUPER_ADMIN'].includes(String(account.role).toUpperCase())) {
      return fail('Acesso administrativo não autorizado.', 'FORBIDDEN', 403);
    }
    await sb.from('app_sessions').update({ last_seen_at: nowIso() }).eq('token_hash', tokenHash);
    const isSuperAdmin = String(account.role).toUpperCase() === 'SUPER_ADMIN' && account.id === OWNER_ACCOUNT_ID && lower(account.email) === OWNER_EMAIL;

    const audit = async (auditAction: string, entityType: string, entityId: string, payload?: unknown) => {
      const { error } = await sb.from('audit_log').insert({ actor_account_id: account.id, action: auditAction, entity_type: entityType, entity_id: entityId, payload: payload ?? null });
      if (error) throw error;
    };

    const refreshFinanceSnapshot = async () => {
      const { data: entries, error } = await allFinanceRows(()=>sb.from('finance_entries').select('kind,amount').order('id'));
      if (error) throw error;
      const revenue = (entries || []).filter((e: any) => e.kind === 'revenue').reduce((s: number, e: any) => s + Number(e.amount || 0), 0);
      const expense = (entries || []).filter((e: any) => e.kind === 'expense').reduce((s: number, e: any) => s + Number(e.amount || 0), 0);
      const { data: adjustmentRow } = await sb.from('app_settings').select('value').eq('key', 'finance_balance_adjustment').maybeSingle();
      const adjustment = Number(adjustmentRow?.value ?? 0) || 0;
      const { error: snapError } = await sb.from('finance_snapshots').insert({ revenue, expense, balance: revenue - expense + adjustment, source: 'admin_console' });
      if (snapError) throw snapError;
      return { revenue, expense, balance: revenue - expense + adjustment };
    };

    const allFinanceRows=async(build:()=>any)=>{
      const rows:any[]=[];const pageSize=500;
      for(let offset=0;;offset+=pageSize){
        const q=await build().range(offset,offset+pageSize-1);if(q.error)return q;
        rows.push(...(q.data||[]));if((q.data||[]).length<pageSize)return {data:rows,error:null};
      }
    };
    const loadBootstrap = async () => {
      const [athletesQ, accountsQ, periodsQ, duesQ, entriesQ, gamesQ, eventsQ, medicalQ, notificationsQ, settingsQ, auditQ] = await Promise.all([
        sb.from('athletes').select('*').order('active', { ascending: false }).order('name'),
        sb.from('accounts').select('id,athlete_id,email,role,status,created_at,updated_at').order('email'),
        sb.from('finance_periods').select('*').order('year', { ascending: false }).order('month'),
        allFinanceRows(()=>sb.from('member_dues').select('*').order('athlete_id').order('period_id')),
        allFinanceRows(()=>sb.from('finance_entries').select('*').order('occurred_on',{ascending:false}).order('id')),
        sb.from('games').select('*').order('game_date', { ascending: false }).order('game_time', { ascending: false }).limit(200),
        sb.from('events').select('*').order('starts_at', { ascending: false }).limit(200),
        sb.from('medical_records').select('*').order('injury_date', { ascending: false }).limit(300),
        sb.from('notifications').select('*').order('created_at', { ascending: false }).limit(200),
        sb.from('app_settings').select('key,value,is_public,updated_at').order('key'),
        sb.from('audit_log').select('*').order('created_at', { ascending: false }).limit(150),
      ]);
      for (const q of [athletesQ, accountsQ, periodsQ, duesQ, entriesQ, gamesQ, eventsQ, medicalQ, notificationsQ, settingsQ, auditQ]) if (q.error) throw q.error;
      const athletes = athletesQ.data || [];
      const entries = entriesQ.data || [];
      const dues = duesQ.data || [];
      const overdue = dues.filter((d: any) => ['pending','partial'].includes(d.status)).length;
      return {
        result: 'success',
        data: {
          overview: {
            athletes: athletes.length,
            activeAthletes: athletes.filter((a: any) => a.active).length,
            users: (accountsQ.data || []).filter((a: any) => a.status === 'approved').length,
            overdue,
            revenue: entries.filter((e: any) => e.kind === 'revenue').reduce((s: number, e: any) => s + Number(e.amount || 0), 0),
            expense: entries.filter((e: any) => e.kind === 'expense').reduce((s: number, e: any) => s + Number(e.amount || 0), 0),
          },
          athletes,
          accounts: accountsQ.data || [],
          periods: periodsQ.data || [],
          dues,
          financeEntries: entries,
          games: gamesQ.data || [],
          events: eventsQ.data || [],
          medical: medicalQ.data || [],
          notifications: notificationsQ.data || [],
          settings: settingsQ.data || [],
          audit: auditQ.data || [],
        }
      };
    };

    switch (action) {
      case 'bootstrap':
        return json(await loadBootstrap());

      case 'intelligenceDashboard': {
        // Defense in depth: aggregates (and athlete rankings) are exclusively SUPER_ADMIN data.
        // Never expose raw contact info, medical notes, geolocation, session hashes or marketing lists.
        if (!isSuperAdmin) return fail('Inteligência CBA disponível somente para SUPER_ADMIN.', 'FORBIDDEN', 403);
        const year = Number(p.year ?? Number(today().slice(0,4)));
        if (!Number.isInteger(year) || year < 2020 || year > 2100) return fail('Ano inválido.', 'VALIDATION_ERROR');
        const start = `${year}-01-01`, end = `${year}-12-31`;
        const fetchRows = async (table: string, fields: string, options: {dateField?:string, since?:string, until?:string, cap?:number} = {}) => {
          const cap = options.cap ?? 10000, batch = 500;
          const all: any[] = [];
          for(let offset = 0; offset < cap; offset += batch) {
            let request = sb.from(table).select(fields);
            if (options.dateField && options.since) request = request.gte(options.dateField, options.since);
            if (options.dateField && options.until) request = request.lte(options.dateField, options.until);
            // A stable order prevents missing/duplicate rows during pagination.
            const orderField = ({
              attendance_records:'attendance_date',member_dues:'athlete_id',
              finance_entries:'occurred_on',match_player_stats:'match_id',
              daily_stats:'stat_date',cba_access_history:'started_at',
              cba_usage_events:'created_at'
            } as Record<string,string>)[table] || 'id';
            const secondOrder=({
              attendance_records:'athlete_id',member_dues:'period_id',match_player_stats:'athlete_id',
              finance_entries:'id',daily_stats:'athlete_id',cba_access_history:'id',cba_usage_events:'id'
            } as Record<string,string>)[table];
            request=request.order(orderField,{ascending:true});
            if(secondOrder) request=request.order(secondOrder,{ascending:true});
            const {data,error} = await request.range(offset,offset+batch-1);
            if(error) throw error;
            all.push(...(data || []));
            if ((data || []).length < batch) return {rows:all,truncated:false};
          }
          return {rows:all,truncated:true};
        };
        const [
          athletesQ,accountsQ,attendanceQ,roundsQ,matchStatsQ,
          duesQ,periodsQ,financeQ,accessQ,usageQ,preferenceQ
        ] = await Promise.all([
          sb.from('athletes').select('id,name,active,joined_on'),
          sb.from('accounts').select('id,athlete_id,status,role'),
          fetchRows('attendance_records','athlete_id,attendance_date,status,source',{dateField:'attendance_date',since:start,until:end}),
          sb.from('round_matches').select('id,match_date,black_score,green_score,winner').gte('match_date',start).lte('match_date',end).order('match_date',{ascending:true}).limit(500),
          fetchRows('match_player_stats','match_id,athlete_id,pts2,pts3,reb,ast,blk',{cap:10000}),
          fetchRows('member_dues','athlete_id,period_id,amount_due,amount_paid,status',{cap:10000}),
          sb.from('finance_periods').select('id,year,month').eq('year',year).limit(200),
          fetchRows('finance_entries','occurred_on,kind,amount,category',{dateField:'occurred_on',since:start,until:end}),
          fetchRows('cba_access_history','account_id,started_at,device_type,app_mode',{dateField:'started_at',since:start+'T00:00:00Z',until:end+'T23:59:59.999Z'}),
          fetchRows('cba_usage_events','account_id,tab_key,created_at',{dateField:'created_at',since:start+'T00:00:00Z',until:end+'T23:59:59.999Z'}),
          sb.from('cba_usage_preferences').select('account_id,analytics_opt_in').limit(500)
        ]);
        for(const query of [athletesQ,accountsQ,roundsQ,periodsQ,preferenceQ]) if(query.error) throw query.error;
        const athletes:any[]=athletesQ.data||[], accounts:any[]=accountsQ.data||[];
        const attendance = attendanceQ.rows, rounds:any[]=roundsQ.data||[], matchStats=matchStatsQ.rows;
        const months = Array.from({length:12},(_,i)=>`${year}-${String(i+1).padStart(2,'0')}`);
        const athleteNames=new Map(athletes.map((a:any)=>[a.id,String(a.name||'Atleta')]));
        const activeAthletes=athletes.filter((a:any)=>a.active!==false);
        const approved=accounts.filter((a:any)=>a.status==='approved');
        const approvedActive=approved.filter((a:any)=>activeAthletes.some((ath:any)=>ath.id===a.athlete_id));
        const attendanceByDate=new Map<string,{date:string,present:number,registered:number}>();
        const athleteAttend=new Map<string,{present:number,registered:number}>();
        let legacy=0;
        for(const r of attendance){
          const date=String(r.attendance_date || '').slice(0,10);
          if(!date)continue;
          if(!attendanceByDate.has(date))attendanceByDate.set(date,{date,present:0,registered:0});
          const daily=attendanceByDate.get(date)!;daily.registered++;
          if(r.source==='legacy_sheet')legacy++;
          if(!athleteAttend.has(r.athlete_id)) athleteAttend.set(r.athlete_id,{present:0,registered:0});
          const item=athleteAttend.get(r.athlete_id)!;item.registered++;
          if(r.status==='present') {daily.present++;item.present++;}
        }
        const dates=[...attendanceByDate.values()].sort((a,b)=>a.date.localeCompare(b.date));
        const recent=dates.slice(-4);
        const recentAvg=recent.length>=4 ? Math.round(recent.reduce((t,d)=>t+d.present,0)/recent.length) : null;
        const leaderboard=[...athleteAttend.entries()].map(([id,row])=>({
          name:athleteNames.get(id)||'Atleta',present:row.present,registered:row.registered,
          rate:row.registered ? Math.round(row.present/row.registered*100):0
        })).filter(x=>x.registered>=3).sort((a,b)=>b.present-a.present||b.rate-a.rate).slice(0,8);
        const byMonth=new Map(months.map(month=>[month,{month,dates:0,present:0}]));
        for(const d of dates){
          const key=d.date.slice(0,7),val=byMonth.get(key);
          if(val){val.dates++;val.present+=d.present;}
        }
        const matchIds = new Set(rounds.map((r:any)=>r.id));
        const perAthlete=new Map<string,{games:number,points:number,rebounds:number,assists:number,blocks:number}>();
        for(const row of matchStats){
          if(!matchIds.has(row.match_id))continue;
          if(!perAthlete.has(row.athlete_id))perAthlete.set(row.athlete_id,{games:0,points:0,rebounds:0,assists:0,blocks:0});
          const a=perAthlete.get(row.athlete_id)!;
          a.games++;
          a.points+=2*num(row.pts2)+3*num(row.pts3);
          a.rebounds+=num(row.reb);a.assists+=num(row.ast);a.blocks+=num(row.blk);
        }
        const performers=[...perAthlete.entries()].map(([id,value])=>({
          name:athleteNames.get(id)||'Atleta',...value,
          avgPoints:value.games?Number((value.points/value.games).toFixed(1)):0
        })).sort((a,b)=>b.avgPoints-a.avgPoints||b.points-a.points).slice(0,8);
        const periods = new Set((periodsQ.data||[]).map((r:any)=>r.id));
        const filteredDues=duesQ.rows.filter((r:any)=>periods.has(r.period_id));
        const due=filteredDues.reduce((s:number,r:any)=>s+num(r.amount_due),0);
        const paid=filteredDues.reduce((s:number,r:any)=>s+num(r.amount_paid),0);
        const overdue=filteredDues.filter((r:any)=>r.status==='pending'||r.status==='partial').length;
        const monthFinance=new Map(months.map(month=>[month,{month,revenue:0,expense:0}]));
        let revenue=0,expense=0;
        for(const row of financeQ.rows){
          const amount=num(row.amount);
          if(row.kind==='revenue'){revenue+=amount;const b=monthFinance.get(String(row.occurred_on).slice(0,7));if(b)b.revenue+=amount;}
          if(row.kind==='expense'){expense+=amount;const b=monthFinance.get(String(row.occurred_on).slice(0,7));if(b)b.expense+=amount;}
        }
        const sessions=accessQ.rows,usage=usageQ.rows;
        const deviceCounts:Record<string,number>={},tabCounts:Record<string,number>={};
        for(const r of sessions)deviceCounts[r.device_type||'indefinido']=(deviceCounts[r.device_type||'indefinido']||0)+1;
        for(const r of usage)tabCounts[r.tab_key||'indefinido']=(tabCounts[r.tab_key||'indefinido']||0)+1;
        const activeDigitally=new Set(sessions.map((s:any)=>s.account_id)).size;
        const consented=(preferenceQ.data||[]).filter((r:any)=>r.analytics_opt_in===true).length;
        const incomplete=[attendanceQ,matchStatsQ,duesQ,financeQ,accessQ,usageQ].some(q=>q.truncated) || rounds.length>=500;
        return json({result:'success',data:{
          year,generatedAt:nowIso(),truncated:incomplete,
          engagement:{activeAthletes:activeAthletes.length,approvedAccounts:approved.length,
            onboardedActiveAthletes:approvedActive.length,sessions:sessions.length,distinctLoginUsers:activeDigitally,
            deviceCounts,tabCounts,consentedUsers:consented,usageEvents:usage.length},
          attendance:{records:attendance.length,legacyRecords:legacy,dates:dates.length,
            totalPresent:dates.reduce((s,d)=>s+d.present,0),recentEstimate:recentAvg,
            recentCount:recent.length,recentDates:dates.slice(-12),monthly:[...byMonth.values()],
            leaderboard},
          sports:{matches:rounds.length,matchDays:new Set(rounds.map((r:any)=>r.match_date)).size,
            statAthletes:perAthlete.size,scorePoints:rounds.reduce((s:number,r:any)=>s+num(r.black_score)+num(r.green_score),0),
            performers,coverageNote:rounds.length<8?'Amostra limitada: são necessárias mais súmulas para tendências confiáveis.':null},
          finance:{due,paid,dues:filteredDues.length,overdue,receipts:revenue,expenses:expense,
            ledgerBalance:revenue-expense,monthly:[...monthFinance.values()],
            note:'Mensalidades e lançamentos financeiros são fontes distintas e não devem ser somados.'}
        }});
      }

      case 'accessMonitoring': {
        // A autorização usa papel e identidade real consultados no servidor.
        if (!isSuperAdmin) return fail('Monitoramento reservado ao SUPER_ADMIN.','FORBIDDEN',403);
        const since90 = new Date(Date.now()-90*86400000).toISOString();
        const since30 = new Date(Date.now()-30*86400000).toISOString();
        const [historyQ,eventsQ,accountsQ,athletesQ,consentQ] = await Promise.all([
          sb.from('cba_access_history').select('account_id,started_at,last_active_at,ended_at,expires_at,device_type,os_family,browser_family,app_mode,language,screen_class').gte('started_at',since90).order('started_at',{ascending:false}).limit(1000),
          sb.from('cba_usage_events').select('account_id,tab_key,created_at').gte('created_at',since30).order('created_at',{ascending:false}).limit(4000),
          sb.from('accounts').select('id,athlete_id,email,role,status'),
          sb.from('athletes').select('id,name'),
          sb.from('cba_usage_preferences').select('account_id,analytics_opt_in,marketing_opt_in'),
        ]);
        for (const q of [historyQ,eventsQ,accountsQ,athletesQ,consentQ]) if(q.error) throw q.error;
        const names = new Map((athletesQ.data || []).map((a:any)=>[a.id,a.name]));
        const accounts = new Map((accountsQ.data || []).map((a:any)=>[a.id,{
          name:names.get(a.athlete_id) || 'Sem atleta vinculado',
          email:a.email,role:a.role,status:a.status
        }]));
        const now = Date.now();
        const sessions = (historyQ.data || []).map((row:any)=>{
          const acc:any=accounts.get(row.account_id)||{};
          const online= !row.ended_at && new Date(row.expires_at).getTime()>now &&
            row.last_active_at && (now-new Date(row.last_active_at).getTime()) < 120000;
          return {
            name:acc.name || 'Conta indisponível',email:acc.email || '',
            role:acc.role || '',status:acc.status || '',
            startedAt:row.started_at,lastActiveAt:row.last_active_at,
            endedAt:row.ended_at,online:Boolean(online),
            device:row.device_type,os:row.os_family,browser:row.browser_family,
            mode:row.app_mode,language:row.language,screen:row.screen_class
          };
        });
        const onlineUsers=new Set((historyQ.data||[]).filter((r:any)=>!r.ended_at &&
          new Date(r.expires_at).getTime()>now && r.last_active_at &&
          now-new Date(r.last_active_at).getTime()<120000).map((r:any)=>r.account_id)).size;
        const tabCounts:any={};
        const dailyCounts:any={};
        for(const event of eventsQ.data||[]){
          tabCounts[event.tab_key]=(tabCounts[event.tab_key]||0)+1;
          const day=String(event.created_at).slice(0,10);
          dailyCounts[day]=(dailyCounts[day]||0)+1;
        }
        return json({result:'success',data:{
          onlineUsers,nonExpiredSessions:sessions.filter((x:any)=>!x.endedAt && x.startedAt && x.lastActiveAt).length,
          knownUsers:accounts.size,sessionCount:sessions.length,
          sessions,tabCounts,dailyCounts,
          consent:{yes:(consentQ.data||[]).filter((r:any)=>r.analytics_opt_in===true).length,
                   no:(consentQ.data||[]).filter((r:any)=>r.analytics_opt_in===false).length},
          note:'Registros somente após implantação; online = heartbeat visível recente (2 minutos). Histórico limitado a 90 dias e eventos a 30 dias, com limite de amostragem.'
        }});
      }

      case 'attendanceByDate': {
        const date = text(p.date);
        const [aQ, rQ] = await Promise.all([
          sb.from('athletes').select('id,name,active').eq('active', true).order('name'),
          sb.from('attendance_records').select('athlete_id,status,raw_status').eq('attendance_date', date),
        ]);
        if (aQ.error) throw aQ.error; if (rQ.error) throw rQ.error;
        return json({ result: 'success', athletes: aQ.data || [], records: rQ.data || [] });
      }

      case 'saveAttendance': {
        const date = text(p.date);
        const records = Array.isArray(p.records) ? p.records : [];
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !records.length) return fail('Data e presenças são obrigatórias.', 'VALIDATION_ERROR');
        const rawMap: Record<string,string> = { present: '✅', absent: '❌', unexcused: 'Não Justificou', excused: 'Justificou', na: 'N/A', other: '' };
        for (const r of records) {
          const athleteId = text(r.athleteId);
          const status = text(r.status);
          if (!athleteId) continue;
          if (status === 'none') {
            const { error } = await sb.from('attendance_records').delete().eq('athlete_id', athleteId).eq('attendance_date', date);
            if (error) throw error;
          } else {
            if (!Object.prototype.hasOwnProperty.call(rawMap, status)) return fail(`Status inválido: ${status}`, 'VALIDATION_ERROR');
            const { error } = await sb.from('attendance_records').upsert({ athlete_id: athleteId, attendance_date: date, status, raw_status: rawMap[status], source: 'admin_console' }, { onConflict: 'athlete_id,attendance_date' });
            if (error) throw error;
          }
        }
        await audit('admin_save_attendance', 'attendance', date, { count: records.length });
        return json({ result: 'success', message: 'Presenças salvas.' });
      }

      case 'authorizeSportsReport': {
        // All handlers here run after server-side ADMIN session validation.
        // Issuance is audited; reports are built from the same published player stats.
        const year = Number(p.year);
        const latestDate = text(p.latestDate);
        if (!Number.isInteger(year) || year < 2020 || year > 2100
          || (latestDate && (!/^\d{4}-\d{2}-\d{2}$/.test(latestDate) || latestDate.slice(0, 4) !== String(year)))) {
          return fail('Temporada ou rodada inválida.', 'VALIDATION_ERROR');
        }
        await audit('admin_issue_sports_report', 'sports_report', String(year),
          { lastStatDate: latestDate || null, source: 'home_dashboard' });
        return json({ result: 'success', message: 'Emissão de relatório autorizada para administrador.' });
      }

      case 'statsByDate': {
        const date = text(p.date);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail('Data inválida.', 'VALIDATION_ERROR');
        const [aQ, rQ, mQ] = await Promise.all([
          sb.from('athletes').select('id,name,active').eq('active', true).order('name'),
          sb.from('daily_stats').select('*').eq('stat_date', date),
          sb.from('round_matches').select('id', { count: 'exact', head: true }).eq('match_date', date),
        ]);
        if (aQ.error) throw aQ.error; if (rQ.error) throw rQ.error; if (mQ.error) throw mQ.error;
        return json({ result: 'success', athletes: aQ.data || [], records: rQ.data || [], matchCount: mQ.count || 0 });
      }

      case 'resetStatsByDate': {
        const date = text(p.date);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail('Data inválida.', 'VALIDATION_ERROR');
        if (text(p.confirmation) !== 'ZERAR') return fail('Confirmação obrigatória: digite ZERAR.', 'VALIDATION_ERROR');
        // Admin authenticated at the start of this handler; the DB verifies the role again.
        const { data: result, error } = await sb.rpc('cba_reset_stats_for_date', {
          p_date: date, p_actor: account.id
        });
        if (error) {
          if (['22023', '42501'].includes(error.code)) return fail(error.message, 'VALIDATION_ERROR');
          throw error;
        }
        return json({
          result: 'success',
          message: result?.alreadyEmpty
            ? 'A data já não tinha estatísticas ou partidas para remover.'
            : 'Estatísticas e partidas desta data zeradas com cópia de segurança.',
          dailyRows: result?.dailyRows || 0,
          matches: result?.matches || 0,
          backupId: result?.backupId || null
        });
      }

      case 'saveStats': {
        const date = text(p.date);
        const records = Array.isArray(p.records) ? p.records : [];
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail('Data inválida.', 'VALIDATION_ERROR');
        const rows = records.map((r: any) => ({
          athlete_id: text(r.athleteId), stat_date: date,
          pts2: Math.max(0, Math.trunc(num(r.pts2))), pts3: Math.max(0, Math.trunc(num(r.pts3))),
          reb: Math.max(0, Math.trunc(num(r.reb))), ast: Math.max(0, Math.trunc(num(r.ast))), blk: Math.max(0, Math.trunc(num(r.blk)))
        })).filter((r: any) => r.athlete_id);
        if (rows.length) {
          // The RPC preserves per-game figures and edits only the daily/manual baseline.
          const { error } = await sb.rpc('cba_set_daily_totals', {
            p_date: date, p_records: rows
          });
          if (error) {
            if (error.code === '22023') return fail(error.message, 'VALIDATION_ERROR');
            throw error;
          }
        }
        await audit('admin_save_stats', 'daily_stats', date, { count: rows.length });
        return json({ result: 'success', message: 'Estatísticas salvas.' });
      }

      case 'saveAthlete': {
        const id = text(p.id);
        // Verificar ANTES de escrever na tabela athletes para impedir alterações por outro ADM.
        if (id === OWNER_ATHLETE_ID && !isSuperAdmin) {
          return fail('Conta SUPER_ADMIN protegida.', 'FORBIDDEN', 403);
        }
        if (lower(p.account?.email) === OWNER_EMAIL && id !== OWNER_ATHLETE_ID) {
          return fail('Este e-mail pertence à conta proprietária protegida.', 'FORBIDDEN', 403);
        }
        const athlete = p.athlete || {};
        const name = text(athlete.name);
        if (!name) return fail('Nome do atleta é obrigatório.', 'VALIDATION_ERROR');
        const row: any = {
          name,
          height_m: text(athlete.height_m) ? num(athlete.height_m) : null,
          position: text(athlete.position) || null,
          jersey_number: text(athlete.jersey_number) || null,
          specialty: text(athlete.specialty) || null,
          joined_on: text(athlete.joined_on) || null,
          birth_date: text(athlete.birth_date) || null,
          photo_url: text(athlete.photo_url) || null,
          eligible_for_hof: athlete.eligible_for_hof !== false,
          active: athlete.active !== false,
        };
        let athleteId = id;
        if (id) {
          const { error } = await sb.from('athletes').update(row).eq('id', id); if (error) throw error;
        } else {
          const { data, error } = await sb.from('athletes').insert(row).select('id').single(); if (error) throw error; athleteId = data.id;
        }

        const acc = p.account || {};
        const { data: existingAccount, error: existingError } = await sb.from('accounts').select('*').eq('athlete_id', athleteId).maybeSingle();
        if (existingError) throw existingError;
        if (acc.enabled) {
          const email = lower(acc.email);
          if (!email || !email.includes('@')) return fail('E-mail válido é obrigatório para liberar acesso.', 'VALIDATION_ERROR');
          const password = typeof acc.password === 'string' ? acc.password : '';
          if (!existingAccount && password.length < 8) return fail('Nova conta exige senha inicial de pelo menos 8 caracteres.', 'VALIDATION_ERROR');
          const requestedRole = String(acc.role || '').toUpperCase() === 'ADMIN' ? 'ADMIN' : 'MEMBER';
          const isOwnerAccount = existingAccount?.id === OWNER_ACCOUNT_ID;
          if ((isOwnerAccount || String(existingAccount?.role).toUpperCase() === 'SUPER_ADMIN') && !isSuperAdmin) {
            return fail('Conta SUPER_ADMIN protegida.', 'FORBIDDEN', 403);
          }
          const update: any = {
            athlete_id: athleteId,
            email: isOwnerAccount ? OWNER_EMAIL : email,
            role: isOwnerAccount ? 'SUPER_ADMIN' : requestedRole,
            status: 'approved',
          };
          if (password) {
            if (password.length < 8 || password.length > 512) return fail('Senha deve ter de 8 a 512 caracteres.', 'VALIDATION_ERROR');
            update.legacy_password_hash = await hashPassword(password);
          }
          if (existingAccount) {
            const { error } = await sb.from('accounts').update(update).eq('id', existingAccount.id); if (error) throw error;
            if (password) await sb.from('app_sessions').delete().eq('account_id', existingAccount.id);
          } else {
            const { error } = await sb.from('accounts').insert(update); if (error) throw error;
          }
        } else if (existingAccount && existingAccount.id === OWNER_ACCOUNT_ID) {
          return fail('A conta SUPER_ADMIN não pode ser desativada.', 'FORBIDDEN', 403);
        } else if (existingAccount) {
          const { error } = await sb.from('accounts').update({ status: 'disabled' }).eq('id', existingAccount.id); if (error) throw error;
          await sb.from('app_sessions').delete().eq('account_id', existingAccount.id);
        }
        await audit(id ? 'admin_update_athlete' : 'admin_create_athlete', 'athlete', athleteId, { name, accountEnabled: Boolean(acc.enabled), role: acc.enabled ? (String(acc.role || '').toUpperCase() === 'ADMIN' ? 'ADMIN' : 'MEMBER') : null });
        return json({ result: 'success', message: id ? 'Atleta atualizado.' : 'Atleta cadastrado.', id: athleteId });
      }

      case 'resetPassword': {
        const email = lower(p.email);
        const newPassword = typeof p.newPassword === 'string' ? p.newPassword : '';
        if (!email || newPassword.length < 8 || newPassword.length > 512) {
          return fail('Use uma senha de 8 a 512 caracteres.', 'VALIDATION_ERROR');
        }
        const { data: target, error: targetError } = await sb.from('accounts').select('id,email,status').ilike('email', email).maybeSingle();
        if (targetError) throw targetError;
        if (!target) return fail('Usuário não encontrado.', 'NOT_FOUND', 404);
        if (target.id === OWNER_ACCOUNT_ID) return fail('O SUPER_ADMIN deve alterar sua própria senha usando a senha atual.', 'FORBIDDEN', 403);
        if (target.status !== 'approved') return fail('O acesso deste usuário está desativado.', 'ACCOUNT_DISABLED', 409);
        const passwordHash = await hashPassword(newPassword);
        const { error: updateError } = await sb.from('accounts').update({ legacy_password_hash: passwordHash }).eq('id', target.id);
        if (updateError) throw updateError;
        await sb.from('app_sessions').delete().eq('account_id', target.id);
        await audit('admin_reset_password', 'account', target.id, { email: target.email });
        return json({ result: 'success', message: 'Senha redefinida com sucesso. As sessões anteriores foram encerradas.' });
      }

      case 'setAthleteActive': {
        const id = text(p.id); const active = Boolean(p.active);
        if (id === OWNER_ATHLETE_ID && !isSuperAdmin) return fail('Conta SUPER_ADMIN protegida.', 'FORBIDDEN', 403);
        const { error } = await sb.from('athletes').update({ active }).eq('id', id); if (error) throw error;
        if (!active) {
          const { data: acc } = await sb.from('accounts').select('id,email').eq('athlete_id', id).maybeSingle();
          if (acc && lower(acc.email) !== OWNER_EMAIL) {
            await sb.from('accounts').update({ status: 'disabled' }).eq('id', acc.id);
            await sb.from('app_sessions').delete().eq('account_id', acc.id);
          }
        }
        await audit('admin_set_athlete_active', 'athlete', id, { active });
        return json({ result: 'success', message: active ? 'Atleta ativado.' : 'Atleta inativado.' });
      }

      case 'ensureFinanceYear': {
        const year = Math.trunc(num(p.year));
        if (year < 2020 || year > 2100) return fail('Ano inválido.', 'VALIDATION_ERROR');
        const { data: feeRow } = await sb.from('app_settings').select('value').eq('key', 'monthly_fee').maybeSingle();
        const fee = Number(feeRow?.value ?? 20) || 20;
        const monthLabels = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
        const periods = Array.from({ length: 12 }, (_, i) => ({ year, month: i + 1, label: `${monthLabels[i]}/${year}`, due_date: `${year}-${String(i + 1).padStart(2,'0')}-10`, default_amount: fee }));
        const { error: pErr } = await sb.from('finance_periods').upsert(periods, { onConflict: 'year,month', ignoreDuplicates: true }); if (pErr) throw pErr;
        const { data: savedPeriods, error: spErr } = await sb.from('finance_periods').select('id,default_amount').eq('year', year); if (spErr) throw spErr;
        const { data: athletes, error: aErr } = await sb.from('athletes').select('id').eq('active', true); if (aErr) throw aErr;
        const duesRows: any[] = [];
        for (const a of athletes || []) for (const fp of savedPeriods || []) duesRows.push({ athlete_id: a.id, period_id: fp.id, amount_due: fp.default_amount, amount_paid: 0, status: 'pending' });
        if (duesRows.length) {
          const { error } = await sb.from('member_dues').upsert(duesRows, { onConflict: 'athlete_id,period_id', ignoreDuplicates: true }); if (error) throw error;
        }
        await audit('admin_ensure_finance_year', 'finance_periods', String(year), { athletes: (athletes || []).length });
        return json({ result: 'success', message: `Financeiro ${year} preparado.` });
      }

      case 'saveDue': {
        const athleteId = text(p.athleteId), periodId = text(p.periodId);
        const amountDue = Math.max(0, num(p.amountDue)); const amountPaid = Math.max(0, num(p.amountPaid));
        const status = p.status === 'exempt' ? 'exempt' : amountPaid <= 0 ? 'pending' : amountPaid >= amountDue ? 'paid' : 'partial';
        const paymentDate=text(p.paidAt);
        if(paymentDate && (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)||!Number.isFinite(Date.parse(paymentDate))||new Date(paymentDate).toISOString().slice(0,10)!==paymentDate||paymentDate>today()))return fail('Data de pagamento inválida.','VALIDATION_ERROR');
        const {error}=await sb.rpc('cba_save_due_v2',{p_athlete:athleteId,p_period:periodId,p_due:amountDue,p_paid:amountPaid,p_status:status,p_note:text(p.note)||null,p_date:paymentDate||null,p_actor:account.id});
        if(error)throw error;
        await refreshFinanceSnapshot();
        await audit('admin_save_due', 'member_dues', `${athleteId}:${periodId}`, { amountDue, amountPaid, status });
        return json({ result: 'success', message: 'Mensalidade atualizada.' });
      }

      case 'saveFinanceBankSnapshot': {
        const date = text(p.date), balance = Number(p.balance), opening = p.opening === true;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date || date>today() || p.balance==='' || !Number.isFinite(balance) || Math.abs(balance)>100000000 || (opening && !date.endsWith('-01-01'))) return fail('Data ou saldo inválido.', 'VALIDATION_ERROR');
        const key = 'finance_bank_'+date+(opening?'_opening':'');
        const value = {date,balance:Math.round(balance*100)/100,opening};
        const {data:old,error:readError}=await sb.from('app_settings').select('value').eq('key',key).maybeSingle(); if(readError)throw readError;
        const {error}=await sb.from('app_settings').upsert({key,value,is_public:false},{onConflict:'key'});if(error)throw error;
        await audit('admin_save_finance_bank','app_settings',key,{before:old?.value||null,after:value});
        return json({result:'success',message:'Saldo PagBank salvo.'});
      }
      case 'saveFinanceEventBudget': {
        const year=Number(p.year),name=text(p.name).trim(),incomeBudget=Number(p.incomeBudget),expenseBudget=Number(p.expenseBudget);
        if(!Number.isInteger(year)||year<2020||year>2100||!name||name.length>100||![incomeBudget,expenseBudget].every(v=>Number.isFinite(v)&&v>=0&&v<=100000000)||p.incomeBudget===''||p.expenseBudget==='')return fail('Orçamento inválido.','VALIDATION_ERROR');
        const key='finance_event_'+year+'_'+name.toLowerCase();
        const value={year,name,incomeBudget:Math.round(incomeBudget*100)/100,expenseBudget:Math.round(expenseBudget*100)/100};
        const {data:old,error:readError}=await sb.from('app_settings').select('value').eq('key',key).maybeSingle();if(readError)throw readError;
        const {error}=await sb.from('app_settings').upsert({key,value,is_public:false},{onConflict:'key'});if(error)throw error;
        await audit('admin_save_finance_event','app_settings',key,{before:old?.value||null,after:value});
        return json({result:'success',message:'Orçamento do evento salvo.'});
      }
      case 'saveFinanceYield': {
        const date=text(p.date), amount=Number(p.amount);
        if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||date>today()||!Number.isFinite(amount)||amount<=0||amount>100000000)return fail('Data ou rendimento inválido.','VALIDATION_ERROR');
        const {data,error}=await sb.rpc('cba_record_monthly_yield',{p_date:date,p_amount:Math.round(amount*100)/100,p_actor:account.id});if(error)throw error;
        await refreshFinanceSnapshot();await audit('admin_save_finance_yield','finance_entry',String(data),{date,amount});
        return json({result:'success',message:'Rendimento mensal registrado.'});
      }
      case 'saveFinanceEntry': {
        const id = text(p.id);
        const kind = p.kind === 'expense' ? 'expense' : 'revenue';
        const amount=Number(p.amount), receipt=text(p.receipt_url), category=text(p.category)||'outras';
        if(!Number.isFinite(amount)||amount<=0||amount>100000000|| (receipt && (!/^https:\/\//i.test(receipt)||receipt.length>2000)) || category.toLowerCase()==='rendimento' || category.toLowerCase()==='mensalidade')return fail('Valor/comprovante inválido ou categoria reservada. Use o formulário específico.','VALIDATION_ERROR');
        const row: any = { occurred_on: text(p.occurred_on) || today(), kind, amount: Math.round(amount*100)/100, category, description: text(p.description) || null, receipt_url:receipt||null,event_name:text(p.event_name).trim()||null,created_by: account.id };
        if (id) { const { error } = await sb.from('finance_entries').update(row).eq('id', id); if (error) throw error; }
        else { const { error } = await sb.from('finance_entries').insert(row); if (error) throw error; }
        await refreshFinanceSnapshot();
        await audit(id ? 'admin_update_finance_entry' : 'admin_create_finance_entry', 'finance_entry', id || 'new', row);
        return json({ result: 'success', message: 'Lançamento financeiro salvo.' });
      }

      case 'deleteFinanceEntry': {
        const id = text(p.id); const {data:old,error:readError}=await sb.from('finance_entries').select('*').eq('id',id).maybeSingle();if(readError)throw readError;
        if(old?.period_id || old?.category==='mensalidade')return fail('Mensalidades devem ser ajustadas pela competência.','VALIDATION_ERROR');
        const { error } = await sb.from('finance_entries').delete().eq('id', id); if (error) throw error;
        await refreshFinanceSnapshot(); await audit('admin_delete_finance_entry', 'finance_entry', id, {before:old});
        return json({ result: 'success', message: 'Lançamento excluído.' });
      }

      case 'saveGame': {
        const id = text(p.id);
        const row = { game_date: text(p.game_date), game_time: text(p.game_time), location: text(p.location), created_by: account.id, cancelled_at: p.cancelled ? nowIso() : null };
        if (!row.game_date || !row.game_time || !row.location) return fail('Data, horário e local são obrigatórios.', 'VALIDATION_ERROR');
        if (id) { const { error } = await sb.from('games').update(row).eq('id', id); if (error) throw error; }
        else { const { error } = await sb.from('games').insert(row); if (error) throw error; }
        await audit(id ? 'admin_update_game' : 'admin_create_game', 'game', id || 'new', row);
        return json({ result: 'success', message: 'Jogo salvo.' });
      }
      case 'deleteGame': {
        const id = text(p.id); const { error } = await sb.from('games').delete().eq('id', id); if (error) throw error;
        await audit('admin_delete_game', 'game', id); return json({ result: 'success', message: 'Jogo excluído.' });
      }

      case 'saveEvent': {
        const id = text(p.id);
        const rawDate = text(p.starts_at);
        const startsAt = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(rawDate)
          ? rawDate + '-03:00' : rawDate;
        const row = { name: text(p.name), starts_at: startsAt, location: text(p.location), description: text(p.description), value: Math.max(0, num(p.value)), deadline: text(p.deadline), created_by: account.id };
        if (!row.name || !row.starts_at || !row.location || !row.deadline) return fail('Nome, data, local e prazo são obrigatórios.', 'VALIDATION_ERROR');
        const eventInstant = new Date(row.starts_at);
        const deadlineDate = /^\d{4}-\d{2}-\d{2}$/.test(row.deadline) ? new Date(row.deadline + 'T12:00:00Z') : new Date(NaN);
        if (!Number.isFinite(eventInstant.getTime()) || !Number.isFinite(deadlineDate.getTime()) ||
            deadlineDate.toISOString().slice(0,10) !== row.deadline) {
          return fail('Informe uma data/hora válida para o evento e um prazo de inscrição válido.', 'VALIDATION_ERROR');
        }
        const eventParts = new Intl.DateTimeFormat('en-US', {
          timeZone:'America/Bahia', year:'numeric', month:'2-digit', day:'2-digit'
        }).formatToParts(eventInstant);
        const part = (type:string) => eventParts.find(x => x.type===type)?.value || '';
        const eventDay = `${part('year')}-${part('month')}-${part('day')}`;
        if (row.deadline > eventDay) return fail('O prazo de inscrição deve ser até o dia do evento. Escolha essa data ou uma anterior.', 'EVENT_DATE_INVALID', 422);
        if (id) { const { error } = await sb.from('events').update(row).eq('id', id); if (error) throw error; }
        else { const { error } = await sb.from('events').insert(row); if (error) throw error; }
        await audit(id ? 'admin_update_event' : 'admin_create_event', 'event', id || 'new', row);
        return json({ result: 'success', message: 'Evento salvo.' });
      }
      case 'deleteEvent': {
        const id = text(p.id); const { error } = await sb.from('events').delete().eq('id', id); if (error) throw error;
        await audit('admin_delete_event', 'event', id); return json({ result: 'success', message: 'Evento excluído.' });
      }

      case 'saveMedical': {
        const id = text(p.id), athleteId = text(p.athlete_id);
        const row: any = { athlete_id: athleteId, injury: text(p.injury), injury_date: text(p.injury_date), expected_return: text(p.expected_return), status: text(p.status) || 'Em tratamento', discharged_at: null, discharged_by: null };
        if (!athleteId || !row.injury || !row.injury_date || !row.expected_return) return fail('Atleta, lesão e datas são obrigatórios.', 'VALIDATION_ERROR');
        if (id) { const { error } = await sb.from('medical_records').update(row).eq('id', id); if (error) throw error; }
        else { const { error } = await sb.from('medical_records').insert(row); if (error) throw error; }
        await audit(id ? 'admin_update_medical' : 'admin_create_medical', 'medical_record', id || 'new', row);
        return json({ result: 'success', message: 'Registro médico salvo.' });
      }
      case 'dischargeMedical': {
        const id = text(p.id); const { error } = await sb.from('medical_records').update({ status: 'Alta', discharged_at: nowIso(), discharged_by: account.id }).eq('id', id); if (error) throw error;
        await audit('admin_discharge_medical', 'medical_record', id); return json({ result: 'success', message: 'Alta registrada.' });
      }
      case 'deleteMedical': {
        const id = text(p.id); const { error } = await sb.from('medical_records').delete().eq('id', id); if (error) throw error;
        await audit('admin_delete_medical', 'medical_record', id); return json({ result: 'success', message: 'Registro médico excluído.' });
      }

      case 'sendNotification': {
        const title = text(p.title), message = text(p.message), targetTab = text(p.targetTab || 'presenca');
        if (!title || !message) return fail('Título e mensagem são obrigatórios.', 'VALIDATION_ERROR');
        let accepted = 0, failed = 0;
        if (p.sendPush !== false) {
          const { data: tokenRows, error } = await sb.from('accounts').select('push_token').eq('status', 'approved').not('push_token', 'is', null); if (error) throw error;
          const tokens = [...new Set((tokenRows || []).map((r: any) => text(r.push_token)).filter((t: string) => /^(?:ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/.test(t)))];
          for (let i = 0; i < tokens.length; i += 100) {
            const batch = tokens.slice(i, i + 100).map(to => ({ to, sound: 'default', title, body: message, data: { targetTab } }));
            try {
              const r = await fetch('https://api.expo.dev/v2/push/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(batch) });
              if (!r.ok) { failed += batch.length; continue; }
              const payload = await r.json(); const tickets = Array.isArray(payload?.data) ? payload.data : [];
              const ok = tickets.filter((t: any) => t?.status === 'ok').length; accepted += ok; failed += batch.length - ok;
            } catch { failed += batch.length; }
          }
        }
        const { error } = await sb.from('notifications').insert({ title, message, target_tab: targetTab, sent_by: account.id, push_accepted: accepted, push_failed: failed }); if (error) throw error;
        await audit('admin_send_notification', 'notification', title, { accepted, failed, targetTab });
        return json({ result: 'success', message: `Aviso salvo. Push aceito: ${accepted}; falhas: ${failed}.`, accepted, failed });
      }

      case 'saveSettings': {
        const settings = p.settings || {};
        const allowed = ['monthly_fee','pix_code','active_season','finance_balance_adjustment'];
        for (const key of allowed) {
          if (!(key in settings)) continue;
          const value = settings[key];
          const { error } = await sb.from('app_settings').upsert({ key, value, is_public: ['monthly_fee','pix_code','active_season'].includes(key) }, { onConflict: 'key' }); if (error) throw error;
        }
        await refreshFinanceSnapshot();
        await audit('admin_save_settings', 'app_settings', 'bulk', settings);
        return json({ result: 'success', message: 'Configurações salvas.' });
      }

      default:
        return fail('Ação administrativa não reconhecida.', 'UNKNOWN_ACTION', 400);
    }
  } catch (e: any) {
    console.error(e);
    const safeStatus = Number(e?.status);
    const safeCodes = new Set(['UNAUTHORIZED','SESSION_EXPIRED','INVALID_CREDENTIALS','FORBIDDEN','VALIDATION_ERROR','NOT_FOUND','DATA_CONFLICT','EVENT_DATE_INVALID','DEADLINE_PASSED','RATE_LIMITED']);
    if (safeStatus >= 400 && safeStatus < 500 && safeCodes.has(String(e?.code))) {
      return fail(e?.message || 'Não foi possível concluir a operação.',String(e.code),safeStatus);
    }
    return fail('Ocorreu um erro interno. Tente novamente.','INTERNAL_ERROR',500);
  }
});
