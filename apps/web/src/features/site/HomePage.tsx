import { Boxes, ChefHat, LayoutGrid, Receipt, ShieldCheck, WifiOff } from 'lucide-react';
import type { TableStatus } from '@hospos/shared';
import { Link } from 'react-router';
import { STATUS_STYLE } from '@/features/floor/tableStyles';
import { currentAccount } from '@/lib/account';
import { cn } from '@/lib/utils';
import { linkButton, SiteLayout } from './SiteLayout';

const FEATURES = [
  { icon: Receipt, title: 'Billing', text: 'GST bills, discounts and coupons, split payments, UPI QR codes.' },
  { icon: LayoutGrid, title: 'Tables and bookings', text: 'A live floor plan, table moves and merges, reservations and a waitlist.' },
  { icon: ChefHat, title: 'Kitchen tickets', text: 'Tickets by station, add-ons and cancellations, cooking notes.' },
  { icon: Boxes, title: 'Menu and stock', text: 'Dishes, portions and add-ons, recipes that take ingredients out of stock.' },
  { icon: ShieldCheck, title: 'Staff and roles', text: 'Each person signs in with a PIN and does only what their role allows.' },
  { icon: WifiOff, title: 'Several terminals', text: 'Terminals share orders. An open terminal keeps billing if the internet drops and catches up later.' },
];

/** A still picture of the floor plan, so visitors see the product before reading about it. */
const PREVIEW: { label: string; status: TableStatus; detail: string; round?: boolean }[] = [
  { label: 'T1', status: 'AVAILABLE', detail: '2 Pax', round: true },
  { label: 'T2', status: 'KOT_RUNNING', detail: '₹1,355' },
  { label: 'T3', status: 'RESERVED', detail: 'Rahul · 8:30 pm' },
  { label: 'T4', status: 'AVAILABLE', detail: '4 Pax' },
  { label: 'T5', status: 'BILL_PRINTED', detail: '₹756' },
  { label: 'T6', status: 'OCCUPIED', detail: '₹1,082', round: true },
];

function FloorPreview() {
  return (
    <figure className="rounded-2xl border border-line bg-surface p-4 shadow-2xl shadow-black/30">
      <figcaption className="mb-3 flex items-center justify-between text-sm">
        <span className="font-bold">Main Dining</span>
        <span className="text-muted">Live floor plan</span>
      </figcaption>
      <ul className="grid grid-cols-3 gap-3" aria-label="Example tables">
        {PREVIEW.map((t) => {
          const style = STATUS_STYLE[t.status];
          return (
            <li key={t.label} className={cn('grid aspect-square place-items-center border-[3px] p-1 text-center leading-tight',
              t.round ? 'rounded-full' : 'rounded-xl', style.border)}>
              <span className="flex flex-col items-center gap-0.5">
                <span className="font-extrabold">{t.label}</span>
                <span className={cn('rounded-full px-1.5 text-[10px] font-bold uppercase tracking-wide', style.badge)}>{style.label}</span>
                <span className={cn('text-xs', t.status === 'AVAILABLE' ? 'text-muted' : 'font-bold')}>{t.detail}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </figure>
  );
}

export function HomePage() {
  const account = currentAccount();
  return (
    <SiteLayout>
      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 lg:grid-cols-[1.1fr_1fr] lg:py-20">
          <div className="space-y-5">
          <h1 className="text-4xl font-black leading-tight sm:text-5xl">Restaurant billing that keeps up with service</h1>
          <p className="max-w-xl text-lg text-muted">Take orders, send them to the kitchen and settle the bill, from the counter, a tablet or a phone.</p>
          <div className="flex flex-wrap gap-3">
            {account ? (
              <a href="/pos/tables" className={linkButton(true)}>Open billing for {account.businessName}</a>
            ) : (
              <>
                <Link to="/signup" className={linkButton(true)}>Start your free 14-day trial</Link>
                <a href="/pos/tables" className={linkButton()}>Try the demo</a>
              </>
            )}
          </div>
          </div>
          <FloorPreview />
        </section>

        <section aria-labelledby="features" className="mx-auto max-w-5xl px-4 pb-12">
          <h2 id="features" className="mb-4 text-center text-2xl font-bold">What it does</h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <li key={title} className="rounded-2xl border border-line bg-surface p-4">
                <Icon className="mb-2 size-6 text-brand" aria-hidden />
                <h3 className="font-bold">{title}</h3>
                <p className="text-sm text-muted">{text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="pricing" className="mx-auto max-w-xl space-y-2 px-4 pb-16 text-center">
          <h2 id="pricing" className="text-2xl font-bold">Pricing</h2>
          <p className="text-muted">Every new account starts with a free 14-day trial. No card is needed. Paid plans will be announced.</p>
        </section>
      </main>
    </SiteLayout>
  );
}
