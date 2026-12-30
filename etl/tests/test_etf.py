"""ETF 收盤價：代號過濾、解析、除息日漲跌、單一市場失敗時的處理。"""

from datetime import date

import pytest

from tw_etl import jobs
from tw_etl.http import FetchError
from tw_etl.jobs import run_etfs
from tw_etl.sources.etf import (
    apply_reference,
    is_twd_etf,
    parse_tpex_etfs,
    parse_tpex_splits,
    parse_twse_etfs,
    parse_twse_splits,
    split_ratio,
    subtract_odd_and_block,
)
from tw_etl.sources.official import parse_twse_ex_rights
from tw_etl.sources.quotes import Partial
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
        {"code": "0050", "name": "元大台灣50", "market": "twse", "trade_date": DAY, "open": 88.0, "high": 89.0,
         "low": 88.0, "close": 88.85, "change": 0.35, "volume": 1000, "trade_value": 88850}
    ]  # fmt: skip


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
                "fields": ["代號", "名稱", "收盤 ", "漲跌", "開盤 ", "最高 ", "最低", "成交股數  ", " 成交金額(元)"],
                "data": [
                    ["00679B", "元大美債20年 ", "26.25", "-0.05", "26.30", "26.31", "26.20", "2,000", "52,500"],
                    ["00858", "永豐美國500大", "----", "---", "----", "----", "----", "0", "0"],
                    ["6488", "環球晶", "500", "1", "500", "500", "500", "1", "1"],
                ],
            }
        ],
    }
    assert parse_tpex_etfs(data) == [
        {"code": "00679B", "name": "元大美債20年", "market": "tpex", "trade_date": DAY, "open": 26.3, "high": 26.31,
         "low": 26.2, "close": 26.25, "change": -0.05, "volume": 2000, "trade_value": 52500}
    ]  # fmt: skip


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
    assert apply_reference(rows, ex) == 1
    assert rows[0]["change"] == 1.35  # 88.85 − 87.50


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    monkeypatch.setattr(jobs, "ETF_SPLITS", lambda f, start, end: [])
    monkeypatch.setattr(jobs, "ODD_LOTS", lambda f, day, accept: Partial("twse", "odd", "official", error="無"))
    monkeypatch.setattr(jobs, "BLOCK_TRADES", lambda f, day, accept: Partial("twse", "block", "official", error="無"))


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


# ── 分割 ────────────────────────────────────────────────

SPLIT_FIELDS = ["恢復買賣日期", "ETF代號", "名稱", "分割(反分割)", "停止買賣前收盤價格", "恢復買賣參考價"]


@pytest.mark.parametrize(
    ("before", "after", "ratio"),
    [(188.65, 47.16, 4), (245.30, 35.04, 7), (443.15, 20.14, 22), (2.04, 12.23, round(1 / 6, 8)), (10.43, 20.86, 0.5)],
)
def test_split_ratio_is_snapped_to_whole_numbers(before, after, ratio):
    assert split_ratio(before, after) == ratio


def test_parse_splits_skips_future_and_other_securities():
    rows = [
        ["114/06/18", "0050", "元大台灣50", "分割", "188.65", "47.16"],
        ["116/01/05", "0052", "富邦科技", "分割", "245.30", "35.04"],  # 還沒恢復買賣
        ["114/06/18", "00636K", "國泰中國A50+U", "分割", "8.00", "4.00"],  # 美元計價
    ]
    parsed = parse_twse_splits({"stat": "OK", "fields": SPLIT_FIELDS, "data": rows}, DAY)
    assert parsed == [
        {"code": "0050", "trade_date": date(2025, 6, 18), "prev_close": 188.65, "reference_price": 47.16, "ratio": 4}
    ]
    assert parse_twse_splits({"stat": "很抱歉，沒有符合條件的資料!"}, DAY) == []
    fields = ["恢復買賣日期", "證券代號", "證券名稱", "最後交易日之收盤價格", "恢復買賣開始參考價"]
    tpex = {"stat": "ok", "tables": [{"fields": fields, "data": [["115/12/01", "00679B", "x", "26.00", "13.00"]]}]}
    assert parse_tpex_splits(tpex, DAY)[0]["ratio"] == 2


def test_volume_excludes_odd_lots_and_blocks_of_the_same_day():
    rows = [{"code": "0050", "trade_date": DAY, "volume": 10_000, "trade_value": 900}]
    odd = Partial("twse", "odd", "official", DAY, {"0050": {"odd_volume": 300, "odd_trade_value": 30}})
    block = Partial("twse", "block", "official", DAY, {"0050": {"block_volume": 5000, "block_trade_value": 450}})
    old = Partial("twse", "odd", "official", date(2026, 12, 25), {"0050": {"odd_volume": 999}})
    subtract_odd_and_block(rows, [odd, block, old, Partial("twse", "odd", "official", error="x")])
    assert rows == [{"code": "0050", "trade_date": DAY, "volume": 4700, "trade_value": 420}]


def test_split_day_change_uses_reference_price(monkeypatch):
    split = {"code": "00001", "trade_date": DAY, "prev_close": 38.0, "reference_price": 9.5, "ratio": 4}
    monkeypatch.setattr(jobs, "ETF_SOURCES", {"twse": lambda f: etf_rows("twse", 200)})
    monkeypatch.setattr(jobs, "EX_RIGHTS", {"twse": lambda f, s, e, accept: []})
    monkeypatch.setattr(jobs, "ETF_SPLITS", lambda f, start, end: [split])
    db = FakeDb({})
    jobs.run_etfs(make_ctx(db))
    assert written(db, "etf_splits") == [split]
    price = next(r for r in written(db, "etf_prices") if r["code"] == "00001")
    assert (price["change"], set(price)) == (0.5, set(jobs.ETF_PRICE_FIELDS))


# ── 歷史回補 ─────────────────────────────────────────────


def test_history_skips_done_days_unknown_codes_and_holidays(monkeypatch):
    """today = 2026-10-23（五）；10/22 已回補、10/21 正常、10/20 休市。"""
    asked = []

    def quotes_on(market, code):
        def fetch(f, day, accept):
            asked.append((market, day.day))
            if day.day == 20:
                return Partial(market, "quotes", "official", error="沒有可用的資料")
            return Partial(market, "quotes", "official", day, {code: {"close": 10.0}, "00999": {"close": 1.0}})

        return fetch

    class Db(FakeDb):
        def select_all(self, table, *, select="*", order, filters=None):
            if table == "etf_prices":
                return [{"trade_date": "2026-10-22"}] if filters["code"] == "eq.0050" else []
            return super().select_all(table, select=select, order=order, filters=filters)

    monkeypatch.setattr(
        jobs, "HISTORY_QUOTES", {"twse": quotes_on("twse", "0050"), "tpex": quotes_on("tpex", "00679B")}
    )
    monkeypatch.setattr(jobs, "EX_RIGHTS", {m: lambda f, s, e, accept: [] for m in ("twse", "tpex")})
    db = Db({"etfs": [{"code": "0050", "market": "twse"}, {"code": "00679B", "market": "tpex"}]})
    ctx = make_ctx(db)
    ctx.fetcher = type("F", (), {"set_min_interval": lambda *a: None})()
    jobs.run_etf_history(ctx, 3)
    assert asked == [("tpex", 22), ("twse", 21), ("tpex", 21), ("twse", 20), ("tpex", 20)]
    assert [(r["code"], r["trade_date"].day) for r in written(db, "etf_prices")] == [
        ("00679B", 22),
        ("0050", 21),
        ("00679B", 21),
    ]
