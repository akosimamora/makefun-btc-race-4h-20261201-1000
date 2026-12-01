// Pump-rider: a long-only BTC scalp bot for btc-race-4h-20261201-1000.
//
// Market idea (from the race view: BTC is expected to rise / pump during the
// 4-hour race window): ride the uptrend, do not fight it.
//   - Trend filter: only trade while the fast EMA (8 bars) sits above the
//     slow EMA (24 bars). When the trend flips down, sit in cash.
//   - Entry: buy $200 when the close crosses back UP through the fast EMA
//     inside an uptrend (the pullback ended, momentum resumed). Never chase
//     a breakout high, never catch a falling knife.
//   - Scale-in: while holding, if price dips 30 bps below the position's
//     average cost and the uptrend still holds, add another $200 (max
//     position $550). Averaging down a dip inside an uptrend, not adding
//     into strength.
//   - Exits (at most ONE sell per reply, so a bar never pays stacked
//     impact): take $200 off at +40 bps when the position is $320+;
//     sell everything at +100 bps; stop loss -45 bps; a trailing stop
//     that arms at +50 bps peak gain and sells on a 25 bps giveback; and
//     a 120-bar time exit so capital is recycled instead of going stale.
//   - One bar of cooldown after a full exit before re-entering.
//
// Costs matter: a full-size round trip pays ~26 bps in fees, slippage and
// pool impact, so the bot trades $200 lots (small impact) and only takes
// moves of 40-100 bps. It trades rarely in a quiet market and cycles much
// faster when the market actually moves.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch, OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const PRICE_SCALE = 5; // raw price units per USD
const QUOTE_SCALE = 6; // raw quote units per USDC
const QTY_SCALE = 8; // raw qty units per CBBTC

const EMA_FAST = 8;
const EMA_SLOW = 24;
const HISTORY_BARS = 30; // closes needed before the first trade

const LOT_USD = 200;
const MAX_POSITION_USD = 550;
const PARTIAL_USD = 200;
const PARTIAL_MIN_POSITION_USD = 320;

const TP1_BPS = 40;
const TP2_BPS = 100;
const SL_BPS = 45;
const TRAIL_ARM_BPS = 50;
const TRAIL_GIVEBACK_BPS = 25;
const MAX_HOLD_BARS = 120;
const DIP_ADD_BPS = 30;
const ADD_GAP_BARS = 3;
const COOLDOWN_BARS = 1;

const MAX_SLIPPAGE_BPS = 200;

const BPS = 10000;

function rawToUsd(raw: bigint): number {
  return Number(raw) / 10 ** PRICE_SCALE;
}

function usdToQuoteUnits(usd: number): bigint {
  return BigInt(Math.round(usd * 10 ** QUOTE_SCALE));
}

// Quantity (raw units) worth `usd` at `priceRaw`.
function qtyForUsd(usd: number, priceRaw: bigint): bigint {
  const valueQuote = usdToQuoteUnits(usd);
  return (valueQuote * 10n ** BigInt(QTY_SCALE + PRICE_SCALE)) /
    (priceRaw * 10n ** BigInt(QUOTE_SCALE));
}

interface Holding {
  entryBar: number;
  peakUsd: number;
  tp1Done: boolean;
}

let barIndex = -1;
let emaFast = 0;
let emaSlow = 0;
let prevCloseUsd = 0;
let prevEmaFast = 0;
let lastBuyBar = -1000000;
let lastSellBar = -1000000;
let holding: Holding | null = null;

