import { useState } from 'react';
import { api } from './api.ts';
import { BASE_TASTE, type Taste } from './recommend.ts';

export const LEVELS = ['Not at all', 'A little', 'Quite a bit', 'Very much'];
const SOUND = ['CD, clearly', 'CD, a bit', 'No preference', 'Vinyl, a bit', 'Vinyl, clearly'];

export const parseEuro = (s: string) => {
  const n = Number(s.replace(/[€\s]/g, '').replace(',', '.'));
  return s.trim() && Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
};

export function EuroInput({ label, hint, value, onChange }: { label: string; hint?: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="shop">
      <span className="small muted">{hint ?? label}</span>
      <span className="euro-input">
        <span aria-hidden="true">€</span>
        <input inputMode="decimal" placeholder="—" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} />
      </span>
    </label>
  );
}

const ROWS = [
  ['sleeve', 'How much do sleeves and artwork matter?'],
  ['ease', 'How much does it matter that music is easy to play?'],
  ['cost', 'How much does price matter?'],
  ['space', 'How much does shelf space matter?'],
] as const;

/** Your usual preferences: asked once before the first album, then editable in Settings. */
export function TasteForm({ start, button, onSaved }: { start: Taste | null; button: string; onSaved: (t: Taste) => void }) {
  const [t, setT] = useState<Taste>(start ?? BASE_TASTE);
  const [vinyl, setVinyl] = useState(start?.vinylPrice?.toString() ?? '');
  const [cd, setCd] = useState(start?.cdPrice?.toString() ?? '');
  return (
    <form className="taste" onSubmit={(e) => {
      e.preventDefault();
      onSaved(api.tasteSave({ ...t, vinylPrice: parseEuro(vinyl), cdPrice: parseEuro(cd) }));
    }}>
      <label className="taste-row">
        <span>Which sounds better to you?</span>
        <select value={t.sound} onChange={(e) => setT({ ...t, sound: Number(e.target.value) as Taste['sound'] })}>
          {SOUND.map((s, i) => <option key={s} value={i - 2}>{s}</option>)}
        </select>
      </label>
      {ROWS.map(([k, q]) => (
        <label className="taste-row" key={k}>
          <span>{q}</span>
          <select value={t[k]} onChange={(e) => setT({ ...t, [k]: Number(e.target.value) })}>
            {LEVELS.map((s, i) => <option key={s} value={i}>{s}</option>)}
          </select>
        </label>
      ))}
      <div className="taste-prices">
        <EuroInput label="What you normally pay for vinyl, in euros" hint="You normally pay for vinyl" value={vinyl} onChange={setVinyl} />
        <EuroInput label="What you normally pay for a CD, in euros" hint="You normally pay for a CD" value={cd} onChange={setCd} />
      </div>
      <p className="small muted">Leave a price empty if you’re not sure. With one, Shelf can tell you when to wait.</p>
      <button className="pill pill-solid">{button}</button>
    </form>
  );
}
