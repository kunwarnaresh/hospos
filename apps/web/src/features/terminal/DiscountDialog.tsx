import { parseMoney, type BillDiscount, type Discount, type Id } from '@hospos/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { act, usePos } from '@/store/posStore';

export type DiscountTarget = { orderId: Id } | { lineId: Id };

export function DiscountDialog({ target, onClose }: { target: DiscountTarget; onClose: () => void }) {
  const current: Discount | BillDiscount | null | undefined = usePos((s) =>
    'lineId' in target ? s.data.lines[target.lineId]?.discount : s.data.orders[target.orderId]?.billDiscount);
  const isBill = 'orderId' in target;
  const [type, setType] = useState<Discount['type']>(current?.type ?? 'PERCENT');
  const [text, setText] = useState(current ? String(current.value / 100) : '');
  // Only bill discounts carry a reason.
  const savedReason = (current as Partial<BillDiscount> | null | undefined)?.reason ?? '';
  const [reason, setReason] = useState(savedReason.startsWith('Coupon ') ? '' : savedReason);
  const [coupon, setCoupon] = useState('');
  // Percent is stored in basis points and flat amounts in paise: both are the input x 100.
  const value = parseMoney(text);

  const apply = (discount: Discount | null) => {
    const result = 'lineId' in target
      ? act('setLineDiscount', { lineId: target.lineId, discount })
      : act('setBillDiscount', { orderId: target.orderId, discount: discount && { ...discount, reason } });
    if (result.ok) onClose();
  };

  return (
    <Modal open onClose={onClose} title={isBill ? 'Bill discount' : 'Item discount'}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (value) apply({ type, value }); }}>
        <div className="grid grid-cols-2 gap-2">
          <Button active={type === 'PERCENT'} onClick={() => setType('PERCENT')}>Percent</Button>
          <Button active={type === 'FLAT'} onClick={() => setType('FLAT')}>Amount</Button>
        </div>
        {type === 'PERCENT' && (
          <div className="grid grid-cols-4 gap-2">
            {[5, 10, 15, 20].map((p) => <Button key={p} size="sm" active={text === String(p)} onClick={() => setText(String(p))}>{p}%</Button>)}
          </div>
        )}
        <Input inputMode="decimal" aria-label="Discount value" placeholder={type === 'PERCENT' ? 'Percent' : 'Amount'}
          value={text} onChange={(e) => setText(e.target.value)} />
        {isBill && <Input aria-label="Discount reason" placeholder="Reason (required)" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="danger" disabled={!current} onClick={() => apply(null)}>Remove</Button>
          <Button type="submit" variant="primary" disabled={!value || (isBill && !reason.trim())}>Apply</Button>
        </div>
      </form>
      {'orderId' in target && (
        <form className="mt-4 flex gap-2 border-t border-line pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (act('applyCoupon', { orderId: target.orderId, code: coupon }).ok) onClose();
          }}>
          <Input aria-label="Coupon code" placeholder="Coupon code" value={coupon} onChange={(e) => setCoupon(e.target.value)} />
          <Button type="submit" disabled={!coupon.trim()}>Apply coupon</Button>
        </form>
      )}
    </Modal>
  );
}
