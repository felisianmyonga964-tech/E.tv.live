import React, { useState } from 'react';
import { LogIn, Mail, RefreshCw, UserPlus, X } from 'lucide-react';
import {
  getFirebaseAuthErrorMessage,
  refreshCurrentUser,
  registerWithEmail,
  resendVerificationEmail,
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
} from '../lib/firebase';
import { isCapacitorNative } from '../lib/apiBase';

interface AuthModalProps {
  onClose: () => void;
  onSuccess: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ onClose, onSuccess }) => {
  const isNative = isCapacitorNative();
  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [needsVerify, setNeedsVerify] = useState(false);

  const handleGoogle = async () => {
    setError('');
    setNotice('');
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

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!email.trim()) {
      setError('Weka email yako kwanza.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'reset') {
        await sendPasswordReset(email);
        setNotice('Link ya kubadili nenosiri imetumwa kwenye email yako.');
        return;
      }

      if (password.length < 6) {
        setError('Nenosiri linapaswa kuwa na herufi/namba angalau 6.');
        return;
      }

      if (mode === 'signup') {
        const user = await registerWithEmail(email, password, displayName);
        if (!user.emailVerified) {
          setNeedsVerify(true);
          setNotice(
            'Akaunti imeundwa! Fungua email yako kisha gusa link ya uthibitisho, halafu rudi ubonyeze "Nimethibitisha".'
          );
          return;
        }
        onSuccess();
        onClose();
        return;
      }

      const user = await signInWithEmail(email, password);
      if (!user.emailVerified) {
        setNeedsVerify(true);
        setNotice(
          'Umeingia! Ili kuhifadhi profile, logo na kupakia picha, thibitisha email yako kisha ubonyeze "Nimethibitisha".'
        );
        return;
      }
      onSuccess();
      onClose();
    } catch (err) {
      setError(getFirebaseAuthErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleCheckVerified = async () => {
    setError('');
    setLoading(true);
    try {
      const user = await refreshCurrentUser();
      if (user?.emailVerified) {
        onSuccess();
        onClose();
      } else {
        setError('Email bado haijathibitishwa. Fungua inbox/spam yako uguse link kwanza.');
      }
    } catch (err) {
      setError(getFirebaseAuthErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setError('');
    setLoading(true);
    try {
      await resendVerificationEmail();
      setNotice('Link mpya ya uthibitisho imetumwa kwenye email yako.');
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
      aria-label="Sign in to E_ LIVE TV"
    >
      <div className="navy-panel w-full max-w-md rounded-2xl border border-sky-400/60 overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-4 py-3 border-b border-sky-500/30 bg-slate-950/70">
          <div className="flex items-center gap-2">
            <LogIn className="w-4 h-4 text-[#ffd600]" />
            <h2
              className="text-lg font-extrabold italic text-[#ffd600]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {mode === 'signup'
                ? 'FUNGUA AKAUNTI'
                : mode === 'reset'
                ? 'BADILI NENOSIRI'
                : 'INGIA E_ LIVE TV'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-white"
            aria-label="Close sign in"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5">
          {!isNative ? (
            <>
              <button
                type="button"
                onClick={handleGoogle}
                disabled={loading}
                className="w-full gold-action rounded-xl py-2.5 px-4 text-sm font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <LogIn className="w-4 h-4" />
                Sign in with Google
              </button>
              <div className="flex items-center gap-2 text-[10px] font-bold text-slate-400 uppercase">
                <span className="flex-1 h-px bg-sky-500/25" />
                au tumia Email &amp; Password
                <span className="flex-1 h-px bg-sky-500/25" />
              </div>
            </>
          ) : (
            <div className="rounded-xl bg-sky-950/70 border border-sky-400/35 px-3 py-2 text-[11px] text-sky-100 leading-relaxed">
              Kwenye <strong className="text-[#ffd600]">Android APK</strong>, tumia{' '}
              <strong>Email &amp; Password</strong> hapa chini ili kuingia moja kwa moja bila error ya{' '}
              <em>firebaseapp.com</em>.
            </div>
          )}

          {needsVerify ? (
            <div className="space-y-3 rounded-xl bg-slate-950/80 border border-yellow-400/40 p-3.5">
              {notice ? <p className="text-xs text-emerald-300 font-semibold">{notice}</p> : null}
              {error ? <p className="text-xs text-red-300 font-semibold">{error}</p> : null}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleCheckVerified}
                  disabled={loading}
                  className="gold-action rounded-xl px-4 py-2 text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Nimethibitisha
                </button>
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={loading}
                  className="blue-action rounded-xl px-4 py-2 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Mail className="w-3.5 h-3.5" />
                  Tuma Tena Link
                </button>
              </div>
            </div>
          ) : (
            <>
              {mode !== 'reset' ? (
                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-950/70 p-1 border border-sky-500/25">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError('');
                      setNotice('');
                    }}
                    className={`rounded-lg py-1.5 text-xs font-extrabold transition-colors ${
                      mode === 'login' ? 'bg-[#ffd600] text-slate-950' : 'text-sky-200'
                    }`}
                  >
                    Ingia (Login)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signup');
                      setError('');
                      setNotice('');
                    }}
                    className={`rounded-lg py-1.5 text-xs font-extrabold transition-colors ${
                      mode === 'signup' ? 'bg-[#ffd600] text-slate-950' : 'text-sky-200'
                    }`}
                  >
                    Fungua Akaunti
                  </button>
                </div>
              ) : null}

              <form onSubmit={handleEmailSubmit} className="space-y-2.5">
                {mode === 'signup' ? (
                  <div>
                    <label className="block text-[11px] font-bold text-sky-200 mb-1">
                      Jina Lako (Display Name)
                    </label>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      maxLength={60}
                      placeholder="Mf. DJ Ege Boy"
                      className="w-full rounded-xl bg-slate-950 border border-sky-500/40 px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#ffd600]"
                    />
                  </div>
                ) : null}

                <div>
                  <label className="block text-[11px] font-bold text-sky-200 mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="jina@gmail.com"
                    autoComplete="email"
                    className="w-full rounded-xl bg-slate-950 border border-sky-500/40 px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#ffd600]"
                  />
                </div>

                {mode !== 'reset' ? (
                  <div>
                    <label className="block text-[11px] font-bold text-sky-200 mb-1">
                      Nenosiri (Password)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Angalau herufi 6"
                      autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                      className="w-full rounded-xl bg-slate-950 border border-sky-500/40 px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#ffd600]"
                    />
                  </div>
                ) : null}

                {error ? (
                  <p className="text-xs text-red-300 font-semibold leading-snug">{error}</p>
                ) : null}
                {notice ? (
                  <p className="text-xs text-emerald-300 font-semibold leading-snug">{notice}</p>
                ) : null}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full blue-action rounded-xl py-2.5 text-sm font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {mode === 'signup' ? (
                    <UserPlus className="w-4 h-4" />
                  ) : (
                    <Mail className="w-4 h-4" />
                  )}
                  {loading
                    ? 'Subiri…'
                    : mode === 'signup'
                    ? 'Fungua Akaunti'
                    : mode === 'reset'
                    ? 'Tuma Link ya Kubadili'
                    : 'Ingia na Email'}
                </button>
              </form>

              <div className="text-center">
                {mode === 'reset' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError('');
                      setNotice('');
                    }}
                    className="text-[11px] font-bold text-sky-300 underline"
                  >
                    Rudi kwenye Login
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('reset');
                      setError('');
                      setNotice('');
                    }}
                    className="text-[11px] font-bold text-sky-300 underline"
                  >
                    Umesahau nenosiri?
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
