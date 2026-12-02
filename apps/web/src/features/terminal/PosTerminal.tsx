import { bestsellerIds, COUNTER_SOURCES, formatMoney, stockLevel, type Id, type CounterSource, type MenuItem, type OrderSource } from '@hospos/shared';
import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { AppHeader } from '@/components/AppHeader';
import { ReasonDialog } from '@/components/ReasonDialog';
import { SettlementDialog } from '@/components/SettlementDialog';
import { Button } from '@/components/ui/button';
import { useNow } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { activeLines, orderTotals, zonePrice, type OrderTarget } from '@hospos/domain';
import { prepareSettlement, printBill, sendKot } from '@/store/orderActions';
import { act, usePos } from '@/store/posStore';
import { useUi } from '@/store/uiStore';
import { CartPane } from './CartPane';
import { CategoryRail } from './CategoryRail';
import { DiscountDialog, type DiscountTarget } from './DiscountDialog';
import { DEFAULT_FILTERS, filterItems, type MenuFilters } from './filters';
import { MenuMatrix, type MenuEntry } from './MenuMatrix';
import { ModifierDialog } from './ModifierDialog';

type Overlay =
  | { kind: 'modifiers'; itemId: Id }
  | { kind: 'discount'; target: DiscountTarget }
  | { kind: 'void'; lineId: Id }
  | { kind: 'cancel'; orderId: Id }
  | { kind: 'settle'; orderId: Id };

const isCounterSource = (s: OrderSource): s is CounterSource => (COUNTER_SOURCES as readonly string[]).includes(s);

