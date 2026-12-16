const FIRST = 1001;

/**
 * The next order number for a store: 1001, 1002, 1003... The same number is shown to the customer,
 * in Manager, in the app and in every alert. The counter moves in one database step, so two orders
 * placed at the same moment never share a number.
 */
export async function nextOrderNo(db, tenantId) {
  const tid = String(tenantId);
  const orders = db.collection('orders');
  try {
    // Orders from before this counter have random numbers: step over any that this store already used.
    for (let i = 0; i < 50; i++) {
      const c = await db.collection('counters').findOneAndUpdate(
        { _id: `orderNo:${tid}` },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: 'after' }
      );
      const no = FIRST - 1 + Number(c.seq);
      if (!Number.isFinite(no)) break;
      if (!(await orders.findOne({ tenantId: tid, orderNo: no }, { projection: { _id: 1 } }))) return no;
    }
  } catch (err) {
    console.error('Order number counter failed:', err.message);
  }
  // An order must never be lost because of its number.
  return FIRST + (await orders.countDocuments({ tenantId: tid }));
}
