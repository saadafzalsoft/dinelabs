import { EventEmitter } from 'events';

const globalForEvents = global;
if (!globalForEvents.__dinelabsOrderEvents) {
  globalForEvents.__dinelabsOrderEvents = new EventEmitter();
  globalForEvents.__dinelabsOrderEvents.setMaxListeners(500);
}

export const orderEvents = globalForEvents.__dinelabsOrderEvents;

export function emitNewOrder(tenantId, order) {
  if (!tenantId || !order) return;
  const tid = String(tenantId);
  orderEvents.emit('order:' + tid, order);
  orderEvents.emit('order:all', { tenantId: tid, order });
}

/** An order changed (accepted, ready, declined, more time…): every open Manager and phone for the store refreshes it. */
export function emitOrderUpdate(tenantId, order) {
  if (!tenantId || !order) return;
  const tid = String(tenantId);
  orderEvents.emit('update:' + tid, { id: String(order._id || order.id || ''), status: order.status || '' });
}
