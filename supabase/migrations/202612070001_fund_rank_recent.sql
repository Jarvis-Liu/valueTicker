-- 近七交易日频次只读聚合；依赖 202611300001，不修改已有归档、连续字段或一年保留规则。
begin;
create or replace function public.fund_rank_recent(p_dates date[])
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if p_dates is null or cardinality(p_dates) > 7 or cardinality(p_dates) = 0 then
    raise exception 'Expected one to seven trading dates';
  end if;
  if exists (select 1 from unnest(p_dates) t(d) where not exists (
    select 1 from public.fund_rank_calendar c where c.trade_date = t.d and c.is_open
  )) then
    raise exception 'Unknown calendar or non-trading date';
  end if;
  return jsonb_build_object(
    'firstCapturedDate', (select min(trade_date) from public.fund_rank_days where status = 'SEALED'),
    'days', (select jsonb_agg(jsonb_build_object('tradeDate', t.d, 'available', exists (
      select 1 from public.fund_rank_days d where d.trade_date = t.d and d.status = 'SEALED'
    )) order by t.d desc) from (select distinct unnest(p_dates) d) t),
    'counts', coalesce((select jsonb_object_agg(c.security_id, c.appearances) from (
      select e.security_id, count(*) appearances from public.fund_rank_entries e
      join public.fund_rank_days d on d.trade_date = e.trade_date and d.status = 'SEALED'
      where e.trade_date = any(p_dates) group by e.security_id
    ) c), '{}'::jsonb)
  );
end;
$$;
revoke all on function public.fund_rank_recent(date[]) from public, anon, authenticated;
grant execute on function public.fund_rank_recent(date[]) to service_role;
commit;
