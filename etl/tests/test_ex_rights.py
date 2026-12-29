"""除權息：解析證交所／櫃買中心的除權除息計算結果表，並修正除權息日的漲跌。"""

from datetime import date

import pytest

from tw_etl import jobs
from tw_etl.http import FetchError
from tw_etl.sources.official import parse_tpex_ex_rights, parse_twse_ex_detail, parse_twse_ex_rights
from tw_etl.sources.quotes import Partial, apply_ex_rights

from .test_daily_job import D2, FakeDb, companies, healthy, make_ctx, set_sources, written  # noqa: F401

TWSE_FIELDS = ["資料日期", "股票代號", "股票名稱", "除權息前收盤價", "除權息參考價", "權值+息值", "權/息", "漲停價格",
               "跌停價格", "開盤競價基準", "減除股利參考價", "詳細資料"]  # fmt: skip
TPEX_FIELDS = ["除權息日期", "代號", "名稱", "除權息前收盤價", "除權息參考價", "權值", "息值", "權值+息值", "權/息",
               "漲停價", "跌停價", "現金股利", "每仟股無償配股"]  # fmt: skip


def test_parse_twse_ex_rights():
    rows = parse_twse_ex_rights(
        {
            "stat": "OK",
            "fields": TWSE_FIELDS,
            "data": [
                # 興富發 2026-09-23 除息 4 元
                ["115年09月23日", "2542", "興富發", "45.45", "41.45", "4.000000", "息", "45.55", "37.35", "41.45",
                 "41.45", "2542,20260923"],
                ["115年09月01日", "00939", "統一台灣高息動能", "23.17", "23.04", "0.125000", "息", "25.34", "20.74",
                 "23.04", "23.04", ""],  # ETF 不是一般股票
            ],
        }
    )  # fmt: skip
    assert rows == [
        {
            "code": "2542",
            "trade_date": date(2026, 9, 23),
            "kind": "息",
            "prev_close": 45.45,
            "reference_price": 41.45,
            "value": 4.0,
            "cash_dividend": 4.0,
            "stock_per_1000": 0.0,
        }
    ]


def test_parse_twse_stock_dividend_leaves_details_unknown():
    # 欄位不存在（而不是 None）：重複執行時 upsert 才不會蓋掉已補上的明細
    data = [["115年08月04日", "2812", "台中銀", "20.65", "18.98", "1.662184", "權息"]]
    (row,) = parse_twse_ex_rights({"stat": "OK", "fields": TWSE_FIELDS[:7], "data": data})
    assert "cash_dividend" not in row and "stock_per_1000" not in row


DETAIL_FIELDS = ["股票代號", "股票名稱", "(每股配發現金股利)除息", "(增資配股) 除權",
                 "A. 按普通股股東持股比例每千股無償配股", "B. 員工紅利轉增資", "C. (有償) 現金增資", "每股認購金額",
                 "a. 公開承銷", "b. 員工認購", " c. 原股東認購", "按股東持股比例每千股認購"]  # fmt: skip


def detail(cash: str, stock: str, paid: str = "0 股"):
    row = ["x", "x", cash, "", stock, "0 股", paid, "0 元／股", "0 股", "0 股", "0 股", "0.00000000 股"]
    return {"stat": "ok", "fields": DETAIL_FIELDS, "data": [row]}


@pytest.mark.parametrize(
    ("data", "prev", "value", "expected"),
    [
        (detail("0.39 元／股", "67 股"), 20.65, 1.662184, (0.39, 67.0)),
        (detail("9.511655 元／股", "35 股"), 169.0, 14.900412, (9.511655, 34.969)),  # 明細四捨五入，由參考價反推
        (detail("", "50 股"), 100.0, 4.761905, (0.0, 50.0)),  # 只配股
        (detail("1 元／股", "50 股", paid="1,000,000 股"), 100.0, 20.0, (1.0, 50.0)),  # 有現金增資：不能反推
        (detail("1 元／股", "50 股"), None, None, (1.0, 50.0)),
    ],
)
def test_parse_twse_ex_detail(data, prev, value, expected):
    assert parse_twse_ex_detail(data, prev, value) == expected


def test_parse_twse_ex_detail_without_data():
    with pytest.raises(ValueError, match="沒有資料"):
        parse_twse_ex_detail({"stat": "很抱歉，沒有符合條件的資料!"}, 1.0, 1.0)


def test_fill_ex_details_keeps_going_after_a_failure(monkeypatch):
    def fetch(f, code, day, prev, value):
        if code == "1111":
            raise FetchError("HTTP 503")
        return 0.39, 67.0

    monkeypatch.setattr(jobs, "EX_DETAIL", fetch)
    pending = [{"code": c, "trade_date": "2026-08-04", "prev_close": 20.65, "value": 1.66} for c in ("1111", "2812")]
    db = FakeDb({"ex_rights": pending})
    assert jobs.fill_ex_details(make_ctx(db), date(2026, 8, 1)) == {"filled": 1, "failed": 1}
    assert db.updates == [
        (
            "ex_rights",
            {"code": "eq.2812", "trade_date": "eq.2026-08-04"},
            {"cash_dividend": 0.39, "stock_per_1000": 67.0},
        )
    ]


