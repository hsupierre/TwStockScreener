"""證交所／櫃買中心官網的每日行情與估值（不帶日期時回傳最新交易日）。

與 OpenAPI 是同一份資料、相同定義，但通常更早更新（例如晚上 OpenAPI 還是前一天、官網已是當天）。
  上市行情：twse.com.tw/rwd/zh/afterTrading/STOCK_DAY_ALL（固定回傳 CSV）
  上市估值：twse.com.tw/rwd/zh/afterTrading/BWIBBU_d（JSON）
  上櫃行情：tpex.org.tw/www/zh-tw/afterTrading/otc（JSON）
  上櫃估值：tpex.org.tw/www/zh-tw/afterTrading/peQryDate（JSON）
"""

from __future__ import annotations

import csv
import io
import re
from collections.abc import Callable
from datetime import date
from typing import Any

from ..http import Fetcher
from ..parse import ad_date, is_common_stock, normalize_header, positive_or_none, roc_date, to_float, to_int
from .quotes import Partial, from_rows

# 要保留哪些代號（預設一般股票；ETF 專區改用 is_twd_etf）
Accept = Callable[[str | None], bool]

TWSE_WEB = "https://www.twse.com.tw/rwd/zh/afterTrading"
TPEX_WEB = "https://www.tpex.org.tw/www/zh-tw/afterTrading"


def _index(fields: list[str]) -> dict[str, int]:
    """欄位名稱 → 位置；名稱先移除空白與 <br> 等標籤（櫃買的欄位名稱常帶多餘空白）。"""
    out: dict[str, int] = {}
    for i, name in enumerate(fields):
        key = normalize_header(name.split("<")[0])
        out.setdefault(key, i)
    return out


def _get(row: list[Any], idx: dict[str, int], *names: str) -> Any:
    for n in names:
        i = idx.get(normalize_header(n))
        if i is not None and i < len(row):
            return row[i]
    return None


# ── 上市 ─────────────────────────────────────────────────


def parse_twse_quotes(text: str) -> Partial:
    rows = list(csv.reader(io.StringIO(text.lstrip("﻿"))))
    if not rows or "證券代號" not in [c.strip() for c in rows[0]]:
        raise ValueError(f"證交所行情格式不符：{text[:120]!r}")
    idx = _index(rows[0])
    items = (
        (
            _get(r, idx, "證券代號"),
            roc_date(_get(r, idx, "日期")),
            {
                "open": positive_or_none(_get(r, idx, "開盤價")),
                "high": positive_or_none(_get(r, idx, "最高價")),
                "low": positive_or_none(_get(r, idx, "最低價")),
                "close": positive_or_none(_get(r, idx, "收盤價")),
                "change": to_float(_get(r, idx, "漲跌價差")),
                "volume": to_int(_get(r, idx, "成交股數")),
                "trade_value": to_int(_get(r, idx, "成交金額")),
            },
        )
        for r in rows[1:]
        if len(r) >= len(rows[0])
    )
    return from_rows("twse", "quotes", "official", items)


def parse_twse_valuations(data: dict[str, Any]) -> Partial:
    if str(data.get("stat", "")).upper() != "OK":
        raise ValueError(f"證交所估值回應異常：stat={data.get('stat')!r}")
    day = ad_date(data.get("date"))
    idx = _index(data["fields"])
    items = (
        (
            str(_get(r, idx, "證券代號") or ""),
            day,
            {
                "pe": positive_or_none(_get(r, idx, "本益比")),
                "pb": positive_or_none(_get(r, idx, "股價淨值比")),
                "dividend_yield": to_float(_get(r, idx, "殖利率(%)")),
            },
        )
        for r in data["data"]
    )
    return from_rows("twse", "valuations", "official", items)


def _sign(cell: Any) -> int:
    """MI_INDEX 的「漲跌(+/-)」是 HTML，例如 <p style= color:red>+</p>；價差欄只有絕對值。"""
    text = re.sub(r"<[^>]+>", "", str(cell or "")).strip()
    return -1 if text.startswith("-") else 1