function Terminal({ tableId }: { tableId: Id | null }) {
  const data = usePos((s) => s.data);
  const navigate = useNavigate();
  const now = useNow();
  const [filters, setFilters] = useState<MenuFilters>(DEFAULT_FILTERS);
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [pane, setPane] = useState<'menu' | 'cart'>('menu');
  const [counterType, setCounterType] = useState<CounterSource>('TAKEAWAY');
  const searchRef = useRef<HTMLInputElement>(null);

  const table = tableId ? data.tables[tableId] : undefined;
  const orderId = tableId ? (table?.activeOrderId ?? null) : data.counterOrderId;
  const order = orderId ? data.orders[orderId] : undefined;
  const orderType: OrderSource = order?.orderSource ?? (tableId ? 'DINE_IN' : counterType);
  const target: OrderTarget = tableId ? { tableId } : { counter: isCounterSource(orderType) ? orderType : 'TAKEAWAY' };
  const multiplier = table ? (data.zones[table.zoneId]?.priceMultiplier ?? 1) : 1;
  const priceOf = (item: MenuItem) => zonePrice(item.basePricePaise, multiplier);
  const dirty = table?.status === 'DIRTY_CLEANING';
  const locked = order?.status === 'BILLED';

  const categories = Object.values(data.categories).filter((c) => c.isActive).sort((a, b) => a.sortOrder - b.sortOrder);
  const allItems = Object.values(data.items).filter((i) => !i.isArchived && data.categories[i.categoryId]?.isActive !== false);
  const stockOf = (item: MenuItem) => stockLevel(item, data.recipe, data.inventory, now);
  const optionsOf = (itemId: Id) => Object.values(data.modifiers).filter((m) => m.menuItemId === itemId);
  const cart = orderId ? activeLines(data, orderId) : [];
  const visible = filterItems(allItems, filters, bestsellerIds(data.history), (i) => stockOf(i).isOut);
  const entries: MenuEntry[] = visible.map((item) => ({
    item,
    pricePaise: priceOf(item),
    stock: stockOf(item),
    inCart: cart.filter((l) => l.menuItemId === item.id).reduce((a, l) => a + l.quantity, 0),
    hasOptions: optionsOf(item.id).length > 0,
  }));

  /** Simple items are added at once; items with options open the modifier dialog. */
  const pick = (itemId: Id): boolean => {
    if (optionsOf(itemId).length > 0) {
      setOverlay({ kind: 'modifiers', itemId });
      return true;
    }
    return act('addItem', { target, menuItemId: itemId }).ok;
  };

  const submitSearch = (): boolean => {
    const query = filters.query.trim().toLowerCase();
    if (!query) return false;
    // An exact code (as sent by a barcode scanner) wins over partial matches.
    const match = allItems.find((i) => i.itemCode.toLowerCase() === query) ?? (visible.length === 1 ? visible[0] : undefined);
    if (!match) {
      useUi.getState().toast('error', visible.length ? 'Several items match. Tap one.' : 'No item matches.');
      return false;
    }
    return pick(match.id);
  };

  const withOrder = (run: (id: Id) => void) => () => { if (orderId) run(orderId); };
  const handleSendKot = withOrder((id) => { if (!locked) sendKot(id); });
  const handlePrint = withOrder((id) => {
    if (locked) useUi.getState().print({ kind: 'bill', orderId: id, duplicate: true });
    else printBill(id);
  });
  const handleSettle = withOrder((id) => { if (prepareSettlement(id)) setOverlay({ kind: 'settle', orderId: id }); });

  const changeType = (type: OrderSource) => {
    if (type === orderType) return;
    if (type === 'DINE_IN') {
      // Items not yet with the kitchen follow the guest to the table they choose.
      const movable = !!order && !order.tableId && cart.length > 0 && cart.every((l) => l.itemStatus === 'PENDING_KOT');
      useUi.getState().toast('success', movable
        ? 'Choose a table for this order.'
        : 'Choose a table for a new dine-in order.');
      navigate('/pos/tables', movable ? { state: { seatOrderId: order.id } } : undefined);
      return;
    }
    if (!isCounterSource(type)) return;
    if (order) {
      if (!act('setOrderType', { orderId: order.id, source: type }).ok) return;
    }
    setCounterType(type);
    if (tableId) navigate('/pos/terminal/counter');
  };

  // Keep the shortcut handlers current without re-subscribing on every render.
  const shortcuts = useRef<Record<string, () => void>>({});
  useEffect(() => {
    shortcuts.current = {
      '/': () => searchRef.current?.focus(),
      F2: handleSendKot,
      F4: handlePrint,
      F8: handleSettle,
    };
  });
  const overlayOpen = overlay !== null;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const action = shortcuts.current[event.key];
      if (!action || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      const typing = event.target instanceof HTMLElement && event.target.matches('input, textarea, select');
      if (event.key === '/' && typing) return;
      event.preventDefault();
      if (!overlayOpen) action();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [overlayOpen]);

  const modifierItem = overlay?.kind === 'modifiers' ? data.items[overlay.itemId] : undefined;
  const voidLine = overlay?.kind === 'void' ? data.lines[overlay.lineId] : undefined;
  const close = () => setOverlay(null);

  return (
    <div className="flex h-full flex-col">
      <AppHeader />
      {dirty && table && (
        <div role="alert" className="flex items-center justify-between gap-3 border-b-2 border-dirty bg-dirty/15 px-3 py-2 text-sm font-semibold">
          Table {table.tableNumber} needs cleaning before a new order.
          <Button size="sm" variant="success" onClick={() => act('markClean', { tableId: table.id })}>Mark Clean</Button>
        </div>
      )}
      {/* Three panes from tablet width up. Phones show the menu or the cart, one at a time. */}
      <div className="flex min-h-0 flex-1 flex-col md:grid md:grid-cols-[18%_47%_35%] md:grid-rows-[minmax(0,1fr)]">
        <div className={cn('flex min-h-0 flex-1 flex-col md:contents', pane === 'cart' && 'max-md:hidden')}>
          <CategoryRail categories={categories} filters={filters} onChange={(patch) => setFilters((f) => ({ ...f, ...patch }))} />
          <MenuMatrix
            entries={entries}
            currency={data.outlet.currency}
            query={filters.query}
            searchRef={searchRef}
            disabled={!!locked || !!dirty}
            onQuery={(query) => setFilters((f) => ({ ...f, query }))}
            onPick={pick}
            onSubmit={() => !locked && !dirty && submitSearch()}
          />
        </div>
        <div className={cn('flex min-h-0 flex-1 flex-col md:contents', pane === 'menu' && 'max-md:hidden')}>
          <CartPane
            orderId={orderId}
            target={target}
            orderType={orderType}
            onOrderType={changeType}
            canSell={(id) => { const item = data.items[id]; return !!item && !item.isArchived && !stockOf(item).isOut; }}
            suggestedPrice={(id) => priceOf(data.items[id]!)}
            onSuggest={pick}
            onDiscount={(discountTarget) => setOverlay({ kind: 'discount', target: discountTarget })}
            onVoid={(lineId) => setOverlay({ kind: 'void', lineId })}
            onSendKot={handleSendKot}
            onPrintBill={handlePrint}
            onSettle={handleSettle}
            onCancel={withOrder((id) => setOverlay({ kind: 'cancel', orderId: id }))}
          />
        </div>
      </div>
      <nav aria-label="Switch panel" className="grid grid-cols-2 gap-2 border-t border-line bg-surface p-2 md:hidden">
        <Button size="lg" active={pane === 'menu'} onClick={() => setPane('menu')}>Menu</Button>
        <Button size="lg" active={pane === 'cart'} onClick={() => setPane('cart')}>
          Cart · {cart.reduce((a, l) => a + l.quantity, 0)} ·{' '}
          {formatMoney(orderTotals(data, orderId ?? '').grandTotalPaise, data.outlet.currency)}
        </Button>
      </nav>

      {modifierItem && (
        <ModifierDialog
          item={modifierItem}
          options={optionsOf(modifierItem.id)}
          basePricePaise={priceOf(modifierItem)}
          priceMultiplier={multiplier}
          currency={data.outlet.currency}
          onClose={close}
          onAdd={(optionIds, quantity) => act('addItem', { target, menuItemId: modifierItem.id, optionIds, quantity }).ok}
        />
      )}
      {overlay?.kind === 'discount' && <DiscountDialog target={overlay.target} onClose={close} />}
      {voidLine && (
        <ReasonDialog
          title={`Void ${voidLine.itemNameSnapshot}`}
          suggestions={['Guest changed mind', 'Wrong item', 'Kitchen out of stock']}
          confirmLabel="Void and notify kitchen"
          onClose={close}
          onConfirm={(reason) => {
            const result = act('voidLine', { lineId: voidLine.id, reason });
            if (result.ok && useUi.getState().autoPrint) useUi.getState().print({ kind: 'kot', kotIds: [result.value] });
            return result.ok;
          }}
        />
      )}
      {overlay?.kind === 'cancel' && (
        <ReasonDialog
          title="Cancel this order"
          suggestions={['Guest left', 'Opened by mistake']}
          confirmLabel="Cancel order"
          onClose={close}
          onConfirm={(reason) => act('cancelOrder', { orderId: overlay.orderId, reason }).ok}
        />
      )}
      {overlay?.kind === 'settle' && <SettlementDialog orderId={overlay.orderId} onClose={close} />}
    </div>
  );
}

/** Route `/pos/terminal/:tableId`; the id `counter` serves takeaway and delivery. */
export function PosTerminal() {
  const { tableId = 'counter' } = useParams();
  const table = usePos((s) => s.data.tables[tableId]);
  if (tableId === 'counter') return <Terminal key="counter" tableId={null} />;
  if (!table || table.isArchived) return <Navigate to="/pos/tables" replace />;
  if (table.mergedParentTableId) return <Navigate to={`/pos/terminal/${table.mergedParentTableId}`} replace />;
  return <Terminal key={table.id} tableId={table.id} />;
}
