import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, ApiFailure } from '@/lib/api';
import { account } from '@/store/posStore';
import { useUi } from '@/store/uiStore';
import { ConfirmButton, saved, Section } from './ui';

type Provider = 'SWIGGY' | 'ZOMATO';
interface Channel { id: string; provider: Provider; storeId: string; active: boolean; webhookPath: string }
interface Issued { provider: Provider; token: string; webhookPath: string }

const NAMES: Record<Provider, string> = { SWIGGY: 'Swiggy', ZOMATO: 'Zomato' };

export function ChannelsSection() {
  const toast = useUi((s) => s.toast);
  const [channels, setChannels] = useState<Channel[] | null>(null);
  const [storeIds, setStoreIds] = useState<Record<string, string>>({});
  const [issued, setIssued] = useState<Issued | null>(null);

  const failed = (error: unknown) => toast('error', error instanceof ApiFailure ? error.message : 'Something went wrong.');
  const load = () => api<Channel[]>('/api/channels').then((list) => {
    setChannels(list);
    setStoreIds(Object.fromEntries(list.map((c) => [c.provider, c.storeId])));
  }, failed);
  useEffect(() => { if (account) void load(); }, []);

  if (!account) {
    return (
      <div className="max-w-3xl">
        <Section title="Delivery apps" hint="This demo keeps data only in this browser.">
          <p className="text-sm">Sign up for a HosPOS account to receive Swiggy and Zomato orders.</p>
        </Section>
      </div>
    );
  }

  const connect = async (provider: Provider) => {
    try {
      const reply = await api<Issued>('/api/channels/connect', { provider, storeId: storeIds[provider] ?? '' });
      setIssued({ ...reply, provider });
      await load();
    } catch (error) {
      failed(error);
    }
  };
  const disconnect = async (provider: Provider) => {
    try {
      await api('/api/channels/disconnect', { provider });
      if (issued?.provider === provider) setIssued(null);
      saved(`${NAMES[provider]} disconnected.`);
      await load();
    } catch (error) {
      failed(error);
    }
  };

  return (
    <div className="max-w-3xl space-y-8">
      {(['SWIGGY', 'ZOMATO'] as const).map((provider) => {
        const channel = channels?.find((c) => c.provider === provider);
        const name = NAMES[provider];
        return (
          <Section key={provider} title={name}
            hint={channel?.active
              ? `Connected. New ${name} orders appear on the floor plan under Online orders and go straight to the kitchen.`
              : `Enter your ${name} store (restaurant) id, then give ${name} or your integration partner the address and token shown.`}>
            <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void connect(provider); }}>
              <label className="block min-w-48 flex-1 text-sm text-muted">{name} store id
                <Input aria-label={`${name} store id`} value={storeIds[provider] ?? ''} maxLength={128} autoComplete="off"
                  onChange={(e) => setStoreIds((ids) => ({ ...ids, [provider]: e.target.value }))} />
              </label>
              <Button type="submit" variant="primary">{channel?.active ? 'Save and issue a new token' : 'Connect'}</Button>
              {channel?.active && (
                <ConfirmButton label="Disconnect" name={name} title={`Disconnect ${name}?`}
                  message={`${name} orders will be refused until you connect again.`} confirmLabel="Disconnect"
                  onConfirm={() => void disconnect(provider)} />
              )}
            </form>
            {issued?.provider === provider && (
              <div role="status" className="mt-3 space-y-2 rounded-lg border border-line bg-surface-2 p-3 text-sm">
                <p className="font-semibold">Copy these now. The token is not shown again; issuing a new one stops the old one.</p>
                <label className="block text-muted">Order address (POST, JSON)
                  <Input readOnly aria-label={`${name} order address`} value={`${location.origin}${issued.webhookPath}`} onFocus={(e) => e.target.select()} />
                </label>
                <label className="block text-muted">Token (send as: Authorization: Bearer &lt;token&gt;)
                  <Input readOnly aria-label={`${name} token`} value={issued.token} onFocus={(e) => e.target.select()} />
                </label>
              </div>
            )}
          </Section>
        );
      })}
    </div>
  );
}
