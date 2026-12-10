# TradeLog

A simple, private trading journal with one job: show you whether your process actually has an edge. Log every trade, track your funded prop-firm account, see where risk and discipline leak money, and fix the biggest issue first.

P&L calendar, funded-account rules and journal, risk rules, R-multiples, discipline score, setup-level stats and a news/notes log. Plain HTML, CSS and JavaScript — no build step, no backend, no tracking.

**Live app:** <https://riyanxx960-ops.github.io/trading-journal/>

## What is inside

- **Dashboard** — a big net P&L headline, equity curve, win rate, profit factor, expectancy, average win/loss, a trading-skills radar and a weekday breakdown.
- **P&L calendar** — every trading day tinted green or red with its net P&L and trade count. Click a day to review it or add a trade for that date.
- **Trades** — search and filter by month, side or result; add, edit and delete trades; stop-loss, target and plan flags. Each trade can store a news/context line and a notes/lesson.
- **Chart** — a journal-first candle chart with volume, 5m–1D timeframes, drawing tools, a trade X-ray and a replay lab for paper trading.
- **Funded accounts** — track prop-firm accounts by size, phase, profit target, daily loss and max drawdown rules. Link trades so equity, target progress and loss buffers update automatically, and keep a dated journal for each account.
- **News & notes** — a dated log for market events, watchlist ideas and reminders, with an impact tag, source and optional link.
- **Journal details** — the latest news, context and lessons from your trades, shown at the bottom of the dashboard.
- **Two glass themes** — **White** with a purple accent and **Red** with an Apple-style red accent. Both use frosted, iOS/macOS-style translucent surfaces. Switch from the top bar or **Settings → Preferences → Theme**; the choice is saved per account and the last theme is remembered on the login screen.
- **Edge report** — risk health, discipline score, over-risk and daily-loss breaches, overtrading, R-multiple distribution, setup edge and a plain-language rulebook.
- **Local accounts** — separate profiles on the same browser, each with its own journal.
- **Backups** — JSON v3 and CSV export; JSON import replaces the current journal and restores risk settings, trades, news notes and funded accounts.

## Accounts and privacy

This is a static site. There is no server, cloud database or email service.

- Accounts, trades, news notes and funded-account journals live in **this browser's localStorage**, on this device only.
- Passwords are salted and hashed with PBKDF2-SHA256 when the browser supports it, with a fallback hash otherwise. The raw password is never stored.
- The login session is saved locally so a refresh keeps you signed in. **Log out** removes the session.
- There is **no sync** across browsers, devices or profiles, and **no email password reset**. Export a JSON backup before clearing site data.
- Local hashing is not cloud-grade account security. Anyone who can inspect your unlocked browser profile can read the stored journal. Use your OS lock screen and a separate browser profile on shared machines.

Treat the login as a profile lock, not as bank security.

## Risk model

Set these in **Settings → Risk rules**:

| Setting | Meaning |
| --- | --- |
| Starting capital | Baseline for all risk percentages |
| Max risk / trade | Maximum risk per trade as a % of equity |
| Max daily loss | Stop trading after this % of starting capital is lost in a day |
| Max trades / day | Hard limit, not a target |

Formulas used across the app:

- **Risk amount** = `|entry − stop| × quantity`
- **Risk %** = `risk amount ÷ equity before the trade` (starting capital + P&L of earlier trades)
- **R multiple** = `net P&L ÷ risk amount`
- **Risk cap** = `max risk % × equity before entry`
- **Daily loss cap** = `max daily loss % × starting capital` (fixed baseline)
- **Discipline score** = average of the checks that have data: stop coverage, risk compliance, plan adherence, revenge-free rate

A trade without a stop-loss has no measurable risk, so it counts against stop coverage. The Edge report shows the largest risk taken, the number of breaches and the money lost on broken rules.

## Funded accounts

The **Funded** view is a manual prop-firm tracker. Add each account with its size, phase, start date, profit target, daily loss limit, max overall loss, profit split (%) and drawdown type.

Link a trade to an account with the **Funded account** field in the trade form. Linked trades are what drive the numbers:

- **Equity** = account size + net P&L of all linked trades
- **Net P&L** = equity − account size
- **Profit target progress** = `net P&L ÷ (size × profit target %)`, clamped to 0–100%
- **Daily loss used** = `max(0, −today's net P&L)`, compared with `size × max daily loss %`
- **Max drawdown used** = loss from the base, where base is account size for **static** drawdown or peak equity for **trailing**, compared with `size × max overall loss %`
- **Estimated payout** = `max(0, net P&L) × profit split %`

Status is automatic: **Breached** when daily or overall loss used exceeds its limit, **Target hit** when net P&L reaches the profit target, **At risk** when either buffer is down to 25% or less, otherwise **Active**. The account journal is manual — use it for daily reviews, plans, mistakes, firm rules and payout updates.

Deleting an account deletes its journal entries and unlinks its trades; the trades themselves stay in the journal.

## Chart

Open **Chart** in the sidebar. It is a journal-first chart, not a market-data terminal: your own trades sit on price, and a replay lab lets you practise on the same candles.

