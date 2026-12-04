import React, { useState } from 'react';
import { HelpCircle, Mic, MicOff, Send, X } from 'lucide-react';
import type { AiReportRow } from '../../lib/aiReports';
import { useSpeechInput } from './useSpeechInput';

/** Texto do novo pedido: o pedido anterior + a pergunta da IA + a resposta do dono. */
export function answeredQuestion(row: AiReportRow, answer: string) {
  return `${row.question}\n\nPergunta da IA: ${row.report?.pergunta ?? ''}\nResposta do dono: ${answer.trim()}`;
}

/** A IA ficou em dúvida e perguntou antes de calcular: o dono escolhe uma opção ou responde com as próprias palavras. */
export function ClarifyBox({ row, onAnswer, onCancel, busy }: { row: AiReportRow; onAnswer: (answer: string) => void; onCancel: () => void; busy: boolean }) {
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const speech = useSpeechInput(text, setText, setErr);
  const opcoes = row.report?.opcoes ?? [];

  const send = (answer: string) => {
    if (answer.trim().length < 1) return;
    speech.stop();
    onAnswer(answer);
  };

  return (
    <section className="bg-white border-2 border-amber-300 rounded-xl overflow-hidden">
      <header className="bg-amber-50 px-5 py-3 flex items-center justify-between gap-3">
        <div className="inline-flex items-center gap-2 text-amber-900 font-semibold text-sm">
          <HelpCircle className="w-4 h-4" /> A IA ficou com uma dúvida antes de calcular
        </div>
        <button type="button" onClick={onCancel} title="Fechar" aria-label="Fechar pergunta" className="p-1 rounded-md text-amber-800 hover:bg-amber-100 cursor-pointer">
          <X className="w-4 h-4" />
        </button>
      </header>
      <div className="p-5 space-y-3">
        <p className="text-xs text-slate-500 italic">Pedido: “{row.question}”</p>
        <p className="text-[15px] font-semibold text-slate-800">{row.report?.pergunta}</p>
        {row.report?.motivo && <p className="text-xs text-slate-500">{row.report.motivo}</p>}
        <div className="flex flex-col gap-2">
          {opcoes.map((o) => (
            <button
              key={o}
              type="button"
              disabled={busy}
              onClick={() => send(o)}
              className="text-left text-sm px-4 py-2.5 rounded-lg border border-slate-200 hover:border-teal-400 hover:bg-teal-50 text-slate-700 cursor-pointer disabled:opacity-60"
            >
              {o}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') send(text);
            }}
            disabled={busy}
            placeholder="Ou responda com suas palavras…"
            className="flex-1 border border-slate-300 rounded-lg px-3 py-2 text-sm"
          />
          {speech.supported && (
            <button
              type="button"
              onClick={speech.toggle}
              disabled={busy}
              title={speech.listening ? 'Parar de ouvir' : 'Responder falando'}
              aria-label={speech.listening ? 'Parar de ouvir' : 'Responder falando'}
              className={`w-10 h-10 rounded-full inline-flex items-center justify-center cursor-pointer ${speech.listening ? 'bg-red-600 text-white animate-pulse' : 'bg-slate-100 text-slate-600'}`}
            >
              {speech.listening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>
          )}
          <button
            type="button"
            onClick={() => send(text)}
            disabled={busy || !text.trim()}
            className="min-h-[40px] px-3 rounded-lg bg-teal-600 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Send className="w-4 h-4" /> Responder
          </button>
        </div>
        {err && <p className="text-xs text-red-700">{err}</p>}
      </div>
    </section>
  );
}
