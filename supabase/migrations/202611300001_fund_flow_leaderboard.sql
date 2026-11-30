-- 在 Supabase SQL Editor 执行。全站公共数据只经 Nitro service_role 访问。
begin;

create table if not exists public.fund_rank_calendar (
  trade_date date primary key,
  is_open boolean not null,
  source text not null
);
-- 2026 官方休市安排：https://www.sse.com.cn/disclosure/announcement/general/c/c_20251222_10802507.shtml
insert into public.fund_rank_calendar (trade_date, is_open, source)
select d::date,
  extract(isodow from d) < 6 and not (
    d::date between '2026-01-01' and '2026-01-03' or
    d::date between '2026-02-15' and '2026-02-23' or
    d::date between '2026-04-04' and '2026-04-06' or
    d::date between '2026-05-01' and '2026-05-05' or
    d::date between '2026-06-19' and '2026-06-21' or
    d::date between '2026-09-25' and '2026-09-27' or
    d::date between '2026-10-01' and '2026-10-07'
  ), 'SSE-2025-45'
from generate_series('2026-01-01'::timestamp, '2026-12-31'::timestamp, interval '1 day') d
on conflict (trade_date) do nothing;

create table if not exists public.fund_rank_days (
  trade_date date primary key references public.fund_rank_calendar(trade_date),
  status text not null check (status in ('FAILED', 'SEALED')),
  source_updated_at timestamptz,
  captured_at timestamptz not null default now(),
  sealed_at timestamptz,
  market_total integer not null default 0,
  previous_trade_date date,
  failure_reason text,
  attempts integer not null default 1
);
create table if not exists public.fund_rank_entries (
  trade_date date not null references public.fund_rank_days(trade_date) on delete cascade,
  security_id text not null,
  rank integer not null check (rank between 1 and 100),
  data jsonb not null,
  primary key (trade_date, security_id),
  unique (trade_date, rank)
);
create index if not exists fund_rank_security_history on public.fund_rank_entries(security_id, trade_date desc);

alter table public.fund_rank_calendar enable row level security;
alter table public.fund_rank_days enable row level security;
alter table public.fund_rank_entries enable row level security;
revoke all on public.fund_rank_calendar, public.fund_rank_days, public.fund_rank_entries from anon, authenticated;
grant select, insert, update, delete on public.fund_rank_calendar, public.fund_rank_days, public.fund_rank_entries to service_role;

-- 只读取完整封存结果；FAILED 与不存在都不伪装成当日空榜。
create or replace function public.fund_rank_read(p_trade_date date default null)
returns jsonb language sql security invoker set search_path = '' as $$
  select jsonb_build_object(
    'tradeDate', d.trade_date, 'phase', 'CLOSE', 'sourceUpdatedAt', d.source_updated_at,
    'capturedAt', d.captured_at, 'total', d.market_total, 'stale', false,
    'streakReferenceDate', d.previous_trade_date,
    'entries', (select jsonb_agg(e.data order by e.rank) from public.fund_rank_entries e where e.trade_date = d.trade_date)
  )
  from public.fund_rank_days d
  where d.status = 'SEALED' and (p_trade_date is null or d.trade_date = p_trade_date)
  order by d.trade_date desc limit 1;
$$;

