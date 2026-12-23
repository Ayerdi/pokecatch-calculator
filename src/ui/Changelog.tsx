import source from '../../CHANGELOG.md?raw';

const releases = source.split(/^## /m).slice(1).map(block => {
  const [head, ...lines] = block.trim().split('\n');
  const [version, date] = head.split(' · ');
  return { version, date, items: lines.filter(l => l.startsWith('- ')).map(l => l.slice(2)) };
});
export const VERSION = releases[0].version;

/** Solo entiende **negrita**, que es lo único que usa CHANGELOG.md dentro de cada punto. */
const bold = (text: string) => text.split('**').map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part));

export function Changelog() {
  return (
    <main className="page prose" id="main">
      <header className="page-head"><h1>Novedades</h1></header>
      {releases.map(r => (
        <section key={r.version} aria-labelledby={`v${r.version}`}>
          <h2 id={`v${r.version}`}>{r.version} <small>{r.date}</small></h2>
          <ul>{r.items.map(t => <li key={t}>{bold(t)}</li>)}</ul>
        </section>
      ))}
    </main>
  );
}
