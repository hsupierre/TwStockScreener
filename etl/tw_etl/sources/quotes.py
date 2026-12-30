"""每日行情與估值的多來源選擇。

每個市場（上市、上櫃）分別抓「行情」（收盤價等）與「估值」（本益比等），每種都有兩個來源：
  official：證交所／櫃買中心官網 JSON（通常比 OpenAPI 早一天更新）
  openapi ：證交所／櫃買中心 OpenAPI
兩個來源都抓，取「日期最新、筆數合理」的那個；日期相同時優先 official。
都失敗時由 jobs 改用 FinMind 降級模式（只補市值較大的股票收盤價）。
"""

from __future__ import annotations

import logging
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import date
from typing import Any, Literal

from ..http import FetchError
from ..parse import is_common_stock

log = logging.getLogger(__name__)

Source = Literal["official", "openapi", "finmind"]
Kind = Literal["quotes", "valuations", "odd", "block"]
PRIORITY: dict[str, int] = {"official": 0, "openapi": 1, "finmind": 2}

# 合理的最少筆數（一般股票）：上市約 1,050、上櫃約 880 檔
MIN_ROWS: dict[str, int] = {"twse": 900, "tpex": 700}

QUOTE_FIELDS = ("open", "high", "low", "close", "change", "volume", "trade_value")
VALUATION_FIELDS = ("pe", "pb", "dividend_yield")


@dataclass
class Partial:
    """某市場、某來源的行情或估值，只保留同一個交易日的資料。"""

    market: str
    kind: Kind
    source: Source
    trade_date: date | None = None
    rows: dict[str, dict[str, Any]] = field(default_factory=dict)  # 代號 → 欄位
    error: str | None = None

    def summary(self) -> str:
        if self.error:
            return f"{self.source}: 失敗（{self.error[:120]}）"
        return f"{self.source}: {self.trade_date} {len(self.rows)} 筆"


def from_rows(
    market: str,
    kind: Kind,
    source: Source,
    items: Iterable[tuple[str | None, date | None, dict]],
    accept: Callable[[str | None], bool] = is_common_stock,
) -> Partial:
    """把（代號, 日期, 欄位）轉成 Partial：只保留 accept 的代號（預設一般股票）、最新一個交易日；空值欄位不保留。"""
    by_date: dict[date, dict[str, dict[str, Any]]] = {}
    for code, day, values in items:
        if not accept(code) or day is None:
            continue
        clean = {k: v for k, v in values.items() if v is not None}
        if clean:
            by_date.setdefault(day, {})[code.strip()] = clean  # type: ignore[union-attr]
    if not by_date:
        return Partial(market, kind, source, error="沒有可用的資料")
    latest = max(by_date)
    return Partial(market, kind, source, trade_date=latest, rows=by_date[latest])


def safe(market: str, kind: Kind, source: Source, fn: Callable[[], Partial]) -> Partial:
    """單一來源失敗不影響其他來源：把例外轉成 Partial.error。"""
    try:
        return fn()
    except (FetchError, ValueError, KeyError, IndexError, TypeError) as e:
        log.warning("%s %s %s 失敗：%s", market, kind, source, e)
        return Partial(market, kind, source, error=f"{type(e).__name__}: {e}")


def choose(candidates: Iterable[Partial], min_rows: int) -> Partial | None:
    """日期最新且筆數 ≥ min_rows 的來源；日期相同時依 PRIORITY（official 優先）。"""
    valid = [c for c in candidates if not c.error and c.trade_date and len(c.rows) >= min_rows]
    if not valid:
        return None
    return max(valid, key=lambda c: (c.trade_date, -PRIORITY[c.source]))


# 要從交易所公布的成交量扣除的部分（只有上市有）：零股、鉅額交易
ADJUSTMENT_FIELDS: dict[str, tuple[str, str]] = {
    "odd": ("odd_volume", "odd_trade_value"),
    "block": ("block_volume", "block_trade_value"),
}


def merge_daily(
    quotes: Partial | None, valuations: Partial | None, *adjustments: Partial | None
) -> list[dict[str, Any]]:
    """合併成 daily_valuation 的列，以（代號, 日期）為 key；source 記錄收盤價來源。

    行情與估值日期不同時各自成列；快照計算會對每個欄位取最近一筆有值的資料。
    adjustments（上市零股、鉅額交易）只在與行情同一天時併入：當天沒有成交的股票記為 0，
    與「沒有這項資料」（NULL）區分。
    """
    rows: dict[tuple[str, date], dict[str, Any]] = {}
    for part in (quotes, valuations):
        if part is None or part.trade_date is None:
            continue
        for code, values in part.rows.items():
            row = rows.setdefault((code, part.trade_date), {"code": code, "trade_date": part.trade_date})
            row.update(values)
            if part.kind == "quotes" or "source" not in row:
                row["source"] = part.source
    for adj in adjustments:
        if not quotes or not adj or adj.error or adj.trade_date != quotes.trade_date:
            continue
        for code in quotes.rows:
            values = adj.rows.get(code, {})
            row = rows[(code, quotes.trade_date)]  # type: ignore[index]
            for name in ADJUSTMENT_FIELDS[adj.kind]:
                row[name] = values.get(name, 0)
    return list(rows.values())


def apply_ex_rights(quotes: Partial, ex_rows: Iterable[dict[str, Any]]) -> int:
    """除權息日的漲跌改成「收盤 − 除權息參考價」（交易所行情在這天填 0 或文字）；回傳修正筆數。"""
    if quotes.trade_date is None:
        return 0
    fixed = 0
    for x in ex_rows:
        row = quotes.rows.get(x["code"]) if x["trade_date"] == quotes.trade_date else None
        if row and row.get("close") is not None:
            row["change"] = round(row["close"] - x["reference_price"], 2)
            fixed += 1
    return fixed