-- 原子封存：日期锁防止并发，100 条写入任一失败都会整体回滚。
-- 连续天数存在每日明细内；删除一年前的历史也不会截断后来已累计的连续天数。
create or replace function public.fund_rank_seal(p_snapshot jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_date date := (p_snapshot->>'tradeDate')::date;
  v_now timestamp := now() at time zone 'Asia/Shanghai';
  v_source timestamptz := (p_snapshot->>'sourceUpdatedAt')::timestamptz;
  v_previous date;
  v_previous_complete boolean;
  v_first boolean;
  v_entry jsonb;
  v_prior jsonb;
  v_data jsonb;
  v_rank integer := 0;
  v_amount numeric;
  v_previous_amount numeric;
begin
  if v_date is distinct from v_now::date or v_now::time < time '15:00' then
    raise exception 'Only current post-close data may be archived';
  end if;
  if not exists (select 1 from public.fund_rank_calendar where trade_date = v_date and is_open) then
    raise exception 'Unknown calendar or non-trading date';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('fund-rank:' || v_date::text));
  if exists (select 1 from public.fund_rank_days where trade_date = v_date and status = 'SEALED') then
    return public.fund_rank_read(v_date);
  end if;
  if v_source is null or (v_source at time zone 'Asia/Shanghai')::date <> v_date
    or (v_source at time zone 'Asia/Shanghai')::time < time '15:00'
    or v_source > now() + interval '1 minute' then
    raise exception 'Source data has not reached current market close';
  end if;
  if jsonb_typeof(p_snapshot->'entries') is distinct from 'array'
    or jsonb_array_length(p_snapshot->'entries') <> 100 then
    raise exception 'A complete Top 100 is required';
  end if;
  select max(trade_date) into v_previous from public.fund_rank_calendar where is_open and trade_date < v_date;
  -- 年初若上一年度日历未加载，不把更早的任意日当作上一交易日。
  if not exists (select 1 from public.fund_rank_calendar where trade_date = v_date - 1) then
    v_previous := null;
  end if;
  select exists(select 1 from public.fund_rank_days where trade_date = v_previous and status = 'SEALED') into v_previous_complete;
  select not exists(select 1 from public.fund_rank_days where status = 'SEALED' and trade_date < v_date) into v_first;

  insert into public.fund_rank_days(trade_date, status, source_updated_at, captured_at, sealed_at, market_total, previous_trade_date)
  values (v_date, 'SEALED', v_source, (p_snapshot->>'capturedAt')::timestamptz, now(), (p_snapshot->>'total')::integer, v_previous)
  on conflict (trade_date) do update set status = 'SEALED', source_updated_at = excluded.source_updated_at,
    captured_at = excluded.captured_at, sealed_at = excluded.sealed_at, market_total = excluded.market_total,
    previous_trade_date = excluded.previous_trade_date, failure_reason = null, attempts = public.fund_rank_days.attempts + 1;

  for v_entry in select value from jsonb_array_elements(p_snapshot->'entries') loop
    v_rank := v_rank + 1;
    if (v_entry->>'rank')::integer <> v_rank
      or (v_entry->>'securityId') !~ '^(SSE|SZSE|BSE):[0-9]{6}$'
      or (v_entry->>'sourceUpdatedAt') is null
      or ((v_entry->>'sourceUpdatedAt')::timestamptz at time zone 'Asia/Shanghai')::date <> v_date
      or ((v_entry->>'sourceUpdatedAt')::timestamptz at time zone 'Asia/Shanghai')::time < time '15:00' then
      raise exception 'Invalid rank, security or source date';
    end if;
    v_amount := (v_entry->>'mainNetInflow')::numeric;
    if v_amount is null or (v_previous_amount is not null and v_amount > v_previous_amount) then
      raise exception 'Invalid money amount or rank order';
    end if;
    v_previous_amount := v_amount;
    v_prior := null;
    if v_previous_complete then
      select data into v_prior from public.fund_rank_entries
      where trade_date = v_previous and security_id = v_entry->>'securityId';
    end if;
    v_data := v_entry || jsonb_build_object(
      'streakDays', case when v_prior is not null then (v_prior->>'streakDays')::integer + 1 else 1 end,
      'streakStatus', case when v_prior is not null then v_prior->>'streakStatus'
                          when v_previous_complete then 'CONFIRMED'
                          when v_first then 'SINCE_START' else 'INCOMPLETE' end
    );
    insert into public.fund_rank_entries(trade_date, security_id, rank, data)
    values (v_date, v_entry->>'securityId', v_rank, v_data);
  end loop;
  delete from public.fund_rank_days where trade_date < v_date - interval '1 year';
  return public.fund_rank_read(v_date);
end;
$$;

create or replace function public.fund_rank_fail(p_trade_date date, p_reason text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  if p_trade_date is distinct from (now() at time zone 'Asia/Shanghai')::date then
    raise exception 'Only current day failure may be recorded';
  end if;
  insert into public.fund_rank_days(trade_date, status, failure_reason)
  values (p_trade_date, 'FAILED', left(p_reason, 250))
  on conflict (trade_date) do update set failure_reason = excluded.failure_reason,
    attempts = public.fund_rank_days.attempts + 1
  where public.fund_rank_days.status <> 'SEALED';
  return jsonb_build_object('recorded', true);
end;
$$;

-- Supabase 函数默认可被 PUBLIC 执行，显式撤销；只授权 service_role。
revoke all on function public.fund_rank_read(date) from public, anon, authenticated;
revoke all on function public.fund_rank_seal(jsonb) from public, anon, authenticated;
revoke all on function public.fund_rank_fail(date, text) from public, anon, authenticated;
grant execute on function public.fund_rank_read(date), public.fund_rank_seal(jsonb), public.fund_rank_fail(date, text) to service_role;
commit;