def test_ex_rights_history_covers_every_month(monkeypatch):
    ranges = []

    def fetch(f, start, end, accept):
        ranges.append((start, end))
        assert accept("2330") and accept("0050") and not accept("00636K")
        return []

    monkeypatch.setattr(jobs, "EX_RIGHTS", {"twse": fetch, "tpex": lambda f, s, e, accept: []})
    db = FakeDb({})
    ctx = make_ctx(db)
    ctx.fetcher = type("F", (), {"set_min_interval": lambda self, host, seconds: None})()
    ctx.today = date(2026, 3, 10)
    jobs.run_ex_rights_history(ctx, 2025)
    assert len(ranges) == 15
    assert ranges[0] == (date(2025, 1, 1), date(2025, 1, 31))
    assert ranges[1] == (date(2025, 2, 1), date(2025, 2, 28))
    assert ranges[-1] == (date(2026, 3, 1), date(2026, 3, 10))


def test_parse_twse_ex_rights_empty_period():
    assert parse_twse_ex_rights({"stat": "很抱歉，沒有符合條件的資料!"}) == []
    with pytest.raises(ValueError, match="除權息表異常"):
        parse_twse_ex_rights({"stat": "查詢日期大於今日"})


def test_parse_tpex_ex_rights_normalizes_kind():
    rows = parse_tpex_ex_rights(
        {
            "tables": [
                {
                    "fields": TPEX_FIELDS,
                    "data": [
                        ["115/09/01", "3078", "僑威              ", "51.90", "47.90", "0.000000", "4.000000",
                         "4.000000", "除息", "52.60", "43.15", "4.00000000", "0.00000000"],
                        ["115/09/15", "6488", "環球晶", "900.00", "880.00", "10.000000", "10.000000", "20.000000",
                         "除權息", "968.00", "792.00", "10.00000000", "11.36363600"],
                    ],
                }
            ]
        }
    )  # fmt: skip
    keys = ("code", "kind", "reference_price", "cash_dividend", "stock_per_1000")
    assert [tuple(r[k] for k in keys) for r in rows] == [
        ("3078", "息", 47.9, 4.0, 0.0),
        ("6488", "權息", 880.0, 10.0, 11.363636),
    ]


def test_apply_ex_rights_uses_reference_price():
    # 3078 在 9/1 除息：收盤 48.45、參考價 47.90，櫃買中心的漲跌欄位是文字（解析為 None）
    quotes = Partial("tpex", "quotes", "official", date(2026, 9, 1), {"3078": {"close": 48.45}, "6488": {"close": 1}})
    ex = [
        {"code": "3078", "trade_date": date(2026, 9, 1), "reference_price": 47.9},
        {"code": "3078", "trade_date": date(2026, 9, 2), "reference_price": 1.0},  # 不同天不影響
        {"code": "9999", "trade_date": date(2026, 9, 1), "reference_price": 1.0},  # 當天沒有行情
    ]
    assert apply_ex_rights(quotes, ex) == 1
    assert quotes.rows["3078"]["change"] == 0.55
    assert "change" not in quotes.rows["6488"]


def test_run_daily_fixes_change_on_ex_rights_day(monkeypatch, companies):  # noqa: F811
    code = companies[0]["code"]  # 上市第一檔；healthy() 的收盤價都是 10.0
    ex = [{"code": code, "trade_date": D2, "kind": "息", "prev_close": 10.6, "reference_price": 9.6, "value": 1.0}]
    set_sources(monkeypatch, healthy(), ex={"twse": lambda f, s, e: ex, "tpex": lambda f, s, e: []})
    db = FakeDb({})
    jobs.run_daily(make_ctx(db), snapshot=False)

    row = next(r for r in written(db, "daily_valuation") if r["code"] == code)
    assert row["change"] == 0.4  # 10.0 − 9.6
    assert written(db, "ex_rights") == ex
    status = [v for t, _, v in db.updates if t == "etl_runs"][-1]
    assert status["details"]["twse"]["ex_rights"] == 1


def test_run_daily_continues_when_ex_rights_fails(monkeypatch, companies):  # noqa: F811
    def boom(f, s, e):
        raise FetchError("HTTP 503")

    set_sources(monkeypatch, healthy(), ex={"twse": boom, "tpex": lambda f, s, e: []})
    db = FakeDb({})
    jobs.run_daily(make_ctx(db), snapshot=False)
    assert len(written(db, "daily_valuation")) > 0
    status = [v for t, _, v in db.updates if t == "etl_runs"][-1]
    assert status["status"] == "success"
    assert status["details"]["twse"]["ex_rights"] == "失敗"
