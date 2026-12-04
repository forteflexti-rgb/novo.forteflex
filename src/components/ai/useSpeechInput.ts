import { useEffect, useMemo, useRef, useState } from 'react';

// Reconhecimento de voz do navegador (Chrome/Edge). Sem tipos no TypeScript padrão.
type SpeechCtor = new () => {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

const speechCtor = (): SpeechCtor | null => {
  const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
};

/**
 * Ditado em português para um campo de texto: o que é falado é acrescentado ao texto atual.
 * `supported` é falso em navegadores sem reconhecimento de voz (Firefox, por exemplo).
 */
export function useSpeechInput(text: string, setText: (v: string) => void, onError: (msg: string) => void) {
  const ctor = useMemo(() => speechCtor(), []);
  const [listening, setListening] = useState(false);
  const recRef = useRef<InstanceType<SpeechCtor> | null>(null);

  useEffect(() => () => recRef.current?.stop(), []);

  const stop = () => recRef.current?.stop();

  const toggle = () => {
    if (!ctor) return;
    if (listening) {
      stop();
      return;
    }
    const rec = new ctor();
    rec.lang = 'pt-BR';
    rec.continuous = true;
    rec.interimResults = true;
    const base = text ? `${text.trimEnd()} ` : '';
    rec.onresult = (e) => {
      let spoken = '';
      for (let i = 0; i < e.results.length; i++) spoken += e.results[i][0].transcript;
      setText(base + spoken);
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed') onError('O navegador bloqueou o microfone. Libere o acesso ao microfone para este site.');
      else if (e.error !== 'no-speech' && e.error !== 'aborted') onError(`Falha no reconhecimento de voz (${e.error}).`);
    };
    rec.onend = () => setListening(false);
    recRef.current = rec;
    rec.start();
    setListening(true);
  };

  return { supported: !!ctor, listening, toggle, stop };
}
