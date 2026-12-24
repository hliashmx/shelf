import { useState } from 'react';
import { api } from './api.ts';
import { BASE_TASTE, type Taste } from './recommend.ts';

export const LEVELS = ['Not at all', 'A little', 'Quite a bit', 'Very much'];
const SOUND = ['CD, clearly', 'CD, a bit', 'Either', 'Vinyl, a bit', 'Vinyl, clearly'];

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

function Scale({ name, q, options, value, onChange }: { name: string; q: string; options: string[]; value: number; onChange: (i: number) => void }) {
  return (
    <fieldset className="taste-row">
      <legend>{q}</legend>
      <div className="taste-scale">
        {options.map((o, i) => (
          <label key={o}>
            <input type="radio" name={`taste-${name}`} checked={value === i} onChange={() => onChange(i)} />
            <span>{o}</span>
          </label>
        ))}
      </div>
    </fieldset>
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
      <Scale name="sound" q="Which sounds better to you?" options={SOUND} value={t.sound + 2} onChange={(i) => setT({ ...t, sound: (i - 2) as Taste['sound'] })} />
      {ROWS.map(([k, q]) => (
        <Scale key={k} name={k} q={q} options={LEVELS} value={t[k]} onChange={(i) => setT({ ...t, [k]: i })} />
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
