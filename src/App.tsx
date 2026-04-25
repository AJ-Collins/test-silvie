import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Mic, Square, Globe, Volume2, VolumeX } from 'lucide-react';

// Types
type Language = 'en' | 'de';
type Message = {
  role: 'user' | 'assistant';
  content: string;
};

export default function App() {
  const [lang, setLang] = useState<Language>('en');
  const [messages, setMessages] = useState<Message[]>([]);
  const [isListening, setIsListening] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [currentTranscript, setCurrentTranscript] = useState('');
  const [isReadingAloud, setIsReadingAloud] = useState(false);
  
  const scrollRef = useRef<HTMLDivElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<any>(null);
  const synthRef = useRef<SpeechSynthesis | null>(null);

  // Initialize Speech APIs
  useEffect(() => {
    synthRef.current = window.speechSynthesis;
    
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = lang === 'en' ? 'en-US' : 'de-DE';

      recognition.onresult = (event: any) => {
        let interimTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          if (event.results[i].isFinal) {
            // We'll let the final result be set by the API usually, 
            // but for real-time we show it here
          } else {
            interimTranscript += event.results[i][0].transcript;
          }
        }
        setCurrentTranscript(interimTranscript || event.results[event.results.length - 1][0].transcript);
      };

      recognitionRef.current = recognition;
    }

    return () => {
      if (synthRef.current) synthRef.current.cancel();
    };
  }, [lang]);

  // Browser language detection
  useEffect(() => {
    const browserLang = navigator.language.split('-')[0];
    if (browserLang === 'de') setLang('de');
  }, []);

  // Auto scroll to bottom
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTo({
        top: scrollRef.current.scrollHeight,
        behavior: 'smooth'
      });
    }
  }, [messages, isThinking, currentTranscript]);

  const toggleLanguage = () => {
    setLang(prev => prev === 'en' ? 'de' : 'en');
    if (recognitionRef.current) {
      recognitionRef.current.lang = lang === 'en' ? 'de-DE' : 'en-US';
    }
  };

  const startListening = async () => {
    if (isReadingAloud) stopReadAloud();
    
    setCurrentTranscript('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/wav' });
        await handleAudioSubmission(audioBlob);
        stream.getTracks().forEach(track => track.stop());
      };

      mediaRecorder.start();
      if (recognitionRef.current) recognitionRef.current.start();
      setIsListening(true);
    } catch (err) {
      console.error("Failed to start recording:", err);
      // Fallback
      setIsListening(true);
      setTimeout(() => stopListening(), 3000);
    }
  };

  const stopListening = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    if (recognitionRef.current) recognitionRef.current.stop();
    setIsListening(false);
  };

  const handleAudioSubmission = async (audioBlob: Blob) => {
    setIsThinking(true);
    
    // Final transcript capture
    const transcript = currentTranscript;
    if (transcript) {
      setMessages(prev => [...prev, { role: 'user', content: transcript }]);
    }
    setCurrentTranscript('');

    try {
      const formData = new FormData();
      formData.append('audio', audioBlob);
      // Adding language context if API supports it
      formData.append('language', lang);

      const response = await fetch('https://silvie.youwel.app/predict-stream', {
        method: 'POST',
        body: formData
      });
      
      if (!response.ok) throw new Error('API request failed');
      
      const data = await response.json();
      // Assuming response format { text: "..." }
      const assistantMsg = data.text || (lang === 'en' ? "I couldn't process that. Could you repeat?" : "Ich konnte das nicht verarbeiten. Könntest du das wiederholen?");
      
      setMessages(prev => [...prev, { role: 'assistant', content: assistantMsg }]);
      readAloud(assistantMsg);
    } catch (error) {
      console.error("API error:", error);
      // Fallback message for demo if API fails
      const fallback = lang === 'en' ? "I'm having trouble connecting right now, but I'm here to help!" : "Ich habe gerade Verbindungsprobleme, aber ich bin für dich da!";
      setMessages(prev => [...prev, { role: 'assistant', content: fallback }]);
      readAloud(fallback);
    } finally {
      setIsThinking(false);
    }
  };

  const readAloud = (text: string) => {
    if (!synthRef.current) return;
    synthRef.current.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang === 'en' ? 'en-US' : 'de-DE';
    utterance.onstart = () => setIsReadingAloud(true);
    utterance.onend = () => setIsReadingAloud(false);
    utterance.onerror = () => setIsReadingAloud(false);

    synthRef.current.speak(utterance);
  };

  const stopReadAloud = () => {
    if (synthRef.current) {
      synthRef.current.cancel();
      setIsReadingAloud(false);
    }
  };

  return (
    <div className="flex flex-col h-screen overflow-hidden font-body text-on-surface">
      {/* Top Bar */}
      <nav className="fixed top-0 w-full z-50 flex justify-between items-center px-6 md:px-10 h-20 bg-background/80 backdrop-blur-xl border-b border-surface-container-high shadow-lg">
        <div className="flex items-center gap-8 md:gap-12">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-neon-green/20 flex items-center justify-center">
              <div className="w-4 h-4 bg-neon-green rotate-45 rounded-sm" />
            </div>
            <h1 className="text-2xl font-bold text-neon-green tracking-tighter">Silvie</h1>
          </div>
          
          <div className="hidden md:flex items-center gap-8">
            {['Health', 'Longevity', 'Support'].map(item => (
              <button 
                key={item}
                className="font-display font-medium text-lg text-on-surface/60 hover:text-neon-green transition-colors"
              >
                {item}
              </button>
            ))}
          </div>
        </div>
        
        <div className="flex items-center gap-4">
          {isReadingAloud && (
            <button 
              onClick={stopReadAloud}
              className="p-3 rounded-full bg-error-container text-white animate-pulse"
              title="Stop Reading Aloud"
            >
              <VolumeX size={20} />
            </button>
          )}
          <button 
            onClick={toggleLanguage}
            className="flex items-center gap-2 px-6 py-2 rounded-full bg-surface-container hover:bg-surface-container-high transition-all text-neon-green font-display font-medium border border-outline-variant/30 active:scale-95"
          >
            <Globe size={18} />
            <span className="text-lg">{lang === 'en' ? 'EN / DE' : 'DE / EN'}</span>
          </button>
        </div>
      </nav>

      {/* Main Content Area */}
      <main className="flex-1 mt-20 mb-28 overflow-hidden relative flex flex-col items-center">
        {/* Subtle Background Elements */}
        <div className="absolute inset-0 bg-gradient-to-b from-surface-container-low/20 to-transparent pointer-events-none" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-neon-green/5 blur-[120px] rounded-full pointer-events-none" />

        {/* Scrollable conversation */}
        <div 
          ref={scrollRef}
          className="w-full max-w-4xl flex-1 overflow-y-auto px-6 py-8 space-y-8 scrollbar-hide"
        >
          <AnimatePresence mode="popLayout">
            {messages.map((msg, idx) => (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 20, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                className={`flex flex-col gap-2 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div className={`flex items-center gap-2 mb-1 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
                   <span className="text-[10px] uppercase tracking-widest font-bold opacity-40">
                    {msg.role === 'user' ? (lang === 'en' ? 'You' : 'Du') : 'Silvie'}
                  </span>
                </div>
                <div className={`
                  max-w-[85%] p-6 rounded-3xl group relative
                  ${msg.role === 'user' 
                    ? 'glass-card rounded-tr-none' 
                    : 'bg-neon-green text-on-primary-container rounded-tl-none font-medium shadow-[0_0_30px_rgba(0,255,127,0.2)]'}
                `}>
                  <p className={`leading-relaxed ${msg.role === 'assistant' ? 'italic' : ''}`}>{msg.content}</p>
                  
                  {msg.role === 'assistant' && (
                    <button 
                      onClick={() => readAloud(msg.content)}
                      className="absolute -right-12 top-1/2 -translate-y-1/2 p-2 rounded-full hover:bg-neon-green/10 text-neon-green opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <Volume2 size={20} />
                    </button>
                  )}
                </div>
              </motion.div>
            ))}
            
            {currentTranscript && isListening && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex flex-col items-end gap-2"
              >
                <div className="glass-card p-6 rounded-3xl rounded-tr-none border-neon-green/40 opacity-70">
                  <p className="italic text-on-surface/80">{currentTranscript}</p>
                </div>
                <span className="text-[10px] uppercase tracking-widest font-bold opacity-40">
                  {lang === 'en' ? 'Speaking...' : 'Du sprichst...'}
                </span>
              </motion.div>
            )}
            
            {isThinking && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="flex items-center gap-3 py-4"
              >
                <div className="flex gap-1">
                  {[0, 1, 2].map(i => (
                    <motion.div
                      key={i}
                      animate={{ scale: [1, 1.5, 1], opacity: [0.3, 1, 0.3] }}
                      transition={{ duration: 1, repeat: Infinity, delay: i * 0.2 }}
                      className="w-2 h-2 bg-neon-green rounded-full"
                    />
                  ))}
                </div>
                <span className="text-xs font-bold uppercase tracking-widest text-on-surface-variant">
                  {lang === 'en' ? 'Silvie is thinking...' : 'Silvie denkt nach...'}
                </span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Interaction Hub (Floating at bottom of main) */}
        <div className="w-full max-w-4xl px-6 pb-4 flex flex-col items-center gap-8 bg-gradient-to-t from-background via-background to-transparent pt-12">
          
          {/* Waveform Visualization */}
          {isListening && (
            <div className="flex items-end gap-1 h-12">
              {[...Array(12)].map((_, i) => (
                <motion.div
                  key={i}
                  animate={{ height: [8, Math.random() * 32 + 8, 8] }}
                  transition={{ duration: 0.5, repeat: Infinity, delay: i * 0.05 }}
                  className="w-1 bg-neon-green rounded-full"
                />
              ))}
            </div>
          )}

          {/* Central Diamond */}
          <div className="relative group">
            <motion.button
              whileTap={{ scale: 0.9 }}
              onClick={isListening ? stopListening : startListening}
              className={`
                w-28 h-28 rotate-45 flex items-center justify-center transition-all duration-500
                ${isListening ? 'bg-error-container diamond-pulse' : 'bg-neon-green diamond-shadow hover:diamond-pulse'}
                relative z-10 border-4 border-white/10 rounded-xl
              `}
            >
              <div className="-rotate-45 flex flex-col items-center">
                {isListening ? (
                  <Square className="text-white fill-white" size={32} />
                ) : (
                  <Mic className="text-black" size={32} fill="currentColor" />
                )}
              </div>
            </motion.button>
            <div className={`absolute -inset-4 rounded-full blur-2xl opacity-20 -z-0 transition-bg duration-500 ${isListening ? 'bg-error' : 'bg-neon-green'}`} />
          </div>

          <p className={`text-sm font-bold tracking-[0.2em] uppercase transition-colors duration-500 ${isListening ? 'text-error animate-pulse' : 'text-neon-green'}`}>
            {isListening 
              ? (lang === 'en' ? 'Listening...' : 'Ich höre zu...') 
              : (lang === 'en' ? 'Tap to Speak' : 'Zum Sprechen tippen')}
          </p>

        </div>
      </main>

      {/* Bottom Navigation */}
      <footer className="fixed bottom-0 left-0 w-full z-50 flex justify-center items-center h-28 pb-6 bg-surface-container-low/90 backdrop-blur-2xl border-t border-surface-container-high rounded-t-[40px] shadow-2xl">
        <button 
          onClick={isListening ? stopListening : startListening}
          className={`
            flex flex-col items-center gap-1 rounded-2xl px-12 py-3 transition-all active:scale-95 min-w-[120px]
            ${isListening ? 'bg-error text-white animate-pulse' : 'bg-neon-green text-black'}
          `}
        >
          {isListening ? <Square size={24} fill="currentColor" /> : <Mic size={24} fill="currentColor" />}
          <span className="text-[12px] font-display font-bold uppercase tracking-widest leading-none">
            {isListening ? (lang === 'en' ? 'Stop' : 'Stopp') : (lang === 'en' ? 'Assistant' : 'Assistent')}
          </span>
        </button>
      </footer>
    </div>
  );
}
