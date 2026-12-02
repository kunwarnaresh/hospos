import {
  formatMoney, parseMoney, splitByItems, splitEqually, upiPaymentUri, validateCustomSplit,
  type Id, type Paise, type PaymentMethod,
} from '@hospos/shared';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { act, usePos } from '@/store/posStore';
import { activeLines, orderTotals, paymentsOf, reversedPaymentsOf } from '@hospos/domain';
import { useUi } from '@/store/uiStore';
import { ReasonDialog } from './ReasonDialog';
import { Button } from './ui/button';
import { Modal } from './ui/dialog';
import { Input } from './ui/input';

type Mode = 'FULL' | 'EQUAL' | 'ITEMS' | 'CUSTOM';

const METHODS: Array<{ id: PaymentMethod; label: string }> = [
  { id: 'CASH', label: 'Cash' },
  { id: 'UPI_QR', label: 'UPI QR' },
  { id: 'CREDIT_CARD', label: 'Credit card' },
  { id: 'DEBIT_CARD', label: 'Debit card' },
  { id: 'WALLET', label: 'Wallet' },
  { id: 'AGGREGATOR_PREPAID', label: 'Swiggy/Zomato prepaid' },
];

const PAYMENT_ARM_MS = 600;

const methodLabel =(id: PaymentMethod) => METHODS.find((m) => m.id === id)?.label ?? id;

function UpiQr({ uri }: { uri: string }) {
  const [image, setImage] = useState<{ uri: string; src: string } | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(uri, { margin: 2, width: 220 })
      .then((src) => { if (live) setImage({ uri, src }); })
      .catch(() => { if (live) setError(true); });
    return () => { live = false; };
  }, [uri]);
  if (error) return <p role="alert" className="text-dirty">Could not create the QR code.</p>;
  // Never show a code that belongs to a previous amount.
  return image?.uri === uri
    ? <img src={image.src} alt="UPI payment QR code" data-uri={uri} className="mx-auto size-52 rounded-lg bg-white" />
    : <div className="mx-auto grid size-52 place-items-center text-muted">Creating QR…</div>;
}

function Tender({ orderId, splitIndex, duePaise }: { orderId: Id; splitIndex: number; duePaise: Paise }) {
  const outlet = usePos((s) => s.data.outlet);
  const order = usePos((s) => s.data.orders[orderId]);
  const toast = useUi((s) => s.toast);
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [amountText, setAmountText] = useState((duePaise / 100).toFixed(2));
  const [received, setReceived] = useState('');
  const [reference, setReference] = useState('');
  const [tipText, setTipText] = useState('');
  // A fresh form replaces the last one under the same pointer, so a double-click
  // (or double tap) must not record the next payment as well.
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setArmed(true), PAYMENT_ARM_MS);
    return () => clearTimeout(timer);
  }, []);

  const amount = parseMoney(amountText);
  const valid = amount !== null && amount > 0 && amount <= duePaise;
  const tip = tipText ? parseMoney(tipText) : 0;
  const cash = received ? parseMoney(received) : null;
  const change = valid && cash !== null && tip !== null ? cash - amount - tip : null;
  const shortCash = method === 'CASH' && change !== null && change < 0;

  const upiUri = method === 'UPI_QR' && valid && tip !== null && outlet.upiVpa && order
    ? upiPaymentUri({
        vpa: outlet.upiVpa, payeeName: outlet.outletName, amountPaise: amount + tip,
        reference: `${order.invoiceNumber ?? order.offlineRef}-S${splitIndex}`.replace(/\//g, '-'),
      })
    : null;

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!armed || !valid || tip === null) return;
        const result = act('recordPayment', {
          orderId, method, amountPaise: amount, splitBillIndex: splitIndex, transactionRef: reference, tipAmountPaise: tip,
        });
        if (result.ok && result.value.settled) toast('success', 'Bill settled in full.');
      }}
    >
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Payment method">
        {METHODS.map((m) => (
          <Button key={m.id} size="sm" active={method === m.id} onClick={() => setMethod(m.id)}>{m.label}</Button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-sm text-muted">Amount
          <Input inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} aria-invalid={!valid} />
        </label>
        <label className="text-sm text-muted">Tip (optional)
          <Input inputMode="decimal" value={tipText} onChange={(e) => setTipText(e.target.value)} aria-invalid={tip === null} />
        </label>
      </div>
      {method === 'CASH' ? (
        <div className="grid grid-cols-2 items-end gap-2">
          <label className="text-sm text-muted">Cash received
            <Input inputMode="decimal" value={received} onChange={(e) => setReceived(e.target.value)} />
          </label>
          <p className={shortCash ? 'pb-2 font-bold text-dirty' : 'pb-2 font-bold'} aria-live="polite">
            {change === null ? '' : change >= 0 ? `Change ${formatMoney(change, outlet.currency)}` : `Short ${formatMoney(-change, outlet.currency)}`}
          </p>
        </div>
      ) : (
        <>
          {method === 'UPI_QR' && (upiUri
            ? <UpiQr uri={upiUri} />
            : <p className="text-sm text-muted">{outlet.upiVpa ? 'Enter a valid amount to show the QR code.' : 'No UPI ID is set for this outlet.'}</p>)}
          <label className="block text-sm text-muted">
            {method === 'UPI_QR' ? 'UPI reference (optional)' : 'Approval code (optional)'}
            <Input value={reference} maxLength={128} onChange={(e) => setReference(e.target.value)} />
          </label>
          <p className="text-xs text-muted">Confirm on the payment app or card machine first. This POS does not verify it.</p>
        </>
      )}
      <Button type="submit" variant="primary" size="lg" className="w-full" disabled={!armed || !valid || tip === null || shortCash}>
        {method === 'CASH' ? 'Record cash' : 'Payment received'} {valid ? formatMoney(amount, outlet.currency) : ''}
      </Button>
    </form>
  );
}