def parse_twse_mi_index(data: dict[str, Any], accept: Accept = is_common_stock) -> Partial:
    """MI_INDEX（type=ALLBUT0999）：可以指定日期查詢歷史收盤行情，用於回補。"""
    if str(data.get("stat", "")).upper() != "OK":
        raise ValueError(f"證交所 MI_INDEX 沒有資料：stat={data.get('stat')!r}")
    table = next(
        (t for t in data.get("tables", []) if {"證券代號", "收盤價"} <= set(t.get("fields") or [])),
        None,
    )
    if table is None:
        raise ValueError("證交所 MI_INDEX 找不到每日收盤行情表")
    day = ad_date(data.get("date"))
    idx = _index(table["fields"])
    items = []
    for r in table["data"]:
        magnitude = to_float(_get(r, idx, "漲跌價差"))
        items.append(
            (
                str(_get(r, idx, "證券代號") or ""),
                day,
                {
                    "open": positive_or_none(_get(r, idx, "開盤價")),
                    "high": positive_or_none(_get(r, idx, "最高價")),
                    "low": positive_or_none(_get(r, idx, "最低價")),
                    "close": positive_or_none(_get(r, idx, "收盤價")),
                    "change": None if magnitude is None else _sign(_get(r, idx, "漲跌(+/-)")) * magnitude,
                    "volume": to_int(_get(r, idx, "成交股數")),
                    "trade_value": to_int(_get(r, idx, "成交金額")),
                },
            )
        )
    return from_rows("twse", "quotes", "official", items, accept)


def fetch_twse_quotes_on(f: Fetcher, day: date, accept: Accept = is_common_stock) -> Partial:
    """指定日期的上市收盤行情（STOCK_DAY_ALL 會忽略日期參數，所以改用 MI_INDEX）。"""
    return parse_twse_mi_index(
        f.get_json(
            f"{TWSE_WEB}/MI_INDEX", params={"date": day.strftime("%Y%m%d"), "type": "ALLBUT0999", "response": "json"}
        ),
        accept,
    )


def fetch_twse_quotes(f: Fetcher) -> Partial:
    return parse_twse_quotes(f.get_text(f"{TWSE_WEB}/STOCK_DAY_ALL?response=json", encoding="utf-8"))


def fetch_twse_valuations(f: Fetcher) -> Partial:
    return parse_twse_valuations(f.get_json(f"{TWSE_WEB}/BWIBBU_d", params={"response": "json", "selectType": "ALL"}))


# ── 上市零股（證交所的成交股數含零股，要扣掉才是整股成交量）───────────


def parse_twse_odd(intraday: dict[str, Any], after_hours: dict[str, Any], accept: Accept = is_common_stock) -> Partial:
    """盤中零股（TWTC7U）＋盤後零股（TWT53U）相加。兩者都要成功且同一天，否則整份不採用。"""
    totals: dict[str, dict[str, int]] = {}
    days = set()
    for data in (intraday, after_hours):
        if str(data.get("stat", "")).upper() != "OK":
            raise ValueError(f"證交所零股資料沒有資料：stat={data.get('stat')!r}")
        days.add(ad_date(data.get("date")))
        idx = _index(data["fields"])
        for r in data["data"]:
            code = str(_get(r, idx, "證券代號") or "").strip()
            acc = totals.setdefault(code, {"odd_volume": 0, "odd_trade_value": 0})
            acc["odd_volume"] += to_int(_get(r, idx, "成交股數")) or 0
            acc["odd_trade_value"] += to_int(_get(r, idx, "成交金額")) or 0
    if len(days) != 1 or None in days:
        raise ValueError(f"盤中與盤後零股的日期不一致：{sorted(map(str, days))}")
    day = days.pop()
    return from_rows("twse", "odd", "official", ((code, day, values) for code, values in totals.items()), accept)