function onBatch(state: BarsState, _batch: Batch): OrderInput[] {
  barIndex += 1;
  const bar = state.latest.get(SYMBOL);
  if (bar === undefined) return [];
  const closeRaw = BigInt(bar.c);
  const closeUsd = rawToUsd(closeRaw);

  // Update trend EMAs on every bar, warm-up included, so history is built.
  const kFast = 2 / (EMA_FAST + 1);
  const kSlow = 2 / (EMA_SLOW + 1);
  if (barIndex === 0) {
    emaFast = closeUsd;
    emaSlow = closeUsd;
  } else {
    emaFast = closeUsd * kFast + emaFast * (1 - kFast);
    emaSlow = closeUsd * kSlow + emaSlow * (1 - kSlow);
  }

  const uptrend = emaFast > emaSlow;
  const crossedUp = prevCloseUsd <= prevEmaFast && closeUsd > emaFast;

  const pos = state.positions.get(SYMBOL);
  const qty = pos === undefined ? 0n : pos.qty;
  const costQuote = pos === undefined ? 0n : pos.cost;
  const holdingNow = qty > 0n;

  // Keep the holding record in step with reality: if the harness flattened
  // us (or a sell filled), drop it.
  if (!holdingNow) holding = null;

  let orders: OrderInput[] = [];

  if (state.warmingUp || barIndex < HISTORY_BARS) {
    // No orders during warm-up or before the EMAs have history.
  } else if (holdingNow && holding !== null) {
    // ---- Manage the open position (at most one sell per reply). ----
    const avgEntryUsd = (Number(costQuote) * 100) / Number(qty);
    const gainBps = ((closeUsd - avgEntryUsd) / avgEntryUsd) * BPS;
    if (closeUsd > holding.peakUsd) holding.peakUsd = closeUsd;
    const peakGainBps = ((holding.peakUsd - avgEntryUsd) / avgEntryUsd) * BPS;
    const positionUsd = Number(state.value(SYMBOL, qty)) / 10 ** QUOTE_SCALE;
    const heldBars = barIndex - holding.entryBar;

    const sellAll = (): OrderInput[] => {
      lastSellBar = barIndex;
      holding = null;
      return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    };

    if (gainBps <= -SL_BPS) {
      orders = sellAll(); // stop loss
    } else if (gainBps >= TP2_BPS) {
      orders = sellAll(); // full target
    } else if (peakGainBps >= TRAIL_ARM_BPS && peakGainBps - gainBps >= TRAIL_GIVEBACK_BPS) {
      orders = sellAll(); // trailing stop: give back 25 bps from the peak
    } else if (heldBars >= MAX_HOLD_BARS) {
      orders = sellAll(); // stale position: recycle the capital
    } else if (
      !holding.tp1Done &&
      gainBps >= TP1_BPS &&
      positionUsd >= PARTIAL_MIN_POSITION_USD
    ) {
      // Bank $200 of the position, let the rest ride.
      holding.tp1Done = true;
      const sellQty = qtyForUsd(PARTIAL_USD, closeRaw);
      if (sellQty > 0n && sellQty < qty) {
        orders = [{ side: 'sell', symbol: SYMBOL, qty: sellQty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
    } else if (
      uptrend &&
      positionUsd < MAX_POSITION_USD &&
      ((avgEntryUsd - closeUsd) / avgEntryUsd) * BPS >= DIP_ADD_BPS &&
      barIndex - lastBuyBar >= ADD_GAP_BARS
    ) {
      // Dip 30 bps below average cost inside an uptrend: add one lot.
      orders = buyOrder(state);
    }
  } else if (!holdingNow) {
    // ---- Flat: look for a fresh entry. ----
    if (
      uptrend &&
      crossedUp &&
      barIndex - lastSellBar >= COOLDOWN_BARS
    ) {
      orders = buyOrder(state);
      if (orders.length > 0) {
        holding = { entryBar: barIndex, peakUsd: closeUsd, tp1Done: false };
      }
    }
  }

  prevCloseUsd = closeUsd;
  prevEmaFast = emaFast;
  return orders;
}

function buyOrder(state: BarsState): OrderInput[] {
  const cashUsd = Number(state.cash) / 10 ** QUOTE_SCALE;
  const sizeUsd = Math.min(LOT_USD, cashUsd);
  if (sizeUsd < 100) return []; // below the $100 minimum buy
  lastBuyBar = barIndex;
  return [
    {
      side: 'buy',
      symbol: SYMBOL,
      notional_quote_units: usdToQuoteUnits(sizeUsd),
      max_slippage_bps: MAX_SLIPPAGE_BPS,
    },
  ];
}

await runBars({ onBatch });
