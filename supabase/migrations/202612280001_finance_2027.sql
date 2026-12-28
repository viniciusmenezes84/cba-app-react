-- Additive migration. Existing financial entries and historical dues remain untouched.
alter table public.finance_entries add column if not exists receipt_url text;
alter table public.finance_entries add column if not exists event_name text;

create or replace function public.cba_save_due_v2(
 p_athlete uuid,p_period uuid,p_due numeric,p_paid numeric,p_status text,p_note text,p_date date,p_actor uuid
) returns void language plpgsql security invoker set search_path=public,pg_temp as $$
declare old_paid numeric; old_date timestamptz; delta numeric; payment_date date;
begin
 if p_due<0 or p_paid<0 or p_due>100000000 or p_paid>100000000 or p_status not in ('pending','partial','paid','exempt') then raise exception 'Mensalidade inválida'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_athlete::text||':'||p_period::text,0));
 select amount_paid,paid_at into old_paid,old_date from public.member_dues where athlete_id=p_athlete and period_id=p_period for update;
 old_paid:=coalesce(old_paid,0);
 delta:=round(p_paid-old_paid,2);
 if delta<0 then raise exception 'Redução de pagamento exige conciliação e estorno documentado; nenhum registro foi alterado'; end if;
 if delta>0 and p_date is null then raise exception 'Informe a data real do novo recebimento'; end if;
 payment_date:=p_date;
 if delta>0 and payment_date>(now() at time zone 'America/Bahia')::date then raise exception 'Data de recebimento futura'; end if;
 insert into public.member_dues (athlete_id,period_id,amount_due,amount_paid,status,paid_at,note)
 values(p_athlete,p_period,p_due,p_paid,p_status,case when delta>0 then payment_date::timestamp at time zone 'America/Bahia' else old_date end,p_note)
 on conflict(athlete_id,period_id) do update set amount_due=excluded.amount_due,amount_paid=excluded.amount_paid,status=excluded.status,paid_at=excluded.paid_at,note=excluded.note;
 if delta>0 then
  insert into public.finance_entries(occurred_on,kind,amount,category,description,athlete_id,period_id,created_by)
  values(payment_date,'revenue',delta,'mensalidade','Recebimento de mensalidade',p_athlete,p_period,p_actor);
 end if;
end;
$$;
revoke all on function public.cba_save_due_v2(uuid,uuid,numeric,numeric,text,text,date,uuid) from public,anon,authenticated;
grant execute on function public.cba_save_due_v2(uuid,uuid,numeric,numeric,text,text,date,uuid) to service_role;

create or replace function public.cba_record_monthly_yield(p_date date,p_amount numeric,p_actor uuid)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare result_id uuid; month_start date:=date_trunc('month',p_date)::date;
begin
 if p_amount<=0 or p_amount>100000000 or p_date>(now() at time zone 'America/Bahia')::date then raise exception 'Rendimento inválido'; end if;
 perform pg_advisory_xact_lock(hashtextextended('finance_yield:'||month_start::text,0));
 if exists(select 1 from public.finance_entries where kind='revenue' and lower(category)='rendimento' and occurred_on>=month_start and occurred_on<month_start+interval '1 month') then raise exception 'Já existe rendimento neste mês; confira os lançamentos'; end if;
 insert into public.finance_entries(occurred_on,kind,amount,category,description,created_by)
 values(p_date,'revenue',p_amount,'rendimento','Rendimento PagBank',p_actor) returning id into result_id;
 return result_id;
end;
$$;
revoke all on function public.cba_record_monthly_yield(date,numeric,uuid) from public,anon,authenticated;
grant execute on function public.cba_record_monthly_yield(date,numeric,uuid) to service_role;
