import type { IsoDateTime, OrderSource, Paise } from '@hospos/shared';
import QRCode from 'qrcode';
import type { ReactNode } from 'react';

/** Amount without the currency sign, always with paise: "1,234.50". */
export const amt = (paise: Paise) =>
  (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Amount with the rupee sign and paise: "₹1,234.50". */
export const rupees = (paise: Paise) => `${paise < 0 ? '-' : ''}₹${amt(Math.abs(paise))}`;

/** "2.5%" from basis points. */
export const pct = (bps: number) => `${bps / 100}%`;

/** Date as DD-MM-YYYY and time as hh:mm AM, in the outlet's time zone. */
export function dateTime(at: IsoDateTime, timeZone: string) {
  const when = new Date(at);
  const date = when.toLocaleDateString('en-IN', { timeZone, day: '2-digit', month: '2-digit', year: 'numeric' }).replaceAll('/', '-');
  const time = when.toLocaleTimeString('en-IN', { timeZone, hour: '2-digit', minute: '2-digit', hour12: true }).toUpperCase();
  return { date, time };
}

export const SOURCE_LABELS: Record<OrderSource, string> = {
  DINE_IN: 'Dine-in', TAKEAWAY: 'Takeaway', DIRECT_DELIVERY: 'Delivery', ZOMATO: 'Zomato', SWIGGY: 'Swiggy',
  ONDC: 'ONDC', MAGICPIN: 'magicpin', BLINKIT_QUICK_SUPPLY: 'Blinkit',
};

/** Label and value on one line, the value pushed right. */
export const Row = ({ label, value, className }: { label: ReactNode; value: ReactNode; className?: string }) => (
  <div className={`p-row ${className ?? ''}`}><span>{label}</span><span className="p-num">{value}</span></div>
);

export const Rule = ({ double }: { double?: boolean }) => <hr className={double ? 'p-rule p-rule-double' : 'p-rule'} />;

/** Phone number with all but the last four digits hidden, for privacy on a printed slip. */
export const maskPhone = (phone: string) => {
  const digits = phone.replace(/\D/g, '');
  return digits.length > 4 ? `${'X'.repeat(digits.length - 4)}${digits.slice(-4)}` : phone;
};

/** A QR code drawn synchronously as SVG, so it is on the page before the print dialog opens. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const size = modules.size;
  let path = '';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) if (modules.get(y, x)) path += `M${x + 2} ${y + 2}h1v1h-1z`;
  }
  return (
    <svg className="p-qr" viewBox={`0 0 ${size + 4} ${size + 4}`} role="img" aria-label={label} data-uri={text}
      shapeRendering="crispEdges">
      <rect width="100%" height="100%" fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
