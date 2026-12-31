const EXAMPLES = [
  'Why am I missing sessions?',
  "I have 3 hours and can't train Monday",
  "I'm exhausted",
  'My knee hurts',
]

export default function Ask({ text, onText, onAsk, asked, reply }) {
  return (
    <section>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (text.trim()) onAsk(text)
        }}
      >
        <label htmlFor="request" className="block font-display text-4xl font-extrabold italic leading-none sm:text-5xl">How is your week looking?</label>
        <div className="mt-4 flex gap-2">
          <input
            id="request"
            type="text"
            maxLength={400}
            autoComplete="off"
            enterKeyHint="go"
            value={text}
            onChange={(event) => onText(event.target.value)}
            placeholder="I have 3 hours and I'm tired"
            className="field h-13 flex-1 text-lg placeholder:text-muted"
          />
          <button type="submit" className="h-13 rounded-md bg-ink px-6 font-display text-xl font-semibold text-white hover:bg-track">Ask</button>
        </div>
      </form>

      <div aria-live="polite" className="mt-6">
        {reply && (
          <>
            {asked && (
              <p className="flex flex-wrap items-center gap-x-1 text-sm text-muted">
                You asked: {asked}
                <button type="button" className="link" onClick={() => onAsk('')}>Clear</button>
              </p>
            )}
            <p className={`font-display text-3xl font-semibold leading-tight text-balance ${reply.tone === 'stop' ? 'text-track' : ''}`}>{reply.title}</p>
            {reply.lines.map((line) => <p key={line} className="mt-2 max-w-prose text-pretty">{line}</p>)}
          </>
        )}
      </div>

      <div className="mt-6">
        <p className="label">Try one of these</p>
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((example) => (
            <button key={example} type="button" onClick={() => onAsk(example)} className="chip text-left font-normal">{example}</button>
          ))}
        </div>
      </div>
    </section>
  )
}
