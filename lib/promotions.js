function normalizeOrderType(t) {
  const s = String(t || '').toLowerCase().replace(/[\s_-]+/g, '');
  if (s === 'dinein') return 'dinein';
  if (s === 'pickup') return 'pickup';
  if (s === 'delivery') return 'delivery';
  return s;
}

export function evaluatePromotion({ promo, subtotal = 0, items = [], orderType = '' }) {
  if (!promo) {
    return { valid: false, error: 'Invalid or expired promo code.' };
  }
  if (promo.on === false || promo.active === false) {
    return { valid: false, error: 'This promo code is currently inactive.' };
  }

  const todayStr = new Date().toISOString().slice(0, 10);
  if (promo.from) {
    const fromStr = String(promo.from).slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(fromStr) && todayStr < fromStr) {
      return { valid: false, error: 'This promo code is not active yet.' };
    }
  }
  if (promo.to) {
    const toStr = String(promo.to).slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(toStr) && todayStr > toStr) {
      return { valid: false, error: 'This promo code has expired.' };
    }
  }

  if (Array.isArray(promo.types) && promo.types.length > 0 && orderType) {
    const normReq = normalizeOrderType(orderType);
    const allowedTypes = promo.types.map(normalizeOrderType).filter(Boolean);
    if (allowedTypes.length > 0 && !allowedTypes.includes(normReq)) {
      return { valid: false, error: `This promo code is not valid for ${orderType} orders.` };
    }
  }

  const numericSub = Math.max(0, Number(subtotal) || 0);
  const minOrder = Math.max(0, Number(promo.minOrder) || 0);
  if (minOrder > 0 && numericSub < minOrder) {
    return { valid: false, error: `Minimum order of ${minOrder} required for this promo code.` };
  }

  let discountBase = numericSub;
  if (Array.isArray(promo.productIds) && promo.productIds.length > 0 && Array.isArray(items) && items.length > 0) {
    const allowed = new Set(promo.productIds.map(String));
    discountBase = items
      .filter(it => allowed.has(String(it.productId || it._id || it.id || '')))
      .reduce((sum, it) => {
        const qty = Math.max(1, Number(it.quantity || it.qty) || 1);
        const line = it.priceCalculated !== undefined
          ? Number(it.priceCalculated) * qty
          : (Number(it.totalPrice) || (Number(it.price) || 0) * qty);
        return sum + Math.max(0, line);
      }, 0);
    if (discountBase <= 0) {
      return { valid: false, error: 'This promo code does not apply to any items in your basket.' };
    }
  }

  const kindStr = String(promo.kind ?? '').toLowerCase();
  const valStr = String(promo.value ?? promo.discountValue ?? '').trim();
  const rawVal = Math.max(0, parseFloat(valStr.replace(/[^0-9.]/g, '')) || 0);

  const isFreeDel =
    promo.kind === 4 ||
    kindStr === '4' ||
    kindStr === 'free delivery' ||
    kindStr === 'free_delivery' ||
    /free\s*delivery/i.test(String(promo.title || valStr));

  const isAmount =
    promo.discountType === 'fixed' ||
    promo.kind === 1 ||
    promo.kind === 2 ||
    kindStr === '1' ||
    kindStr === '2' ||
    kindStr === 'fixed' ||
    kindStr === 'amount off the order' ||
    kindStr === 'amount off specific items' ||
    ((valStr.includes('$') || (valStr.toLowerCase().includes('off') && !valStr.includes('%'))) && promo.kind !== 0);

  let discountAmount = 0;
  if (isFreeDel) {
    discountAmount = 0;
  } else if (isAmount) {
    discountAmount = Math.min(discountBase, rawVal);
  } else {
    const pct = Math.min(100, rawVal);
    discountAmount = (discountBase * pct) / 100;
    const maxDisc = Number(promo.maxDiscount) || 0;
    if (maxDisc > 0) {
      discountAmount = Math.min(discountAmount, maxDisc);
    }
  }

  discountAmount = Number(Math.max(0, discountAmount).toFixed(2));

  return {
    valid: true,
    freeDelivery: isFreeDel,
    discountAmount,
    promo: {
      id: promo._id,
      title: promo.title,
      code: promo.code,
      value: promo.value,
      freeDelivery: isFreeDel,
      discountAmount,
    }
  };
}
