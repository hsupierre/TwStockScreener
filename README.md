# 台股選股 TwStockScreener

面向台灣投資人的**基本面選股平台**。可以用本益比、殖利率、ROE、營收成長、負債比等條件，篩選上市、上櫃股票。
只使用免費資料來源、部署在免費方案上，不需要付費 API。

> 本站資料僅供參考，不構成投資建議。

## 架構

```
GitHub Actions cron ──► Python ETL（etl/）──► Supabase Postgres ──► Next.js（Vercel）
   TWSE / TPEx OpenAPI      正規化、計算指標        screen_snapshot      瀏覽器端篩選
   MOPS 彙總報表            upsert                 RLS 只開放讀取       個股頁 ISR
                            └─ 完成後呼叫 /api/revalidate 讓快取失效
```

- **篩選在瀏覽器端進行**：每天只從 Supabase 讀一次快照（Next.js 快取），使用量增加也不會耗盡免費額度。
- **ETL 不放在 Next.js 裡**：Vercel Hobby 的 Function 最多執行 60 秒，cron 一天只能跑一次，不適合長時間的資料回補。

## 技術棧

| 層 | 技術 |
|---|---|
| 前端 | Next.js 16（App Router）、React 19、TypeScript（strict）、Tailwind CSS v4、shadcn/ui |
| 表格／圖表／URL 狀態 | TanStack Virtual（虛擬捲動）、Recharts（shadcn chart）、nuqs |
| 資料庫／認證 | Supabase（Postgres + RLS、Auth） |
| ETL | Python 3.12 |
| 測試 | Vitest + Testing Library、Playwright、pytest |
| 部署 | Vercel Hobby（非商業）、GitHub Actions |

## 資料夾結構

```
src/
  app/                 App Router 頁面、Route Handler、sitemap / robots
  components/
    ui/                shadcn/ui 元件（由 CLI 產生）
    layout/            頁首、頁尾
    screener/          選股器 UI（篩選面板、策略列、虛擬捲動表格、匯出）
    stock/             個股頁 UI（重點指標、營收與 EPS 圖表、季報表、股利表）
  lib/
    env.ts             環境變數 schema（zod）
    env.server.ts      伺服器專用環境變數（server-only）
    format.ts          數值格式化（千分位、%、億元）
    site.ts            網站設定、免責聲明、資料來源
    screener/          選股器的純函式：指標定義、篩選排序、策略模板、網址格式、CSV、資料過期判斷
    data/snapshot.ts   讀取快照（use cache + cacheTag，server-only）
    data/stock.ts      讀取個股資料（公司、快照、12 季財報、24 個月營收、股利）
    stock/compute.ts   個股頁的純函式：單季比率、營收序列、年度股利合計
    og-font.ts         OG 圖片用的中文字型子集（Google Fonts）
    supabase/          public（唯讀、可快取）、server（帶 session）、client（瀏覽器）、admin（service_role）
  types/database.ts    由 `npm run db:types` 產生，不要手動修改
tests/e2e/             Playwright E2E 測試
tests/db/              Supabase RLS 整合測試
scripts/               開發用腳本（型別產生）
etl/
  scripts/verify_sources.py   資料端點驗證腳本
  tests/                      pytest
  reports/                    驗證報告輸出
supabase/              migrations、seed（P1）
.github/workflows/     CI 與 ETL 排程
```

## 本機開發

需要 Node.js ≥ 20.9（建議使用 `.nvmrc` 指定的 24）、Python 3.12。

```bash
npm install
cp .env.example .env.local      # 依說明填入 Supabase 等設定（P0 不需要）
npm run dev                     # http://localhost:3000
```

### Supabase（第一次設定）

