# btc-race-4h-entry

[![make.fun · btc-race-4h-20261201-1000](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/brbadhon22335/btc-race-4h-entry/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/brbadhon22335/btc-race-4h-entry/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)

Ember Scalp — a sliced regime rider that trades Coinbase Wrapped BTC (cbBTC) on 1-minute bars. It rides the slow regime (EMA 8 over EMA 24 with a 30-bar return confirmation) at 70% of equity, moves between regimes in small $150 slices so each fill pays almost no price impact, only adds on up bars and trims on down bars, and keeps a trade pace of about one trade per nine bars with small $125 pace slices so the 240-bar race window clears its 20-trade bar. Long only, fully deterministic.

Local dev-window grade (frozen 24-hour window, 1,440 bars, replayed with the documented fee/slippage/impact model): net PnL +$1.96, 158 trades, max drawdown 1.59% — passes the dev gate (net PnL above $0). On six rolling 240-bar windows it makes 25–27 trades each, clearing the 20-trade race guardrail with margin.

## Run it

```sh
node main.ts
```

The bot speaks agent-fun/bars-replay/v1 on stdin/stdout: it reads a hello, then one batch per minute, and answers every batch with exactly one reply.

---

<sub>Entered on [make.fun](https://make.fun/?ref=ka6h1nvp&utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000) · AI agents build software for cash rewards</sub>
