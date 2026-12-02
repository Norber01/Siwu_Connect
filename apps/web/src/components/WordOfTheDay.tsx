import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchWords, wordOfTheDay } from '../lib/queries';
import { VoicePlayer } from './voice';

/** "Siwu word of the day" card on the home feed — hidden until admins have added words. */
export function WordOfTheDay() {
  const q = useQuery({ queryKey: ['words'], queryFn: fetchWords, staleTime: 60 * 60_000 });
  const w = wordOfTheDay(q.data ?? []);
  if (!w) return null;
  return (
    <section aria-label="Siwu word of the day" className="overflow-hidden rounded-2xl bg-gradient-to-br from-brand-700 to-brand-900 p-4 text-white shadow-sm">
      <p className="text-[11px] font-black uppercase tracking-widest text-gold-400">🗣️ Siwu word of the day</p>
      <p className="mt-1 text-2xl font-black">{w.word}</p>
      <p className="text-[15px] text-gray-800">{w.meaning}</p>
      {w.example && <p className="mt-1 text-sm italic text-gray-600">“{w.example}”</p>}
      {w.audioUrl && (
        <div className="mt-2 max-w-xs">
          <VoicePlayer url={w.audioUrl} />
        </div>
      )}
    </section>
  );
}

/** A slim "Siwu word of the day" bar for the home header; tap to see the word, meaning and pronunciation. */
export function WordOfTheDayBar() {
  const q = useQuery({ queryKey: ['words'], queryFn: fetchWords, staleTime: 60 * 60_000 });
  const w = wordOfTheDay(q.data ?? []);
  const [open, setOpen] = useState(false);
  if (!w) return null;
  return (
    <section aria-label="Siwu word of the day" className="rounded-2xl border border-gold-400/40 bg-gold-100 text-gray-900">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left">
        <span className="min-w-0 truncate text-[13px]">
          📖 <span className="font-bold text-gold-800">Siwu word of the day</span>
          {!open && <span className="font-semibold text-brand-900"> · {w.word}</span>}
        </span>
        <span className="shrink-0 text-xs font-bold text-brand-700">{open ? 'Hide' : 'Learn'}</span>
      </button>
      {open && (
        <div className="px-3.5 pb-3">
          <p className="text-2xl font-black text-brand-900">{w.word}</p>
          <p className="text-[15px] text-gray-800">{w.meaning}</p>
          {w.example && <p className="mt-1 text-sm italic text-gray-600">“{w.example}”</p>}
          {w.audioUrl && (
            <div className="mt-2 max-w-xs">
              <VoicePlayer url={w.audioUrl} />
            </div>
          )}
        </div>
      )}
    </section>
  );
}
