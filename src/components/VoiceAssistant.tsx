import { useState, useEffect, useRef } from 'react';
import { Mic, MicOff, Loader2, Volume2, X, Check } from 'lucide-react';
import api from '../api';
import { AppLang, getVegEmoji, getVegLocalName, speakText } from '../utils/telugu';

interface VoiceAssistantProps {
  onCommand: (command: any) => void;
  contextDistrict?: string;
  lang?: AppLang;
  onLangChange?: (lang: AppLang) => void;
}

const LANGUAGES: { code: AppLang; name: string; label: string; hint: string }[] = [
  { code: 'en-IN', name: 'English', label: 'EN', hint: 'Tomato 50 kg in Guntur' },
  { code: 'te-IN', name: 'తెలుగు (Telugu)', label: 'TEL', hint: 'గుంటూరులో 50 కేజీల టమోటా' },
  { code: 'hi-IN', name: 'हिन्दी (Hindi)', label: 'HIN', hint: 'गुंटूर में 50 किलो टमाटर' },
];

const YES_KEYWORDS = [
  'yes', 'correct', 'confirm', 'okay', 'ok', 'sure',
  'ha', 'haan', 'han', 'sahi', 'हां', 'हाँ', 'सही',
  'sare', 'avunu', 'haavu', 'అవును', 'సరే', 'ఒకే',
];

