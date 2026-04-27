import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Mic, MicOff, Volume2, VolumeX, Globe, ChevronDown } from 'lucide-react';

// ── Types ──────────────────────────────────────────────────────────────────
type Language = 'en' | 'de';

type Message = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
};

type AppState = 'idle' | 'listening' | 'processing' | 'speaking';

// ── Constants ──────────────────────────────────────────────────────────────
const API_BASE = 'https://silvie.youwel.app';

const COPY = {
  en: {
    tapToSpeak: 'Tap to speak',
    listening: 'Listening…',
    processing: 'Thinking…',
    speaking: 'Speaking…',
    stop: 'Stop',
    greeting: "Hello! I'm Silvie, your AI assistant from youwel. I help across 9 everyday areas — from health to travel. How can I help you today?",
    error: "I'm having trouble connecting right now. Please try again.",
    health: 'Health',
    longevity: 'Longevity',
    support: 'Support',
  },
  de: {
    tapToSpeak: 'Zum Sprechen tippen',
    listening: 'Ich höre zu…',
    processing: 'Ich denke nach…',
    speaking: 'Ich spreche…',
    stop: 'Stopp',
    greeting: 'Hallo! Ich bin Silvie, Ihre KI-Assistentin von youwel. Ich helfe Ihnen in 9 Lebensbereichen — von Gesundheit bis zur nächsten Reise. Wie kann ich Ihnen helfen?',
    error: 'Ich habe gerade Verbindungsprobleme. Bitte versuchen Sie es noch einmal.',
    health: 'Gesundheit',
    longevity: 'Langlebigkeit',
    support: 'Unterstützung',
  },
};

// ── Helpers ────────────────────────────────────────────────────────────────
function uid() {
  return Math.random().toString(36).slice(2, 9);
}

function formatTime(d: Date) {
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

// Markdown-lite renderer: bold, italic, numbered lists, bullet lists
function renderContent(text: string): string {
  let html = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  // Bold
  html = html.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  // Italic
  html = html.replace(/\*(.*?)\*/g, '<em>$1</em>');

  // Split into paragraphs / lists
  const lines = html.split('\n');
  const out: string[] = [];
  let inList = false;
  let listType = '';

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (inList) {
        out.push(`</${listType}>`);
        inList = false;
      }
      continue;
    }

    const ol = line.match(/^(\d+)\.\s+(.*)/);
    const ul = line.match(/^[-•]\s+(.*)/);

    if (ol) {
      if (!inList || listType !== 'ol') {
        if (inList) out.push(`</${listType}>`);
        out.push('<ol>');
        inList = true;
        listType = 'ol';
      }
      out.push(`<li>${ol[2]}</li>`);
    } else if (ul) {
      if (!inList || listType !== 'ul') {
        if (inList) out.push(`</${listType}>`);
        out.push('<ul>');
        inList = true;
        listType = 'ul';
      }
      out.push(`<li>${ul[1]}</li>`);
    } else {
      if (inList) {
        out.push(`</${listType}>`);
        inList = false;
      }
      out.push(`<p>${line}</p>`);
    }
  }

  if (inList) out.push(`</${listType}>`);
  return out.join('');
}

