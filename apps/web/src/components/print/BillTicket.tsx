import { activeLines, orderTotals, paymentsOf, tableLabel } from '@hospos/domain';
import {
  amountInWords, ECO_SOURCES, stateWithCode, upiPaymentUri, type Id, type PaymentMethod, type TaxSlab,
} from '@hospos/shared';
import { usePos } from '@/store/posStore';
import { amt, dateTime, maskPhone, pct, QrCode, rupees, Row, Rule, SOURCE_LABELS } from './parts';

const METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Cash', UPI_QR: 'UPI', CREDIT_CARD: 'Credit card', DEBIT_CARD: 'Debit card', WALLET: 'Wallet',
  AGGREGATOR_PREPAID: 'Prepaid online', CREDIT_ACCOUNT: 'On account',
};

/** Tax lines for the totals block, one per tax and rate. */
function taxLines(slabs: TaxSlab[]) {
  return slabs.filter((s) => s.rateBps > 0).flatMap((s) => [
    s.cgstPaise > 0 && { label: `CGST @ ${pct(s.rateBps / 2)}`, value: s.cgstPaise },
    s.sgstPaise > 0 && { label: `SGST @ ${pct(s.rateBps / 2)}`, value: s.sgstPaise },
    s.igstPaise > 0 && { label: `IGST @ ${pct(s.rateBps)}`, value: s.igstPaise },
    s.vatPaise > 0 && { label: `VAT @ ${pct(s.rateBps)}`, value: s.vatPaise },
  ]).filter((x): x is { label: string; value: number } => !!x);
}

/**
 * Customer bill for an 80 or 58 mm receipt printer. Carries what Rule 46 of the
 * CGST Rules asks of a tax invoice (Rule 49 for a bill of supply), the FSSAI
 * licence number, and the consumer notices on service charge.
 */
