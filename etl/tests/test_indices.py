"""大盤指數：解析、月份範圍、部分失敗時仍寫入其他資料。"""

from datetime import date

import pytest

from tw_etl import jobs
from tw_etl.http import FetchError
from tw_etl.jobs import run_indices
from tw_etl.sources.indices import parse_tpex_index, parse_twse_index, parse_twse_return_index
from tw_etl.transform.snapshot import SanityError

from .test_daily_job import make_ctx, written
from .test_snapshot_job import FakeDb

TWSE = {
    "stat": "OK",
    "fields": ["日期", "成交股數", "成交金額", "成交筆數", "發行量加權股價指數", "漲跌點數"],
    "data": [
        ["115/12/29", "7,000", "480,000,000,000", "2,700", "38,774.44", "-12.30"],
        ["115/12/30", "7,072,029,402", "475,018,850,192", "2,779,969", "39,075.91", "301.47"],
    ],
}
TPEX = {
    "stat": "ok",
    "date": "20261201",
    "tables": [
        {
            "date": "115/12/01",
            "fields": ["日期", "成交張數", "金額（仟元）", "筆數", "櫃買指數", "漲/跌"],
            "data": [["115/12/30", "793,988", "153,530,483", "830,651", 299.96, -0.79]],
        }
    ],
}


def test_parse_twse():
    assert parse_twse_index(TWSE) == [
        {"market": "twse", "trade_date": date(2026, 12, 29), "close": 38774.44, "change": -12.3,
         "turnover": 480_000_000_000},
        {"market": "twse", "trade_date": date(2026, 12, 30), "close": 39075.91, "change": 301.47,
         "turnover": 475_018_850_192},
    ]  # fmt: skip


def test_parse_tpex_converts_thousands_to_yuan():
    assert parse_tpex_index(TPEX) == [
        {"market": "tpex", "trade_date": date(2026, 12, 30), "close": 299.96, "change": -0.79,
         "turnover": 153_530_483_000}
    ]  # fmt: skip


def test_month_without_trading_days_is_empty_but_other_errors_fail():
    assert parse_twse_index({"stat": "很抱歉，沒有符合條件的資料!"}) == []
    with pytest.raises(ValueError, match="回應異常"):
        parse_twse_index({"stat": "查詢日期大於今日，請重新查詢!"})


def test_renamed_column_fails():
    fields = ["日期", "成交股數", "成交金額(千元)", "成交筆數", "發行量加權股價指數", "漲跌點數"]
    with pytest.raises(ValueError, match="成交金額"):
        parse_twse_index({**TWSE, "fields": fields})


def test_parse_return_index():
    data = {
        "stat": "OK",
        "fields": ["日\u3000期", "發行量加權股價報酬指數"],
        "data": [["115/12/29", "89,801.27"], ["115/12/30", "90,499.45"]],
    }
    assert parse_twse_return_index(data) == {date(2026, 12, 29): 89801.27, date(2026, 12, 30): 90499.45}
    assert parse_twse_return_index({"stat": "很抱歉，沒有符合條件的資料!"}) == {}
    with pytest.raises(ValueError, match="缺少欄位"):
        parse_twse_return_index({**data, "fields": ["日期", "指數"]})


@pytest.fixture(autouse=True)
def no_return_index(monkeypatch):
    monkeypatch.setattr(jobs, "RETURN_INDEX", lambda f, month: {})


def test_return_index_is_merged_only_when_published(monkeypatch):
    d1, d2 = date(2026, 10, 21), date(2026, 10, 22)
    monkeypatch.setattr(
        jobs, "INDEX_SOURCES", {m: (lambda f, month, m=m: [row(m, d1), row(m, d2)]) for m in ("twse", "tpex")}
    )
    monkeypatch.setattr(jobs, "RETURN_INDEX", lambda f, month: {d1: 90000.5})
    db = FakeDb({})
    run_indices(make_ctx(db), date(2026, 10, 13))
    rows = written(db, "market_indices")
    assert [(r["market"], r["trade_date"], r.get("return_close", "未提供")) for r in rows] == [
        ("twse", d1, 90000.5),
        ("twse", d2, "未提供"),
        ("tpex", d1, "未提供"),
        ("tpex", d2, "未提供"),
    ]


def test_return_index_failure_still_writes_prices(monkeypatch):
    def broken(f, month):
        raise FetchError("HTTP 503")

    monkeypatch.setattr(jobs, "INDEX_SOURCES", {"twse": lambda f, month: [row("twse", date(2026, 10, 22))]})
    monkeypatch.setattr(jobs, "RETURN_INDEX", broken)
    db = FakeDb({})
    with pytest.raises(SanityError, match="報酬指數 2026-10：HTTP 503"):
        run_indices(make_ctx(db), date(2026, 10, 13))
    assert len(written(db, "market_indices")) == 1


def row(market: str, day: date):
    return {"market": market, "trade_date": day, "close": 1.0, "change": 0.0, "turnover": 1}


def test_run_indices_covers_each_month_until_today(monkeypatch):
    asked: list[tuple[str, date]] = []

    def source(market):
        def fetch(f, month):
            asked.append((market, month))
            return [row(market, month.replace(day=5))]

        return fetch

    monkeypatch.setattr(jobs, "INDEX_SOURCES", {m: source(m) for m in ("twse", "tpex")})
    db = FakeDb({})
    run_indices(make_ctx(db), date(2025, 12, 31))  # today = 2026-10-23
    months = [m for market, m in asked if market == "twse"]
    assert (months[0], months[1], months[-1], len(months)) == (
        date(2025, 12, 1),
        date(2026, 1, 1),
        date(2026, 10, 1),
        11,
    )
    assert len(written(db, "market_indices")) == 22


def test_run_indices_keeps_other_data_when_one_market_fails(monkeypatch):
    def broken(f, month):
        raise FetchError("HTTP 503")

    monkeypatch.setattr(
        jobs, "INDEX_SOURCES", {"twse": broken, "tpex": lambda f, month: [row("tpex", date(2026, 10, 22))]}
    )
    db = FakeDb({})
    with pytest.raises(SanityError, match="twse 2026-10：HTTP 503"):
        run_indices(make_ctx(db), date(2026, 10, 13))
    assert [r["market"] for r in written(db, "market_indices")] == ["tpex"]
