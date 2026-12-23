import { useState } from 'react';
import type { Game, Species } from '../core/types.ts';

const POKEAPI = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/';
const PIXEL = 'https://pokecatch-online.pages.dev/assets/pokemon/';

export const pixelUrl = (s: Species, shiny: boolean) => `${PIXEL}${shiny ? 'shiny/' : ''}${s.id}.png`;
/** Ilustración, y si no la hay o falla, el sprite del propio juego. */
export const artUrls = (s: Species, shiny: boolean) =>
  s.art ? [`${POKEAPI}${shiny ? 'shiny/' : ''}${s.art}.png`, pixelUrl(s, shiny)] : [pixelUrl(s, shiny)];

export function Art({ species, shiny, small, className = '' }: { species: Species; shiny: boolean; small?: boolean; className?: string }) {
  const urls = small ? [pixelUrl(species, shiny), ...artUrls(species, shiny)] : artUrls(species, shiny);
  return <ArtImage key={urls[0]} urls={urls} className={className} />;
}
function ArtImage({ urls, className }: { urls: string[]; className: string }) {
  const [index, setIndex] = useState(0);
  const [ready, setReady] = useState(false);
  const url = urls[index];
  if (!url) return <span className={`art art-missing ${className}`} aria-hidden="true">?</span>;
  return (
    <img
      className={`art ${url.startsWith(PIXEL) ? 'art-pixel' : ''} ${ready ? 'is-ready' : ''} ${className}`}
      src={url} alt="" loading="lazy" decoding="async"
      onLoad={() => setReady(true)} onError={() => { setReady(false); setIndex(index + 1); }}
    />
  );
}
export function Types({ species, game }: { species: Species; game: Game }) {
  return (
    <span className="types">
      {species.types.map(t => (
        <span key={t} className="type"><i style={{ background: game.types[t].color }} />{game.types[t].name}</span>
      ))}
    </span>
  );
}
