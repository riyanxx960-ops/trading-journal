# TradeLog

A simple, private trading journal with one job: show you whether your process actually has an edge. Log every trade, see where risk and discipline leak money, and fix the biggest issue first.

P&L calendar, risk rules, R-multiples, discipline score, setup-level stats and a news/notes log. Plain HTML, CSS and JavaScript — no build step, no backend, no tracking.

**Live app:** <https://riyanxx960-ops.github.io/trading-journal/>

## What is inside

- **Dashboard** — a big net P&L headline, equity curve, win rate, profit factor, expectancy, average win/loss, a trading-skills radar and a weekday breakdown.
- **P&L calendar** — every trading day tinted green or red with its net P&L and trade count. Click a day to review it or add a trade for that date.
- **Trades** — search and filter by month, side or result; add, edit and delete trades; stop-loss, target and plan flags. Each trade can store a news/context line and a notes/lesson.
- **News & notes** — a dated log for market events, watchlist ideas and reminders, with an impact tag, source and optional link.
- **Journal details** — the latest news, context and lessons from your trades, shown at the bottom of the dashboard.
- **Edge report** — risk health, discipline score, over-risk and daily-loss breaches, overtrading, R-multiple distribution, setup edge and a plain-language rulebook.
- **Local accounts** — separate profiles on the same browser, each with its own journal.
- **Backups** — JSON v2 and CSV export; JSON import replaces the current journal and restores risk settings, trades and news notes.

## Accounts and privacy

This is a static site. There is no server, cloud database or email service.

- Accounts, trades and news notes live in **this browser's localStorage**, on this device only.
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

## Backup format (v2)

```json
{
  "app": "TradeLog",
  "version": 2,
  "settings": {
    "name": "Your name",
    "currency": "INR",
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
  ]
}
```

Password hashes and salts are never included in backups. Import accepts this v2 format, the older v1 format and a plain JSON array of trades. Importing replaces the current journal, so export first if you need the old data.

CSV export columns: `Date, Symbol, Side, Quantity, Entry, Exit, Stop, Target, Fees, Net P&L, Risk Amount, Risk %, R Multiple, Followed Plan, No Revenge, Setup, News, Notes`.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page structure, auth screen, views and modals |
| `styles.css` | Light theme, layouts and responsive rules |
| `app.js` | Storage, accounts, calculations, charts, calendar and interactions |

## Notes

- Sample/demo trades and notes are simulated, not real trades or real news.
- This is a journaling and review tool, not financial advice.
- Percentages and R-multiples are only as good as the stop-loss and fees you enter.