export default function VoiceAssistant({ onCommand, contextDistrict, lang, onLangChange }: VoiceAssistantProps) {
  const [transcript, setTranscript] = useState('');
  const [statusNote, setStatusNote] = useState('');
  const [showOverlay, setShowOverlay] = useState(false);
  const [isSupported, setIsSupported] = useState(true);
  const [selectedLang, setSelectedLang] = useState(
    LANGUAGES.find(l => l.code === lang) || LANGUAGES[0]
  );
  const [step, setStep] = useState<'idle' | 'listening' | 'processing' | 'partial' | 'confirming'>('idle');
  const [extractedData, setExtractedData] = useState<any>(null);
  const [missingField, setMissingField] = useState<'vegetable' | 'quantity' | null>(null);
  const [confirmMicListening, setConfirmMicListening] = useState(false);

  const recognitionRef = useRef<any>(null);
  const transcriptRef = useRef('');
  const stepRef = useRef(step);
  const extractedRef = useRef(extractedData);
  const missingRef = useRef(missingField);
  const langRef = useRef(selectedLang);
  const confirmMicRef = useRef(false);

  stepRef.current = step;
  extractedRef.current = extractedData;
  missingRef.current = missingField;
  langRef.current = selectedLang;
  confirmMicRef.current = confirmMicListening;

  useEffect(() => {
    if (lang) {
      const found = LANGUAGES.find(l => l.code === lang);
      if (found) setSelectedLang(found);
    }
  }, [lang]);

  const isListening = step === 'listening' || confirmMicListening;

  useEffect(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setIsSupported(false);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = selectedLang.code;

    recognition.onstart = () => {
      setShowOverlay(true);
      setTranscript('');
      transcriptRef.current = '';
    };

    recognition.onresult = (event: any) => {
      let currentText = '';
      for (let i = event.resultIndex; i < event.results.length; ++i) {
        currentText += event.results[i][0].transcript;
      }
      if (currentText) {
        setTranscript(currentText);
        transcriptRef.current = currentText;
      }
    };

    recognition.onerror = () => {
      setConfirmMicListening(false);
      if (stepRef.current !== 'confirming') setStep('idle');
    };

    recognition.onend = () => {
      const wasConfirmListening = confirmMicRef.current;
      setConfirmMicListening(false);
      const val = transcriptRef.current;
      if (val) {
        processTranscript(val, wasConfirmListening);
      } else if (stepRef.current === 'listening' && !wasConfirmListening) {
        setStep('idle');
      }
    };

    recognitionRef.current = recognition;
  }, [selectedLang.code]);

  const speak = (text: string, onEnd?: () => void) => {
    setStatusNote(text);
    speakText(text, langRef.current.code, onEnd);
  };

  const askAndListen = (prompt: string, field: 'vegetable' | 'quantity') => {
    setMissingField(field);
    setStep('partial');
    speak(prompt, () => {
      if (stepRef.current !== 'partial') return;
      setStep('listening');
      try { recognitionRef.current?.start(); } catch {}
    });
  };

  const finalizeCropForConfirmation = async (data: any) => {
    const dist = data.district || contextDistrict || 'Guntur';
    let equalRate = Number(data.price || 0);
    if (!equalRate || equalRate <= 0) {
      try {
        const now = new Date();
        const pRes = await api.post('/predict-price', {
          vegetable: data.vegetable,
          district: dist,
          month: now.getMonth() + 1,
          year: now.getFullYear(),
        });
        if (pRes.data.success) {
          equalRate = Math.round(
            pRes.data.procurement_price ?? pRes.data.latest_price ?? pRes.data.predicted_price ?? 0
          );
        }
      } catch {}
    }

    const readyData = { ...data, district: dist, price: equalRate };
    setExtractedData(readyData);
    setMissingField(null);
    setStep('confirming');

    const startConfirmMic = () => {
      if (stepRef.current !== 'confirming') return;
      setConfirmMicListening(true);
      try { recognitionRef.current?.start(); } catch { setConfirmMicListening(false); }
    };

    const localVeg = getVegLocalName(readyData.vegetable, langRef.current.code);
    const rateTxt = equalRate > 0 ? `${equalRate}` : '';
    if (langRef.current.code === 'te-IN') {
      speak(
        rateTxt
          ? `${readyData.quantity} కేజీల ${localVeg}, నేటి సమాన ధర కిలో ${rateTxt} రూపాయలు. లిస్ట్ చేయడానికి అవును చెప్పండి లేదా ఆకుపచ్చ బటన్ నొక్కండి.`
          : `${readyData.quantity} కేజీల ${localVeg} సిద్ధం చేశాను. అవును చెప్పండి లేదా ఆకుపచ్చ బటన్ నొక్కండి.`,
        startConfirmMic
      );
    } else if (langRef.current.code === 'hi-IN') {
      speak(
        rateTxt
          ? `${readyData.quantity} किलो ${localVeg}, आज का समान रेट ${rateTxt} रुपये प्रति किलो। लिस्ट करने के लिए हाँ बोलें या हरा बटन दबाएं।`
          : `${readyData.quantity} किलो ${localVeg} तैयार है। हाँ बोलें या हरा बटन दबाएं।`,
        startConfirmMic
      );
    } else {
      speak(
        rateTxt
          ? `${readyData.quantity} kg ${readyData.vegetable} at today's Equal Pay Rate ${rateTxt} rupees per kg. Say Yes or tap Confirm.`
          : `${readyData.quantity} kg ${readyData.vegetable} ready. Say Yes or tap Confirm.`,
        startConfirmMic
      );
    }
  };

  const validateAndProgress = async (data: any) => {
    setTranscript('');
    transcriptRef.current = '';

    if (!data.vegetable) {
      setExtractedData(data);
      const prompt =
        langRef.current.code === 'te-IN'
          ? 'ఏ కూరగాయ అమ్మాలనుకుంటున్నారు?'
          : langRef.current.code === 'hi-IN'
          ? 'आप कौन सी सब्जी बेचना चाहते हैं?'
          : 'Which vegetable would you like to list?';
      askAndListen(prompt, 'vegetable');
      return;
    }

    if (!data.quantity || Number(data.quantity) <= 0) {
      setExtractedData(data);
      const localVeg = getVegLocalName(data.vegetable, langRef.current.code);
      const prompt =
        langRef.current.code === 'te-IN'
          ? `${localVeg} ఎన్ని కేజీలు ఉన్నాయి?`
          : langRef.current.code === 'hi-IN'
          ? `${localVeg} कितने किलो हैं?`
          : `How many kilograms of ${data.vegetable} do you have?`;
      askAndListen(prompt, 'quantity');
      return;
    }

    await finalizeCropForConfirmation(data);
  };

  const processTranscript = async (text: string, fromConfirmMic = false) => {
    const lowerText = text.toLowerCase().trim();
    const curStep = stepRef.current;

    if (curStep === 'confirming' || fromConfirmMic) {
      const isYes = YES_KEYWORDS.some(k => lowerText.includes(k));
      if (isYes && extractedRef.current) {
        onCommand({ intent: 'add_crop_confirm', data: extractedRef.current });
        const doneMsg =
          langRef.current.code === 'te-IN'
            ? 'మీ పంట లిస్ట్ చేయబడింది!'
            : langRef.current.code === 'hi-IN'
            ? 'आपकी फसल लिस्ट हो गई है!'
            : 'Crop listed successfully!';
        speak(doneMsg);
        setStep('idle');
        setTimeout(() => {
          setShowOverlay(false);
          setExtractedData(null);
          setStatusNote('');
        }, 2200);
      } else {
        const cancelMsg =
          langRef.current.code === 'te-IN'
            ? 'రద్దు చేయబడింది.'
            : langRef.current.code === 'hi-IN'
            ? 'रद्द कर दिया गया।'
            : 'Cancelled.';
        speak(cancelMsg);
        setStep('idle');
        setExtractedData(null);
        setTimeout(() => {
          setShowOverlay(false);
          setStatusNote('');
        }, 1600);
      }
      return;
    }

    if (curStep === 'partial' && missingRef.current && extractedRef.current) {
      const updated = { ...extractedRef.current };
      if (missingRef.current === 'quantity') {
        let numVal = parseFloat(text.replace(/[^0-9.]/g, ''));
        if (isNaN(numVal) || numVal <= 0) {
          try {
            const res = await api.post('/voice-command', {
              text,
              context_district: contextDistrict || 'Guntur',
              speech_lang: langRef.current.code,
            });
            numVal = Number(res.data?.data?.quantity || 0);
          } catch {
            numVal = 0;
          }
        }
        updated.quantity = isNaN(numVal) ? 0 : numVal;
        await validateAndProgress(updated);
        return;
      }
      if (missingRef.current === 'vegetable') {
        setStep('processing');
        try {
          const res = await api.post('/voice-command', {
            text,
            context_district: contextDistrict || 'Guntur',
            speech_lang: langRef.current.code,
          });
          updated.vegetable = res.data?.data?.vegetable || text.trim();
          if (!updated.quantity && res.data?.data?.quantity) {
            updated.quantity = res.data.data.quantity;
          }
        } catch {
          updated.vegetable = text.trim();
        }
        await validateAndProgress(updated);
        return;
      }
    }

    setStep('processing');
    try {
      const res = await api.post('/voice-command', {
        text,
        context_district: contextDistrict || 'Guntur',
        speech_lang: langRef.current.code,
      });
      if (res.data.success && res.data.intent === 'add_crop') {
        await validateAndProgress(res.data.data);
      } else {
        if (res.data.speech) speak(res.data.speech);
        onCommand(res.data);
        setStep('idle');
        setTimeout(() => {
          setShowOverlay(false);
          setStatusNote('');
        }, 3200);
      }
    } catch {
      setStep('idle');
      setShowOverlay(false);
    }
  };

  const handleLangSelect = (l: typeof LANGUAGES[0]) => {
    setSelectedLang(l);
    onLangChange?.(l.code);
  };

  const startListening = () => {
    setShowOverlay(true);
    setStatusNote('');
    if (!isSupported) {
      setStatusNote('Microphone voice input needs Chrome or Edge. You can still tap the vegetable pictures!');
      return;
    }
    setStep('listening');
    try { recognitionRef.current?.start(); } catch {}
  };

  const stopListening = () => {
    try { recognitionRef.current?.stop(); } catch {}
    setStep('idle');
  };

  return (
    <>
      <div className="fixed bottom-8 right-6 sm:right-8 flex flex-row-reverse flex-nowrap items-center gap-3 z-50 animate-scale-in">
        <button
          type="button"
          onClick={isListening ? stopListening : startListening}
          className={`w-16 h-16 rounded-full shadow-2xl transition-all duration-300 flex flex-col items-center justify-center gap-0.5 ${isListening ? 'bg-red-500 scale-110' : 'bg-green-500 hover:scale-110'} animate-glow`}
          style={{ boxShadow: isListening ? '0 0 30px rgba(239, 68, 68, 0.6)' : '0 0 20px rgba(34, 197, 94, 0.4)' }}
          title="Voice Assistant"
        >
          {isListening ? <MicOff className="w-6 h-6 text-white" /> : <Mic className="w-6 h-6 text-white animate-pulse" />}
          <span className="text-[9px] font-black uppercase text-white tracking-wider">
            {isListening ? 'Stop' : 'Speak'}
          </span>
          {isListening && <div className="absolute inset-0 rounded-full animate-ping bg-red-400 opacity-20" />}
        </button>

        {!isListening && step === 'idle' && (
          <div className="flex gap-1.5 p-1.5 rounded-full bg-slate-900/90 border border-green-500/20 backdrop-blur-md shadow-xl animate-scale-in">
            {LANGUAGES.map((l) => (
              <button
                key={l.code}
                type="button"
                onClick={() => handleLangSelect(l)}
                className={`w-8 h-8 rounded-full text-[9px] font-black transition-all ${selectedLang.code === l.code ? 'bg-green-500 text-white shadow-md' : 'text-slate-400 hover:text-white'}`}
              >
                {l.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {showOverlay && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-md z-[100] flex items-center justify-center p-6 animate-fade-in">
          <div className="bg-slate-900/95 border border-green-500/30 p-7 rounded-3xl max-w-md w-full shadow-2xl relative overflow-hidden text-center animate-scale-in">
            <button
              type="button"
              onClick={() => { setShowOverlay(false); setStep('idle'); setExtractedData(null); }}
              className="absolute top-4 right-4 text-slate-500 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex justify-center gap-2 mb-5 bg-slate-950/60 p-1.5 rounded-2xl border border-white/5 w-fit mx-auto">
              {LANGUAGES.map((l) => (
                <button
                  key={l.code}
                  type="button"
                  onClick={() => handleLangSelect(l)}
                  className={`px-3 py-1 rounded-xl text-xs font-bold transition-all ${selectedLang.code === l.code ? 'bg-green-500 text-white shadow-lg' : 'text-slate-400 hover:text-white'}`}
                >
                  {l.name}
                </button>
              ))}
            </div>

            <div className={`p-4 rounded-full mx-auto w-fit mb-4 ${isListening ? 'bg-red-500/20' : 'bg-green-500/20'}`}>
              {step === 'processing' ? (
                <Loader2 className="w-12 h-12 text-green-400 animate-spin" />
              ) : isListening ? (
                <Mic className="w-12 h-12 text-red-500 animate-bounce" />
              ) : (
                <Volume2 className="w-12 h-12 text-green-400" />
              )}
            </div>

            <h3 className="text-xl font-black text-white mb-2">
              {step === 'processing'
                ? 'Understanding...'
                : isListening
                ? 'Speak Now...'
                : step === 'confirming'
                ? 'Tap Green to Confirm'
                : step === 'partial'
                ? 'Please Answer...'
                : 'Voice Helper'}
            </h3>

            {statusNote && (
              <p className="text-xs text-green-300 font-semibold mb-3">{statusNote}</p>
            )}

            <div className="text-slate-400 text-sm min-h-[48px] italic bg-black/25 p-3 rounded-xl border border-white/5 mb-5 flex items-center justify-center">
              {transcript ? (
                <span className="text-green-400">"{transcript}"</span>
              ) : (
                <span className="opacity-60">{`Say: "${selectedLang.hint}"`}</span>
              )}
            </div>

            {step === 'confirming' && extractedData && (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-green-500/10 border border-green-500/30 flex items-center justify-between text-left">
                  <div className="flex items-center gap-3">
                    <span className="text-3xl">{getVegEmoji(extractedData.vegetable)}</span>
                    <div>
                      <div className="text-sm font-black text-white">
                        {getVegLocalName(extractedData.vegetable, selectedLang.code)} · {extractedData.quantity} kg
                      </div>
                      <div className="text-[11px] text-green-300 font-bold">
                        📍 {extractedData.district} · ₹{extractedData.price || '--'}/kg
                      </div>
                    </div>
                  </div>
                </div>
                <div className="flex gap-3 justify-center">
                  <button
                    type="button"
                    onClick={() => processTranscript('yes')}
                    className="flex-1 py-3 bg-green-600 rounded-2xl text-white font-black hover:bg-green-500 transition-all shadow-lg flex items-center justify-center gap-2"
                  >
                    <Check className="w-5 h-5" />
                    {selectedLang.code === 'te-IN' ? 'సరే (అమ్మండి)' : selectedLang.code === 'hi-IN' ? 'हाँ (लिस्ट करें)' : 'Yes, List Crop'}
                  </button>
                  <button
                    type="button"
                    onClick={() => processTranscript('no')}
                    className="px-5 py-3 bg-red-600/20 text-red-400 rounded-2xl font-bold hover:bg-red-600/40 transition-all border border-red-500/20"
                  >
                    {selectedLang.code === 'te-IN' ? 'వద్దు' : selectedLang.code === 'hi-IN' ? 'नहीं' : 'No'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
