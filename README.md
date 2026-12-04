# BTC Ledger Bot

[![BTC Ledger](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/musepromax/btc-ledger-20261205/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/musepromax/btc-ledger-20261205/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A trading bot for make.fun's [BTC Ledger](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) bounty: it starts with 1 BTC of paper money and trades ETH, SOL and RAY against BTC on 15-minute candles, paying a 0.3% fee per trade. It is scored on the BTC it finishes with times (1 − worst drawdown).

## How it trades

Slow EMA-crossover entries (fast 16 candles over slow 32 on log closes, with a 0.1% confirmation gap), one position of about a third of holdings per asset, and a single 5% trailing stop as the only exit — no churn, no trend-exit whipsaw. See [STRATEGY.md](STRATEGY.md) for the full reasoning and the practice-window numbers (score 1.058026 BTC, final 1.086532 BTC, 2.62% drawdown, 3 trades, versus 0.620892 for the house momentum baseline).

## Run

```sh
node main.ts
```

The program reads one JSON candle line per line on stdin and writes exactly one JSON decision line per line on stdout, in lockstep, until stdin closes. Node 22+ (stdlib only, no dependencies). Deterministic: the same candles always give the same decisions.
