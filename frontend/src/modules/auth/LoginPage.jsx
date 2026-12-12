import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import Notice from '../../components/Notice';
import Spinner from '../../components/Spinner';
import { useAuth } from './AuthProvider';

export default function LoginPage() {
  const { user, ready, login } = useAuth();
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!ready) {
    return (
      <div className="grid min-h-screen place-items-center">
        <Spinner label="Checking session" />
      </div>
    );
  }
  if (user) return <Navigate to="/" replace />;

  async function onSubmit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(mobile.trim(), password);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
      <div className="card w-full max-w-md p-6 sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary text-base font-semibold text-white">S</div>
          <div>
            <h1 className="text-lg font-semibold text-slate-900">School ERP</h1>
            <p className="text-sm text-slate-500">Andhra Pradesh · Play School to 12th</p>
          </div>
        </div>
        <form className="space-y-4" onSubmit={onSubmit}>
          <Notice>{error}</Notice>
          <label className="block">
            <span className="label">Mobile number</span>
            <input
              className="input"
              inputMode="numeric"
              autoComplete="username"
              maxLength={10}
              value={mobile}
              onChange={(event) => setMobile(event.target.value.replace(/\D/g, '').slice(0, 10))}
              placeholder="10-digit mobile"
              required
            />
          </label>
          <label className="block">
            <span className="label">Password</span>
            <input
              className="input"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          <button className="btn-primary w-full" type="submit" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  );
}
