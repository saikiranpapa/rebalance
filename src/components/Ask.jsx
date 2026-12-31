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
        <label htmlFor="request" className="block font-display text-[2.1rem] font-bold leading-tight tracking-tight sm:text-[2.6rem]">How is your week looking?</label>
        <div className="mt-4 flex gap-2 rounded-full bg-white p-1.5 focus-within:ring-3 focus-within:ring-accent">
          <input
            id="request"
            type="text"
            maxLength={400}
            autoComplete="off"
            enterKeyHint="go"
            value={text}
            onChange={(event) => onText(event.target.value)}
            placeholder="I have 3 hours and I'm tired"
            className="h-11 min-w-0 flex-1 rounded-full bg-transparent px-4 text-lg outline-none placeholder:text-muted"
          />
          <button type="submit" className="chip chip-on px-6 text-base font-semibold">Ask</button>
        </div>
      </form>

      <div aria-live="polite" className="mt-6">
        {reply && (
          <div key={asked + reply.title} className="answer">
            {asked && (
              <p className="flex flex-wrap items-center gap-x-1 text-sm text-muted">
                You asked: {asked}
                <button type="button" className="link" onClick={() => onAsk('')}>Clear</button>
              </p>
            )}
            <p className={`font-display text-2xl font-semibold leading-tight tracking-tight text-balance ${reply.tone === 'stop' ? 'text-alert' : ''}`}>{reply.title}</p>
            {reply.lines.map((line) => <p key={line} className="mt-2 max-w-prose text-pretty text-muted">{line}</p>)}
          </div>
        )}
      </div>

      <div className="mt-6">
        <p className="label">Try one of these</p>
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((example) => (
            <button key={example} type="button" onClick={() => onAsk(example)} className="chip text-left">{example}</button>
          ))}
        </div>
      </div>
    </section>
  )
}
