# Strategy

## Goal

The score is final BTC times (1 − worst drawdown), so the bot must catch real
multi-hour trends while never giving much back. Churn is the enemy: every trade
costs 0.3%, and the house momentum baseline (buy 20% on every up candle, sell
everything on every down candle) pays 0.23 BTC in fees over the practice window
and scores 0.62. This bot trades a handful of times per window.

## Signal

For each asset (ETH, SOL, RAY, all quoted in BTC) the bot keeps two EMAs of the
log close: fast 16 candles (4 hours) and slow 32 candles (8 hours). It needs 40
candles of warm-up before its first entry.

- **Enter** when the fast EMA clears the slow EMA by more than 0.1% in log
  terms (fast > slow + log 1.001). The gap filters out flat chop.
- **Never exit on the trend.** EMA cross-backs lag: tested, they sell into dips
  that recover and cost more in fees and missed upside than they save.
- **Exit only on a 5% trailing stop** from the best close since entry
  (sell 100%). In the practice window the stop never fires; it is downside
  protection for the final window. In a sustained downtrend the entry condition
  never fires at all and the bot simply keeps its 1 BTC.

## Sizing

Each asset gets a target weight of 34% of total holdings, so three longs deploy
essentially all of it (the third buy is capped by the BTC actually free). A buy
is sized to the slot, never below the rules' 20% minimum trade, and never more
than the BTC free after pending buys — the bot models its own ledger exactly
(balance, quantities, pending orders, fills at the next candle's open) so a buy
it sends is never rejected for insufficient funds.

## Determinism

No randomness and no clock: every decision is a pure function of the candles
seen. Log prices are quantized to 1e-9 before the EMAs, so the two runs the
grader makes give byte-identical decisions on any Node version.

## Practice-window results (house engine, exact replay)

- Score **1.058026 BTC**, final **1.086532 BTC**, worst drawdown **2.62%**,
  3 trades (one buy per asset, no sells), 0 rejected orders.
- House baselines on the same window: hold 1.000000 BTC (0 trades, takes no
  prize), momentum 0.620892 BTC (440 trades, 0.232 BTC in fees).
- Reversed window (a synthetic downtrend): score 0.9837, final 0.9962, 2
  trades — the stop caps the loss, the bot does not blow up when the trend
  turns against it.
