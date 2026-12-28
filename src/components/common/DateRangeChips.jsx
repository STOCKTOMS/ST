import { dateRangePresets } from '../../lib/core/dateRanges.js';

export default function DateRangeChips({ from, to, onPick }) {
  return (
    <div className="range-chips" role="group" aria-label="ช่วงวันที่สำเร็จรูป" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
      {dateRangePresets().map((p) => (
        <button key={p.id} type="button" className="chip" aria-pressed={p.from === from && p.to === to} onClick={() => onPick(p.from, p.to)}>
          {p.label}
        </button>
      ))}
    </div>
  );
}
