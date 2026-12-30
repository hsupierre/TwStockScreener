-- 首頁大盤指數：加權指數（上市）與櫃買指數（上櫃）的每日收盤，公開唯讀。

create table public.market_indices (
  market     text not null check (market in ('twse', 'tpex')),
  trade_date date not null,
  close      numeric(10, 2) not null check (close > 0),
  change     numeric(10, 2),                               -- 漲跌點數
  turnover   bigint check (turnover >= 0),                 -- 市場成交金額（元）
  primary key (market, trade_date)
);
comment on table public.market_indices is '大盤指數每日收盤：twse 發行量加權股價指數、tpex 櫃買指數（都不含股利）';

alter table public.market_indices enable row level security;
revoke all on table public.market_indices from anon, authenticated;
grant select on table public.market_indices to anon, authenticated;
create policy market_indices_public_read on public.market_indices
  for select to anon, authenticated using (true);
