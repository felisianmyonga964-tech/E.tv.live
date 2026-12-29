import React, { useEffect, useRef, useState } from 'react';
import { Bot, Send, X } from 'lucide-react';
import { MatchItem, StandingRow } from '../types';
import { apiUrl, hasConfiguredBackend } from '../lib/apiBase';

interface AIAssistantModalProps {
  open: boolean;
  matches: MatchItem[];
  standings: StandingRow[];
  onClose: () => void;
  onOpenSettings?: () => void;
}

interface AiMessage {
  role: 'user' | 'assistant';
  text: string;
}

const SUGGESTIONS = [
  'Analyze Real Madrid vs Barcelona tactically',
  'Best eFootball 4-2-1-3 formation tips',
  'EA Sports FC 27 custom tactics for high press',
  'Vidokezo vya kuendesha convoy Bus Simulator Multiplayer',
];

export const AIAssistantModal: React.FC<AIAssistantModalProps> = ({
  open,
  matches,
  standings,
  onClose,
  onOpenSettings,
}) => {
  const [messages, setMessages] = useState<AiMessage[]>([
    {
      role: 'assistant',
      text: 'Hello! I am the E_ LIVE TV AI Assistant. Ask me about Match Day tactics, H2H stats (informational only — no betting), eFootball, EA Sports FC 27, or Bus Simulator Multiplayer in English or Swahili.',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  if (!open) return null;

  const contextSummary = [
    `Matches: ${matches
      .slice(0, 5)
      .map((m) => `${m.homeTeam} ${m.homeScore}-${m.awayScore} ${m.awayTeam} (${m.status}, ${m.league})`)
      .join('; ')}`,
    `Top Table: ${standings
      .slice(0, 6)
      .map((s) => `${s.position}. ${s.team} ${s.points}pts`)
      .join(', ')}`,
  ].join('\n');

  const sendPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || loading) return;
    setError('');
    const history = messages.slice(-6);
    setMessages((prev) => [...prev, { role: 'user', text: trimmed }]);
    setInput('');
    if (!hasConfiguredBackend()) {
      setError(
        'APK haijaunganishwa na server ya AI bado. Nenda Profile → Settings → APK Backend Server URL uweke URL ya server yako (https://...).'
      );
      return;
    }

    setLoading(true);

    try {
      const res = await fetch(apiUrl('/api/ai/chat'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          history,
          context: contextSummary,
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error(
          `Server haijibu AI kwa usahihi (HTTP ${res.status}). Hakikisha Server URL kwenye Profile → Settings ni sahihi.`
        );
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI service returned an error.');
      setMessages((prev) => [...prev, { role: 'assistant', text: data.reply }]);
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : '';
      if (raw.toLowerCase().includes('failed to fetch')) {
        setError(
          'Imeshindwa kufikia server ya AI. Hakikisha intaneti ipo na APK Backend Server URL kwenye Profile → Settings ni sahihi.'
        );
      } else {
        setError(raw || 'Unable to reach AI Assistant.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-2 sm:p-4">
      <div className="navy-panel w-full max-w-lg h-[82vh] sm:h-[620px] rounded-3xl flex flex-col overflow-hidden">
        <div className="px-4 py-3.5 border-b border-sky-500/30 flex items-center justify-between bg-[#061842]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-yellow-400 text-slate-950 flex items-center justify-center">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <h2
                className="text-xl font-extrabold italic text-yellow-400 leading-none"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                E_ LIVE TV AI ASSISTANT
              </h2>
              <p className="text-[11px] text-sky-200 mt-0.5">Football stats & gaming guide · Info only</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-slate-900 text-slate-300 hover:text-white min-h-[40px] min-w-[40px] flex items-center justify-center"
            aria-label="Close AI Assistant"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-[#020817]/70">
          {messages.map((m, idx) => (
            <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                  m.role === 'user'
                    ? 'bg-sky-600 text-white rounded-br-sm'
                    : 'bg-[#091c42] border border-sky-500/30 text-slate-100 rounded-bl-sm'
                }`}
              >
                {m.text}
              </div>
            </div>
          ))}

          {loading ? (
            <div className="text-xs text-yellow-300 px-2">Thinking…</div>
          ) : null}

          {error ? (
            <div className="rounded-xl border border-red-500/40 bg-red-950/60 p-3 text-xs text-red-200 space-y-2">
              <p>{error}</p>
              {onOpenSettings && error.includes('Server URL') ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSettings();
                  }}
                  className="gold-action rounded-lg px-3 py-1.5 text-[11px] font-extrabold"
                >
                  Fungua Server Settings
                </button>
              ) : null}
            </div>
          ) : null}

          {messages.length === 1 ? (
            <div className="pt-2 flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => sendPrompt(s)}
                  className="text-left rounded-xl border border-sky-500/35 bg-[#081b44] hover:border-yellow-400 px-3 py-2 text-[11px] font-medium text-sky-100"
                >
                  {s}
                </button>
              ))}
            </div>
          ) : null}

          <div ref={endRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendPrompt(input);
          }}
          className="p-3 border-t border-sky-500/30 bg-[#04102b] flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask in English or Swahili…"
            maxLength={1200}
            className="flex-1 min-w-0 rounded-xl bg-slate-950 border border-sky-500/40 px-3.5 py-2.5 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-yellow-400"
          />
          <button
            type="submit"
            disabled={!input.trim() || loading}
            className="gold-action rounded-xl p-2.5 min-h-[42px] min-w-[42px] flex items-center justify-center shrink-0 disabled:opacity-50"
            aria-label="Send prompt"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
};
