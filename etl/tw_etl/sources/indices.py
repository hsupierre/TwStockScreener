"""大盤指數：加權指數（證交所 FMTQIK）與櫃買指數（櫃買中心 tradingIndex），一次查一個月。"""

from __future__ import annotations

from datetime import date
from typing import Any

from ..http import Fetcher
from ..parse import normalize_header, positive_or_none, roc_date, to_float, to_int
from .official import TPEX_WEB, TWSE_WEB, _get, _index, _tpex_table

RETURN_INDEX = "發行量加權股價報酬指數"


def _rows(
    market: str, idx: dict[str, int], rows: list[list[Any]], close: str, change: str, money: str, unit: int
) -> list[dict[str, Any]]:
    # 欄位改名時直接失敗，不要默默寫入空值（成交金額的單位也寫在欄位名稱裡）
    if missing := [n for n in ("日期", close, change, money) if normalize_header(n) not in idx]:
        raise ValueError(f"{market} 指數缺少欄位：{missing}")
    out = []
    for r in rows:
        day, value = roc_date(_get(r, idx, "日期")), positive_or_none(_get(r, idx, close))
        if day is None or value is None:
            continue
        turnover = to_int(_get(r, idx, money))
        out.append(
            {
                "market": market,
                "trade_date": day,
                "close": value,
                "change": to_float(_get(r, idx, change)),
                "turnover": None if turnover is None else turnover * unit,
            }
        )
    return out


def parse_twse_index(data: dict[str, Any]) -> list[dict[str, Any]]:
    stat = str(data.get("stat", ""))
    if "沒有符合條件" in stat:  # 月初第一個交易日之前
        return []
    if stat.upper() != "OK":
        raise ValueError(f"證交所回應異常：stat={stat!r}")
    return _rows("twse", _index(data["fields"]), data["data"], "發行量加權股價指數", "漲跌點數", "成交金額", 1)


def parse_tpex_index(data: dict[str, Any]) -> list[dict[str, Any]]:
    _, idx, rows = _tpex_table(data)
    return _rows("tpex", idx, rows, "櫃買指數", "漲/跌", "金額（仟元）", 1000)


def parse_twse_return_index(data: dict[str, Any]) -> dict[date, float]:
    """發行量加權股價報酬指數（含現金股利）：日期 → 收盤。"""
    stat = str(data.get("stat", ""))
    if "沒有符合條件" in stat:
        return {}
    if stat.upper() != "OK":
        raise ValueError(f"證交所回應異常：stat={stat!r}")
    idx = _index(data["fields"])
    if missing := [n for n in ("日期", RETURN_INDEX) if n not in idx]:
        raise ValueError(f"報酬指數缺少欄位：{missing}")
    out = {}
    for r in data["data"]:
        day, value = roc_date(_get(r, idx, "日期")), positive_or_none(_get(r, idx, RETURN_INDEX))
        if day is not None and value is not None:
            out[day] = value
    return out


def fetch_twse_return_index(f: Fetcher, month: date) -> dict[date, float]:
    params = {"date": month.strftime("%Y%m01"), "response": "json"}
    return parse_twse_return_index(f.get_json(f"{TWSE_WEB.replace('afterTrading', 'TAIEX')}/MFI94U", params=params))


def fetch_twse_index(f: Fetcher, month: date) -> list[dict[str, Any]]:
    params = {"date": month.strftime("%Y%m01"), "response": "json"}
    return parse_twse_index(f.get_json(f"{TWSE_WEB}/FMTQIK", params=params))


def fetch_tpex_index(f: Fetcher, month: date) -> list[dict[str, Any]]:
    params = {"date": month.strftime("%Y/%m/01"), "response": "json"}
    return parse_tpex_index(f.get_json(f"{TPEX_WEB}/tradingIndex", params=params))
