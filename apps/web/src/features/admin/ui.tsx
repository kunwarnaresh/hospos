// Building blocks shared by the admin screens.
import { parseMoney } from '@hospos/shared';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { useUi } from '@/store/uiStore';

export function Section({ title, hint, action, children }: {
  title: string; hint?: string; action?: ReactNode; children: ReactNode;
}) {
  return (
    <section aria-label={title} className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold">{title}</h2>
          {hint && <p className="text-sm text-muted">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export interface Column<T> { header: string; cell: (row: T) => ReactNode; numeric?: boolean }

export function DataTable<T>({ label, rows, columns, rowKey, search, actions, empty }: {
  label: string;
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  /** Text to match when searching; the search box is shown only when given. */
  search?: (row: T) => string;
  actions?: (row: T) => ReactNode;
  empty: string;
}) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const shown = search && needle ? rows.filter((r) => search(r).toLowerCase().includes(needle)) : rows;
  return (
    <div className="space-y-2">
      {search && (
        <Input className="max-w-sm" aria-label={`Search ${label}`} placeholder={`Search ${label.toLowerCase()}`}
          value={query} onChange={(e) => setQuery(e.target.value)} />
      )}
      {/* On a phone each row becomes a card with its column names beside the values. */}
      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table role="table" className="w-full text-left text-sm max-sm:block" aria-label={label}>
          <thead className="max-sm:hidden">
            <tr className="border-b border-line text-xs uppercase text-muted">
              {columns.map((c) => <th key={c.header} scope="col" className={c.numeric ? 'p-2 text-right' : 'p-2'}>{c.header}</th>)}
              {actions && <th scope="col" className="p-2"><span className="sr-only">Actions</span></th>}
            </tr>
          </thead>
          <tbody className="max-sm:block">
            {shown.map((row) => (
              <tr key={rowKey(row)} role="row" className="border-b border-line last:border-0 max-sm:block max-sm:py-1">
                {columns.map((c) => (
                  <td key={c.header} role="cell" data-label={c.header}
                    className={cn('p-2 max-sm:flex max-sm:justify-between max-sm:gap-4 max-sm:py-1 max-sm:before:shrink-0 max-sm:before:text-muted max-sm:before:content-[attr(data-label)]',
                      c.numeric && 'text-right tabular-nums')}>
                    <div className="min-w-0 break-words max-sm:text-right">{c.cell(row)}</div>
                  </td>
                ))}
                {actions && (
                  <td role="cell" className="p-2 max-sm:block"><div className="flex justify-end gap-1.5 max-sm:flex-wrap max-sm:justify-start">{actions(row)}</div></td>
                )}
              </tr>
            ))}
            {shown.length === 0 && (
              <tr className="max-sm:block"><td className="p-4 text-center text-muted max-sm:block" colSpan={columns.length + 1}>{needle ? 'Nothing matches.' : empty}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export type Values = Record<string, string | boolean>;

export type Field = { name: string; label: string; hint?: string } & (
  | { type: 'text' | 'number' | 'money' | 'password'; maxLength?: number }
  | { type: 'select'; options: ReadonlyArray<{ value: string; label: string }> }
  | { type: 'checkbox' }
);

// What the person typed, turned into what the command expects. Text that is not a
// number becomes NaN, which the command rejects with its own message.
export const toNumber = (v: string | boolean) => (String(v).trim() === '' ? Number.NaN : Number(v));

/** Rupees (or a percentage) with up to two decimals, as hundredths. A leading minus is allowed. */
export function toHundredths(v: string | boolean): number {
  const raw = String(v).trim();
  const negative = raw.startsWith('-');
  const value = parseMoney(negative ? raw.slice(1) : raw);
  if (value === null) return Number.NaN;
  return negative ? -value : value;
}

export const fromHundredths = (value: number) => String(value / 100);

export function FieldInput({ field, value, onChange }: {
  field: Field; value: string | boolean; onChange: (value: string | boolean) => void;
}) {
  if (field.type === 'checkbox') {
    return (
      <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
        <input type="checkbox" className="size-5" checked={value === true} onChange={(e) => onChange(e.target.checked)} />
        <span>{field.label}{field.hint && <span className="block text-xs font-normal text-muted">{field.hint}</span>}</span>
      </label>
    );
  }
  return (
    <label className="block text-sm text-muted">
      {field.label}
      {field.type === 'select' ? (
        <Select aria-label={field.label} value={String(value)} onChange={(e) => onChange(e.target.value)}>
          {field.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
      ) : (
        <Input aria-label={field.label} value={String(value)} maxLength={field.maxLength} autoComplete="off"
          type={field.type === 'password' ? 'password' : 'text'}
          inputMode={field.type === 'money' ? 'decimal' : field.type === 'number' || field.type === 'password' ? 'numeric' : undefined}
          onChange={(e) => onChange(e.target.value)} />
      )}
      {field.hint && <span className="mt-0.5 block text-xs">{field.hint}</span>}
    </label>
  );
}

export function FormDialog({ title, fields, initial, submitLabel = 'Save', onSubmit, onClose }: {
  title: string;
  fields: Field[];
  initial: Values;
  submitLabel?: string;
  /** Return true to close the dialog. */
  onSubmit: (values: Values) => boolean;
  onClose: () => void;
}) {
  const [values, setValues] = useState<Values>(initial);
  return (
    <Modal open onClose={onClose} title={title}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (onSubmit(values)) onClose(); }}>
        {fields.map((field) => (
          <FieldInput key={field.name} field={field} value={values[field.name] ?? ''}
            onChange={(v) => setValues((current) => ({ ...current, [field.name]: v }))} />
        ))}
        <div className="grid grid-cols-2 gap-2">
          <Button size="lg" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" size="lg">{submitLabel}</Button>
        </div>
      </form>
    </Modal>
  );
}

/** A destructive action that asks first. */
export function ConfirmButton({ label, name, title, message, confirmLabel, onConfirm }: {
  label: string;
  /** Which record, for screen readers. */
  name: string;
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" aria-label={`${label} ${name}`} onClick={() => setAsking(true)}>{label}</Button>
      {asking && (
        <Modal open onClose={() => setAsking(false)} title={title} description={message}>
          <div className="grid grid-cols-2 gap-2">
            <Button size="lg" onClick={() => setAsking(false)}>Keep</Button>
            <Button size="lg" variant="danger" onClick={() => { setAsking(false); onConfirm(); }}>{confirmLabel}</Button>
          </div>
        </Modal>
      )}
    </>
  );
}

export const saved = (message = 'Saved.') => useUi.getState().toast('success', message);
