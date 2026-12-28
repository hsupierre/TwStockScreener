-- P7a 我的持倉：ETF 行情、交易紀錄、手續費設定。
-- 持股、均價、損益都由前端從交易紀錄計算（src/lib/portfolio/compute.ts），資料庫只存原始交易。

-- ── ETF（只存最新一個交易日的收盤價）──────────────────────
-- 不放進 companies：ETF 沒有財報與產業，放進去會影響選股器、產業頁、排行榜與 sitemap。
create table public.etfs (
  code       text primary key check (code ~ '^00[0-9]{2,3}[0-9A-Z]?$'),
  name       text not null,
  market     text not null check (market in ('twse', 'tpex')),
  close      numeric(12, 2) not null,
  change     numeric(12, 2),        -- 漲跌（除息日以參考價計算）
  trade_date date not null,
  updated_at timestamptz not null default now()
);
comment on table public.etfs is '新台幣計價的 ETF 最新收盤價（每日 ETL 寫入）；不含外幣計價的 K、C 類';
create trigger etfs_set_updated_at before update on public.etfs
  for each row execute function public.set_updated_at();

alter table public.etfs enable row level security;
revoke all on table public.etfs from anon, authenticated;
grant select on table public.etfs to authenticated;
create policy etfs_member_read on public.etfs
  for select to authenticated
  using (true);

-- ── 個股＋ETF 的最新報價（持倉頁、選擇股票用）─────────────────
-- 以 companies 為主：下市的股票不在快照裡，仍要能顯示名稱（close 為 NULL）
create view public.security_quotes
with (security_invoker = true)
as
select c.code, c.name, c.market, 'stock'::text as kind, s.close, s.change, s.price_date
from public.companies c
left join public.screen_snapshot s on s.code = c.code
union all
select e.code, e.name, e.market, 'etf'::text, e.close, e.change, e.trade_date
from public.etfs e;
comment on view public.security_quotes is '個股與 ETF 的最新收盤價（會員限定）';
revoke all on table public.security_quotes from anon, authenticated;
grant select on table public.security_quotes to authenticated;

-- ── 交易紀錄 ───────────────────────────────────────────
create table public.portfolio_transactions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  code       text not null,                                -- 個股或 ETF，由 trigger 檢查是否存在
  side       text not null check (side in ('buy', 'sell')),
  trade_date date not null check (trade_date >= '1990-01-01'),
  shares     integer not null check (shares between 1 and 100000000),
  price      numeric(12, 4) not null check (price between 0 and 1000000), -- 0 元：配股等無償取得
  fee        integer not null default 0 check (fee between 0 and 100000000),
  tax        integer not null default 0 check (tax between 0 and 1000000000),
  note       text not null default '' check (char_length(note) <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.portfolio_transactions is '會員自行輸入的買賣紀錄（每人最多 2,000 筆）';
create index portfolio_transactions_user_idx
  on public.portfolio_transactions (user_id, trade_date, created_at, id);

-- 代號可能在 companies 或 etfs，無法用單一外鍵；未來日期要用台灣時間判斷，也不能寫在 check
create function public.check_portfolio_transaction()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.companies where code = new.code)
     and not exists (select 1 from public.etfs where code = new.code) then
    raise exception '找不到代號 %', new.code using errcode = '23503';
  end if;
  if new.trade_date > (now() at time zone 'Asia/Taipei')::date then
    raise exception '成交日期不能是未來' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.check_portfolio_transaction() from public;

create trigger portfolio_transactions_check
  before insert or update on public.portfolio_transactions
  for each row execute function public.check_portfolio_transaction();
create trigger portfolio_transactions_limit
  before insert on public.portfolio_transactions
  for each row execute function public.enforce_member_limit('2000');
create trigger portfolio_transactions_touch
  before update on public.portfolio_transactions
  for each row execute function public.touch_updated_at();

-- ── 手續費設定（每人一列；沒有這一列就用預設值）──────────────
create table public.portfolio_settings (
  user_id      uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  fee_discount numeric(4, 3) not null default 1 check (fee_discount between 0 and 1), -- 0.6 = 6 折
  min_fee      integer not null default 20 check (min_fee between 0 and 1000),        -- 每筆最低手續費（元）
  updated_at   timestamptz not null default now()
);
comment on table public.portfolio_settings is '會員的手續費折扣與最低手續費';
create trigger portfolio_settings_touch
  before update on public.portfolio_settings
  for each row execute function public.touch_updated_at();

-- ── 權限與 RLS（與自選股相同：只能讀寫自己的）─────────────────
alter table public.portfolio_transactions enable row level security;
alter table public.portfolio_settings enable row level security;
revoke all on table public.portfolio_transactions, public.portfolio_settings from anon, authenticated;

grant select, insert, delete on table public.portfolio_transactions to authenticated;
-- 不能改 user_id、id、時間
grant update (code, side, trade_date, shares, price, fee, tax, note)
  on table public.portfolio_transactions to authenticated;
grant select, insert on table public.portfolio_settings to authenticated;
grant update (fee_discount, min_fee) on table public.portfolio_settings to authenticated;

create policy portfolio_transactions_own on public.portfolio_transactions
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy portfolio_settings_own on public.portfolio_settings
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