def fetch_twse_odd(f: Fetcher, day: date | None = None, accept: Accept = is_common_stock) -> Partial:
    params = {"selectType": "ALL", "response": "json"}
    if day:
        params["date"] = day.strftime("%Y%m%d")
    return parse_twse_odd(
        f.get_json(f"{TWSE_WEB}/TWTC7U", params=params),
        f.get_json(f"{TWSE_WEB}/TWT53U", params=params),
        accept,
    )


def parse_twse_block(single: dict[str, Any], *baskets: dict[str, Any], accept: Accept = is_common_stock) -> Partial:
    """鉅額交易（BFIAUU）：單一證券＋各筆股票組合的成分明細，同一檔有多筆時加總。

    股票組合要另外扣：例如 2330 在 2026-10-22 有一筆 26 檔的組合交易，含 21,000 股台積電。
    """
    if str(single.get("stat", "")).upper() != "OK":
        raise ValueError(f"證交所鉅額交易沒有資料：stat={single.get('stat')!r}")
    day = ad_date(single.get("date"))
    totals: dict[str, dict[str, int]] = {}
    for data in (single, *baskets):
        if ad_date(data.get("date")) != day:
            raise ValueError(f"證交所鉅額交易日期不一致：{single.get('date')} / {data.get('date')}")
        idx = _index(data["fields"])
        for r in data.get("data") or []:
            code = str(_get(r, idx, "證券代號") or "").strip()
            acc = totals.setdefault(code, {"block_volume": 0, "block_trade_value": 0})
            acc["block_volume"] += to_int(_get(r, idx, "成交股數", "成交量")) or 0
            acc["block_trade_value"] += to_int(_get(r, idx, "成交金額", "成交值")) or 0
    rows = {c: v for c, v in totals.items() if accept(c)}
    if not rows:  # 當天沒有任何鉅額交易：回傳空的成功結果（每檔記為 0）
        return Partial("twse", "block", "official", trade_date=day, rows={})
    return from_rows("twse", "block", "official", ((c, day, v) for c, v in rows.items()), accept)


BLOCK_URL = "https://www.twse.com.tw/rwd/zh/block/BFIAUU"


def fetch_twse_block(f: Fetcher, day: date | None = None, accept: Accept = is_common_stock) -> Partial:
    """單一證券（selectType=S）＋股票組合（selectType=M，每筆組合再用 sub/buyNo 查成分）。"""
    params: dict[str, Any] = {"response": "json"}
    if day:
        params["date"] = day.strftime("%Y%m%d")
    single = f.get_json(BLOCK_URL, params={**params, "selectType": "S"})
    combo = f.get_json(BLOCK_URL, params={**params, "selectType": "M"})
    baskets = []
    if str(combo.get("stat", "")).upper() == "OK":
        for r in combo.get("data") or []:
            if isinstance(r[1], dict):  # 合計列的第 2 欄是空字串
                keys = {k: str(r[1][k]) for k in ("sub", "stockType", "buyNo", "date")}
                baskets.append(f.get_json(BLOCK_URL, params={"response": "json", **keys}))
    return parse_twse_block(single, *baskets, accept=accept)


# ── 上櫃 ─────────────────────────────────────────────────


def _tpex_table(data: dict[str, Any]) -> tuple[date | None, dict[str, int], list[list[Any]]]:
    if str(data.get("stat", "")).lower() != "ok" or not data.get("tables"):
        raise ValueError(f"櫃買回應異常：stat={data.get('stat')!r}")
    table = data["tables"][0]
    day = roc_date(table.get("date")) or ad_date(data.get("date"))
    return day, _index(table["fields"]), table["data"]


