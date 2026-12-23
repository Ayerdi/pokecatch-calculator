import type { Meta } from '../core/types.ts';
import { num } from '../core/stats.ts';

export function Method({ meta }: { meta: Meta }) {
  const date = new Date(`${meta.checkedAt}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <main className="page prose" id="main">
      <header className="page-head"><h1>Cómo se calcula</h1></header>
      <h2>De dónde sale el porcentaje</h2>
      <p>Cada simulación juega el combate entero, turno a turno, con las reglas del juego: seis contra uno, velocidad, precisión, críticos, estados, clima, furia del jefe y su estallido. Se repite 200, 2.000 o 10.000 veces y se cuentan las victorias. Todo pasa en tu navegador.</p>
      <p>La tirada número 1 usa siempre los mismos dados, y la 2 los suyos. Por eso el mismo equipo te da la misma cifra cada vez, y dos equipos distintos se pueden comparar en igualdad de condiciones.</p>
      <h2>Cuánto fiarse</h2>
      <p>El intervalo (IC95 de Wilson) dice cuánto puede bailar la cifra por azar. Con 200 combates son varios puntos; con 10.000, menos de uno. Si dos equipos están más cerca que eso, usa la comparación, que es más precisa.</p>
      <p>El intervalo solo cubre el azar. Si el juego cambia una regla o el motor no la tiene bien copiada, la cifra se desvía igual.</p>
      <h2>Con qué se ha contrastado</h2>
      <table className="plain">
        <thead><tr><th scope="col">Contra Groudon primal</th><th scope="col">Referencia</th><th scope="col">Este motor</th></tr></thead>
        <tbody>
          <tr><th scope="row">Kyogre sin shiny, Slowbro, Mantine, Ludicolo, Jellicent y Walrein</th><td>6,07 % en 3.000 combates con el código del juego</td><td>6,10 % en 100.000</td></tr>
          <tr><th scope="row">Kyogre, Mantine, Ludicolo, Pelipper, Lapras y Mega Slowbro</th><td>90,40 % en 300.000 con el Lab</td><td>90,30 % en 100.000</td></tr>
        </tbody>
      </table>
      <h2>Naturalezas</h2>
      <p>Una naturaleza sube una estadística un 20 % y baja otra distinta un 20 %. Los PS no cambian. Hay 20, más la neutra. Entran en el combate desde el primer turno: cambian el daño, el aguante y quién pega antes.</p>
      <p>«Qué cambio te ayuda más» busca también la naturaleza del que entra. Empieza con las que tienen más sentido para ese Pokémon contra ese jefe y prueba las 20 en los ocho finalistas. Solo te recomienda una si gana a la neutra con claridad en mil combates nuevos. Los otros cinco pelean con la que les hayas puesto.</p>
      <p>«Qué naturaleza le va a cada uno» ajusta el equipo entero, Pokémon a Pokémon y en dos vueltas. No prueba todas las combinaciones, que son 85 millones, así que puede haber otra igual de buena o algo mejor.</p>
      <p>Los equipos de «Mejores equipos» no traen naturaleza en la fuente. Se cargan en neutra y sus cifras son con neutra.</p>
      <h2>Qué se da por hecho</h2>
      <ul>
        <li>Nivel 100 para todos y rango 5 si no lo cambias.</li>
        <li>El Shinydex lo pones tú. Es el porcentaje que te da el juego por shinies registrados en la región de cada Pokémon, de 0 a 20 %. Si no lo sabes, 10 % es un punto medio.</li>
        <li>Élite VI es la versión shiny del jefe de Élite V. En las incursiones Mega se usan los PS, el daño, el clima y la furia propios de cada una.</li>
        <li>Mañana y día pelean igual. De noche, Fantasma y Siniestro pegan un 10 % más.</li>
        <li>Cada zona tiene su clima fijo. Puedes poner otro para curiosear, pero en el juego no te va a salir.</li>
        <li>Equipo completo de seis, sin especies repetidas, con una Mega o primigenio y un legendario o mítico como mucho.</li>
      </ul>
      <h2>Datos y versión</h2>
      <p>PokéCatch {meta.gameVersion} (build <code>{meta.gameBuild}</code>), comprobado el {date}: {num(meta.counts.species)} formas, {meta.counts.moves} movimientos y {meta.counts.bosses} jefes. El motor y los datos vienen de PokéCatch Lab, que los extrae del código público del juego.</p>
      <p>Es un proyecto de aficionados. No tiene relación con PokéCatch, Nintendo, Game Freak ni The Pokémon Company. Las ilustraciones se cargan desde PokeAPI y los sprites desde el propio juego.</p>
      <p><a href="https://github.com/Ayerdi/pokecatch-calculator">Código en GitHub</a></p>
    </main>
  );
}