- **Candles + volume** — 5m, 15m, 1H, 4H and 1D. Demo series cover NSE stocks and indices, crypto and FX; they are deterministic simulations, not live quotes. Scroll to zoom, drag to pan, double-click to reset. The footer shows the timeframe and the last visible bar.
- **Symbols** — search the demo list or import your own OHLC CSV. The chosen symbol and timeframe are remembered in this browser.
- **Drawings** — trend line, horizontal level, supply/demand zone and Fibonacci retracement, plus undo and clear. Drawings use a blue accent in both themes and are stored per account and symbol (`tradelog.chart.draw.v1.<account>`).
- **Trade X-ray** — every journal trade on the current symbol is matched and marked. Markers use the saved `createdAt` time when it falls inside the session, otherwise the first candle of the journal date. Click an X-ray row or a marker to focus that date and show entry, stop and target boxes, R multiple and net P&L. The **Show** toggle hides overlays; **Open in journal** jumps to the trade form.
- **Replay lab** — press **Replay** to hide the future and step bar by bar (`←` / `→` or the buttons, space to play/pause, Esc to exit). The ticket sizes the position from **Settings → Risk rules** (`capital × max risk % ÷ stop distance`). A bar that touches both stop and target resolves as a stop first. Close at market or let the lab auto-close, then **Log to journal** opens the trade form prefilled; it is only marked as logged once you save.

Chart preferences (`tradelog.chart.prefs.v1`) and imported series (`tradelog.chart.imports.v1`) live in localStorage and are not included in the JSON backup.

### Chart CSV import

Use a header row. Required columns: `time, open, high, low, close`; `volume` is optional. Time accepts ISO dates/times, `YYYY-MM-DD HH:MM:SS`, Unix seconds or milliseconds. The import infers the native timeframe from the median gap and disables timeframes lower than the data. Up to 20,000 bars are kept, and the file name becomes the symbol.

```csv
time,open,high,low,close,volume
2026-12-01 09:15:00,2950.00,2962.40,2944.10,2958.20,184200
2026-12-01 09:20:00,2958.20,2968.00,2955.60,2966.10,132800
```

## Run locally

From this folder:

```bash
python3 -m http.server 8765
```

Then open <http://localhost:8765>. A local server gives storage a stable origin; some browsers treat `file://` pages as temporary.

## Deploy on GitHub Pages

1. Push this folder to a GitHub repository.
2. Open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, branch **main**, folder **/ (root)**.
4. Save and wait for the URL: `https://<user>.github.io/<repo>/`.

The journal is then saved per-browser on that address. Export a backup before clearing site data or switching devices.

## Backup format (v3)

```json
{
  "app": "TradeLog",
  "version": 3,
  "settings": {
    "name": "Your name",
    "currency": "INR",
    "theme": "white",
    "capital": 100000,
    "maxRiskPct": 1,
    "maxDailyLossPct": 3,
    "maxTradesPerDay": 3
  },
  "trades": [
    {
      "id": "t_abc123",
      "date": "2026-12-07",
      "symbol": "RELIANCE",
      "side": "long",
      "qty": 25,
      "entry": 2950,
      "exit": 2984.5,
      "fees": 32,
      "stop": 2920,
      "target": 3010,
      "followedPlan": true,
      "noRevenge": true,
      "fundedId": "fa_abc123",
      "setup": "Breakout",
      "news": "Sector rallied after the opening range broke.",
      "notes": "Held above VWAP.",
      "createdAt": "2026-12-07T04:00:00.000Z",
      "updatedAt": "2026-12-07T04:00:00.000Z"
    }
  ],
  "news": [
    {
      "id": "n_abc123",
      "date": "2026-12-07",
      "title": "RBI holds repo rate; banks stay in focus",
      "impact": "watch",
      "source": "Economic Times",
      "link": "https://example.com/article",
      "details": "Do not chase the first spike; wait for the opening range to settle.",
      "createdAt": "2026-12-07T03:30:00.000Z"
    }
  ],
  "funded": [
    {
      "id": "fa_abc123",
      "firm": "FTMO",
      "label": "100K Challenge",
      "size": 100000,
      "phase": "funded",
      "startDate": "2026-12-01",
      "profitTargetPct": 10,
      "maxDailyLossPct": 5,
      "maxOverallLossPct": 10,
      "profitSplitPct": 80,
      "trailing": false,
      "notes": "No news trading. Payout every 14 days.",
      "entries": [
        {
          "id": "fe_abc123",
          "date": "2026-12-07",
          "tag": "win",
          "title": "First green day",
          "body": "Stuck to one setup and kept risk under 1%.",
          "createdAt": "2026-12-07T12:00:00.000Z"
        }
      ],
      "createdAt": "2026-12-01T04:00:00.000Z",
      "updatedAt": "2026-12-07T12:00:00.000Z"
    }
  ]
}
```

Password hashes and salts are never included in backups. Import accepts this v3 format, the older v2 and v1 formats, and a plain JSON array of trades. Older backups simply import with no funded accounts. Importing replaces the current journal, so export first if you need the old data.

CSV export columns: `Date, Symbol, Side, Quantity, Entry, Exit, Stop, Target, Fees, Net P&L, Risk Amount, Risk %, R Multiple, Followed Plan, No Revenge, Setup, News, Notes, Funded Account`.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page structure, auth screen, views and modals |
| `styles.css` | White/red glass themes, layouts and responsive rules |
| `app.js` | Storage, accounts, calculations, dashboard charts, calendar and interactions |
| `chart.js` | Journal-first price chart: demo/CSV candles, drawings, trade X-ray and replay lab |

## Notes

- Sample/demo trades and notes are simulated, not real trades or real news.
- Funded-account progress and payout figures are estimates based only on the trades you link, not official prop-firm statements.
- This is a journaling and review tool, not financial advice.
- Percentages and R-multiples are only as good as the stop-loss and fees you enter.