def parse_tpex_quotes(data: dict[str, Any], accept: Accept = is_common_stock) -> Partial:
    day, idx, rows = _tpex_table(data)
    items = (
        (
            str(_get(r, idx, "代號") or ""),
            day,
            {
                "open": positive_or_none(_get(r, idx, "開盤")),
                "high": positive_or_none(_get(r, idx, "最高")),
                "low": positive_or_none(_get(r, idx, "最低")),
                "close": positive_or_none(_get(r, idx, "收盤")),
                "change": to_float(_get(r, idx, "漲跌")),
                "volume": to_int(_get(r, idx, "成交股數")),
                "trade_value": to_int(_get(r, idx, "成交金額(元)", "成交金額")),
            },
        )
        for r in rows
    )
    return from_rows("tpex", "quotes", "official", items, accept)


def parse_tpex_valuations(data: dict[str, Any]) -> Partial:
    day, idx, rows = _tpex_table(data)
    items = (
        (
            str(_get(r, idx, "股票代號") or ""),
            day,
            {
                "pe": positive_or_none(_get(r, idx, "本益比")),
                "pb": positive_or_none(_get(r, idx, "股價淨值比")),
                "dividend_yield": to_float(_get(r, idx, "殖利率(%)")),
            },
        )
        for r in rows
    )
    return from_rows("tpex", "valuations", "official", items)


def fetch_tpex_quotes(f: Fetcher) -> Partial:
    return parse_tpex_quotes(f.get_json(f"{TPEX_WEB}/otc", params={"type": "EW", "response": "json"}))


def fetch_tpex_quotes_on(f: Fetcher, day: date, accept: Accept = is_common_stock) -> Partial:
    """指定日期的上櫃收盤行情；非交易日回傳 0 筆（Partial.error）。"""
    return parse_tpex_quotes(
        f.get_json(f"{TPEX_WEB}/otc", params={"date": day.strftime("%Y/%m/%d"), "type": "EW", "response": "json"}),
        accept,
    )


def fetch_tpex_valuations(f: Fetcher) -> Partial:
    return parse_tpex_valuations(f.get_json(f"{TPEX_WEB}/peQryDate", params={"response": "json"}))


# ── 除權息（上市 TWT49U、上櫃 exDailyQ）────────────────────
# 交易所公布的收盤行情在除權息日把漲跌填 0（上市）或文字（上櫃），
# 正確的漲跌是「收盤 − 除權息參考價」，所以另外抓除權除息計算結果表。

EX_KINDS = {"權": "權", "息": "息", "權息": "權息", "除權": "權", "除息": "息", "除權息": "權息"}


def _ex_row(
    accept: Callable[[str], bool],
    code: Any,
    day: date | None,
    kind: Any,
    prev_close: Any,
    reference: Any,
    value: Any,
    cash: Any = None,
    stock: Any = None,
):
    code = str(code or "").strip()
    ref = positive_or_none(reference)
    kind = EX_KINDS.get(str(kind or "").strip())
    if not accept(code) or day is None or kind is None or ref is None:
        return None
    row = {
        "code": code,
        "trade_date": day,
        "kind": kind,
        "prev_close": positive_or_none(prev_close),
        "reference_price": ref,
        "value": to_float(value),
    }
    # 證交所的「權」「權息」沒有分開列出：不放這兩個欄位，upsert 才不會蓋掉已補上的明細
    if (c := to_float(cash)) is not None and (s := to_float(stock)) is not None:
        row |= {"cash_dividend": c, "stock_per_1000": s}
    return row


def parse_twse_ex_rights(data: dict[str, Any], accept: Callable[[str], bool] = is_common_stock) -> list[dict[str, Any]]:
    stat = str(data.get("stat", ""))
    if "沒有符合條件" in stat:
        return []  # 這段期間沒有除權息
    if stat.upper() != "OK":
        raise ValueError(f"證交所除權息表異常：stat={stat!r}")
    idx = _index(data["fields"])
    rows = []
    for r in data.get("data") or []:
        kind, value = _get(r, idx, "權/息"), _get(r, idx, "權值+息值")
        cash_only = str(kind or "").strip() == "息"
        row = _ex_row(
            accept,
            _get(r, idx, "股票代號"),
            roc_date(_get(r, idx, "資料日期")),
            kind,
            _get(r, idx, "除權息前收盤價"),
            _get(r, idx, "除權息參考價"),
            value,
            value if cash_only else None,
            0 if cash_only else None,
        )
        if row:
            rows.append(row)
    return rows


