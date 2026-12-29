import React, { useState } from 'react';
import { LogIn, Shield, X } from 'lucide-react';
import {
  getFirebaseAuthErrorMessage,
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
} from '../lib/firebase';
import { isCapacitorNative } from '../lib/apiBase';

interface AuthModalProps {
  onClose: () => void;
  onSuccess: () => void;
}

/**
 * Dedicated Admin Login modal opened from the visible Admin Dashboard button.
 * Regular players enter the app automatically with no sign-up required.
 */
export const AuthModal: React.FC<AuthModalProps> = ({ onClose, onSuccess }) => {
  const isNative = isCapacitorNative();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const handleGoogleAdmin = async () => {
    setError('');
    setLoading(true);
    try {
      await signInWithGoogle();
      onSuccess();
      onClose();
    } catch (err) {
      setError(getFirebaseAuthErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleEmailAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      await signInWithEmail(email, password);
      onSuccess();
      onClose();
    } catch (err) {
      setError(getFirebaseAuthErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    setError('');
    setNotice('');
    const targetEmail = email.trim() || 'pclegapro@gmail.com';
    setEmail(targetEmail);
    setLoading(true);
    try {
      await sendPasswordReset(targetEmail);
      setNotice(`Link ya kuweka/kubadili password imetumwa kwenda ${targetEmail}.`);
    } catch (err) {
      setError(getFirebaseAuthErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Admin Login"
    >
      <div className="navy-panel w-full max-w-sm rounded-2xl border border-yellow-400/60 overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-4 py-3 border-b border-sky-500/30 bg-slate-950/70">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-[#ffd600]" />
            <h2
              className="text-xl font-extrabold italic text-[#ffd600]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              ADMIN LOGIN
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-white"
            aria-label="Funga"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-sky-100 leading-relaxed text-center">
            Watumiaji wa kawaida hawahitaji kujiunga. Sehemu hii ni ya Admin kuhariri mechi, msimamo wa ligi, na mipangilio ya app.
          </p>

          {!isNative ? (
            <button
              type="button"
              onClick={handleGoogleAdmin}
              disabled={loading}
              className="w-full gold-action rounded-xl py-3 text-sm font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <LogIn className="w-4 h-4" />
              Admin Sign in with Google
            </button>
          ) : null}

          <form onSubmit={handleEmailAdmin} className="space-y-3">
            <div>
              <label className="block text-[11px] font-bold text-sky-200 mb-1">Admin Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="pclegapro@gmail.com"
                autoComplete="email"
                className="w-full rounded-xl bg-slate-950 border border-sky-500/40 px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#ffd600]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-sky-200 mb-1">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                autoComplete="current-password"
                className="w-full rounded-xl bg-slate-950 border border-sky-500/40 px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#ffd600]"
              />
            </div>

            {error ? <p className="text-xs text-red-300 font-semibold leading-snug">{error}</p> : null}
            {notice ? <p className="text-xs text-emerald-300 font-semibold leading-snug">{notice}</p> : null}

            <button
              type="submit"
              disabled={loading}
              className="w-full blue-action rounded-xl py-2.5 text-sm font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <Shield className="w-4 h-4" />
              {loading ? 'Inaingia…' : 'Fungua Admin Dashboard'}
            </button>

            <div className="text-center pt-1">
              <button
                type="button"
                disabled={loading}
                onClick={handleResetPassword}
                className="text-[11px] font-bold text-sky-300 underline disabled:opacity-60"
              >
                Umesahau / Weka Password ya Admin
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
