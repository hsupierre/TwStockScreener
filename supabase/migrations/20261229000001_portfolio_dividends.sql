-- P7c 股利：除權息資料擴充到 ETF 與每千股配股數；會員的股利入帳紀錄。

-- ── 除權息 ─────────────────────────────────────────────
-- ETF 不在 companies，所以移除外鍵；代號由 ETL 過濾（一般股票與新台幣 ETF）
alter table public.ex_rights drop constraint ex_rights_code_fkey;
alter table public.ex_rights add column stock_per_1000 numeric(12, 6);
comment on column public.ex_rights.cash_dividend is '每股現金股利（元）；NULL 代表尚未取得明細';
comment on column public.ex_rights.stock_per_1000 is '每千股無償配股數（不含現金增資）；NULL 代表尚未取得明細';

-- ── 會員的股利紀錄 ──────────────────────────────────────
create table public.portfolio_dividends (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  code         text not null,
  ex_date      date not null check (ex_date >= '1990-01-01'),                             -- 除權息日
  shares       integer not null default 0 check (shares between 0 and 1000000000),        -- 入帳時，除權息前持有的股數
  cash         integer not null default 0 check (cash between 0 and 2000000000),          -- 實際入帳的現金（元）
  stock_shares integer not null default 0 check (stock_shares between 0 and 100000000),   -- 配發的股數
  note         text not null default '' check (char_length(note) <= 100),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (user_id, code, ex_date)
);
comment on table public.portfolio_dividends is '會員確認入帳的股利（每人最多 2,000 筆）；現金與配股都是 0 代表會員選擇略過';

create function public.check_portfolio_dividend()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.companies where code = new.code)
     and not exists (select 1 from public.etfs where code = new.code) then
    raise exception '找不到代號 %', new.code using errcode = '23503';
  end if;
  if new.ex_date > (now() at time zone 'Asia/Taipei')::date then
    raise exception '除權息日不能是未來' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.check_portfolio_dividend() from public;

create trigger portfolio_dividends_check
  before insert or update on public.portfolio_dividends
  for each row execute function public.check_portfolio_dividend();
create trigger portfolio_dividends_limit
  before insert on public.portfolio_dividends
  for each row execute function public.enforce_member_limit('2000');
create trigger portfolio_dividends_touch
  before update on public.portfolio_dividends
  for each row execute function public.touch_updated_at();

alter table public.portfolio_dividends enable row level security;
revoke all on table public.portfolio_dividends from anon, authenticated;
grant select, insert, delete on table public.portfolio_dividends to authenticated;
-- 代號與除權息日是這筆紀錄的身分，要改就刪除重建
grant update (shares, cash, stock_shares, note) on table public.portfolio_dividends to authenticated;
create policy portfolio_dividends_own on public.portfolio_dividends
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
