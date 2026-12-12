import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getAuthorizedTenantId } from '@/lib/auth';

function getItemName(item) {
  if (!item?.name) return 'Item';
  if (typeof item.name === 'object') {
    return item.name.en || item.name.de || item.name.ar || Object.values(item.name)[0] || 'Item';
  }
  return String(item.name);
}

function pctDelta(cur, prev) {
  if (!prev) return cur > 0 ? 100 : 0;
  return Math.round(((cur - prev) / prev) * 100);
}

export async function GET(request) {
  try {
    const tenantId = await getAuthorizedTenantId(request, getDb);
    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const db = await getDb();
    const tid = tenantId.toString();

    const [tenant, orders, products, views] = await Promise.all([
      db.collection('tenants').findOne({ _id: tid }),
      db.collection('orders').find({ tenantId: tid }).sort({ createdAt: -1 }).limit(2000).toArray(),
      db.collection('products').find({ tenantId: tid }).limit(500).toArray(),
      db.collection('page_views')
        .find({ tenantId: tid }, { projection: { _id: 1, productId: 1, createdAt: 1 } })
        .sort({ createdAt: -1 })
        .limit(5000)
        .toArray()
        .catch(() => []),
    ]);

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfWeek = startOfToday - 6 * 86400000;
    const startOfMonth = startOfToday - 29 * 86400000;

    const validOrders = orders.filter((o) => !['declined', 'rejected', 'cancelled'].includes(o.status));

    // An order counts on the day it was completed (when it was), else when it was placed: an old order
    // completed today is today's sale, the same rule Order history uses.
    const whenMs = (o) => {
      const done = o.status === 'completed' || o.status === 'delivered' || o.status === 'done';
      const t = done ? Number(o.times?.completed) || new Date(o.completedAt || o.updatedAt || o.createdAt).getTime() : new Date(o.createdAt).getTime();
      return Number.isFinite(t) ? t : 0;
    };
    // Real prep: accepted → ready, from the order's own timestamps. Orders without both stamps don't count.
    const prepMin = (o) => {
      const t = o.times || {};
      const from = Number(t.preparing || t.accepted), to = Number(t.ready);
      if (!from || !to || to <= from) return 0;
      const m = (to - from) / 60000;
      return m > 0 && m < 600 ? m : 0;
    };
    // Shares that always add up to exactly 100 (largest remainder), from the same orders as the totals.
    const splitOf = (list) => {
      const n = { delivery: 0, pickup: 0, dinein: 0 };
      for (const o of list) { const k = o.type === 'dine-in' || o.type === 'dinein' ? 'dinein' : o.type === 'delivery' ? 'delivery' : o.type === 'pickup' ? 'pickup' : null; if (k) n[k]++; }
      const total = n.delivery + n.pickup + n.dinein;
      if (!total) return { delivery: 0, pickup: 0, dinein: 0 };
      const raw = Object.entries(n).map(([k, v]) => [k, (v / total) * 100]);
      const out = Object.fromEntries(raw.map(([k, v]) => [k, Math.floor(v)]));
      let left = 100 - Object.values(out).reduce((a, b) => a + b, 0);
      for (const [k] of [...raw].sort((a, b) => (b[1] % 1) - (a[1] % 1))) { if (left <= 0) break; out[k]++; left--; }
      return out;
    };

    const computePeriod = (sinceMs, prevSinceMs, bucketCount, bucketFn, labels) => {
      const subset = validOrders.filter((o) => whenMs(o) >= sinceMs);
      const prevSubset = validOrders.filter((o) => {
        const ts = whenMs(o);
        return ts >= prevSinceMs && ts < sinceMs;
      });
      const periodViews = views.filter((v) => new Date(v.createdAt).getTime() >= sinceMs).length;
      const prevViews = views.filter((v) => {
        const ts = new Date(v.createdAt).getTime();
        return ts >= prevSinceMs && ts < sinceMs;
      }).length;

      const sales = subset.reduce((sum, o) => sum + (Number(o.total) || 0), 0);
      const prevSales = prevSubset.reduce((sum, o) => sum + (Number(o.total) || 0), 0);
      const count = subset.length;
      const prevCount = prevSubset.length;
      const avg = count ? sales / count : 0;
      const prevAvg = prevCount ? prevSales / prevCount : 0;

      // No orders in the period → no average (0), never a made-up default.
      const avgPrep = (list) => { const d = list.map(prepMin).filter((m) => m > 0); return d.length ? Math.round(d.reduce((s, m) => s + m, 0) / d.length) : 0; };
      const prep = avgPrep(subset);
      const prevPrep = avgPrep(prevSubset);

      const bars = new Array(bucketCount).fill(0);
      const topMap = new Map();

      for (const o of subset) {
        const idx = bucketFn(new Date(whenMs(o)));
        if (idx >= 0 && idx < bucketCount) {
          bars[idx] += Number(o.total) || 0;
        }
        for (const it of o.items || []) {
          const name = getItemName(it);
          topMap.set(name, (topMap.get(name) || 0) + (Number(it.quantity || it.qty) || 1));
        }
      }

      const top = Array.from(topMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5);

      return {
        sales: Math.round(sales * 100) / 100,
        orders: count,
        avg: Math.round(avg * 100) / 100,
        prep,
        views: periodViews,
        ch: {
          sales: pctDelta(sales, prevSales),
          orders: pctDelta(count, prevCount),
          avg: pctDelta(avg, prevAvg),
          prep: prep && prevPrep ? pctDelta(prep, prevPrep) : 0,
          views: pctDelta(periodViews, prevViews),
        },
        bars: bars.map((v) => Math.round(v * 100) / 100),
        labels,
        top,
        split: splitOf(subset),
      };
    };

    const today = computePeriod(
      startOfToday,
      startOfToday - 86400000,
      12,
      (d) => Math.min(11, Math.max(0, Math.floor((d.getHours() - 10) / 1))),
      ['10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20', '21']
    );
    today.vs = 'vs yesterday';

    const weekLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const week = computePeriod(
      startOfWeek,
      startOfWeek - 7 * 86400000,
      7,
      (d) => (d.getDay() + 6) % 7,
      weekLabels
    );
    week.vs = 'vs the 7 days before';

    const month = computePeriod(
      startOfMonth,
      startOfMonth - 30 * 86400000,
      4,
      (d) => 3 - Math.max(0, Math.min(3, Math.floor((now.getTime() - d.getTime()) / (7 * 86400000)))), // Wk 4 = the latest week
      ['Wk 1', 'Wk 2', 'Wk 3', 'Wk 4']
    );
    month.vs = 'vs the 30 days before';

    // Kept for older clients: the last 30 days' split. Each period also carries its own.
    const split = month.split;

    // Real customer breakdown
    const custOrderCounts = new Map();
    for (const o of validOrders) {
      const cKey = (o.customer?.phone || o.customer?.name || 'guest').trim().toLowerCase();
      custOrderCounts.set(cKey, (custOrderCounts.get(cKey) || 0) + 1);
    }
    const custTotal = custOrderCounts.size;
    const custReturning = Array.from(custOrderCounts.values()).filter(c => c > 1).length;
    const cust = {
      total: custTotal,
      returning: custReturning,
      firstTime: Math.max(0, custTotal - custReturning),
      repeatRate: custTotal > 0 ? Math.round((custReturning / custTotal) * 100) : 0,
    };

    // Real Product insights (no fabricated 3x multipliers)
    const productOrderCounts = new Map();
    const productViewCounts = new Map();
    for (const o of validOrders) {
      for (const it of o.items || []) {
        const name = getItemName(it);
        productOrderCounts.set(name, (productOrderCounts.get(name) || 0) + (Number(it.quantity || it.qty) || 1));
      }
    }
    for (const v of views) {
      if (v.productId) {
        const key = String(v.productId);
        productViewCounts.set(key, (productViewCounts.get(key) || 0) + 1);
      }
    }

    // Every product (not just the first 12), matched by id when the order line has one.
    const orderedById = new Map();
    for (const o of validOrders) {
      for (const it of o.items || []) {
        if (it.productId) orderedById.set(String(it.productId), (orderedById.get(String(it.productId)) || 0) + (Number(it.quantity || it.qty) || 1));
      }
    }
    const productInsights = products.map((p) => {
      const id = p._id?.toString();
      const name = getItemName({ name: p.name });
      const ordered = orderedById.get(id) || productOrderCounts.get(name) || 0;
      const pViews = (Number(p.views) || 0) + (productViewCounts.get(id) || 0);
      const pct = pViews > 0 ? Math.min(100, Math.round((ordered / pViews) * 100)) : 0;
      return { id, name, views: pViews, ordered, pct };
    });

    return NextResponse.json({
      stats: { today, week, month },
      top: { today: today.top, week: week.top, month: month.top },
      split,
      cust,
      productInsights,
    });
  } catch (error) {
    console.error('Manager stats error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
