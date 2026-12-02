// Compound operator actions shared by the floor drawer and the billing terminal.
import type { Id } from '@hospos/shared';
import { act, usePos } from './posStore';
import { useUi } from './uiStore';

function printTickets(kotIds: Id[]): void {
  const ui = useUi.getState();
  if (kotIds.length && ui.autoPrint) ui.print({ kind: 'kot', kotIds });
}

export function sendKot(orderId: Id): boolean {
  const result = act('sendKot', { orderId });
  if (!result.ok) return false;
  printTickets(result.value);
  useUi.getState().toast('success', `Sent ${result.value.length} ticket(s) to the kitchen.`);
  return true;
}

/** Locks the bill (sending unsent items first) and prints it. */
export function printBill(orderId: Id): boolean {
  const result = act('printBill', { orderId });
  if (!result.ok) return false;
  printTickets(result.value.kotIds);
  useUi.getState().print({ kind: 'bill', orderId });
  if (usePos.getState().data.orders[orderId]?.status === 'PAID') {
    useUi.getState().toast('success', 'Nothing to pay. The bill is closed.');
  }
  return true;
}

/** Ensures a bill exists so payment can be taken. Does not reprint an existing bill. */
export function prepareSettlement(orderId: Id): boolean {
  const status = usePos.getState().data.orders[orderId]?.status;
  if (status === 'BILLED') return true;
  return printBill(orderId) && usePos.getState().data.orders[orderId]?.status === 'BILLED';
}
