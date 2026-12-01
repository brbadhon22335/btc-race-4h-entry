// Ember Scalp v3 — a sliced regime rider for the BTC 1-minute scalp race.
//
// What the dev window teaches: 1-minute returns carry almost no predictive edge
// (lag-1 autocorrelation ~0.11, 10-bar trend continuation ~0), and the only
// reliable profit source is the drift itself (+286 bps over the dev window) plus
// the big hourly swings (+/-50-130 bps per hour). Costs are brutal relative to
// 1-minute noise: a full-size round trip pays ~40 bps, a $100 slice ~15 bps.
// So this bot (1) rides the slow regime at a large size, (2) moves between
// regimes in small $150 slices, one per bar, so each fill pays almost no price
// impact (fills at different opens do not aggregate), (3) only adds on up bars
// and trims on down bars, so every slice rides the regime's direction, and
// (4) keeps a trade pace of about one trade per ten bars with small $125 pace
// slices, because the race window is only 240 bars and needs at least 20
// trades to take any prize. Long only, fully deterministic: every decision is
// a pure function of the bars seen so far.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch, OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// ---- strategy parameters ----
const FAST_SPAN = 8; // fast EMA span, in bars
const SLOW_SPAN = 24; // slow EMA span, in bars
const REGIME_UP_BPS = 15; // 30-bar return above this + EMA up => long regime
const REGIME_DOWN_BPS = -30; // 30-bar return below this + EMA down => flat regime
const TARGET_BPS = 7000; // target exposure while in the long regime (70% of equity)
const SLICE_UNITS = 150_000_000n; // one regime slice, 150 USDC in quote units
const DEAD_BPS = 1000; // only slice when exposure is this far (bps of equity) from target
const PACE_BARS = 9; // aim for about one trade per this many bars
const PACE_SLACK = 2; // trades of slack before the pace rule fires
const PACE_UNITS = 125_000_000n; // one pace slice, 125 USDC in quote units
const PACE_MAX_BPS = 9000; // never pace-buy above this exposure (90% of equity)
const PACE_MIN_RET_BPS = 5; // pace-trade only on a bar at least this strong
const PACE_COOLDOWN_BARS = 5; // bars to wait after a pace trade before the next one
const MAX_SLIPPAGE_BPS = 150; // generous: 1-minute moves rarely exceed this
const MIN_NOTIONAL = 100_000_000n; // 100 USDC, in quote units

const closes: number[] = []; // closes in price-scale units (price_scale 5)
let emaFast: number | null = null;
let emaSlow: number | null = null;
let regimeLong = false; // current regime; flips only past the hysteresis band
let justFlipped = false; // true on the bar the regime flipped
let barsSeen = 0; // bars answered so far
let tradesSent = 0; // orders sent so far
let paceCooldown = 0; // bars left before another pace trade is allowed

function ema(prev: number | null, price: number, span: number): number {
  if (prev === null) return price;
  const k = 2 / (span + 1);
  return price * k + prev * (1 - k);
}

/** Log return over the last `n` bars, in bps. */
function retBps(n: number): number {
  if (closes.length < n + 1) return 0;
  return Math.log(closes[closes.length - 1] / closes[closes.length - 1 - n]) * 10000;
}

/** Quantity of the symbol worth `value` quote units at the latest close. */
function qtyForValue(state: BarsState, value: bigint): bigint | null {
  const price = state.close(SYMBOL);
  if (price === null || price <= 0n) return null;
  return (value * 10n ** 7n) / price; // value = qty * price / 1e7
}