function SplitBuilder({ orderId, mode }: { orderId: Id; mode: Exclude<Mode, 'FULL'> }) {
  const data = usePos((s) => s.data);
  const totals = orderTotals(data, orderId);
  const total = totals.grandTotalPaise;
  const money = (p: Paise) => formatMoney(p, data.outlet.currency);
  const [count, setCount] = useState(2);
  const [owners, setOwners] = useState<Record<Id, number>>({});
  const [custom, setCustom] = useState<string[]>(['', '']);

  let amounts: Paise[] = [];
  let problem: string | null = null;
  if (mode === 'EQUAL') {
    amounts = splitEqually(total, count);
  } else if (mode === 'ITEMS') {
    const assignment = Object.fromEntries(totals.lines.map((l) => [l.id, Math.min(owners[l.id] ?? 0, count - 1)]));
    amounts = splitByItems(total, totals.lines, assignment, count);
  } else {
    amounts = custom.map((v) => parseMoney(v) ?? 0);
  }
  problem = validateCustomSplit(total, amounts);

  return (
    <div className="space-y-3">
      {mode !== 'CUSTOM' && (
        <div className="flex items-center gap-3">
          <span className="text-sm text-muted">{mode === 'EQUAL' ? 'Guests' : 'Bills'}</span>
          <Button size="icon" aria-label="Fewer splits" disabled={count <= 2} onClick={() => setCount(count - 1)}>−</Button>
          <output className="w-8 text-center text-xl font-bold">{count}</output>
          <Button size="icon" aria-label="More splits" disabled={count >= 20} onClick={() => setCount(count + 1)}>+</Button>
        </div>
      )}
      {mode === 'ITEMS' && (
        <ul className="space-y-2">
          {activeLines(data, orderId).map((line) => (
            <li key={line.id} className="rounded-lg border border-line p-2">
              <p className="text-sm font-semibold">{line.quantity} × {line.itemNameSnapshot}</p>
              <div className="mt-1 flex flex-wrap gap-1" role="group" aria-label={`Bill for ${line.itemNameSnapshot}`}>
                {Array.from({ length: count }, (_, i) => (
                  <Button key={i} size="sm" active={Math.min(owners[line.id] ?? 0, count - 1) === i}
                    onClick={() => setOwners({ ...owners, [line.id]: i })}>Bill {i + 1}</Button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
      {mode === 'CUSTOM' ? (
        <div className="space-y-2">
          {custom.map((value, i) => (
            <label key={i} className="flex items-center gap-2 text-sm text-muted">
              <span className="w-14">Split {i + 1}</span>
              <Input inputMode="decimal" aria-label={`Split ${i + 1} amount`} value={value}
                onChange={(e) => setCustom(custom.map((v, j) => (j === i ? e.target.value : v)))} />
            </label>
          ))}
          <div className="flex gap-2">
            <Button size="sm" onClick={() => setCustom([...custom, ''])}>Add split</Button>
            {custom.length > 2 && <Button size="sm" onClick={() => setCustom(custom.slice(0, -1))}>Remove last</Button>}
          </div>
        </div>
      ) : (
        <ol className="grid grid-cols-2 gap-1 text-sm">
          {amounts.map((a, i) => <li key={i} className="rounded bg-surface-2 px-2 py-1">Split {i + 1}: <b>{money(a)}</b></li>)}
        </ol>
      )}
      {problem && <p role="alert" className="text-sm text-busy">{mode === 'ITEMS' ? 'Give every bill at least one item.' : problem}</p>}
      <Button variant="primary" size="lg" className="w-full" disabled={problem !== null}
        onClick={() => act('setSplitPlan', { orderId, amounts })}>Confirm split</Button>
    </div>
  );
}

export function SettlementDialog({ orderId, onClose }: { orderId: Id; onClose: () => void }) {
  const data = usePos((s) => s.data);
  const [mode, setMode] = useState<Mode>('FULL');
  const [chosenSplit, setChosenSplit] = useState(0);
  const [reversingId, setReversingId] = useState<Id | null>(null);
  const order = data.orders[orderId];
  if (!order) return null;

  const money = (p: Paise) => formatMoney(p, data.outlet.currency);
  const total = orderTotals(data, orderId).grandTotalPaise;
  const payments = paymentsOf(data, orderId);
  const paid = payments.reduce((a, p) => a + p.amountPaise, 0);
  const reversed = reversedPaymentsOf(data, orderId);
  const due = total - paid;
  const plan = data.splitPlans[orderId];
  const splitDue = (plan ?? []).map((share, i) =>
    share - payments.filter((p) => p.splitBillIndex === i + 1).reduce((a, p) => a + p.amountPaise, 0));
  const activeSplit = plan && (splitDue[chosenSplit] ?? 0) > 0 ? chosenSplit : splitDue.findIndex((v) => v > 0);
  const nextIndex = payments.reduce((max, p) => Math.max(max, p.splitBillIndex), 0) + 1;

  return (
    <Modal open onClose={onClose} title={`Settle ${order.invoiceNumber ?? order.offlineRef}`} className="w-[min(94vw,36rem)]">
      <dl className="mb-4 grid grid-cols-3 gap-2 text-center">
        {([['Total', total], ['Paid', paid], ['Due', due]] as const).map(([label, value]) => (
          // Due is the number the cashier acts on, so it carries the weight.
          <div key={label} className={cn('rounded-lg p-2', label === 'Due' ? 'border border-fg/40 bg-surface-2' : 'bg-surface')}>
            <dt className="text-xs uppercase text-muted">{label}</dt>
            <dd className={cn('font-bold tabular-nums', label === 'Due' ? 'text-2xl' : 'text-xl text-muted')} data-testid={`settle-${label.toLowerCase()}`}>{money(value)}</dd>
          </div>
        ))}
      </dl>

      {payments.length > 0 && (
        <ul className="mb-4 space-y-1 text-sm">
          {payments.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 border-b border-line py-1">
              <span className="min-w-0 flex-1">Split {p.splitBillIndex} · {methodLabel(p.paymentMethod)}{p.tipAmountPaise ? ` · tip ${money(p.tipAmountPaise)}` : ''}</span>
              <b>{money(p.amountPaise)}</b>
              {order.status !== 'PAID' && (
                <Button size="sm" variant="ghost" aria-label={`Reverse ${methodLabel(p.paymentMethod)} payment of ${money(p.amountPaise)}`}
                  onClick={() => setReversingId(p.id)}>Reverse</Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {reversed.length > 0 && (
        <ul className="mb-4 space-y-1 text-xs text-muted" aria-label="Reversed payments">
          {reversed.map((p) => (
            <li key={p.id}>
              Reversed: <s>{methodLabel(p.paymentMethod)} {money(p.amountPaise)}</s> · {p.reversalReason}
            </li>
          ))}
        </ul>
      )}
      {reversingId && (
        <ReasonDialog
          title="Reverse payment"
          suggestions={['Wrong amount', 'Wrong method', 'Payment did not go through']}
          confirmLabel="Reverse payment"
          onClose={() => setReversingId(null)}
          onConfirm={(reason) => act('reversePayment', { paymentId: reversingId, reason }).ok}
        />
      )}

      {order.status === 'PAID' ? (
        <div className="space-y-3">
          <p className="rounded-lg bg-ok/15 p-3 text-center text-lg font-bold text-ok">Paid in full</p>
          <div className="grid grid-cols-2 gap-2">
            <Button size="lg" onClick={() => useUi.getState().print({ kind: 'bill', orderId, duplicate: true })}>Print receipt</Button>
            <Button size="lg" variant="primary" onClick={onClose}>Done</Button>
          </div>
        </div>
      ) : (
        <>
          {paid === 0 && (
            <div className="mb-4 grid grid-cols-4 gap-2" role="group" aria-label="Split type">
              {([['FULL', 'No split'], ['EQUAL', 'Equally'], ['ITEMS', 'By item'], ['CUSTOM', 'Custom']] as const).map(([id, label]) => (
                <Button key={id} size="sm" active={mode === id}
                  onClick={() => {
                    setMode(id);
                    if (plan) act('setSplitPlan', { orderId, amounts: null });
                  }}>{label}</Button>
              ))}
            </div>
          )}
          {plan ? (
            <>
              <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Choose split">
                {plan.map((share, i) => (
                  <Button key={i} size="sm" active={activeSplit === i} disabled={splitDue[i] === 0} onClick={() => setChosenSplit(i)}>
                    Split {i + 1} · {splitDue[i] === 0 ? 'paid' : money(splitDue[i] ?? share)}
                  </Button>
                ))}
              </div>
              {activeSplit >= 0 && (
                <Tender key={`${activeSplit}-${paid}`} orderId={orderId} splitIndex={activeSplit + 1} duePaise={splitDue[activeSplit]!} />
              )}
            </>
          ) : mode === 'FULL' || paid > 0 ? (
            <Tender key={paid} orderId={orderId} splitIndex={nextIndex} duePaise={due} />
          ) : (
            <SplitBuilder key={mode} orderId={orderId} mode={mode} />
          )}
        </>
      )}
    </Modal>
  );
}
