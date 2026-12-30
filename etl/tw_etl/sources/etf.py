"""ETF 的最新行情與分割（ETF 專區、會員持倉用）。

與個股是同一份官網收盤行情（證交所 STOCK_DAY_ALL、櫃買中心 otc），個股流程只保留一般股票，這裡只取 ETF。
代號結尾 K、C 等是外幣計價（例如 00636K 以美元交易），與新台幣加總會算錯，所以不收。
"""

from __future__ import annotations

import csv
import io
import re
from collections.abc import Iterable
from datetime import date
from typing import Any

from ..http import Fetcher
from ..parse import positive_or_none, roc_date, to_float, to_int
from .official import TPEX_WEB, TWSE_WEB, _get, _index, _tpex_table
from .quotes import ADJUSTMENT_FIELDS, Partial

# 數字或 A 主動式、B 債券、D 主動式債券、L 槓桿、R 反向、T 平衡型、U 期貨
ETF_CODE_RE = re.compile(r"^00(\d{2}|\d{3}[0-9ABDLRTU]?)$")

# 合理的最少檔數（2026-12：上市約 245、上櫃約 117）
MIN_ROWS: dict[str, int] = {"twse": 150, "tpex": 60}


def is_twd_etf(code: str | None) -> bool:
    return bool(code) and bool(ETF_CODE_RE.match(code.strip()))  # type: ignore[union-attr]


def _row(
    market: str, r: list[Any], idx: dict[str, int], code: str, name: str, day: date | None, cols: dict[str, str]
) -> dict[str, Any] | None:
    """cols：開高低收、漲跌、量、金額在官方表格的欄位名稱。"""
    symbol, price = str(_get(r, idx, code) or "").strip(), positive_or_none(_get(r, idx, cols["close"]))
    # 當天沒有成交就沒有收盤價：略過，資料庫保留前一次的價格與日期
    if not is_twd_etf(symbol) or day is None or price is None:
        return None
    return {
        "code": symbol,
        "name": str(_get(r, idx, name) or "").strip() or symbol,
        "market": market,
        "trade_date": day,
        "open": positive_or_none(_get(r, idx, cols["open"])),
        "high": positive_or_none(_get(r, idx, cols["high"])),
        "low": positive_or_none(_get(r, idx, cols["low"])),
        "close": price,
        "change": to_float(_get(r, idx, cols["change"])),
        "volume": to_int(_get(r, idx, cols["volume"])),
        "trade_value": to_int(_get(r, idx, cols["trade_value"])),
    }


TWSE_COLS = {
    "open": "開盤價",
    "high": "最高價",
    "low": "最低價",
    "close": "收盤價",
    "change": "漲跌價差",
    "volume": "成交股數",
    "trade_value": "成交金額",
}
TPEX_COLS = {
    "open": "開盤",
    "high": "最高",
    "low": "最低",
    "close": "收盤",
    "change": "漲跌",
    "volume": "成交股數",
    "trade_value": "成交金額(元)",
}


def parse_twse_etfs(text: str) -> list[dict[str, Any]]:
    rows = list(csv.reader(io.StringIO(text.lstrip("\ufeff"))))
    if not rows or "證券代號" not in [c.strip() for c in rows[0]]:
        raise ValueError(f"證交所行情格式不符：{text[:120]!r}")
    idx = _index(rows[0])
    parsed = (_row("twse", r, idx, "證券代號", "證券名稱", roc_date(_get(r, idx, "日期")), TWSE_COLS) for r in rows[1:])
    return [r for r in parsed if r]


def parse_tpex_etfs(data: dict[str, Any]) -> list[dict[str, Any]]:
    day, idx, rows = _tpex_table(data)
    return [x for r in rows if (x := _row("tpex", r, idx, "代號", "名稱", day, TPEX_COLS))]


def fetch_twse_etfs(f: Fetcher) -> list[dict[str, Any]]:
    return parse_twse_etfs(f.get_text(f"{TWSE_WEB}/STOCK_DAY_ALL?response=json", encoding="utf-8"))


def fetch_tpex_etfs(f: Fetcher) -> list[dict[str, Any]]:
    return parse_tpex_etfs(f.get_json(f"{TPEX_WEB}/otc", params={"type": "EW", "response": "json"}))