// ── Main Component ─────────────────────────────────────────────────────────
export default function App() {
  const [lang, setLang] = useState<Language>('en');
  const [messages, setMessages] = useState<Message[]>([]);
  const [state, setState] = useState<AppState>('idle');
  const [transcript, setTranscript] = useState('');
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string>('');
  const [showScrollBtn, setShowScrollBtn] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<any>(null);
  const synthRef = useRef<SpeechSynthesis | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // ── Init ─────────────────────────────────────────────────────────────────
  useEffect(() => {
    synthRef.current = window.speechSynthesis;
    const browsLang = navigator.language.split('-')[0];
    if (browsLang === 'de') setLang('de');

    // Session ID
    let sid = sessionStorage.getItem('silvie_session');
    if (!sid) { sid = uid(); sessionStorage.setItem('silvie_session', sid); }
    setSessionId(sid);

    // Show greeting
    const greeting: Message = {
      id: uid(),
      role: 'assistant',
      content: COPY[browsLang === 'de' ? 'de' : 'en'].greeting,
      timestamp: new Date(),
    };
    setMessages([greeting]);

    return () => {
      synthRef.current?.cancel();
      abortRef.current?.abort();
    };
  }, []);

  // ── Speech Recognition init ───────────────────────────────────────────────
  useEffect(() => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return;
    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = lang === 'en' ? 'en-US' : 'de-DE';
    rec.onresult = (e: any) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        interim += e.results[i][0].transcript;
      }
      setTranscript(interim);
    };
    recognitionRef.current = rec;
  }, [lang]);

  // ── Auto-scroll ───────────────────────────────────────────────────────────
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, state, transcript]);

  const handleScroll = useCallback(() => {
    if (!scrollRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = scrollRef.current;
    setShowScrollBtn(scrollHeight - scrollTop - clientHeight > 120);
  }, []);

  const scrollToBottom = () =>
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });

  // ── Language toggle ───────────────────────────────────────────────────────
  const toggleLang = () => {
    const next = lang === 'en' ? 'de' : 'en';
    setLang(next);
    if (recognitionRef.current) {
      recognitionRef.current.lang = next === 'en' ? 'en-US' : 'de-DE';
    }
  };

  // ── Read aloud ────────────────────────────────────────────────────────────
  const readAloud = useCallback((text: string, id: string) => {
    if (!synthRef.current) return;
    synthRef.current.cancel();
    const utt = new SpeechSynthesisUtterance(text);
    utt.lang = lang === 'en' ? 'en-US' : 'de-DE';
    utt.rate = 0.95;
    utt.onstart = () => { setSpeakingId(id); setState('speaking'); };
    utt.onend = () => { setSpeakingId(null); setState('idle'); };
    utt.onerror = () => { setSpeakingId(null); setState('idle'); };
    synthRef.current.speak(utt);
  }, [lang]);

  const stopSpeaking = useCallback(() => {
    synthRef.current?.cancel();
    setSpeakingId(null);
    setState('idle');
  }, []);

  // ── Mic control ───────────────────────────────────────────────────────────
  const startListening = useCallback(async () => {
    if (state !== 'idle') return;
    stopSpeaking();
    setTranscript('');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        const blob = new Blob(audioChunksRef.current, { type: 'audio/wav' });
        stream.getTracks().forEach((t) => t.stop());
        await sendAudio(blob);
      };

      recorder.start();
      try { recognitionRef.current?.start(); } catch (_) { }
      setState('listening');
    } catch {
      setState('idle');
    }
  }, [state, lang]);

  const stopListening = useCallback(() => {
    if (state !== 'listening') return;
    try { mediaRecorderRef.current?.stop(); } catch (_) { }
    try { recognitionRef.current?.stop(); } catch (_) { }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    setState('processing');
  }, [state]);

  const sendAudio = useCallback(async (blob: Blob) => {
    const userText = transcript.trim();

    // Optimistically add user message
    if (userText) {
      setMessages((prev) => [
        ...prev,
        { id: uid(), role: 'user', content: userText, timestamp: new Date() },
      ]);
    }
    setTranscript('');
    setState('processing');

    try {
      const form = new FormData();
      form.append('audio', blob, 'recording.wav');
      form.append('language', lang);
      form.append('session_id', sessionId);

      abortRef.current = new AbortController();
      const res = await fetch(`${API_BASE}/predict-stream`, {
        method: 'POST',
        body: form,
        signal: abortRef.current.signal,
      });

      if (!res.ok) throw new Error('API error');

      const data = await res.json();
      const text = data.text || COPY[lang].error;
      if (data.session_id) setSessionId(data.session_id);

      const msg: Message = {
        id: uid(),
        role: 'assistant',
        content: text,
        timestamp: new Date(),
      };
      setMessages((prev) => [...prev, msg]);
      readAloud(text, msg.id);
    } catch (err: any) {
      if (err?.name === 'AbortError') { setState('idle'); return; }
      const msg: Message = {
        id: uid(),
        role: 'assistant',
        content: COPY[lang].error,
        timestamp: new Date(),
      };
      setMessages((prev) => [...prev, msg]);
      setState('idle');
    }
  }, [transcript, lang, sessionId, readAloud]);

  const handleMicClick = () => {
    if (state === 'listening') stopListening();
    else if (state === 'idle') startListening();
  };

  const c = COPY[lang];

  // ── State label ───────────────────────────────────────────────────────────
  const stateLabel =
    state === 'listening' ? c.listening
      : state === 'processing' ? c.processing
        : state === 'speaking' ? c.speaking
          : c.tapToSpeak;

  const isActive = state !== 'idle';

  // ── Render
  return (
    <div className="app-shell">
      {/* ── Ambient background ── */}
      <div className="bg-ambient" aria-hidden />

      {/* ── Nav ── */}
      <header className="nav">
        <div className="nav-left">
          <div className="logo-mark" aria-hidden>
            <span className="logo-diamond" />
          </div>
          <span className="logo-text">Silvie</span>
        </div>

        <div className="nav-right">
          {(state === 'speaking' || speakingId) && (
            <button
              className="icon-btn icon-btn--muted"
              onClick={stopSpeaking}
              aria-label="Stop speaking"
            >
              <VolumeX size={16} />
            </button>
          )}
          <button
            className="lang-btn"
            onClick={toggleLang}
            aria-label="Toggle language"
          >
            <Globe size={14} />
            <span>{lang === 'en' ? 'EN' : 'DE'}</span>
          </button>
        </div>
      </header>

      {/* ── Chat area ── */}
      <main
        className="chat-area"
        ref={scrollRef}
        onScroll={handleScroll}
        role="log"
        aria-live="polite"
        aria-label="Conversation"
      >
        <div className="chat-inner">
          <AnimatePresence initial={false}>
            {messages.map((msg) => (
              <motion.div
                key={msg.id}
                className={`msg-row msg-row--${msg.role}`}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              >
                {msg.role === 'assistant' && (
                  <div className="avatar" aria-hidden>S</div>
                )}
                <div className={`bubble bubble--${msg.role}`}>
                  {msg.role === 'assistant' ? (
                    <div
                      className="bubble-content"
                      dangerouslySetInnerHTML={{ __html: renderContent(msg.content) }}
                    />
                  ) : (
                    <p className="bubble-content">{msg.content}</p>
                  )}
                  <div className="bubble-meta">
                    <time className="bubble-time">{formatTime(msg.timestamp)}</time>
                    {msg.role === 'assistant' && (
                      <button
                        className={`tts-btn ${speakingId === msg.id ? 'tts-btn--active' : ''}`}
                        onClick={() =>
                          speakingId === msg.id
                            ? stopSpeaking()
                            : readAloud(msg.content, msg.id)
                        }
                        aria-label={speakingId === msg.id ? 'Stop reading' : 'Read aloud'}
                      >
                        {speakingId === msg.id
                          ? <VolumeX size={12} />
                          : <Volume2 size={12} />
                        }
                      </button>
                    )}
                  </div>
                </div>
              </motion.div>
            ))}

            {/* Live transcript while listening */}
            {transcript && state === 'listening' && (
              <motion.div
                key="transcript"
                className="msg-row msg-row--user"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
              >
                <div className="bubble bubble--user bubble--draft">
                  <p className="bubble-content">{transcript}</p>
                </div>
              </motion.div>
            )}

            {/* Thinking dots */}
            {state === 'processing' && (
              <motion.div
                key="thinking"
                className="msg-row msg-row--assistant"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
              >
                <div className="avatar" aria-hidden>S</div>
                <div className="bubble bubble--assistant bubble--thinking">
                  <ThinkingDots />
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div ref={messagesEndRef} />
        </div>
      </main>

      {/* ── Scroll-to-bottom ── */}
      <AnimatePresence>
        {showScrollBtn && (
          <motion.button
            className="scroll-btn"
            onClick={scrollToBottom}
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
            aria-label="Scroll to bottom"
          >
            <ChevronDown size={16} />
          </motion.button>
        )}
      </AnimatePresence>

      {/* ── Input bar ── */}
      <footer className="input-bar">
        <div className="input-inner">
          {/* Waveform */}
          <AnimatePresence>
            {state === 'listening' && (
              <motion.div
                className="waveform"
                initial={{ opacity: 0, width: 0 }}
                animate={{ opacity: 1, width: 'auto' }}
                exit={{ opacity: 0, width: 0 }}
                aria-hidden
              >
                {Array.from({ length: 9 }).map((_, i) => (
                  <WaveBar key={i} delay={i * 0.07} />
                ))}
              </motion.div>
            )}
          </AnimatePresence>

          {/* State label */}
          <span className={`state-label ${isActive ? 'state-label--active' : ''}`}>
            {stateLabel}
          </span>

          {/* Mic button */}
          <motion.button
            className={`mic-btn ${state === 'listening'
              ? 'mic-btn--recording'
              : state === 'processing'
                ? 'mic-btn--processing'
                : ''
              }`}
            onClick={handleMicClick}
            whileTap={{ scale: 0.9 }}
            disabled={state === 'processing' || state === 'speaking'}
            aria-label={state === 'listening' ? 'Stop recording' : 'Start recording'}
          >
            {state === 'listening' ? (
              <MicOff size={20} strokeWidth={2} />
            ) : (
              <Mic size={20} strokeWidth={2} />
            )}
          </motion.button>
        </div>
      </footer>

      {/* ── Inline styles ── */}
      <style>{styles}</style>
    </div>
  );
}

// ── Sub-components ─────────────────────────────────────────────────────────
function ThinkingDots() {
  return (
    <div className="thinking-dots" aria-label="Thinking">
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="dot"
          animate={{ opacity: [0.3, 1, 0.3], y: [0, -4, 0] }}
          transition={{ duration: 1, repeat: Infinity, delay: i * 0.18 }}
        />
      ))}
    </div>
  );
}

