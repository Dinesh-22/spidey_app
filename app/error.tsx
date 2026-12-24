'use client';
export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  return <main className="screen solid"><section className="sheet"><h1>The line snapped</h1><p>{error.message || 'Something failed while running the game.'}</p><button className="act primary" onClick={reset}>Try again</button></section></main>;
}