def apply_reference(rows: list[dict[str, Any]], references: Iterable[dict[str, Any]]) -> int:
    """除息日、分割日的漲跌改成「收盤 − 參考價」（官方行情在這天填 0 或文字）；回傳修正筆數。"""
    reference = {(x["code"], x["trade_date"]): x["reference_price"] for x in references}
    fixed = 0
    for r in rows:
        if (ref := reference.get((r["code"], r["trade_date"]))) is not None:
            r["change"] = round(r["close"] - ref, 2)
            fixed += 1
    return fixed


def subtract_odd_and_block(rows: list[dict[str, Any]], adjustments: Iterable[Partial]) -> None:
    """上市的成交股數含零股與鉅額交易，扣掉後與一般看盤軟體相同；日期不同或抓取失敗的不扣。"""
    for adj in adjustments:
        if adj.error:
            continue
        volume, value = ADJUSTMENT_FIELDS[adj.kind]
        for r in rows:
            if r["trade_date"] != adj.trade_date or r["volume"] is None or r["trade_value"] is None:
                continue
            extra = adj.rows.get(r["code"], {})
            r["volume"] = max(r["volume"] - extra.get(volume, 0), 0)
            r["trade_value"] = max(r["trade_value"] - extra.get(value, 0), 0)


# ── 分割、反分割 ──────────────────────────────────────────


def split_ratio(prev_close: float, reference_price: float) -> float:
    """1 股變成幾股。參考價只到小數兩位，所以接近整數比例時取整數（188.65 / 47.16 → 4）。"""
    ratio = prev_close / reference_price
    whole = ratio if ratio >= 1 else 1 / ratio
    if abs(whole - round(whole)) / whole < 0.02:
        whole = round(whole)
    return round(whole if ratio >= 1 else 1 / whole, 8)


def _splits(
    idx: dict[str, int], rows: list[list[Any]], code: str, prev: str, reference: str, today: date
) -> list[dict[str, Any]]:
    out = []
    for r in rows:
        symbol, day = str(_get(r, idx, code) or "").strip(), roc_date(_get(r, idx, "恢復買賣日期"))
        before, ref = positive_or_none(_get(r, idx, prev)), positive_or_none(_get(r, idx, reference))
        # 尚未恢復買賣的先不收，否則歷史價格會提早被還原
        if not is_twd_etf(symbol) or day is None or day > today or before is None or ref is None:
            continue
        out.append(
            {
                "code": symbol,
                "trade_date": day,
                "prev_close": before,
                "reference_price": ref,
                "ratio": split_ratio(before, ref),
            }
        )
    return out


def parse_twse_splits(data: dict[str, Any], today: date) -> list[dict[str, Any]]:
    stat = str(data.get("stat", ""))
    if "沒有符合條件" in stat:
        return []
    if stat.upper() != "OK":
        raise ValueError(f"證交所 ETF 分割表回應異常：stat={stat!r}")
    return _splits(_index(data["fields"]), data["data"], "ETF代號", "停止買賣前收盤價格", "恢復買賣參考價", today)


def parse_tpex_splits(data: dict[str, Any], today: date) -> list[dict[str, Any]]:
    _, idx, rows = _tpex_table(data)
    return _splits(idx, rows, "證券代號", "最後交易日之收盤價格", "恢復買賣開始參考價", today)


def fetch_splits(f: Fetcher, start: date, end: date) -> list[dict[str, Any]]:
    """兩個市場的 ETF 分割、反分割（end 不能是未來）。"""
    twse = f.get_json(
        "https://www.twse.com.tw/rwd/zh/split/TWTCAU",
        params={"startDate": start.strftime("%Y%m%d"), "endDate": end.strftime("%Y%m%d"), "response": "json"},
    )
    tpex = f.get_json(
        "https://www.tpex.org.tw/www/zh-tw/bulletin/etfSplitRslt",
        params={"startDate": start.strftime("%Y/%m/%d"), "endDate": end.strftime("%Y/%m/%d"), "response": "json"},
    )
    return parse_twse_splits(twse, end) + parse_tpex_splits(tpex, end)