def parse_twse_ex_detail(data: dict[str, Any], prev_close: float | None, value: float | None) -> tuple[float, float]:
    """單一股票的除權息明細 → （每股現金股利, 每千股無償配股數）。

    明細的配股數只到小數一位（例如實際 34.9693 股寫成 35 股），沒有現金增資時改由參考價反推：
    參考價 =（前收盤 − 現金）÷（1 + 配股率），權值＋息值 = 前收盤 − 參考價。
    """
    rows = data.get("data") or []
    if not rows:
        raise ValueError(f"證交所除權息明細沒有資料：stat={data.get('stat')!r}")
    idx = _index(data["fields"])

    def number(prefix: str) -> float:
        key = next((k for k in idx if prefix in k), None)
        text = str(rows[0][idx[key]]) if key else ""
        m = re.search(r"[\d,]+(?:\.\d+)?", text)
        return float(m.group().replace(",", "")) if m else 0.0

    cash, stock = number("現金股利"), number("無償配股")
    paid = number("現金增資") or number("按股東持股比例每千股認購")
    if stock and not paid and prev_close and value and prev_close > value:
        exact = ((prev_close - cash) / (prev_close - value) - 1) * 1000
        if abs(exact - stock) <= 0.1:
            stock = round(exact, 3)
    return cash, stock


def fetch_twse_ex_detail(
    f: Fetcher, code: str, day: date, prev_close: float | None, value: float | None
) -> tuple[float, float]:
    params = {"STK_NO": code, "T1": day.strftime("%Y%m%d"), "response": "json"}
    data = f.get_json("https://www.twse.com.tw/rwd/zh/exRight/TWT49UDetail", params=params)
    return parse_twse_ex_detail(data, prev_close, value)


def parse_tpex_ex_rights(data: dict[str, Any], accept: Callable[[str], bool] = is_common_stock) -> list[dict[str, Any]]:
    tables = data.get("tables") or []
    if not tables or "fields" not in tables[0]:
        raise ValueError(f"櫃買除權息表異常：{str(data)[:120]}")
    idx = _index(tables[0]["fields"])
    rows = (
        _ex_row(
            accept,
            _get(r, idx, "代號"),
            roc_date(_get(r, idx, "除權息日期")),
            _get(r, idx, "權/息"),
            _get(r, idx, "除權息前收盤價"),
            _get(r, idx, "除權息參考價"),
            _get(r, idx, "權值+息值"),
            _get(r, idx, "現金股利"),
            _get(r, idx, "每仟股無償配股"),
        )
        for r in tables[0].get("data") or []
    )
    return [r for r in rows if r]


def fetch_twse_ex_rights(
    f: Fetcher, start: date, end: date, accept: Callable[[str], bool] = is_common_stock
) -> list[dict[str, Any]]:
    params = {"startDate": start.strftime("%Y%m%d"), "endDate": end.strftime("%Y%m%d"), "response": "json"}
    return parse_twse_ex_rights(f.get_json("https://www.twse.com.tw/rwd/zh/exRight/TWT49U", params=params), accept)


def fetch_tpex_ex_rights(
    f: Fetcher, start: date, end: date, accept: Callable[[str], bool] = is_common_stock
) -> list[dict[str, Any]]:
    params = {"startDate": start.strftime("%Y/%m/%d"), "endDate": end.strftime("%Y/%m/%d"), "response": "json"}
    return parse_tpex_ex_rights(
        f.get_json("https://www.tpex.org.tw/www/zh-tw/bulletin/exDailyQ", params=params), accept
    )
