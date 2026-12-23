import { useEffect, useState } from 'react';
import { drawPoster, POSTER, type PosterInput } from '../core/poster.ts';
import { fold, natureSpoken } from './labels.ts';
import { Dialog } from './bits.tsx';

type Theme = PosterInput['theme'];
export function PosterDialog({ input, onLink, copied, onClose }: {
  input: Omit<PosterInput, 'theme'>; onLink: () => void; copied: boolean; onClose: () => void;
}) {
  const [theme, setTheme] = useState<Theme>(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
  const [result, setResult] = useState<{ url: string; blob: Blob } | null>(null);
  const [note, setNote] = useState('');
  useEffect(() => {
    let alive = true;
    let url = '';
    setResult(null);
    drawPoster({ ...input, theme })
      .then(canvas => new Promise<Blob>((ok, no) => canvas.toBlob(b => (b ? ok(b) : no(new Error('PNG vacío'))), 'image/png')))
      .then(blob => { if (alive) { url = URL.createObjectURL(blob); setResult({ url, blob }); } })
      .catch(() => alive && setNote('No se ha podido crear la imagen. Prueba otra vez.'));
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [input, theme]);
  const name = `pokecatch-${fold(input.boss.name).replace(/[^a-z0-9]+/g, '-')}.png`;
  const alt = `Tarjeta con el resultado contra ${input.boss.name}. Equipo: ${input.species.map((s, i) => `${s.name}, naturaleza ${natureSpoken(input.team[i].nature)}`).join('; ')}.`;
  const copyImage = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': result!.blob })]);
      setNote('Imagen copiada.');
    } catch { setNote('Este navegador no deja copiar imágenes. Descárgala.'); }
  };
  return (
    <Dialog title="Tu tarjeta" onClose={onClose} className="dialog-poster">
      <div className="poster">
        <div className="poster-frame" style={{ aspectRatio: `${POSTER.width}/${POSTER.height}` }}>
          {result
            ? <img src={result.url} alt={alt} />
            : <p className="empty" role="status">{note || 'Dibujando la tarjeta…'}</p>}
        </div>
        <div className="poster-tools">
          <div className="segmented" role="group" aria-label="Color de la tarjeta">
            <button type="button" aria-pressed={theme === 'light'} onClick={() => setTheme('light')}>Clara</button>
            <button type="button" aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}>Oscura</button>
          </div>
          {result
            ? <a className="btn btn-main" href={result.url} download={name}>Descargar PNG</a>
            : <button type="button" className="btn btn-main" disabled>Descargar PNG</button>}
          <button type="button" className="btn" disabled={!result} onClick={copyImage}>Copiar imagen</button>
          <button type="button" className="btn" onClick={onLink}>{copied ? 'Enlace copiado' : 'Copiar enlace'}</button>
          <p className="hint" role="status">{result ? note : ''}</p>
        </div>
      </div>
    </Dialog>
  );
}
