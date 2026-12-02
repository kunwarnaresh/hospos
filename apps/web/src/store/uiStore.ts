import type { DateRange, Report } from '@hospos/domain';
import type { Id } from '@hospos/shared';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

/** `duplicate` marks a reprint of a bill that was already handed over. */
export type PrintJob =
  | { kind: 'bill'; orderId: Id; duplicate?: boolean }
  | { kind: 'kot'; kotIds: Id[] }
  | { kind: 'report'; report: Report; range: DateRange };

/** Width of the receipt printer's paper roll, in millimetres. */
export type PaperWidth = 80 | 58;

export interface Toast { id: number; tone: 'error' | 'success'; message: string }

interface UiState {
  theme: 'dark' | 'light';
  autoPrint: boolean;
  paperWidth: PaperWidth;
  setPaperWidth: (width: PaperWidth) => void;
  toasts: Toast[];
  printQueue: PrintJob[];
  /** Another tab has taken over the saved data. */
  superseded: boolean;
  supersede: () => void;
  /** Someone has signed in since the app started or was last locked. */
  unlocked: boolean;
  setUnlocked: (unlocked: boolean) => void;
  toggleTheme: () => void;
  toggleAutoPrint: () => void;
  toast: (tone: Toast['tone'], message: string) => void;
  dismiss: (id: number) => void;
  print: (job: PrintJob) => void;
  printed: () => void;
}

let toastId = 0;

const noopStorage: StateStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

export const useUi = create<UiState>()(
  persist(
    (set) => ({
      theme: 'dark',
      autoPrint: true,
      paperWidth: 80,
      setPaperWidth: (paperWidth) => set({ paperWidth }),
      toasts: [],
      printQueue: [],
      superseded: false,
      supersede: () => set({ superseded: true }),
      unlocked: false,
      setUnlocked: (unlocked) => set({ unlocked }),
      toggleTheme: () => set((s) => ({ theme: s.theme === 'dark' ? 'light' : 'dark' })),
      toggleAutoPrint: () => set((s) => ({ autoPrint: !s.autoPrint })),
      toast: (tone, message) => set((s) => ({
        toasts: [...s.toasts.filter((t) => t.message !== message), { id: ++toastId, tone, message }].slice(-3),
      })),
      dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
      print: (job) => set((s) => ({ printQueue: [...s.printQueue, job] })),
      printed: () => set((s) => ({ printQueue: s.printQueue.slice(1) })),
    }),
    {
      name: 'hospos-ui',
      storage: createJSONStorage(() => (typeof localStorage === 'undefined' ? noopStorage : localStorage)),
      partialize: ({ theme, autoPrint, paperWidth }) => ({ theme, autoPrint, paperWidth }),
    },
  ),
);
