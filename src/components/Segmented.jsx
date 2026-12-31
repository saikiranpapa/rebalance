/** Equal segments with a white thumb that slides to the chosen one. */
export default function Segmented({ label, options, value, onChange }) {
  const index = options.findIndex((option) => option.id === value)
  return (
    <div role="group" aria-label={label} className="relative grid rounded-2xl bg-[#e8e8ed] p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      <span
        aria-hidden="true"
        className="thumb absolute inset-y-1 left-1 rounded-xl bg-white shadow-sm"
        style={{ width: `calc((100% - 0.5rem) / ${options.length})`, transform: `translateX(${index * 100}%)` }}
      />
      {options.map(({ id, title, note }) => (
        <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)} className="relative min-h-11 min-w-0 rounded-xl px-2 py-1 leading-tight">
          <span className="block truncate text-sm font-semibold">{title}</span>
          {note && <span className="block truncate text-xs text-muted">{note}</span>}
        </button>
      ))}
    </div>
  )
}
