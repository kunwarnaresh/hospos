import { Navigate, NavLink, useParams } from 'react-router';
import { AppHeader } from '@/components/AppHeader';
import { cn } from '@/lib/utils';
import { usePos } from '@/store/posStore';
import { ADMIN_SECTIONS } from './sections';

/** Route `/admin/:section`. Only the sections the signed-in role may use are offered. */
export function AdminPage() {
  const { section } = useParams();
  const data = usePos((s) => s.data);
  const allowed = ADMIN_SECTIONS.filter((s) => s.allowed(data));
  const open = allowed.find((s) => s.path === section);

  if (allowed.length > 0 && !open) return <Navigate to={`/admin/${allowed[0]!.path}`} replace />;
  const Body = open?.component;

  return (
    <div className="flex h-full flex-col">
      <AppHeader />
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {allowed.length > 0 && (
          <nav aria-label="Admin sections" className="flex shrink-0 gap-1 overflow-x-auto border-b border-line bg-surface p-2 md:w-52 md:flex-col md:overflow-y-auto md:border-b-0 md:border-r">
            {allowed.map((s) => (
              <NavLink key={s.path} to={`/admin/${s.path}`}
                className={({ isActive }) => cn('flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-lg px-3 text-sm font-semibold',
                  isActive ? 'bg-surface-2 text-fg shadow-[inset_3px_0_0_var(--brand)]' : 'text-muted hover:bg-surface-2 hover:text-fg')}>
                {s.label}
              </NavLink>
            ))}
          </nav>
        )}
        <main className="min-h-0 min-w-0 flex-1 overflow-y-auto p-3 md:p-4">
          {/* A new key discards half-typed forms when the section or the user changes. */}
          {Body ? <Body key={`${open.path}-${data.currentStaffId}`} /> : (
            <p role="alert" className="p-6 text-center text-muted">Your role cannot open the admin screens. Switch to a user who can.</p>
          )}
        </main>
      </div>
    </div>
  );
}
