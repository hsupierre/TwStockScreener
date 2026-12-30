-- P7e 資產走勢圖：含股利的大盤報酬指數，以及一次取得多檔歷史收盤價的函式。

alter table public.market_indices
  add column return_close numeric(12, 2) check (return_close > 0);
comment on column public.market_indices.return_close is
  '發行量加權股價報酬指數（含現金股利），只有 twse；還沒公布時為 NULL';

-- 每檔一列、收盤價放在陣列：直接讀每日行情的話，20 檔一年就有 5,000 列，要分頁讀好幾次。
-- 價格是成交當時的，沒有還原分割：會員的交易紀錄也是當時的股數（分割另外以 0 元買進記錄）。
create function public.portfolio_closes(codes text[], since date)
returns table (code text, dates date[], closes numeric[])
language sql
stable
security invoker
set search_path = ''
as $$
  select p.code, array_agg(p.trade_date order by p.trade_date), array_agg(p.close order by p.trade_date)
  from (
    select v.code, v.trade_date, v.close
    from public.daily_valuation v
    where v.code = any (codes) and v.trade_date >= since and v.close is not null
    union all
    select e.code, e.trade_date, e.close
    from public.etf_prices e
    where e.code = any (codes) and e.trade_date >= since
  ) p
  group by p.code
$$;
comment on function public.portfolio_closes is '多檔個股與 ETF 的歷史收盤價（會員限定，沒有還原分割）';
revoke all on function public.portfolio_closes(text[], date) from public, anon;
grant execute on function public.portfolio_closes(text[], date) to authenticated;