await runBars({
  onBatch(state: BarsState, _batch: Batch): OrderInput[] {
    const bar = state.latest.get(SYMBOL);
    if (bar === undefined) return [];
    barsSeen++;
    if (paceCooldown > 0) paceCooldown--;
    const close = Number(bar.c);
    closes.push(close);
    emaFast = ema(emaFast, close, FAST_SPAN);
    emaSlow = ema(emaSlow, close, SLOW_SPAN);

    // Regime with hysteresis: flip up only on a confirmed uptrend, down only
    // on a confirmed downtrend; otherwise keep the current regime.
    justFlipped = false;
    const r30 = retBps(30);
    if (!regimeLong && emaFast !== null && emaSlow !== null && emaFast > emaSlow && r30 > REGIME_UP_BPS) {
      regimeLong = true;
      justFlipped = true;
    } else if (regimeLong && emaFast !== null && emaSlow !== null && emaFast < emaSlow && r30 < REGIME_DOWN_BPS) {
      regimeLong = false;
      justFlipped = true;
    }

    const pos = state.positions.get(SYMBOL);
    const qty = pos?.qty ?? 0n;
    const posValue = state.value(SYMBOL, qty);
    const target = regimeLong ? (state.equity * BigInt(TARGET_BPS)) / 10000n : 0n;
    const gap = target - posValue; // > 0: under-exposed, < 0: over-exposed
    const gapBps = state.equity > 0n ? Number((gap * 10000n) / state.equity) : 0;
    const lastRet = retBps(1);

    let order: OrderInput | null = null;
    let paceOrder = false; // true when the order below comes from the pace rule
    if (Math.abs(gapBps) >= DEAD_BPS) {
      if (gap > 0n) {
        // Add a regime slice, only when the latest bar agrees (up) or we flipped.
        if (lastRet > 0 || justFlipped) {
          let spend = SLICE_UNITS;
          if (spend > gap) spend = gap;
          if (spend > state.cash) spend = state.cash;
          const room = state.weightRoom(SYMBOL);
          if (spend > room) spend = room;
          if (spend >= MIN_NOTIONAL) order = { side: 'buy', symbol: SYMBOL, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS };
        }
      } else if (lastRet < 0 || justFlipped) {
        // Trim a regime slice, only when the latest bar agrees (down) or we flipped.
        const over = -gap;
        let sellValue = SLICE_UNITS;
        if (sellValue > over) sellValue = over;
        const sellQty = qtyForValue(state, sellValue);
        if (sellQty !== null && sellQty > 0n) {
          if (sellQty > qty) order = { side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS };
          else if (state.value(SYMBOL, sellQty) >= MIN_NOTIONAL || sellQty === qty) order = { side: 'sell', symbol: SYMBOL, qty: sellQty, max_slippage_bps: MAX_SLIPPAGE_BPS };
        }
      }
    }

    if (order === null) {
      // Pace rule: the race window is 240 bars and needs 20 trades. If the
      // bot is falling behind one trade per PACE_BARS, take a small $125 pace
      // slice with the latest bar (buy on an up bar below 90% exposure, sell
      // on a down bar while holding). Cheap insurance for the guardrail. A
      // short cooldown after each pace trade keeps it from whipsawing on
      // consecutive bars.
      if (tradesSent < barsSeen / PACE_BARS - PACE_SLACK && paceCooldown === 0) {
        // In the long regime a mild up bar is enough; against the regime only
        // a strong bar justifies a small probe buy, so flat stretches do not
        // fill up with counter-trend trades.
        const buyBar = regimeLong ? PACE_MIN_RET_BPS : PACE_MIN_RET_BPS * 2;
        if (lastRet > buyBar && posValue < (state.equity * BigInt(PACE_MAX_BPS)) / 10000n) {
          let spend = PACE_UNITS;
          if (spend > state.cash) spend = state.cash;
          const room = state.weightRoom(SYMBOL);
          if (spend > room) spend = room;
          if (spend >= MIN_NOTIONAL) order = { side: 'buy', symbol: SYMBOL, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS };
          paceOrder = order !== null;
        } else if (lastRet < -PACE_MIN_RET_BPS && qty > 0n) {
          const sellQty = qtyForValue(state, PACE_UNITS);
          if (sellQty !== null && sellQty > 0n) {
            if (sellQty >= qty) order = { side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS };
            else if (state.value(SYMBOL, sellQty) >= MIN_NOTIONAL) order = { side: 'sell', symbol: SYMBOL, qty: sellQty, max_slippage_bps: MAX_SLIPPAGE_BPS };
            paceOrder = order !== null;
          }
        }
      }
    }

    if (order !== null) {
      tradesSent++;
      // A pace order is one made inside the pace block below; mark it by
      // checking whether the regime logic already filled the order.
      if (paceOrder) paceCooldown = PACE_COOLDOWN_BARS;
    }
    return order === null ? [] : [order];
  },
});