function WaveBar({ delay }: { delay: number; key?: number | string }) {
  return (
    <motion.span
      className="wave-bar"
      animate={{ scaleY: [0.3, 1, 0.3] }}
      transition={{ duration: 0.6, repeat: Infinity, delay, ease: 'easeInOut' }}
    />
  );
}

// ── Styles ─────────────────────────────────────────────────────────────────
const styles = `
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

  :root {
    --bg:        #020804;
    --surface-0: #0c150f;
    --surface-1: #141e17;
    --surface-2: #18221b;
    --surface-3: #222c25;
    --outline:   #3b4b3c;
    --outline-hi:#849584;
    --on-surface:#dae5db;
    --on-muted:  #b9cbb8;
    --green:     #00FF7F;
    --green-dim: rgba(0,255,127,0.12);
    --green-glow:rgba(0,255,127,0.22);
    --error:     #93000a;
    --radius-sm: 6px;
    --radius-md: 12px;
    --radius-lg: 20px;
    --nav-h:     52px;
    --bar-h:     64px;
    --font-d:    "Lexend", sans-serif;
    --font-b:    "Public Sans", sans-serif;
    --ease-out:  cubic-bezier(0.22,1,0.36,1);
  }

  /* Shell */
  .app-shell {
    display: flex;
    flex-direction: column;
    height: 100dvh;
    overflow: hidden;
    background: var(--bg);
    color: var(--on-surface);
    font-family: var(--font-b);
    position: relative;
  }

  /* Ambient glow */
  .bg-ambient {
    position: fixed;
    inset: 0;
    pointer-events: none;
    background: radial-gradient(ellipse 60% 40% at 50% 100%, rgba(0,255,127,0.06) 0%, transparent 70%);
    z-index: 0;
  }

  /* Nav */
  .nav {
    position: fixed;
    top: 0; left: 0; right: 0;
    height: var(--nav-h);
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 16px;
    background: rgba(2,8,4,0.92);
    border-bottom: 1px solid var(--outline);
    z-index: 50;
    backdrop-filter: blur(8px);
  }

  .nav-left { display: flex; align-items: center; gap: 10px; }
  .nav-right { display: flex; align-items: center; gap: 8px; }

  .logo-mark {
    width: 26px; height: 26px;
    display: flex; align-items: center; justify-content: center;
  }
  .logo-diamond {
    display: block;
    width: 12px; height: 12px;
    background: var(--green);
    transform: rotate(45deg);
    border-radius: 2px;
    box-shadow: 0 0 10px var(--green-glow);
  }
  .logo-text {
    font-family: var(--font-d);
    font-weight: 700;
    font-size: 1.1rem;
    color: var(--green);
    letter-spacing: -0.03em;
    line-height: 1;
  }

  .nav-links {
    display: flex;
    gap: 2px;
    margin-left: 8px;
  }
  .nav-link {
    font-family: var(--font-d);
    font-size: 0.7rem;
    font-weight: 500;
    color: var(--on-muted);
    text-decoration: none;
    padding: 4px 8px;
    border-radius: var(--radius-sm);
    transition: color 0.15s, background 0.15s;
    letter-spacing: 0.02em;
  }
  .nav-link:hover { color: var(--green); background: var(--green-dim); }

  .lang-btn {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 4px 10px;
    border-radius: 99px;
    border: 1px solid var(--outline);
    background: var(--surface-1);
    color: var(--green);
    font-family: var(--font-d);
    font-size: 0.68rem;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.15s, border-color 0.15s;
    letter-spacing: 0.08em;
  }
  .lang-btn:hover { background: var(--surface-2); border-color: var(--green); }

  .icon-btn {
    display: flex; align-items: center; justify-content: center;
    width: 30px; height: 30px;
    border-radius: 50%;
    border: 1px solid var(--outline);
    background: var(--surface-1);
    color: var(--on-muted);
    cursor: pointer;
    transition: all 0.15s;
  }
  .icon-btn--muted { color: var(--error); border-color: var(--error); background: rgba(147,0,10,0.12); }
  .icon-btn:hover { background: var(--surface-2); }

  /* Chat */
  .chat-area {
    flex: 1;
    overflow-y: auto;
    padding-top: calc(var(--nav-h) + 16px);
    padding-bottom: calc(var(--bar-h) + 24px);
    scroll-behavior: smooth;
    position: relative;
    z-index: 1;
  }
  .chat-area::-webkit-scrollbar { width: 4px; }
  .chat-area::-webkit-scrollbar-track { background: transparent; }
  .chat-area::-webkit-scrollbar-thumb { background: var(--outline); border-radius: 2px; }

  .chat-inner {
    max-width: 700px;
    margin: 0 auto;
    padding: 8px 12px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  /* Message rows */
  .msg-row {
    display: flex;
    align-items: flex-start;
    gap: 10px;
  }
  .msg-row--user {
    flex-direction: row-reverse;
  }

  /* Avatar */
  .avatar {
    flex-shrink: 0;
    width: 28px; height: 28px;
    border-radius: 50%;
    background: var(--green);
    color: #003917;
    font-family: var(--font-d);
    font-size: 0.65rem;
    font-weight: 800;
    display: flex; align-items: center; justify-content: center;
    letter-spacing: -0.02em;
    box-shadow: 0 0 12px var(--green-glow);
    margin-top: 2px;
  }

  /* Bubbles */
  .bubble {
    max-width: min(78%, 560px);
    border-radius: var(--radius-lg);
    padding: 10px 14px 8px;
    position: relative;
  }

  .bubble--assistant {
    background: var(--surface-2);
    border: 1px solid var(--outline);
    border-top-left-radius: 4px;
  }

  .bubble--user {
    background: var(--green);
    color: #003917;
    border-top-right-radius: 4px;
  }

  .bubble--draft {
    opacity: 0.65;
    background: var(--surface-3);
    color: var(--on-muted);
    border: 1px dashed var(--outline-hi);
  }

  .bubble--thinking {
    background: var(--surface-1);
    border: 1px solid var(--outline);
    padding: 12px 16px;
  }

  .bubble-content {
    font-size: 0.82rem;
    line-height: 1.65;
    color: inherit;
  }

  /* Markdown content inside assistant bubbles */
  .bubble--assistant .bubble-content p {
    margin-bottom: 6px;
    color: var(--on-surface);
  }
  .bubble--assistant .bubble-content p:last-child { margin-bottom: 0; }
  .bubble--assistant .bubble-content ol,
  .bubble--assistant .bubble-content ul {
    padding-left: 18px;
    margin: 4px 0 6px;
    color: var(--on-surface);
  }
  .bubble--assistant .bubble-content li { margin-bottom: 3px; }
  .bubble--assistant .bubble-content strong { color: var(--green); font-weight: 600; }
  .bubble--assistant .bubble-content em { color: var(--on-muted); font-style: italic; }

  .bubble-meta {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
    margin-top: 5px;
  }

  .bubble-time {
    font-size: 0.6rem;
    color: var(--on-muted);
    opacity: 0.6;
    font-family: var(--font-d);
    letter-spacing: 0.03em;
  }

  .tts-btn {
    display: flex; align-items: center; justify-content: center;
    width: 20px; height: 20px;
    border-radius: 50%;
    border: 1px solid var(--outline);
    background: transparent;
    color: var(--on-muted);
    cursor: pointer;
    transition: all 0.15s;
    opacity: 0;
  }
  .bubble:hover .tts-btn { opacity: 1; }
  .tts-btn--active { color: var(--green); border-color: var(--green); opacity: 1 !important; }
  .tts-btn:hover { color: var(--green); border-color: var(--green); background: var(--green-dim); }

  /* Thinking dots */
  .thinking-dots { display: flex; gap: 5px; align-items: center; padding: 2px 0; }
  .dot {
    display: block;
    width: 6px; height: 6px;
    border-radius: 50%;
    background: var(--green);
  }

  /* Scroll button */
  .scroll-btn {
    position: fixed;
    bottom: calc(var(--bar-h) + 16px);
    left: 50%; transform: translateX(-50%);
    z-index: 40;
    display: flex; align-items: center; justify-content: center;
    width: 30px; height: 30px;
    border-radius: 50%;
    border: 1px solid var(--outline);
    background: var(--surface-2);
    color: var(--on-muted);
    cursor: pointer;
    box-shadow: 0 4px 12px rgba(0,0,0,0.4);
    transition: all 0.15s;
  }
  .scroll-btn:hover { background: var(--surface-3); color: var(--green); }

  /* Input bar */
  .input-bar {
    position: fixed;
    bottom: 0; left: 0; right: 0;
    height: var(--bar-h);
    background: rgba(2,8,4,0.95);
    border-top: 1px solid var(--outline);
    z-index: 50;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0 16px;
    backdrop-filter: blur(8px);
  }

  .input-inner {
    width: 100%;
    max-width: 700px;
    display: flex;
    align-items: center;
    gap: 10px;
    height: 44px;
    background: var(--surface-1);
    border: 1px solid var(--outline);
    border-radius: 99px;
    padding: 0 6px 0 14px;
    transition: border-color 0.2s;
  }
  .input-inner:focus-within,
  .input-inner:has(.mic-btn--recording) {
    border-color: var(--green);
    box-shadow: 0 0 0 2px var(--green-dim);
  }

  /* Waveform */
  .waveform {
    display: flex;
    align-items: center;
    gap: 3px;
    height: 24px;
    overflow: hidden;
  }
  .wave-bar {
    display: block;
    width: 3px;
    height: 18px;
    border-radius: 2px;
    background: var(--green);
    transform-origin: center;
  }

  /* State label */
  .state-label {
    flex: 1;
    font-family: var(--font-d);
    font-size: 0.7rem;
    font-weight: 500;
    color: var(--on-muted);
    letter-spacing: 0.05em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    transition: color 0.2s;
  }
  .state-label--active { color: var(--green); }

  /* Mic button */
  .mic-btn {
    flex-shrink: 0;
    width: 36px; height: 36px;
    border-radius: 50%;
    border: none;
    background: var(--green);
    color: #003917;
    display: flex; align-items: center; justify-content: center;
    cursor: pointer;
    transition: background 0.2s, box-shadow 0.2s;
  }
  .mic-btn:hover { box-shadow: 0 0 16px var(--green-glow); }
  .mic-btn:disabled { opacity: 0.4; cursor: not-allowed; }
  .mic-btn--recording {
    background: var(--error);
    color: #fff;
    animation: pulse-ring 1.4s ease-out infinite;
  }
  .mic-btn--processing {
    background: var(--surface-3);
    color: var(--on-muted);
  }

  @keyframes pulse-ring {
    0%   { box-shadow: 0 0 0 0 rgba(147,0,10,0.5); }
    70%  { box-shadow: 0 0 0 10px rgba(147,0,10,0); }
    100% { box-shadow: 0 0 0 0 rgba(147,0,10,0); }
  }

  /* ── Responsive ── */
  @media (max-width: 600px) {
    :root {
      --nav-h: 48px;
      --bar-h: 60px;
    }
    .nav-links { display: none; }
    .logo-text { font-size: 1rem; }
    .chat-inner { padding: 6px 10px; gap: 16px; }
    .bubble { padding: 8px 12px 6px; }
    .bubble-content { font-size: 0.79rem; }
    .input-inner { height: 42px; padding: 0 5px 0 12px; }
    .state-label { font-size: 0.65rem; }
    .mic-btn { width: 34px; height: 34px; }
    .avatar { width: 24px; height: 24px; font-size: 0.6rem; }
    .msg-row { gap: 7px; }
    .bubble-time { font-size: 0.55rem; }
  }

  @media (max-width: 380px) {
    .bubble-content { font-size: 0.76rem; }
    .lang-btn span { display: none; }
    .lang-btn { padding: 4px 7px; }
  }
`;