export function BillTicket({ orderId, duplicate }: { orderId: Id; duplicate?: boolean }) {
  const d = usePos((s) => s.data);
  const order = d.orders[orderId];
  if (!order) return null;
  const { outlet } = d;
  const totals = orderTotals(d, orderId);
  const lines = activeLines(d, orderId);
  const payments = paymentsOf(d, orderId);
  const scheme = order.taxScheme ?? outlet.taxScheme;
  const eco = ECO_SOURCES[order.orderSource];
  const composite = scheme === 'COMPOSITION_GST';
  const gst = scheme === 'REGULAR_GST' || composite;
  const title = eco || scheme === 'NONE' ? 'BILL' : composite ? 'BILL OF SUPPLY' : 'TAX INVOICE';
  const taxes = taxLines(totals.slabs);
  const taxedSlabs = totals.slabs.filter((s) => s.rateBps > 0);
  const anyIgst = taxedSlabs.some((s) => s.igstPaise > 0);
  const taxablePaise = totals.slabs.reduce((a, s) => a + s.taxablePaise, 0);
  const paid = payments.reduce((a, p) => a + p.amountPaise, 0);
  const tips = payments.reduce((a, p) => a + p.tipAmountPaise, 0);
  const balance = totals.grandTotalPaise - paid;
  const quantity = lines.reduce((a, l) => a + l.quantity, 0);
  const anyInclusive = lines.some((l) => l.isTaxInclusive && !eco);
  const issued = dateTime(order.billedAt ?? order.createdAt, outlet.timezone);
  const waiter = order.waiterId ? d.staff[order.waiterId]?.fullName : undefined;
  const customer = !order.buyer && order.customerId ? d.customers[order.customerId] : undefined;
  const reference = order.invoiceNumber ?? order.orderNumber ?? order.offlineRef;

  let upi: string | null = null;
  if (balance > 0 && outlet.upiVpa && !eco && order.status !== 'PAID') {
    try {
      upi = upiPaymentUri({ vpa: outlet.upiVpa, payeeName: outlet.outletName, amountPaise: balance, reference, note: `Bill ${reference}` });
    } catch { upi = null; }
  }

  return (
    <article className="ticket" data-testid="bill-ticket">
      <header className="p-center">
        <div className="p-brand">{outlet.outletName}</div>
        <div>{outlet.addressLine1}</div>
        <div>{outlet.city}, {outlet.state} - {outlet.pincode}</div>
        {outlet.phone && <div>Ph: {outlet.phone}</div>}
        {outlet.gstin && <div className="p-strong">GSTIN: {outlet.gstin}</div>}
        {outlet.fssaiNumber && <div>FSSAI Lic. No.: {outlet.fssaiNumber}</div>}
      </header>
      {outlet.isDemo && <div className="p-banner">DEMO DATA - NOT A VALID INVOICE</div>}
      <Rule double />
      <div className="p-center">
        <div className="p-title">{title}</div>
        <div className="p-small">{duplicate ? 'DUPLICATE COPY' : 'ORIGINAL FOR RECIPIENT'}</div>
      </div>
      <Rule />

      <section className="p-meta">
        <Row label="Invoice No." value={order.invoiceNumber ?? 'Not issued'} className="p-strong" />
        <Row label="Date" value={`${issued.date} ${issued.time}`} />
        <Row label="Order No." value={order.orderNumber ?? order.offlineRef} />
        <Row label={order.tableId ? 'Table' : 'Order type'}
          value={order.tableId ? `${tableLabel(d, order.tableId)} · ${SOURCE_LABELS[order.orderSource]}` : SOURCE_LABELS[order.orderSource]} />
        {order.tableId && order.paxCount > 0 && <Row label="Guests" value={order.paxCount} />}
        {waiter && <Row label="Served by" value={waiter} />}
        {/* A restaurant's place of supply is where the food is served: section 12(2) of the IGST Act. */}
        {gst && <Row label="Place of supply" value={stateWithCode(outlet.state, outlet.gstin)} />}
        {customer && <Row label="Customer" value={`${customer.name}${customer.phone ? ` (${maskPhone(customer.phone)})` : ''}`} />}
      </section>

      {order.buyer && (
        <section data-testid="bill-buyer">
          <Rule />
          <div className="p-strong">Billed to</div>
          <div>{order.buyer.name}</div>
          <div>{order.buyer.address}</div>
          <div>GSTIN: {order.buyer.gstin}</div>
          <div>State: {stateWithCode('', order.buyer.gstin)}</div>
        </section>
      )}
      <Rule />

      <table className="p-items">
        <thead>
          <tr><th>Item</th><th className="p-num">Qty</th><th className="p-num p-rate">Rate</th><th className="p-num">Amount</th></tr>
        </thead>
        {lines.map((l) => {
          const notes = [
            l.hsnCode && `${l.hsnCode.length === 6 && l.hsnCode.startsWith('99') ? 'SAC' : 'HSN'} ${l.hsnCode}`,
            !eco && scheme !== 'NONE' && !composite && l.gstRateBps > 0 && `${l.isStateVat ? 'VAT' : 'GST'} ${pct(l.gstRateBps)}`,
            l.discount && `Disc ${l.discount.type === 'PERCENT' ? pct(l.discount.value) : rupees(l.discount.value)}`,
          ].filter(Boolean);
          return (
            <tbody key={l.id}>
              <tr className="p-line">
                <td>{l.itemNameSnapshot}{l.isTaxInclusive && !eco ? ' *' : ''}</td>
                <td className="p-num">{l.quantity}</td>
                <td className="p-num p-rate">{amt(l.unitPricePaise)}</td>
                <td className="p-num">{amt(l.unitPricePaise * l.quantity)}</td>
              </tr>
              {l.selectedModifiers.length > 0 && (
                <tr className="p-sub"><td colSpan={4}>+ {l.selectedModifiers.map((m) => m.optionName).join(', ')}</td></tr>
              )}
              <tr className="p-sub"><td colSpan={4}>{notes.join(' | ')}<span className="p-only58"> | @ {amt(l.unitPricePaise)}</span></td></tr>
            </tbody>
          );
        })}
      </table>
      <Rule />
      <Row label={`Items: ${lines.length}`} value={`Qty: ${quantity}`} className="p-small" />
      <Rule />

      <section>
        <Row label="Sub total" value={amt(totals.subtotalPaise)} />
        {totals.discountPaise > 0 && (
          <Row label={`Discount${order.billDiscount?.reason ? ` (${order.billDiscount.reason})` : ''}`} value={`-${amt(totals.discountPaise)}`} />
        )}
        {totals.packagingPaise > 0 && <Row label="Packaging charges" value={amt(totals.packagingPaise)} />}
        {totals.serviceChargePaise > 0 && (
          <Row label={`Service charge @ ${pct(order.serviceChargeBps)} (voluntary)`} value={amt(totals.serviceChargePaise)} />
        )}
        {taxes.length > 0 && <Row label="Taxable value" value={amt(taxablePaise)} className="p-strong" />}
        {taxes.map((t) => <Row key={t.label} label={t.label} value={amt(t.value)} />)}
        {totals.roundOffPaise !== 0 && <Row label="Round off" value={`${totals.roundOffPaise > 0 ? '+' : ''}${amt(totals.roundOffPaise)}`} />}
      </section>
      <Rule double />
      <Row label="GRAND TOTAL" value={rupees(totals.grandTotalPaise)} className="p-total" />
      <Rule double />
      <div className="p-small">{amountInWords(totals.grandTotalPaise)}</div>

      {taxedSlabs.length > 0 && (
        <section>
          <Rule />
          <div className="p-strong">Tax summary</div>
          <table className="p-tax">
            <thead>
              <tr>
                <th>Tax</th><th className="p-num">Taxable</th>
                {anyIgst
                  ? <th className="p-num p-split">IGST</th>
                  : <><th className="p-num p-split">CGST</th><th className="p-num p-split">SGST</th></>}
                <th className="p-num">Total tax</th>
              </tr>
            </thead>
            <tbody>
              {taxedSlabs.map((s) => {
                const tax = s.cgstPaise + s.sgstPaise + s.igstPaise + s.vatPaise;
                const vat = s.taxScheme === 'VAT';
                return (
                  <tr key={`${s.taxScheme}:${s.rateBps}`}>
                    <td>{vat ? 'VAT' : 'GST'} {pct(s.rateBps)}</td>
                    <td className="p-num">{amt(s.taxablePaise)}</td>
                    {anyIgst
                      ? <td className="p-num p-split">{vat ? '-' : amt(s.igstPaise)}</td>
                      : <><td className="p-num p-split">{vat ? '-' : amt(s.cgstPaise)}</td><td className="p-num p-split">{vat ? '-' : amt(s.sgstPaise)}</td></>}
                    <td className="p-num">{amt(tax)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      {(payments.length > 0 || balance > 0) && (
        <section>
          <Rule />
          {payments.map((p) => (
            <Row key={p.id} label={`Paid by ${METHOD_LABELS[p.paymentMethod]}${p.transactionRef ? ` (${p.transactionRef})` : ''}`} value={amt(p.amountPaise)} />
          ))}
          {tips > 0 && <Row label="Tip (thank you!)" value={amt(tips)} />}
          {balance > 0
            ? <Row label="BALANCE DUE" value={rupees(balance)} className="p-strong" />
            : payments.length > 0 && <div className="p-center p-strong">*** PAID ***</div>}
        </section>
      )}

      {upi && (
        <section className="p-center">
          <Rule />
          <QrCode text={upi} label="UPI payment QR code" />
          <div className="p-strong">Scan to pay {rupees(balance)} with any UPI app</div>
          <div className="p-small">UPI ID: {outlet.upiVpa}</div>
        </section>
      )}

      <Rule />
      <footer className="p-notes">
        {eco && <p>GST on this supply is paid by {eco} under section 9(5) of the CGST Act, 2017. No GST is charged on this bill.</p>}
        {composite && <p>Composition taxable person, not eligible to collect tax on supplies.</p>}
        {title === 'TAX INVOICE' && gst && <p>Tax payable on reverse charge: No</p>}
        {anyInclusive && <p>* Price includes tax.</p>}
        {totals.serviceChargePaise > 0 && <p>Service charge is voluntary. You may ask us to remove it.</p>}
        {lines.some((l) => l.isStateVat) && gst && !eco && <p>Liquor is outside GST and is taxed under state VAT.</p>}
        {order.buyer
          ? <p className="p-sign">For {outlet.outletName}<br /><br /><br />Authorised signatory</p>
          : <p>This is a computer-generated invoice.</p>}
        <p className="p-center p-strong">Thank you. Please visit again!</p>
      </footer>
    </article>
  );
}