1. 在 [supabase.com](https://supabase.com) 建立免費專案。區域建議選 Northeast Asia (Tokyo)。
2. 到 **Project Settings → API Keys** 複製 publishable key 和 secret key（或舊版的 anon、service_role），**Project URL** 在 **Data API**。把這三個值填進 `.env.local`。
3. 確認可以連線：`python etl/scripts/check_supabase.py`
4. 連結專案並套用 schema：

```bash
npx supabase login
npx supabase link --project-ref <你的 project ref>
npm run db:push        # 套用 supabase/migrations/
npm run db:types       # 產生 src/types/database.ts
```

ETL：

```bash
cd etl
python -m venv .venv
.venv\Scripts\activate          # macOS / Linux：source .venv/bin/activate
pip install -e ".[dev]"
```

## 常用指令

| 指令 | 用途 |
|---|---|
| `npm run dev` | 啟動開發伺服器（Turbopack） |
| `npm run build` / `npm start` | 正式版 build 與啟動 |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript 型別檢查 |
| `npm run format` / `format:check` | Prettier 格式化與檢查 |
| `npm test` | Vitest 單元測試 |
| `npm run e2e` | Playwright E2E（會自動 build 並啟動；第一次執行前要跑 `npx playwright install chromium`） |
| `npm run check` | lint、typecheck、format、unit 一次跑完 |
| `npm run test:db` | 對 Supabase 專案跑 RLS／權限整合測試（需要 `.env.local`） |
| `npm run db:push` | 把新的 migration 套用到已連結的專案 |
| `npm run db:status` | 列出本機與遠端各自套用了哪些 migration（不需要 Docker） |
| `npm run db:types` | 重新產生資料庫 TypeScript 型別（schema 有變更時執行） |
| `python etl/scripts/check_supabase.py` | 檢查 `.env.local` 的 Supabase 設定與連線（不會印出 key） |
| `python etl/scripts/verify_sources.py` | 實測所有資料端點，輸出 `etl/reports/sources.md` |
| `cd etl && pytest` / `ruff check .` | ETL 測試與 lint |

## 資料來源

| 資料 | 上市（TWSE） | 上櫃（TPEx） |
|---|---|---|
| 公司基本資料 | `opendata/t187ap03_L` | `mopsfin_t187ap03_O` |
| 日行情 | `exchangeReport/STOCK_DAY_ALL` | `tpex_mainboard_daily_close_quotes` |
| 本益比／殖利率／淨值比 | `exchangeReport/BWIBBU_ALL` | `tpex_mainboard_peratio_analysis` |
| 月營收 | `opendata/t187ap05_L` | `mopsfin_t187ap05_O` |
| 綜合損益表 | `opendata/t187ap06_L_{ci,fh,basi,bd,ins,mim}` | `mopsfin_t187ap06_O_*` |
| 資產負債表 | `opendata/t187ap07_L_*` | `mopsfin_t187ap07_O_*` |
| 營益分析 | `opendata/t187ap17_L` | `mopsfin_187ap17_O` |
| 股利分派 | `opendata/t187ap45_L` | `mopsfin_t187ap39_O` |
| 歷史財報回補 | MOPS `ajax_t163sb04` 等彙總報表 | 同左（`TYPEK=otc`） |

處理資料時要注意：

- 日期是**民國年**格式（`1151019` = 2026-10-19，`11509` = 2026 年 9 月）。
- 季報數字是**年度累計值**，單季數字要用前後期相減算出；金額單位是**千元**。
- OpenAPI 只提供最新一期，歷史資料要從 MOPS 回補。
- 上櫃行情包含權證、債券等，要用代號規則過濾。
- 證交所與櫃買中心的資料開放**非商業使用**。商業化前請洽詢資訊授權。

## ETL（`etl/`）

純 Python，只依賴 httpx，透過 Supabase REST API 寫入（使用 service_role key）。

```
etl/tw_etl/
  sources/openapi.py     TWSE / TPEx OpenAPI：公司、行情、估值、最新月營收、官方營益分析
  sources/mops.py        MOPS：季報彙總表（損益、資產負債、現金流量）、月營收歷史、股利分派
  transform/financials.py  欄位對應（各產業格式）、年度累計 → 單季
  transform/snapshot.py    選股指標計算、寫入前合理性檢查
  load/supabase.py       分批 upsert、分頁讀取
  jobs.py                daily / monthly / quarterly / dividends / snapshot / backfill
  runs.py                etl_runs 執行紀錄、data_freshness
  verify.py              與官方「營益分析」交叉比對
```

| 指令（在 `etl/` 目錄） | 內容 | 排程（台灣時間） |
|---|---|---|
| `python -m tw_etl daily` | 公司基本資料、行情（含開高低）、估值，接著重算快照 | 週一至五 14:30～15:30 由 Vercel Cron 觸發（見下方），GitHub 排程 14:03、隔天 07:47 補抓當備援 |
| `python -m tw_etl monthly` | 最新月營收 | 每月 1–15 日 21:23 |
| `python -m tw_etl quarterly` | 去年與今年各季季報（MOPS） | 財報季（3、4、5、8、11 月）每天 22:33，其他月份每週日 22:33 |
| `python -m tw_etl dividends` | 去年與今年董事會決議的股利 | 每週六 22:43 |
| `python -m tw_etl snapshot` | 只重算快照 | — |
| `python -m tw_etl backfill` | 一次性歷史回補（季報 2023 起、營收 36 個月、股利 10 年、收盤行情 45 天） | 手動 |
| `python -m tw_etl verify-margins` | 用單季值重組累計毛利率、營益率，與官方營益分析比對 | 手動 |

所有指令都可以加 `--dry-run`，只抓取和計算，不寫入資料庫。

**每日行情的來源與備援**（`sources/quotes.py`）：

| 順序 | 來源 | 說明 |
|---|---|---|
| 1 | 證交所／櫃買中心**官網** JSON | 主要來源。與 OpenAPI 是同一份資料、定義相同，但通常較早更新 |
| 2 | 證交所／櫃買中心 **OpenAPI** | 備援 |
| 3 | **FinMind**（降級模式） | 前兩者都失敗時才使用。只補上一份快照中**市值前 300 大**的收盤價，因為免費版只能逐檔查詢 |

- 每個市場、每種資料（行情、估值）都會同時抓官網和 OpenAPI，取**日期最新、筆數合理**的那個；日期相同時優先用官網。
- 每筆資料的來源記在 `daily_valuation.source`；每次選擇的結果和各來源的狀態記在 `etl_runs.details`。
- 快照計算時，收盤價、本益比等欄位**各自取最近一筆有值的資料**。降級模式或某天缺少估值時，本益比會沿用前一天的數值，不會整個消失。
- 進入降級模式時，資料照樣寫入，但工作會以失敗（exit 3）結束，GitHub 會寄 Email 通知。
- Yahoo Finance 不採用：批次 API 需要 cookie 和 crumb，單檔查詢沒有本益比與淨值比，而且是非官方服務，條款禁止自動抓取。

設計重點：

- **單季值**：官方季報是年度累計值，所以 quarterly 每次都抓整年各季，再前後相減。缺少前一季累計值時，單季流量存 `NULL`，不會猜測。
- **合理性檢查**：寫入快照前會檢查筆數 ≥ 1,500、有收盤價的比例 ≥ 90%、有近四季 EPS 的比例 ≥ 70%，以及 2330 的數值是否合理。沒通過就讓工作失敗，並**保留線上舊快照**。
- **禮貌抓取**：MOPS 每次請求間隔 3 秒，其他網站 0.5 秒；遇到逾時或 5xx 會指數退避重試；MOPS 回應「查詢過於頻繁」時至少等 60 秒。
- **冪等**：所有寫入都是 upsert，重跑不會產生重複資料。

GitHub Actions（`.github/workflows/etl.yml`）需要設定以下項目：

- **Secrets**：`NEXT_PUBLIC_SUPABASE_URL`、`SUPABASE_SERVICE_ROLE_KEY`、`REVALIDATE_SECRET`
- **Variables**：`NEXT_PUBLIC_SITE_URL`

也可以在 Actions 頁面手動執行（workflow_dispatch），選擇要跑的工作並加上參數。

> - 排程刻意避開整點。GitHub 在整點負載高，實測延遲 2～4 小時，偶爾還會略過。daily 一天排兩次就是為了互相備援。
> - 公開 repo 連續 60 天沒有任何 commit 時，GitHub 會自動停用排程，屆時要到 Actions 頁面重新啟用。
> - 每次執行的結果（狀態、筆數、資料基準、重試次數）會寫入 Actions 的 Step Summary（需登入檢視），也會記錄在資料庫的 `etl_runs`。

## 選股器（`/screener`）

- **資料流**：`getSnapshot()` 用 `'use cache'`、`cacheTag('snapshot')`、`cacheLife('hours')` 讀取整份快照（約 2,000 列，分頁突破 Supabase 1,000 列的上限）。結果會放進頁面的靜態外殼，由 CDN 提供；每小時、或 ETL 通知時才重新讀取資料庫。
- **篩選在瀏覽器進行**：條件改變只做本機運算，用 shallow 模式更新網址，不會發出請求。
- **網址就是狀態**，例如 `/screener?dy=4~&roe=8~&pe=~15&m=twse&ind=半導體業&q=台積&s=dy.desc&cols=price,pe,dy`
  - 範圍寫成 `最小~最大`，任一邊都可以省略。每個指標的參數名稱定義在 `src/lib/screener/metrics.ts` 的 `param`。
  - `m` 是市場（`twse` 上市、`tpex` 上櫃），`ind` 是產業，`q` 是代號或名稱，`s` 是排序（`參數.asc|desc`），`cols` 是要顯示的欄位。
  - 預設值不會出現在網址上。
- **策略模板**定義在 `src/lib/screener/presets.ts`：存股、價值、成長、財務體質。
- **交易指標**：
  - 漲跌幅、成交量、成交金額、20 日均量。成交量以「張」（1,000 股）輸入和顯示。
  - **成交量和成交金額不含零股和鉅額交易**，跟一般看盤軟體（例如 Yahoo）一致。
    - 證交所公布的成交股數**含零股和鉅額交易**，所以上市股票要扣掉盤中零股（TWTC7U）、盤後零股（TWT53U）和鉅額交易（BFIAUU）。
      - 2915 在 2026-10-22：1,199,716 − 零股 9,676 − 40 = 1,190,000 股，也就是 1,190 張。
      - 1316 在 2026-10-22：5,653,649 − 零股 3,806 − 鉅額 4,655,843 = 994,000 股，跟 Yahoo 的 994 張一致。
      - 鉅額交易除了「單一證券」，還要加上「股票組合」的成分明細。例如 2330 在 2026-10-22：29,796,590 − 零股 4,889,590 − 鉅額（單一 2,136,000＋組合 21,000）= 22,750 張。
    - 櫃買中心公布的成交股數本來就**不含零股和鉅額交易**，不用扣。
    - 盤後定價交易仍然算在內（Yahoo 也一樣）；拍賣和標購沒有扣除，但很少發生。
    - `daily_valuation` 保留交易所公布的原始數字，零股和鉅額另外存在 `odd_*`、`block_*` 欄位，在計算快照時才相減。
  - 20 日均量需要至少 10 個交易日的資料。歷史行情用 `backfill --steps prices` 回補：上市用 MI_INDEX、上櫃用 otc，都可以指定日期查詢；證交所的 STOCK_DAY_ALL 會忽略日期參數，所以不能拿來回補。
- **缺值處理**：設了某個條件，但股票沒有這項資料時（例如金融業沒有毛利率），這檔股票會被排除；排序時缺值一律排在最後。
- **配色模式**：右上角「網站外觀」可選系統、亮色、暗色，選擇存在 localStorage。`<head>` 的內嵌腳本（`src/lib/theme.ts`）會在第一次繪製前套用 `.dark`，不會閃爍，頁面也能維持靜態產生。
- **資料過期提醒**：依各資料集的公告期限判斷（月營收 10 日前、季報 3/31、5/15、8/14、11/14，各留緩衝），在瀏覽器端計算，延遲時顯示警示。

## 部署（Vercel）

- 正式網址：https://tw-stock-screener-fawn.vercel.app
- 只部署 Next.js 網站。ETL 在 GitHub Actions 執行，因為 Vercel Hobby 的函式最長只能跑 60 秒。
- 函式區域用 `vercel.json` 指定為 `syd1`（雪梨），跟 Supabase（`ap-southeast-2`）放在同一區，資料庫查詢就不用跨洲。頁面本身由 Vercel 的全球 CDN 提供，台灣的使用者會從香港節點取得。
- Vercel 環境變數：`NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`、`REVALIDATE_SECRET`、`NEXT_PUBLIC_SITE_URL`。**不需要** service role key。
- GitHub（給 ETL 通知網站）：Secret `REVALIDATE_SECRET` 要跟 Vercel 上的一樣；Variable 設 `NEXT_PUBLIC_SITE_URL`。

## 快取更新與監控

- **`POST /api/revalidate`**：ETL 寫入快照後呼叫，用 `revalidateTag(tag, 'max')` 讓選股頁與個股頁在背景重新產生。
  - 必須帶 `Authorization: Bearer <REVALIDATE_SECRET>`，比對時使用 `timingSafeEqual`。
  - body 是 `{"tags": ["snapshot"]}`，只接受 `snapshot` 或 `stock:XXXX`。
  - 伺服器沒設定密鑰時回 503，不會放行。
  - 網站本身**不需要** service role key。
- **ETL 失敗時**（`etl/tests/test_snapshot_job.py` 有測試涵蓋）：
  1. 合理性檢查沒通過時，不寫入也不刪除 `screen_snapshot`，`data_freshness` 也不更新，網站繼續顯示上一份正確的資料。
  2. 失敗原因寫入 `etl_runs.error`，有完整的 traceback。
  3. GitHub Actions 會寄 Email 給 workflow 的擁有者。排程工作的通知對象是最後修改 cron 的人，可以在 GitHub 的 Settings → Notifications → Actions 調整。
  4. 選股頁依各資料集的公告期限，顯示「資料可能尚未更新」的提醒。
  5. revalidate 通知失敗不會讓 ETL 失敗，頁面最晚一小時後也會自動更新。
- **選股頁資料量**：
  - 快照用欄位式緊湊格式內嵌（`lib/screener/codec.ts`），HTML 從 1.4 MB 降到 0.36 MB。
  - 靜態外殼直接放市值前 30 檔的預覽，版面跟選股器相同，表格不用等 JavaScript 就會出現，搜尋引擎也看得到。

### 流量統計（Vercel Web Analytics）

- root layout 掛上 `@vercel/analytics/next` 的 `<Analytics />`。不使用 cookie，所以不需要 cookie 同意視窗；隱私權政策已寫明。
- 在 Vercel 專案的 **Analytics** 分頁按 **Enable** 才會開始收集資料。本機開發時只會把事件印在 console，不會送出。
- **排除自己的瀏覽**：在隱私權頁（`/privacy`）勾選「不要統計這個瀏覽器」，每個瀏覽器設定一次（存在 localStorage，由 `beforeSend` 過濾）。自動測試不用設定，Vercel 的程式本來就不統計 `navigator.webdriver` 的瀏覽器。測試：`src/components/layout/site-analytics.test.tsx`、`tests/e2e/analytics.spec.ts`。
- 個股頁會合併成 `/stocks/[code]` 一個 route，也看得到各檔的 path。
- Hobby 方案只有瀏覽量統計（每月 5 萬個事件）；自訂事件（例如「加入自選」的次數）要 Pro 方案。會員數改在 Supabase 查詢（見「會員功能」）。

## 每日 ETL 觸發（`/api/cron/daily-etl`）

- **為什麼不只靠 GitHub 排程**：GitHub 的 `schedule` 在負載高時會延遲好幾個小時，甚至整次略過。實測 23:17 的排程常到凌晨 4 點才跑，2026-11-02 14:03 那次則完全沒有執行。用 `workflow_dispatch` 觸發則幾乎會立刻開始。
- **做法**：Vercel Cron 在週一至五 UTC 06:30 呼叫這個路由。Hobby 方案的 Cron 會在指定的那個小時內執行，所以實際時間是台灣時間 14:30～15:30。路由會用 `GITHUB_ACTIONS_TOKEN` 觸發 `etl.yml` 的 daily。
- **不重複執行**：`data_freshness` 的 daily 已經是今天（台灣時間）的資料時，就略過不觸發。
- **權限**：跟健康檢查共用 `CRON_SECRET`、`GITHUB_ACTIONS_TOKEN`，也會順便檢查 workflow 是否被停用，被停用時先重新啟用。
- **資料時間**：這個時段盤後零股、鉅額交易可能還沒結束，成交量會先略為偏高，隔天 07:47 的補抓會以完整資料覆蓋。

## 每日健康檢查（`/api/cron/health`）

Vercel Cron 每天台灣時間 10:17 呼叫一次（`vercel.json`），跟 GitHub Actions 完全獨立：

1. **讓 Supabase 保持活躍**：每次都讀一次 `data_freshness`。就算 GitHub 排程停了，資料庫每天仍有活動，免費專案不會因為閒置 7 天被暫停。
2. **檢查 ETL 排程**（有設定 `GITHUB_ACTIONS_TOKEN` 時）：每天讀取一次 `etl.yml` 的狀態，這也順便驗證權杖還有效。
   - 被 GitHub 因為 60 天沒有活動而停用（`disabled_inactivity`）時，**立刻重新啟用**，資料不會出現空窗。
   - 每日 ETL 超過 72 小時沒有執行時，**觸發一次** `daily`，完成後會再呼叫 `/api/revalidate` 更新網站。72 小時的門檻用的是 ETL 的實際執行時間，所以週末（最長約 50 小時）和連假都不會誤判。
   - 你**手動停用**（`disabled_manually`）的排程會被尊重，不會自動重新啟用。
   - 權杖過期或權限不足時，回應裡的 `ok` 會是 `false`，`github.error` 會寫出原因。

Vercel 環境變數：

- `CRON_SECRET`：必填，至少 32 字元。
- `GITHUB_ACTIONS_TOKEN`：選填。fine-grained personal access token，**只授權這個 repo**，權限選 **Actions: Read and write**。沒有設定時只會保持 Supabase 活躍，不會自動修復。

手動測試：

```bash
curl -H "Authorization: Bearer <CRON_SECRET>" https://tw-stock-screener-fawn.vercel.app/api/cron/health
```

> 如果 Supabase 真的被暫停了，到 Supabase 後台按 Restore 即可。暫停期間不收費，資料也會保留。這裡刻意不用 Management API 自動恢復，因為那需要權限涵蓋整個帳號的權杖。

## ETF 專區（`/etfs`）

- **與選股分開**：ETF 沒有財報，放進選股、排行榜或產業頁會有大量空值。選股搜尋不到時，會提供到 ETF 專區搜尋的連結。
- **收錄範圍**：以新台幣交易的上市櫃 ETF（約 370 檔），不含外幣計價的 K、C 類。30 天沒有成交的視為下市，不列出。
- **類型**：依代號最後一碼分類（A 主動式、B／D 債券、L／R 槓桿反向、U 期貨、T 平衡）；沒有英文字母的歸在「股票與其他」。
- **近一年殖利率**：近一年每股配息 ÷ 收盤價，由 `etf_overview` 即時計算。沒有基金規模、費用率與成分股。
- **分割**：證交所 `TWTCAU`、櫃買中心 `etfSplitRslt` 公布恢復買賣參考價，寫入 `etf_splits`。`etf_prices` 保存成交當時的價格，由 `daily_prices` 在讀取時還原，所以分割後不用改寫歷史資料。
- **成交量**：與個股相同，扣除零股與鉅額交易。
- **回補**：`python -m tw_etl etf-history --days 370`，由新到舊，約 1 小時；已經有的日期會略過，中斷後可以重跑。
- **自選股**：ETF 與個股分成兩張表格，共用 200 檔上限。

## 首頁大盤指數

- 加權指數（證交所 `FMTQIK`）與櫃買指數（櫃買中心 `tradingIndex`）的收盤、漲跌、市場成交金額，以及近 3 個月走勢。是收盤資料，不是盤中即時指數，也都不含股利。
- daily 工作一併更新最近 10 天，失敗時保留前一次的資料。回補歷史：`python -m tw_etl index --months 12`，約 1 分鐘。
- 走勢圖是輕量 SVG（`src/components/home/sparkline.tsx`），不載入圖表套件。線條用中性色，紅綠只代表當日漲跌。

## 個股頁（`/stocks/[code]`）

- **靜態輸出**：`ensureStatic = 'navigation'`。build 時用 `generateStaticParams` 預先產生市值前 100 大；其他股票第一次被造訪時產生並存進快取，之後都是靜態頁。實測第一次約 0.7 秒，之後約 0.08 秒。
- **正確的 404**：沒預先產生的頁面，第一次請求會等整頁產生完才回應，所以不存在的代號能回傳 HTTP 404 加上 noindex，不會變成串流後才出錯的「軟 404」。
- **快取**：`getStockDetail()` 跟快照共用 `snapshot` 標籤，ETL 通知時兩者一起失效；另外每小時自動更新一次。
- **SEO**：
  - 每檔股票各有 title 和 description（內含股價、本益比、殖利率等數字），以及 canonical、Open Graph 和麵包屑 JSON-LD。
  - `sitemap.xml` 列出全部約 1,980 檔。
  - OG 圖片用中文字型子集產生（約 40 KB），可被 CDN 快取一天。
- **內容**：重點指標（與選股器使用相同的定義）、24 個月營收與年增率圖、12 季 EPS 圖與季報表（金額固定以億元顯示）、近 10 年股利、公司資料。
- **連結**：選股結果的股票名稱連到個股頁；個股頁的「同產業選股」會帶入產業條件，產業標籤與麵包屑連到產業頁。
- **同業比較**：
  - 六項指標在產業中的名次與中位數。本益比、股價淨值比由低到高排，其他由高到低。
  - 表格列出市值前後各 3 檔的同業。取「相近」而不是「前幾大」，每檔股票才會都被幾個同業連結到。
  - `getIndustryStocks()` 只查同產業、只取用得到的欄位。約 2,000 個個股頁各自產生時，不能都讀整份快照，會很耗 Supabase 流量。
- **日線圖（會員限定）**：
  - 日 K 線（紅漲綠跌）、5／20／60 日均線，下方是成交量，最多顯示近 120 個交易日。
  - 頁面本身維持靜態；登入後才在瀏覽器端讀取 `daily_prices`（`src/components/stock/daily-chart.tsx`）。
  - 資料庫只開放 `daily_valuation`、`daily_prices` 給登入會員（RLS），未登入時用 API 也讀不到。
  - 開高低從 2026-11 開始收集，之前的資料用 `backfill --steps prices --price-days 92` 回補約 3 個月。
  - **除權息日**：K 棒上方標示「息／權／權息」，提示框顯示權息值與參考價。K 線用的是未還原的成交價，所以除權息日會有缺口。
- **除權息日的漲跌**：證交所在除權息日把漲跌填 0（符號 X），櫃買中心填文字。ETL 另外抓除權除息計算結果表（上市 `TWT49U`、上櫃 `bulletin/exDailyQ`，都可以查日期區間），把漲跌改成「收盤 − 除權息參考價」，快照的漲跌幅也跟著正確。抓取失敗只記錄警告，不影響其他資料。

## 排行榜（`/rankings`）

- **目的**：帶來搜尋流量（例如「高殖利率股票排行」），每個排行都有固定網址，並列入 `sitemap.xml`。
- **11 個排行**，定義在 `src/lib/rankings.ts`：高殖利率、低本益比、低股價淨值比、月營收年增、營收連續成長、EPS 成長、高 ROE、市值、今日漲幅、跌幅、成交量。
- **跟選股器共用條件**：篩選用 `applyFilters`，同分時依市值排序，取前 50 名。每頁都有「在選股器中調整條件」，會帶入完全相同的條件。
- **排除極端值**：
  - 大部分排行只列市值 50 億以上的公司。
  - 殖利率超過 30% 不列入：例如 5314 的交易所公布值是 167.74%，實際現金殖利率只有約 1%。
  - 營收、EPS 年增超過 500% 不列入：多半是去年基期接近 0。
- **沒有做「連續配息年數」排行**：股利資料只回補 10 年，過半數公司並列 10 年，排行沒有意義。
- **靜態輸出**：跟個股頁一樣（`ensureStatic`、`generateStaticParams`），不存在的排行回 404，並附上 ItemList 結構化資料。

## 產業頁（`/industries`）

- **目的**：讓每個個股頁都有站內連結。2026-12 的 Search Console 顯示約 2,000 頁「已找到 - 目前尚未建立索引」，而當時從首頁、選股頁、排行榜只連得到 388 檔，其餘只出現在 sitemap。
- **總覽**列出各產業的檔數與指標中位數；**產業頁**（例如 `/industries/semiconductor`）依市值列出該產業所有股票，並可在選股器中打開。
- **用中位數而不是平均**：少數極端值（例如本益比上千倍）不會影響結果。
- **網址**定義在 `src/lib/industries.ts`，產業名稱要與 `etl/tw_etl/industry.py` 一致，單元測試會檢查有沒有遺漏。
- **標準網址（canonical）**：`/screener` 的篩選條件都在查詢字串，一律指向不帶條件的 `/screener`；首頁也有設定。

## 會員功能（P6）

- **登入**：只提供 Google 登入（Supabase Auth、PKCE）。Email 登入和通知都需要自有網域才能寄信，之後再加。
- **自選股**（`/watchlist`）：
  - 選股結果每一列和個股頁都有 ☆，可以加入或移除。
  - 自選股頁沿用選股器的表格，可以排序、選欄位、匯出 CSV。
  - 每人最多 200 檔。
- **我的策略**（`/strategies`）：
  - 選股器的「我的策略」選單可以儲存目前的條件，存的是網址上的查詢字串，所以篩選、排序、欄位都會一起保留。也可以從這個選單直接套用。
  - 管理頁可以看條件摘要、重新命名、刪除。
  - 每人最多 50 個。
- **我的持倉**（`/portfolio`，P7a）：
  - 只記錄買賣，持股、均價、損益都由 `src/lib/portfolio/compute.ts` 從交易紀錄計算，資料庫不存計算結果。
  - 成本用移動平均法，含買進手續費。未實現損益會先扣掉預估的賣出手續費與證交稅。
  - 現價是每日收盤價，不是即時報價；「當日損益」是最近一個交易日的損益。
  - 手續費 0.1425%，可以設定折扣與最低手續費。證交稅率在 `src/lib/portfolio/fees.ts`：個股 0.3%、ETF 0.1%，債券 ETF 依賣出日期判斷是否停徵。每一筆都可以手動修改。
  - 賣出超過持有股數會擋下；修改、刪除舊的買進造成股數不足也一樣。
  - **股利**（P7c，`src/lib/portfolio/dividends.ts`）：
    - 依 `ex_rights` 和除權息日前的持股試算，列在「待確認股利」，會員確認後才寫入 `portfolio_dividends`。現金與配股都是 0 代表略過，不再提示。
    - 金額是「股數 × 每股股利」，沒有扣匯費與二代健保補充保費（ETF 只有部分配息要計費，無法準確試算），由會員改成實際入帳金額。
    - 現金股利不影響均價，另外計算含息報酬率與含息總損益；部分賣出時，目前持股的股利依比例減少。
    - 配股在除權日加入持股，成本為 0，均價會下降。股票分割增加的股數，用 0 元的買進記錄。
    - 紀錄會保存當時的持股；之後修改交易造成持股不同時，畫面會提示。
  - **匯入與匯出**（P7d，`src/lib/portfolio/csv.ts`、`import-plan.ts`）：
    - 可以選 CSV 檔（UTF-8、Big5、UTF-16），或貼上從 Excel、券商網頁複製的表格。只在瀏覽器解析，預覽確認後才一次寫入，全部成功或全部失敗。
    - 自動尋找標題列並辨識各券商常見的欄位名稱；日期支援民國年，會補回 Excel 去掉的開頭 0（50 → 0050）。沒有手續費、證交稅時依設定試算。
    - 代號、買賣、日期、股數、成交價都相同的視為重複，預設略過，所以同一個檔案可以重複匯入。
    - 某檔股票賣超時，整檔不匯入並說明原因，其他股票照常匯入。
    - ETF 分割前就持有的，依 `etf_splits` 補上一筆 0 元買進；反分割只提醒。不支援融資融券、減資與面額變更。
    - 匯出的交易紀錄可以直接再匯入；不含股利紀錄。
  - **資產走勢**（P7e，`src/lib/portfolio/history.ts`）：
    - 每個交易日的持股總值與成本，以及和大盤比較的累積報酬率。在瀏覽器端計算，規則與持倉共用同一套帳本（`createLedger`）。
    - 報酬率用時間加權：每天的倍數＝（收盤市值＋賣出所得＋股利）÷（前一天市值＋買進支出），逐日相乘，所以加碼或賣出不影響。已入帳的股利才會計入。
    - 大盤用證交所的「發行量加權股價報酬指數」（`MFI94U`，含現金股利），存在 `market_indices.return_close`。
    - 歷史收盤價由 `portfolio_closes()` 一次取得，是成交當時的價格，沒有還原分割。資料從 2025-12-26 開始，之後每天累積，最多保留 3 年。
  - 每人最多 2,000 筆交易。
  - 支援新台幣計價的 ETF（代號結尾 K、C 的外幣類別不收）。ETF 只存在 `etfs` 表，不會出現在選股器、產業頁、排行榜與 sitemap。
- **帳號設定**（`/account`）：可以刪除帳號，自選股、策略和交易紀錄會一起刪除。另有 `/privacy` 隱私權政策頁。

### 架構：登入狀態只在瀏覽器端處理

- **不使用 proxy（舊稱 middleware）**：如果用 proxy 在伺服器端刷新 session，每次瀏覽都要多跑一次 Vercel Function，個股頁也不能再直接從 CDN 提供。
- **頁面維持靜態**：所有頁面（包括會員頁）都是靜態的。登入狀態、自選股、策略都由瀏覽器端的 Supabase client 讀寫，相關程式在 `src/lib/auth/session.ts` 和 `src/lib/member/`。
- **安全性由 RLS 負責**：每張會員資料表都限定 `user_id = auth.uid()`，`user_id` 由資料庫自動帶入，而且不能修改。數量上限由 trigger 檢查。
- **伺服器只處理一件事**：`/auth/callback` 用網址上的登入碼換取 session，寫入 cookie 後導回原頁面。`next` 參數只接受站內路徑（`src/lib/auth/redirect.ts`）。
- **刪除帳號**：用 `security definer` 的 `delete_my_account()` 函式，只能刪除呼叫者自己，所以網站伺服器不需要 service_role key。

### 第一次設定（Google 登入）

1. **Google Cloud Console**
   - 建立專案，在「OAuth 同意畫面」選擇「外部」，填寫應用程式名稱、支援 Email，範圍只要 `email`、`profile`、`openid`。
   - 填好後按「發布應用程式」，否則只有測試使用者能登入。
   - 在「憑證」建立 OAuth 用戶端 ID（網頁應用程式）。「已授權的重新導向 URI」填：`https://<project-ref>.supabase.co/auth/v1/callback`。
2. **Supabase → Authentication → Sign In / Providers → Google**：開啟，填入 Client ID 和 Client Secret。
3. **Supabase → Authentication → URL Configuration**
   - Site URL：正式網址。
   - Redirect URLs：`https://<正式網址>/**` 和 `http://localhost:3000/**`。因為 callback 會帶 `?next=`，所以要用 `**` 萬用字元。
4. **Email provider 保持開啟**：自動化測試會用 service_role 建立 Email＋密碼的測試帳號。網站上沒有 Email 登入的入口。保持「Confirm email」開啟，未驗證的註冊就無法登入。

## 資料庫

Schema 放在 `supabase/migrations/`。**不要在 Dashboard 直接改表**，所有變更都要寫成新的 migration。

| 資料表 | 內容 | 權限 |
|---|---|---|
| `companies` | 公司基本資料、市場別、產業、財報格式 | 公開唯讀 |
| `daily_valuation` | 每日開高低收、成交量、本益比、殖利率、股價淨值比 | 只有登入會員能讀 |
| `daily_prices`（view） | 日 K 線圖用，成交量已扣零股與鉅額，附除權息欄位 | 只有登入會員能讀 |
| `ex_rights` | 個股與 ETF 的除權息（類別、前一日收盤、參考價、權息值、每股現金、每千股配股），2016 年起 | ETF 公開；個股只有登入會員能讀 |
| `market_indices` | 加權指數與櫃買指數的每日收盤、漲跌點數、市場成交金額 | 公開唯讀 |
| `monthly_revenue` | 月營收、月增率、年增率、累計 | 公開唯讀 |
| `financials_quarterly` | 季報（損益與現金流為單季值、資產負債為期末值） | 公開唯讀 |
| `dividends` | 股利分派 | 公開唯讀 |
| `screen_snapshot` | 選股快照，每檔一列，由 ETL 整批重算 | 公開唯讀 |
| `data_freshness` | 各資料集最後更新時間 | 公開唯讀 |
| `etl_runs` | ETL 執行紀錄 | 只有 service_role |
| `watchlist_items` | 會員的自選股（每人最多 200 檔） | 只有本人（RLS） |
| `saved_screens` | 會員儲存的選股條件（每人最多 50 個） | 只有本人（RLS） |
| `etfs` | ETF 最新行情（daily 一併更新，也可以單獨執行 `python -m tw_etl etf`） | 公開唯讀 |
| `etf_prices` | ETF 每日行情（成交當時的價格） | 只有登入會員能讀 |
| `etf_splits` | ETF 分割、反分割的參考價與比例，2016 年起 | 公開唯讀 |
| `etf_overview`（view） | ETF 列表：最新行情、近一年配息與殖利率（已還原分割） | 公開唯讀 |
| `security_quotes`（view） | 個股與 ETF 的最新收盤價，持倉頁與搜尋股票用 | 只有登入會員能讀 |
| `portfolio_transactions` | 會員的買賣紀錄（每人最多 2,000 筆） | 只有本人（RLS） |
| `portfolio_dividends` | 會員確認入帳的股利（每人最多 2,000 筆） | 只有本人（RLS） |
| `portfolio_settings` | 會員的手續費折扣與最低手續費 | 只有本人（RLS） |

慣例：

- 金額單位是**元**。
- 比率存成**百分比數字**，例如 `12.34` 代表 12.34%。
- 沒有資料就存 `NULL`，不要存 0。例如金融業沒有毛利率。

權限有兩層：

- RLS 只開放 SELECT policy。
- 另外撤銷 anon／authenticated 的寫入權限。之後新增的資料表，預設也不開放給這兩個角色。

> Supabase API 預設每次最多回傳 1,000 列（`max_rows`），讀取完整快照（約 1,800 列）時要用 `.range()` 分頁。

## 開發進度

- [x] **P0** 資料端點驗證、專案骨架、CI
- [x] **P1** Supabase schema、migrations、RLS
- [x] **P2** ETL 與排程
- [x] **P3** 選股器
- [x] **P4** 個股頁與 SEO
- [x] **P5** 部署與監控
- [x] **P6a** 會員：Google 登入、自選股、我的策略、刪除帳號
- [ ] **P6b** Email 通知（需要自有網域與 Resend）
- [x] **P7a** 我的持倉：交易紀錄、損益計算、手續費設定，支援 ETF（原規劃的 P7b）
- [x] **P7c** 股利入帳與含息報酬
- [x] **P8** ETF 專區，自選股支援 ETF
- [x] **P7d** 交易紀錄 CSV 匯入匯出
- [x] **P7e** 資產走勢圖，與大盤報酬指數比較

## 測試方法

### P0

1. `python etl/scripts/verify_sources.py`：應顯示 19/19 成功，並產生 `etl/reports/sources.md`。
2. `npm run check`：lint、型別、格式、單元測試全部通過。
3. `npm run e2e`：首頁、404、安全性標頭的 E2E 測試通過（桌面與手機兩種裝置）。
4. `cd etl && pytest && ruff check .`：通過。
5. 推上 GitHub 後，CI 的 web、e2e、etl 三個 job 都是綠燈。

### P1

1. `python etl/scripts/check_supabase.py`：URL、公開 key、機密 key 三項都顯示 ✅。
2. `npm run db:push`：顯示 `Remote database is up to date`，代表 migrations 都已經套用。
3. `npm run db:status`：3 個 migration 在 Local 和 Remote 兩欄都有出現，代表兩邊一致。
   （`supabase db diff` 需要 Docker 建立 shadow database，本專案不使用。）
4. `npm run test:db`：15 個測試通過，包括：
   - anon 可以讀 7 張公開表
   - anon 不能新增、修改、刪除（`42501`）
   - anon 讀不到 `etl_runs`
   - service_role 可以寫入
   - 格式錯誤的代號會被 check constraint 擋下
5. `npm run db:types` 之後執行 `git diff src/types/database.ts`：沒有差異，代表型別和 schema 同步。
6. `npm run check && npm run build`：通過。

### P2

在 `etl/` 目錄執行：

1. `pytest`：單元測試全部通過。涵蓋民國日期、千元換算、HTML 解析容錯、各產業財報欄位對應、累計轉單季、TTM、ROE、連續成長、股利、合理性檢查。
2. `ruff check . && ruff format --check .`：通過。
3. `python -m tw_etl daily --dry-run`：抓到約 1,980 家公司、約 1,980 筆行情估值。資料庫還沒有季報時，快照會被合理性檢查擋下（這是預期行為）。
4. `python -m tw_etl backfill`：完成後在 Supabase 的 SQL Editor 執行：
   ```sql
   select status, job, rows_written, finished_at from etl_runs order by id desc limit 10;
   select count(*) from screen_snapshot;              -- 約 1,900
   select * from screen_snapshot where code in ('2330', '2881', '6488');
   ```
5. `python -m tw_etl verify-margins`：重組的累計毛利率、營益率，與官方「營益分析」比對，不一致比例 ≤ 1%。
6. 抽查 2330 的單季 EPS、ROE、月營收年增率，跟公開資訊觀測站的數字一致。

### P3

1. `npm test`：59 個單元與元件測試通過。涵蓋：
   - 篩選（含邊界、缺值、單位換算）、排序（缺值排最後、結果穩定）
   - 網址格式的解析與序列化、策略模板、CSV（BOM、跳脫）、資料過期判斷
   - 選股器元件：從網址還原、套用模板、即時輸入、表頭排序、空結果
2. `npm run e2e`：桌面與手機各 8 項，使用真實快照。流程是「套用存股模板 → 改用 ROE 排序 → 匯出 CSV（筆數一致）→ 用同一個網址重新開啟，結果相同」，另外還測搜尋、範圍條件、全部清除、首頁策略卡片，以及手機版沒有整頁橫向捲動。
3. 手動測試：`npm run dev` 後開啟 http://localhost:3000/screener ，套用任一模板、調整條件、複製網址到無痕視窗開啟，結果應該一樣。
4. CI 需要在 GitHub Secrets 設定 `NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`，build 時會預先渲染 `/screener`。

### P4

1. `npm test`：65 個測試通過，新增個股頁計算函式的測試：單季比率、金融業不適用、營收序列、季配息加總。
2. `npm run e2e`：30 項通過（桌面與手機各 15 項）。新增的項目：
   - 個股頁各區塊、title、canonical、description、og:image、JSON-LD
   - 不存在或格式錯誤的代號回傳 404，並且只有一個 noindex
   - 從選股結果點進個股頁、同產業選股
   - sitemap 至少 1,500 個個股網址、robots.txt
   - OG 圖片是 PNG，且帶有 CDN 快取標頭
3. 狀態碼手動驗證（`npm run build && npm start`）：
   ```bash
   curl -s -o /dev/null -w "%{http_code}
" http://localhost:3000/stocks/2330   # 200
   curl -s -o /dev/null -w "%{http_code}
" http://localhost:3000/stocks/9999   # 404
   ```
4. Lighthouse（本機正式版）：
   - 個股頁：SEO 100、無障礙 100、最佳做法 100、效能 85
   - 選股頁：SEO 100、無障礙 100、最佳做法 100、效能 76

### P5

在正式環境（https://tw-stock-screener-fawn.vercel.app ）驗證：

1. **狀態碼與快取**
   - 首頁、選股頁、預先產生的個股頁直接由 CDN 提供（HIT），約 0.1 秒。
   - 沒預先產生的個股頁，第一次開啟約 0.7～1.2 秒，之後都是 HIT。
   - `/stocks/9999` 回傳 404。
2. **函式區域**：任何會執行函式的請求，回應標頭 `x-vercel-id` 都應該是 `…::syd1::…`。
3. **正式網址**：sitemap、canonical、og:image、robots.txt 都使用正式網址。
4. **快取更新**：在 GitHub Actions 手動執行 ETL `snapshot`。完成後，選股頁 HTML 裡的 `data_freshness` 快照時間，應該要等於 `etl_runs` 最新一筆的 `finished_at`。實測：06:29:29 那次 ETL 完成後，頁面在幾秒內更新。
5. **revalidate 端點**：
   - 不帶密鑰回 401。
   - 帶正確密鑰回 200，之後選股頁先回應 STALE（背景重新產生中），約 10 秒後回到 HIT。
6. **ETL 失敗**：`etl/tests/test_snapshot_job.py` 驗證失敗時不寫入、不刪除快照。GitHub Actions 失敗時會寄 Email 給 repo 擁有者。
7. **正式環境 Lighthouse**：

   | 頁面 | 手機效能 | 桌機效能 | 無障礙／最佳做法／SEO |
   |---|---|---|---|
   | 首頁 | 94 | 100 | 100／100／100 |
   | 選股 | 88 | 100 | 100／100／100 |
   | 個股 | 87～89 | 100 | 100／100／100 |

### P6

1. **單元測試**（`npm test`）：瀏覽器端的 Supabase client 會換成記憶體版（`src/test/fake-supabase.ts`），不需要網路。涵蓋：
   - 登入狀態、登出。
   - 自選股的樂觀更新、失敗還原、數量上限。
   - 我的策略的新增、改名、刪除。
   - `next` 參數防止 open redirect。
   - `/auth/callback` 的成功和各種失敗。
2. **RLS 整合測試**（`npm run test:db`，`tests/db/members.test.ts`）：對真實的 Supabase 建立兩個測試帳號 A、B，驗證：
   - A 和 B 互相看不到、改不到、刪不到對方的資料。
   - 不能偽造 `user_id`。
   - 匿名使用者無法存取。
   - 數量上限和長度限制有效。
   - `delete_my_account()` 只刪除自己，資料會一起刪除。
3. **E2E**（`npm run e2e`，`tests/e2e/member.spec.ts`）：
   - 先用 service_role 建立測試帳號，在 Node 端登入取得 session cookie，再放進瀏覽器。
   - 實際操作：加入自選 → 自選股頁 → 移除；儲存策略 → 套用 → 刪除；登出；刪除帳號。
   - 測試結束後會刪除測試帳號。
4. **手動測試**（正式網站）：
   - 用自己的 Google 帳號登入，確認頭像選單、自選股、我的策略都正常。
   - 換一台裝置登入，確認資料同步。

### P7a

1. **單元測試**（`npm test`）：
   - `src/lib/portfolio/`：分批買進、部分賣出、出清後再買、同一天的順序、配股、賣超、最低手續費、浮點誤差、各類證交稅率、當日損益。
   - `src/lib/member/portfolio.test.ts`：新增、修改、刪除、擋下賣超、超過 1,000 筆的分頁讀取。
   - `src/components/portfolio/`：表單試算、搜尋股票、手續費設定。
2. **ETL**（`cd etl && pytest`）：`tests/test_etf.py`，包含排除外幣類別、除息日漲跌、單一市場失敗。
3. **RLS 整合測試**（`npm run test:db`）：A 會員讀不到、改不到 B 會員的交易；不存在的代號、未來日期、負數會被拒絕。
4. **E2E**（`npm run e2e`，`tests/e2e/portfolio.spec.ts`）：從個股頁記錄買進 → 持倉頁核對損益 → 賣出 → 修改 → 刪除。

### P7c

1. **單元測試**（`npm test`）：`src/lib/portfolio/dividends.test.ts`（除權息日前後買賣、配股影響後續持股、含息報酬率、除權息日的當日損益）、`src/components/portfolio/`（全部入帳、修改、略過、刪除）。
2. **ETL**（`cd etl && pytest`）：`tests/test_ex_rights.py`，包含證交所明細的配股數反推、單檔失敗時繼續、逐月回補。
3. **除權息歷史**：`python -m tw_etl ex-rights --from-year 2016`，約 1 小時，可以中斷後重跑（證交所的配股要逐檔查明細）。平常由 daily 更新。
4. **RLS 整合測試**（`npm run test:db`）與 **E2E**（`npm run e2e`）：入帳台積電的股利並核對金額。

### P8 ETF 專區

1. **單元測試**：`src/lib/etf.test.ts`（分類、排序、分割前配息換算）、`src/components/etf/etf-list.test.tsx`；ETL 的 `tests/test_etf.py`（分割比例、零股與鉅額扣除、回補可續跑）。
2. **資料**：0050 在 2025-06-18 以 1 拆 4 恢復買賣，`/etfs/0050` 的年度合計應該把之前的配息除以 4，K 線在分割日沒有缺口。
3. **RLS**（`npm run test:db`）：未登入能讀 ETF 列表與配息，不能讀每日行情；會員可以把 ETF 加入自選股。
4. **E2E**：`tests/e2e/etf.spec.ts`，從選股頁的提示連到 ETF 專區、K 線圖與自選股。

### P7d CSV 匯入匯出

1. **單元測試**：`src/lib/csv.test.ts`（編碼、引號）、`src/lib/portfolio/csv.test.ts`（券商格式、民國年、匯出後再匯入）、`src/lib/portfolio/import-plan.test.ts`（重複、賣超、同一天順序、ETF 分割）、`src/components/portfolio/import-dialog.test.tsx`。
2. **E2E**：`tests/e2e/portfolio.spec.ts`，匯入 Big5 檔案 → 補上 0050 的分割 → 匯出 → 再匯入時全部略過。
3. **手動**：下載範本，填入幾筆交易後匯入，核對持股與均價。

### P7e 資產走勢

1. **單元測試**：`src/lib/portfolio/history.test.ts`（加碼、賣出、費用、除息、配股、ETF 分割、假日交易、下市）、`src/components/portfolio/history-section.test.tsx`；ETL 的 `tests/test_indices.py`（報酬指數）。
2. **資料**：`python -m tw_etl backfill --steps prices --price-days 369 --missing-only` 回補個股收盤價（約 1 小時，可以中斷後重跑），`python -m tw_etl index --months 13` 回補報酬指數。
3. **RLS**（`npm run test:db`）：未登入不能呼叫 `portfolio_closes()`。
4. **E2E**：`tests/e2e/portfolio.spec.ts`，走勢圖最後一天的市值要和總市值相同。
