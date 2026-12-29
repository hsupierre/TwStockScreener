"""ETF 收盤價：代號過濾、解析、除息日漲跌、單一市場失敗時的處理。"""

from datetime import date

import pytest

from tw_etl import jobs
from tw_etl.http import FetchError
from tw_etl.jobs import run_etfs
from tw_etl.sources.etf import apply_ex_dividend, is_twd_etf, parse_tpex_etfs, parse_twse_etfs
from tw_etl.sources.official import parse_twse_ex_rights
from tw_etl.transform.snapshot import SanityError

from .test_daily_job import companies, healthy, make_ctx, set_sources, written  # noqa: F401
from .test_snapshot_job import FakeDb

DAY = date(2026, 12, 28)


@pytest.mark.parametrize(
    "code", ["0050", "00878", "006203", "00400A", "00679B", "00982D", "00631L", "00632R", "00981T", "00635U"]
)
def test_twd_etf_codes(code):
    assert is_twd_etf(code)


@pytest.mark.parametrize(
    "code",
    [
        "2330",  # 個股
        "2881A",  # 特別股
        "00636K",  # 美元計價
        "00687C",  # 美元計價
        "01001T",  # REITs
        "020011",  # ETN
        "910322",  # DR
        "",
        None,
    ],
)
def test_other_codes_are_rejected(code):
    assert not is_twd_etf(code)


TWSE_CSV = (
    '"日期","證券代號","證券名稱","成交股數","成交金額","開盤價","最高價","最低價","收盤價","漲跌價差","成交筆數"\n'
    '"1151228","0050","元大台灣50","1,000","88,850","88.00","89.00","88.00","88.85","0.35","10"\n'
    '"1151228","00636K","國泰中國A50+U","1,000","7,540","7.50","7.60","7.50","7.54","0.01","2"\n'
    '"1151228","00999A","沒有成交","0","0","","","","","0.00","0"\n'
    '"1151228","2330","台積電","1,000","2,275,000","2275","2275","2275","2,275.00","5.00","10"\n'
)


def test_parse_twse_keeps_only_traded_twd_etfs():
    assert parse_twse_etfs(TWSE_CSV) == [
        {"code": "0050", "name": "元大台灣50", "market": "twse", "close": 88.85, "change": 0.35, "trade_date": DAY}
    ]


def test_parse_twse_rejects_unexpected_format():
    with pytest.raises(ValueError, match="格式不符"):
        parse_twse_etfs("<html>維護中</html>")


def test_parse_tpex():
    data = {
        "stat": "ok",
        "date": "20261228",
        "tables": [
            {
                "date": "115/12/28",
                "fields": ["代號", "名稱", "收盤 ", "漲跌"],
                "data": [
                    ["00679B", "元大美債20年 ", "26.25", "-0.05"],
                    ["00858", "永豐美國500大", "----", "---"],
                    ["6488", "環球晶", "500", "1"],
                ],
            }
        ],
    }
    assert parse_tpex_etfs(data) == [
        {"code": "00679B", "name": "元大美債20年", "market": "tpex", "close": 26.25, "change": -0.05, "trade_date": DAY}
    ]


def test_ex_dividend_change_uses_reference_price():
    ex = parse_twse_ex_rights(
        {
            "stat": "OK",
            "fields": ["資料日期", "股票代號", "股票名稱", "除權息前收盤價", "除權息參考價", "權值+息值", "權/息"],
            "data": [["115年12月28日", "0050", "元大台灣50", "88.50", "87.50", "1.000000", "息"]],
        },
        accept=is_twd_etf,
    )
    rows = parse_twse_etfs(TWSE_CSV)
    assert apply_ex_dividend(rows, ex) == 1
    assert rows[0]["change"] == 1.35  # 88.85 − 87.50


def etf_rows(market: str, n: int):
    return [
        {"code": f"00{i:03d}", "name": "x", "market": market, "close": 10.0, "change": 0.0, "trade_date": DAY}
        for i in range(n)
    ]


def fail(f):
    raise FetchError("HTTP 503")


def test_one_market_failing_still_updates_the_other(monkeypatch):
    monkeypatch.setattr(jobs, "ETF_SOURCES", {"twse": lambda f: etf_rows("twse", 200), "tpex": fail})
    monkeypatch.setattr(jobs, "EX_RIGHTS", {"twse": lambda f, s, e, accept: [], "tpex": lambda f, s, e, accept: []})
    db = FakeDb({})
    with pytest.raises(SanityError, match="tpex"):
        jobs.run_etfs(make_ctx(db))
    assert len(written(db, "etfs")) == 200


def test_etf_ex_dividends_are_stored(monkeypatch):
    ex = [{"code": "00001", "trade_date": DAY, "kind": "息", "reference_price": 9.5, "cash_dividend": 0.5}]
    monkeypatch.setattr(jobs, "ETF_SOURCES", {"twse": lambda f: etf_rows("twse", 200)})
    monkeypatch.setattr(jobs, "EX_RIGHTS", {"twse": lambda f, s, e, accept: ex})
    db = FakeDb({})
    jobs.run_etfs(make_ctx(db))
    assert written(db, "ex_rights") == ex
    assert next(r for r in written(db, "etfs") if r["code"] == "00001")["change"] == 0.5


def test_too_few_rows_are_not_written(monkeypatch):
    monkeypatch.setattr(jobs, "ETF_SOURCES", {"twse": lambda f: etf_rows("twse", 3)})
    db = FakeDb({})
    with pytest.raises(SanityError, match="只有 3 檔"):
        jobs.run_etfs(make_ctx(db))
    assert not written(db, "etfs")


def test_etf_failure_does_not_fail_daily(monkeypatch, companies):  # noqa: F811
    set_sources(monkeypatch, healthy())
    monkeypatch.setattr(jobs, "run_etfs", run_etfs)  # set_sources 會換成空函式，這裡要用真的
    monkeypatch.setattr(jobs, "ETF_SOURCES", {"twse": fail, "tpex": fail})
    db = FakeDb({})
    jobs.run_daily(make_ctx(db), snapshot=False)
    assert written(db, "daily_valuation")
    statuses = [v["status"] for t, _, v in db.updates if t == "etl_runs"]
    assert statuses == ["success", "failed"]
