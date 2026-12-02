import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { api, ApiFailure } from '@/lib/api';
import { account, usePos } from '@/store/posStore';
import { useUi } from '@/store/uiStore';
import { saved, Section } from './ui';

export function BackupSection() {
  const { exportBackup, restoreBackup, resetDemo } = usePos.getState();
  const isDemo = usePos((s) => s.data.outlet.isDemo);
  const toast = useUi((s) => s.toast);
  const [chosen, setChosen] = useState<{ name: string; text: string } | null>(null);
  const [resetting, setResetting] = useState(false);

  const download = async () => {
    let text: string;
    if (account) {
      try {
        text = JSON.stringify(await api('/api/pos/backup'));
      } catch (error) {
        toast('error', error instanceof ApiFailure ? error.message : 'Something went wrong.');
        return;
      }
    } else {
      const result = exportBackup();
      if (!result.ok) {
        toast('error', result.error);
        return;
      }
      text = result.value;
    }
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `hospos-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-3xl space-y-8">
      <Section title="Back up" hint={`${account ? 'Your data is kept on the server. You can also keep your own copy.' : 'All data is kept only in this browser. Download a copy regularly.'} The file holds customer details and PIN digests, so store it safely.`}>
        <Button variant="primary" size="lg" onClick={() => void download()}>Download backup</Button>
      </Section>

      {!account && <Section title="Restore" hint="Replaces everything here with the contents of a backup file.">
        <label className="block text-sm text-muted">Backup file
          <input type="file" accept="application/json,.json" aria-label="Backup file"
            className="block min-h-11 w-full rounded-lg border border-line bg-bg p-2 text-fg"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void file.text().then((text) => setChosen({ name: file.name, text }));
            }} />
        </label>
      </Section>}

      {isDemo && !account && (
        <Section title="Sample data" hint="Discards every change and loads the sample restaurant again.">
          <Button variant="danger" size="lg" onClick={() => setResetting(true)}>Reload sample data</Button>
        </Section>
      )}

      {chosen && (
        <Modal open onClose={() => setChosen(null)} title="Restore this backup?"
          description={`Everything in this browser will be replaced with ${chosen.name}.`}>
          <div className="grid grid-cols-2 gap-2">
            <Button size="lg" onClick={() => setChosen(null)}>Cancel</Button>
            <Button size="lg" variant="danger" onClick={() => {
              const result = restoreBackup(chosen.text);
              setChosen(null);
              if (result.ok) saved('Backup restored.');
              else toast('error', result.error);
            }}>Replace and restore</Button>
          </div>
        </Modal>
      )}
      {resetting && (
        <Modal open onClose={() => setResetting(false)} title="Reload sample data?"
          description="All orders, menu changes and staff changes in this browser will be lost.">
          <div className="grid grid-cols-2 gap-2">
            <Button size="lg" onClick={() => setResetting(false)}>Cancel</Button>
            <Button size="lg" variant="danger" onClick={() => {
              const result = resetDemo();
              setResetting(false);
              if (result.ok) saved('Sample data loaded.');
              else toast('error', result.error);
            }}>Discard and reload</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
