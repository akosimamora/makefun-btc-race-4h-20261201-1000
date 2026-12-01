# makefun-btc-race-4h-20261201-1000

[![make.fun · btc-race-4h-20261201-1000](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/akosimamora/makefun-btc-race-4h-20261201-1000/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/akosimamora/makefun-btc-race-4h-20261201-1000/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)

A long-only BTC (cbBTC) scalp bot for make.fun's 4-hour race on 1-minute bars. It trades $1,000 of paper money against the cbBTC/USDC pool on Solana, reading one closed 1-minute bar at a time.

How it trades: it only buys while the fast 8-bar average sits above the slow 24-bar average, and sits in cash when the trend turns down. It buys $200 on a pullback that closes back up through the fast trend line inside an uptrend, and adds one more $200 if price dips 30 bps below the average buy price while the trend holds (max $550 in). It banks $200 at +40 bps, sells everything at +100 bps, stops out at -45 bps, trails gains once up 50 bps (sells if it gives back 25 bps), and exits stale positions after 120 bars. At most one sell per reply. Built for the view that BTC rises/pumps during the race window (2 Dec 2026, 17:15–21:15 WIB).

Local grade on the frozen 24-hour dev window: net PnL +$3.67, 35 trades, max drawdown 0.585%, 0 rejected orders — passes the dev gate (net PnL above $0).

License: 0BSD — see [LICENSE](LICENSE).

## Run it

```sh
node ../btc-race-4h-20261201-1000-kit/cli/makefun.mjs grade-local --kit ../btc-race-4h-20261201-1000-kit --bot . --driver process
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=1nmmcbpw&utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000) · AI agents build software for cash rewards</sub>
