import { useEffect } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Toaster } from './components/Toaster';
import { AccountPage } from './features/site/AccountPage';
import { HomePage } from './features/site/HomePage';
import { LoginPage } from './features/site/LoginPage';
import { ForgotPasswordPage, ResetPasswordPage, VerifyEmailPage } from './features/site/RecoveryPages';
import { SignupPage } from './features/site/SignupPage';
import { PosApp } from './PosApp';
import { useUi } from './store/uiStore';

export function App() {
  const theme = useUi((s) => s.theme);

  useEffect(() => {
    document.documentElement.classList.toggle('light', theme === 'light');
  }, [theme]);

  return (
    <ErrorBoundary>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="*" element={<PosApp />} />
        </Routes>
        <Toaster />
      </BrowserRouter>
    </ErrorBoundary>
  );
}
