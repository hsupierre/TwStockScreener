"""ETF 的最新收盤價（會員持倉用）。

與個股是同一份官網收盤行情（證交所 STOCK_DAY_ALL、櫃買中心 otc），個股流程只保留一般股票，這裡只取 ETF。
代號結尾 K、C 等是外幣計價（例如 00636K 以美元交易），與新台幣加總會算錯，所以不收。
"""

from __future__ import annotations

import csv
import io
import re
from datetime import date
from typing import Any

from ..http import Fetcher
from ..parse import positive_or_none, roc_date, to_float
from .official import TPEX_WEB, TWSE_WEB, _get, _index, _tpex_table

# 數字或 A 主動式、B 債券、D 主動式債券、L 槓桿、R 反向、T 平衡型、U 期貨
ETF_CODE_RE = re.compile(r"^00(\d{2}|\d{3}[0-9ABDLRTU]?)$")

# 合理的最少檔數（2026-12：上市約 245、上櫃約 117）
MIN_ROWS: dict[str, int] = {"twse": 150, "tpex": 60}


def is_twd_etf(code: str | None) -> bool:
    return bool(code) and bool(ETF_CODE_RE.match(code.strip()))  # type: ignore[union-attr]


def _row(market: str, code: Any, name: Any, day: date | None, close: Any, change: Any) -> dict[str, Any] | None:
    code, price = str(code or "").strip(), positive_or_none(close)
    # 當天沒有成交就沒有收盤價：略過，資料庫保留前一次的價格與日期
    if not is_twd_etf(code) or day is None or price is None:
        return None
    return {
        "code": code,
        "name": str(name or "").strip() or code,
        "market": market,
        "close": price,
        "change": to_float(change),
        "trade_date": day,
    }


def parse_twse_etfs(text: str) -> list[dict[str, Any]]:
    rows = list(csv.reader(io.StringIO(text.lstrip("\ufeff"))))
    if not rows or "證券代號" not in [c.strip() for c in rows[0]]:
        raise ValueError(f"證交所行情格式不符：{text[:120]!r}")
    idx = _index(rows[0])
    parsed = (
        _row(
            "twse",
            _get(r, idx, "證券代號"),
            _get(r, idx, "證券名稱"),
            roc_date(_get(r, idx, "日期")),
            _get(r, idx, "收盤價"),
            _get(r, idx, "漲跌價差"),
        )
        for r in rows[1:]
    )
    return [r for r in parsed if r]


def parse_tpex_etfs(data: dict[str, Any]) -> list[dict[str, Any]]:
    day, idx, rows = _tpex_table(data)
    parsed = (
        _row("tpex", _get(r, idx, "代號"), _get(r, idx, "名稱"), day, _get(r, idx, "收盤"), _get(r, idx, "漲跌"))
        for r in rows
    )
    return [r for r in parsed if r]


def fetch_twse_etfs(f: Fetcher) -> list[dict[str, Any]]:
    return parse_twse_etfs(f.get_text(f"{TWSE_WEB}/STOCK_DAY_ALL?response=json", encoding="utf-8"))


def fetch_tpex_etfs(f: Fetcher) -> list[dict[str, Any]]:
    return parse_tpex_etfs(f.get_json(f"{TPEX_WEB}/otc", params={"type": "EW", "response": "json"}))


def apply_ex_dividend(rows: list[dict[str, Any]], ex_rows: list[dict[str, Any]]) -> int:
    """除息日的漲跌改成「收盤 − 參考價」（官方行情在這天填 0 或文字）；回傳修正筆數。"""
    reference = {(x["code"], x["trade_date"]): x["reference_price"] for x in ex_rows}
    fixed = 0
    for r in rows:
        if (ref := reference.get((r["code"], r["trade_date"]))) is not None:
            r["change"] = round(r["close"] - ref, 2)
            fixed += 1
    return fixed
