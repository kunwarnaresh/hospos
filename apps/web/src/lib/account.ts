// Which business this browser is signed in to. Without one the app runs the local
// demo. The session itself is an HttpOnly cookie that scripts cannot read.
import { uuid } from './uuid';

export interface AccountMemory {
  tenantId: string;
  businessId: string;
  businessName: string;
}

const ACCOUNT = 'hospos-account';
const DEVICE = 'hospos-device';
const LAST_BUSINESS = 'hospos-business-id';

const store = typeof localStorage === 'undefined' ? null : localStorage;

export function currentAccount(): AccountMemory | null {
  try {
    const saved = JSON.parse(store?.getItem(ACCOUNT) ?? 'null') as Partial<AccountMemory> | null;
    return saved?.tenantId && saved.businessId ? (saved as AccountMemory) : null;
  } catch {
    return null;
  }
}

export function rememberAccount(account: AccountMemory): void {
  store?.setItem(ACCOUNT, JSON.stringify(account));
  store?.setItem(LAST_BUSINESS, account.businessId);
}

export const forgetAccount = (): void => store?.removeItem(ACCOUNT);

export const lastBusinessId = (): string => store?.getItem(LAST_BUSINESS) ?? '';

/** Identifies this browser, so it keeps its terminal code and invoice series. */
export function deviceKey(): string {
  let key = store?.getItem(DEVICE);
  if (!key) {
    key = uuid();
    store?.setItem(DEVICE, key);
  }
  return key;
}
