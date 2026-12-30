-- ETF 專區：公開的 ETF 列表與配息、會員限定的日 K 線；自選股開放加入 ETF。

-- ── ETF 最新行情：加上成交量，改為公開唯讀（與個股快照相同）────────
alter table public.etfs add column volume bigint;       -- 成交股數，不含零股與鉅額交易
alter table public.etfs add column trade_value bigint;  -- 成交金額（元），同上
drop policy etfs_member_read on public.etfs;
grant select on table public.etfs to anon;
create policy etfs_public_read on public.etfs
  for select to anon, authenticated using (true);

-- ── ETF 分割、反分割 ────────────────────────────────────
create table public.etf_splits (
  code            text not null check (code ~ '^00[0-9]{2,3}[0-9A-Z]?$'),
  trade_date      date not null,                          -- 恢復買賣日
  prev_close      numeric(12, 2) not null check (prev_close > 0),
  reference_price numeric(12, 2) not null check (reference_price > 0),
  ratio           numeric(14, 8) not null check (ratio > 0), -- 1 股變成幾股：4 = 1 拆 4；0.5 = 2 合 1
  primary key (code, trade_date)
);
comment on table public.etf_splits is 'ETF 分割與反分割（官方公布的恢復買賣參考價）';
alter table public.etf_splits enable row level security;
revoke all on table public.etf_splits from anon, authenticated;
grant select on table public.etf_splits to anon, authenticated;
create policy etf_splits_public_read on public.etf_splits
  for select to anon, authenticated using (true);

-- ── ETF 每日行情（會員限定，與 daily_valuation 相同）──────────────
create table public.etf_prices (
  code        text not null,
  trade_date  date not null,
  open        numeric(12, 2),
  high        numeric(12, 2),
  low         numeric(12, 2),
  close       numeric(12, 2) not null,
  change      numeric(12, 2),
  volume      bigint,
  trade_value bigint,
  primary key (code, trade_date)
);
create index etf_prices_date_idx on public.etf_prices (trade_date);
comment on table public.etf_prices is 'ETF 每日行情（成交當時的價格；成交量不含零股與鉅額交易）';
alter table public.etf_prices enable row level security;
revoke all on table public.etf_prices from anon, authenticated;
grant select on table public.etf_prices to authenticated;
create policy etf_prices_member_read on public.etf_prices
  for select to authenticated using (true);

-- 日 K 線圖：加上 ETF。分割前的價格與成交量換算成分割後，K 線才不會出現假的暴跌。
create or replace view public.daily_prices
with (security_invoker = true)
as
select
  v.code,
  v.trade_date,
  v.open,
  v.high,
  v.low,
  v.close,
  v.change,
  case when v.volume is null then null
       else greatest(v.volume - coalesce(v.odd_volume, 0) - coalesce(v.block_volume, 0), 0) end as volume,
  case when v.trade_value is null then null
       else greatest(v.trade_value - coalesce(v.odd_trade_value, 0) - coalesce(v.block_trade_value, 0), 0) end as trade_value,
  x.kind            as ex_kind,
  x.value           as ex_value,
  x.reference_price as ex_reference_price
from public.daily_valuation v
left join public.ex_rights x on x.code = v.code and x.trade_date = v.trade_date
where v.close is not null
union all
select
  p.code,
  p.trade_date,
  round(p.open / f.ratio, 2)::numeric(12, 2),
  round(p.high / f.ratio, 2)::numeric(12, 2),
  round(p.low / f.ratio, 2)::numeric(12, 2),
  round(p.close / f.ratio, 2)::numeric(12, 2),
  round(p.change / f.ratio, 2)::numeric(12, 2),
  round(p.volume * f.ratio)::bigint,
  p.trade_value,
  x.kind,
  round(x.value / f.ratio, 6)::numeric(14, 6),
  round(x.reference_price / f.ratio, 2)::numeric(12, 2)
from public.etf_prices p
cross join lateral (
  select coalesce(exp(sum(ln(s.ratio))), 1) as ratio
  from public.etf_splits s
  where s.code = p.code and s.trade_date > p.trade_date
) f
left join public.ex_rights x on x.code = p.code and x.trade_date = p.trade_date;

-- ── ETF 列表：最新行情＋近一年配息 ─────────────────────────
-- 除權息原本只給會員；ETF 的部分改為公開，未登入也看得到配息（個股的股利早已公開在 dividends）
grant select on table public.ex_rights to anon;
create policy ex_rights_etf_public_read on public.ex_rights
  for select to anon using (code like '00%');

create view public.etf_overview
with (security_invoker = true)
as
select
  e.code, e.name, e.market, e.close, e.change, e.trade_date, e.volume, e.trade_value,
  round(coalesce(d.cash, 0), 4)                 as cash_12m,       -- 近一年每股配息（已還原分割）
  coalesce(d.payments, 0)::integer              as payments_12m,
  round(coalesce(d.cash, 0) / e.close * 100, 2) as dividend_yield  -- %
from public.etfs e
left join lateral (
  select
    sum(x.cash_dividend / (
      select coalesce(exp(sum(ln(s.ratio))), 1)
      from public.etf_splits s
      where s.code = x.code and s.trade_date > x.trade_date and s.trade_date <= e.trade_date
    )) as cash,
    count(*) as payments
  from public.ex_rights x
  where x.code = e.code
    and x.cash_dividend > 0
    and x.trade_date > e.trade_date - interval '1 year'
    and x.trade_date <= e.trade_date
) d on true
where e.close > 0;
comment on view public.etf_overview is 'ETF 列表（公開唯讀）：最新收盤、近一年配息與殖利率';
revoke all on table public.etf_overview from anon, authenticated;
grant select on table public.etf_overview to anon, authenticated;

-- ── 自選股可以加入 ETF ───────────────────────────────────
-- 代號可能是個股或 ETF，不能用外鍵，改由 trigger 檢查（與持倉相同）
alter table public.watchlist_items drop constraint watchlist_items_code_fkey;

create function public.check_watchlist_code()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.companies where code = new.code)
     and not exists (select 1 from public.etfs where code = new.code) then
    raise exception '找不到代號 %', new.code using errcode = '23503';
  end if;
  return new;
end;
$$;
revoke all on function public.check_watchlist_code() from public;

create trigger watchlist_items_check
  before insert on public.watchlist_items
  for each row execute function public.check_watchlist_code();
comment on table public.watchlist_items is '自選股與 ETF（每人一份清單，最多 200 檔）';
