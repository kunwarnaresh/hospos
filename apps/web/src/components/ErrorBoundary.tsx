import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from './ui/button';

/** Replaces a blank screen with a way back. Saved data is left untouched. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="grid h-full place-content-center gap-3 p-6 text-center">
        <p className="text-lg font-bold">Something went wrong on this screen.</p>
        <p className="text-muted">Your saved orders have not been deleted.</p>
        <Button variant="primary" size="lg" onClick={() => window.location.assign('/pos/tables')}>Reload</Button>
      </div>
    );
  }
}
