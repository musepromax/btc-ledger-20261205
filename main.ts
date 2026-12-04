// BTC Ledger bot: slow EMA-crossover entries, one trailing stop, no churn.
//
// Idea: the score is final BTC times (1 - worst drawdown), so the bot must catch
// real multi-hour trends while never giving much back. It buys an asset only once
// its medium trend has turned up (fast EMA over slow EMA on log closes, plus a
// 0.1% confirmation gap), holds through ordinary pullbacks, and exits only on a
// 5% trailing stop from the best close since entry. It trades a handful of times
// per window, so the 0.3% fee per trade is negligible. In a sustained downtrend
// the entry condition never fires and it simply keeps its 1 BTC.
//
// The bot keeps an exact model of its own ledger (BTC balance, quantities, pending
// orders), mirroring the house engine's rules, so its position sizing is always
// affordable: a buy never asks for more BTC than is free after pending buys.
// Prices are integers (BigInt) for all money; floats are used only for the log
// prices and EMAs that form the signal. No randomness: the same candles always
// give the same decisions.
//
// Protocol (agent-fun/btc-ledger/v1): one JSON candle line in on stdin, one JSON
// decision line out on stdout, in lockstep, until stdin closes. A line it cannot
// read is answered hold. Nothing else is written.
const STEP_MS = 15 * 60_000;
const START_PBTC = 1_000_000_000_000n;
const QTY_PER_UNIT = 1_000_000_000_000n;
const FEE_NUM = 9970n;
const FEE_DEN = 10_000n;

const FAST_N = 16; // fast EMA length, candles (4h)
const SLOW_N = 32; // slow EMA length, candles (8h)
const ENTER_GAP = Math.log(1.001); // fast must clear slow by 0.1% (log) to enter
const STOP = Math.log(0.95); // trailing stop: 5% below the best close since entry
const SLOT_PCT = 34; // target weight of total holdings per asset when long
const MIN_PCT = 20; // the rules' smallest trade
const WARMUP = 40; // candles of history before the first entry

const HOLD = '{"action":"hold"}\n';

/** One asset's view: signal state, position model, and the order waiting to fill. */
interface AssetView {
  closes: number; // candles seen
  emaF: number | null; // fast EMA of log close
  emaS: number | null; // slow EMA of log close
  peak: number; // best log close since entry (or latest close while flat)
  qty: bigint; // modelled position, 10^-12 units
  latest: bigint; // latest close, pBTC per unit
  pending: { side: 'buy' | 'sell'; t: number; amount: bigint } | null;
}

const views = new Map<string, AssetView>();
let btc = START_PBTC; // modelled BTC balance, pBTC

function viewOf(asset: string): AssetView {
  let v = views.get(asset);
  if (v === undefined) {
    v = { closes: 0, emaF: null, emaS: null, peak: -Infinity, qty: 0n, latest: 0n, pending: null };
    views.set(asset, v);
  }
  return v;
}

const value = (qty: bigint, price: bigint): bigint => (qty * price) / QTY_PER_UNIT;
const afterFee = (x: bigint): bigint => (x * FEE_NUM) / FEE_DEN;

/** Total holdings: BTC plus every position at its latest close, no fee. */
function equity(): bigint {
  let e = btc;
  for (const v of views.values()) if (v.qty > 0n) e += value(v.qty, v.latest);
  return e;
}

/** BTC free to spend: balance less the spends of buys still waiting to fill. */
function freeCash(): bigint {
  let spent = 0n;
  for (const v of views.values()) if (v.pending !== null && v.pending.side === 'buy') spent += v.pending.amount;
  return btc - spent;
}

function ema(prev: number | null, x: number, n: number): number {
  const k = 2 / (n + 1);
  return prev === null ? x : prev + k * (x - prev);
}

/**
 * The decision for one candle line. A line it cannot read (not JSON, a price
 * that is not a U64 decimal of at most 20 digits) is answered hold.
 */
function decide(line: string): string {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  const v = viewOf(asset as string);
  const now = t as number;
  const o = BigInt(open as string);
  const k = BigInt(close as string);

  // Settle this asset's order waiting to fill: it filled at this candle's open
  // when this is the very next step; a later line means the asset had no candle
  // at the next step and the order was rejected.
  if (v.pending !== null) {
    const p = v.pending;
    v.pending = null;
    if (now === p.t + STEP_MS) {
      if (p.side === 'buy') {
        const q = (afterFee(p.amount) * QTY_PER_UNIT) / o;
        if (q > 0n) {
          btc -= p.amount;
          v.qty += q;
        }
      } else {
        const gross = value(p.amount, o);
        btc += afterFee(gross);
        v.qty -= p.amount;
        if (v.qty < 0n) v.qty = 0n;
      }
    }
  }
  v.latest = k;
  v.closes += 1;

  // Signal: EMAs of the log close, quantized to 1e-9 so the same candles give
  // the same decisions bit-for-bit on any Node version (the entry runs twice
  // and the two runs must agree on every line).
  const lc = Math.round(Math.log(Number(k)) * 1e9) / 1e9;
  v.emaF = ema(v.emaF, lc, FAST_N);
  v.emaS = ema(v.emaS, lc, SLOW_N);
  if (v.closes < WARMUP || v.emaF === null || v.emaS === null) return HOLD;
  v.peak = v.qty > 0n ? Math.max(v.peak, lc) : lc;

  // Holding: exit only on the trailing stop.
  if (v.qty > 0n) {
    if (lc < v.peak + STOP) {
      v.pending = { side: 'sell', t: now, amount: v.qty };
      return '{"action":"sell","pct":100}\n';
    }
    return HOLD;
  }

  // Flat: enter only on a confirmed uptrend, sized to one third of holdings.
  if (v.emaF > v.emaS + ENTER_GAP) {
    const e = equity();
    const pct = Math.min(SLOT_PCT, Number((freeCash() * 100n) / e));
    if (pct >= MIN_PCT) {
      const spend = (e * BigInt(pct)) / 100n;
      v.pending = { side: 'buy', t: now, amount: spend };
      return `{"action":"buy","pct":${pct}}\n`;
    }
  }
  return HOLD;
}

async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per line in.
  if (!process.stdout.write(decide(line))) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
