import type { Meta } from '../core/types.ts';
import { num } from '../core/stats.ts';

export function Method({ meta }: { meta: Meta }) {
  const date = new Date(`${meta.checkedAt}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <main className="page prose" id="main">
      <header className="page-head"><h1>Cómo se calcula</h1></header>
      <h2>De dónde sale el porcentaje</h2>
      <p>Cada simulación juega el combate entero, turno a turno, con las reglas del juego: seis contra uno, velocidad, precisión, críticos, estados, clima, furia del jefe y su estallido. Se repite 1.000, 10.000 o 100.000 veces y se cuentan las victorias. Todo pasa en tu navegador.</p>
      <p>La tirada número 1 usa siempre los mismos dados, y la 2 los suyos. Por eso el mismo equipo te da la misma cifra cada vez, y dos equipos distintos se pueden comparar en igualdad de condiciones.</p>
      <h2>Cuánto fiarse</h2>
      <p>El intervalo (IC95 de Wilson) dice cuánto puede bailar la cifra por azar. Con 1.000 combates son un par de puntos; con 10.000, menos de uno. Si dos equipos están más cerca que eso, usa la comparación, que es más precisa.</p>
      <p>El intervalo solo cubre el azar. Si el juego cambia una regla o el motor no la tiene bien copiada, la cifra se desvía igual.</p>
      <h2>Con qué se ha contrastado</h2>
      <p>Con cada versión del juego, la calculadora pasa un examen contra el código público de PokéCatch. Primero se comparan las tablas: las formas, los movimientos, los estados y los {meta.counts.bosses} jefes en todas sus etapas tienen que ser iguales. Después se juegan combates con el juego de verdad y se comparan con los nuestros: dos equipos por jefe en Élite VI, elegidos para ganar más o menos la mitad, con 120 combates cada uno como mínimo. Se miran las victorias, la vida que le queda al jefe y lo que pega, recibe y cae cada Pokémon.</p>
      <p>Si un jefe no cuadra, no se publica nada. Y si el juego trae una regla que no conocemos, el examen se para hasta que la revisemos. Un fallo grande se ve seguro. Uno de dos o tres puntos en un solo equipo puede escaparse.</p>
      <p>Si el juego se actualiza después del examen, verás «Cifra sin comprobar» junto al porcentaje.</p>
      <h2>Clima</h2>
      <p>Muchas zonas tienen su clima fijo. En otras, al aire libre, cambia cada hora: Mew, Ho-Oh, Dialga, Zekrom y unas cuantas más. Lo normal es que esté despejado y así medimos los equipos. Si tienes lluvia, tormenta o sol, elígelo arriba, porque cambia el daño de Agua, Fuego y Eléctrico.</p>
      <p>El motor está escrito en JavaScript a partir de las reglas del juego. Para ir más rápido, los combates se juegan con una copia en Rust compilada a WebAssembly, unas 30 veces más rápida. Las dos dan el mismo resultado combate a combate: se comprueba en cada cambio con miles de peleas al azar contra los 75 jefes. Si tu navegador no puede con la rápida, usa la otra.</p>
      <h2>Naturalezas</h2>
      <p>Una naturaleza sube una estadística un 20 % y baja otra distinta un 20 %. Los PS no cambian. Hay 20, más la neutra. Entran en el combate desde el primer turno: cambian el daño, el aguante y quién pega antes.</p>
      <p>«Qué cambio te ayuda más» busca también la naturaleza del que entra. Empieza con las que tienen más sentido para ese Pokémon contra ese jefe y prueba las 20 en los ocho finalistas. Solo te recomienda una si gana a la neutra con claridad en 3.000 combates nuevos. Los otros cinco pelean con la que les hayas puesto.</p>
      <p>Al pulsar «Ajustar» en un Pokémon se prueban las 20 y la neutra en ese hueco, con los demás como estén. Las seis mejores repiten con combates nuevos, y las tres primeras, la que lleva y la neutra se miden en 10.000.</p>
      <p>«Qué naturaleza le va a cada uno» ajusta el equipo entero, Pokémon a Pokémon y en dos vueltas. No prueba todas las combinaciones, que son 85 millones, así que puede haber otra igual de buena o algo mejor.</p>
      <h2>Cuánto tardas</h2>
      <p>En el juego cada acción tiene su animación, así que un combate no dura por turnos. Con el juego en pantalla se cronometraron 263 acciones a ×3 y 119 a ×1: golpes, fallos, contraataques, ráfagas, estados y caídas. La calculadora cuenta cuántas hay de cada tipo en tus combates y suma lo que dura cada una, más 10 segundos de presentación, que es lo máximo que le apunta el historial del juego.</p>
      <p>Es un tiempo aproximado: cada ataque tiene su animación y un combate suelto puede irse un 10 %. Vale con el juego abierto en pantalla y las animaciones puestas.</p>
      <h2>Mejores equipos</h2>
      <p>Para cada jefe, la búsqueda parte del mejor equipo conocido y prueba todos los cambios de un Pokémon, las 20 naturalezas de cada miembro, el orden y miles de cambios de dos en dos. Al que entra le prueba también las 20 naturalezas. Se queda con el mejor y repite hasta que nada mejora con claridad. Luego vuelve a empezar desde equipos muy distintos, por si había otro camino.</p>
      <p>Antes de publicarlos, se pulsan los botones de «Recomiéndame un cambio» y «Buscar naturalezas» en los 75. Si alguno propone algo mejor, ese equipo vuelve a la búsqueda.</p>
      <p>«Más rápido» repite la búsqueda con otra meta: que cada victoria te cueste menos tiempo, contando los combates que pierdes. Solo sale otro equipo si ahorra al menos un 8 %. Con menos, los tiempos no son tan exactos como para asegurarlo, y verás el más seguro. También busca desde cero equipos de cinco y de cuatro: esos salen si ahorran al menos un segundo y pierden menos de medio punto de victorias, porque te ahorras subir a alguien.</p>
      <p>«¿Te falta alguno?» dice con quién sustituir a cada Pokémon. Se prueban todos los cambios legales de ese hueco, con las 20 naturalezas en los finalistas y siempre midiendo el equipo entero. Si alguno pierde menos de medio punto, sale como «casi igual». Si no hay ninguno, verás el que menos pierde. Solo valen de uno en uno: con dos cambios a la vez, simula el equipo.</p>
      <p>No es una demostración de que no exista otro mejor. Donde el equipo gana casi el 100 % da igual, porque no queda margen. En los jefes donde no llega, puede haber alguno que se haya escapado.</p>
      <h2>Tus Pokémon</h2>
      <p>En «Mis Pokémon» puedes traer tu partida. La página lee la copia que el juego guarda en tu navegador, se queda con tus Pokémon y cuenta tu Shinydex por región con la misma regla que el juego. No modifica la partida ni la envía a ningún sitio. Cada uno pelea con su nivel, su rango, su naturaleza, aunque esté a medio entrenar, y sus movimientos vetados. Los prestados no cuentan.</p>
      <p>«Buscar mi mejor equipo» parte de los que tengas del equipo recomendado y de los más fuertes, prueba todos los cambios de un Pokémon, el orden y miles de cambios de dos en dos. Lo repite desde dos equipos distintos y mide los mejores en 10.000 combates. Tampoco es una demostración: con muchos Pokémon puede escaparse uno parecido.</p>
      <p>Si eliges «Más rápido», busca el que menos tiempo te cuesta por victoria, a ×3 y contando los combates que pierdes. Si ya has buscado el más seguro, parte también de él y te dice cuánto ahorras. Contra un jefe fácil sobra algún hueco y uno flojo que cae pronto ahorra un par de segundos, menos de lo que se equivoca el cálculo del tiempo. Por eso prueba primero a dejarlo en casa: si sin él no tardas más y no pierdes ni medio punto, el equipo sale con menos de seis. Si hace falta alguien, y uno decente tarda como mucho un 4 % más y gana lo mismo, entra él. «A quién subir» solo sale con el más seguro.</p>
      <p>Si ese equipo gana menos del 99 %, te dice a quién subir. Prueba a cada uno de los tuyos a nivel 100, a rango 5 y con la naturaleza que mejor le va, en cada hueco, se queda con el que más ayuda y vuelve a colocar a los que no has subido. Así hasta seis veces, o hasta llegar al 99 %. Si dos ayudan casi lo mismo, pone antes al que menos gemas pide: cada rango cuesta tantas como su número, 15 en total. Debajo de cada uno salen los que se quedan cerca.</p>
      <h2>Qué se da por hecho</h2>
      <ul>
        <li>Están los 60 legendarios de Élite, incluidos los que merodean (Raikou, Entei, Suicune, Latias, Latios, Mesprit, Tornadus y Thundurus), las 4 formas de Genesect con módulo, que solo se pelean en Élite VI, y las 8 incursiones Mega semanales. No están las 10 incursiones Mega de ruta, como Mega Slowbro o Mega Lucario, porque casi cualquier equipo shiny de rango 5 les gana siempre. Tampoco la captura de los legendarios, el jefe mundial, los gimnasios, las Ligas ni la torre.</li>
        <li>Nivel 100 y rango 5 si no lo cambias ni usas los tuyos.</li>
        <li>El Shinydex lo pones tú o sale de tu partida. Es el porcentaje que te da el juego por shinies registrados en la región de cada Pokémon, de 0 a 20 %. Si no lo sabes, 10 % es un punto medio.</li>
        <li>Élite VI es la versión shiny del jefe de Élite V. En las incursiones Mega se usan los PS, el daño, el clima y la furia propios de cada una.</li>
        <li>En las zonas nocturnas y las que dependen de la luna, Fantasma y Siniestro pegan un 10 % más a cualquier hora. El Campo Psíquico potencia un 10 % los ataques de tipo Psíquico.</li>
        <li>Deoxys cambia de forma cada lunes, y cada una es un combate distinto. Están las cuatro, y la web te marca la de esta semana.</li>
        <li>Ditto ataca como el jefe que tiene delante, con su rango, su naturaleza y su Shinydex. Los PS, la velocidad y las defensas siguen siendo los suyos.</li>
        <li>Cada zona tiene su clima fijo. Puedes poner otro para curiosear, pero en el juego no te va a salir.</li>
        <li>De uno a seis Pokémon, sin especies repetidas, con una Mega o primigenio y un legendario o mítico como mucho. Con menos de seis, la furia del jefe sube más con cada golpe: 6 entre los que lleves.</li>
      </ul>
      <h2>Datos y versión</h2>
      <p>PokéCatch {meta.gameVersion} (build <code>{meta.gameBuild}</code>), comprobado el {date}: {num(meta.counts.species)} formas, {meta.counts.moves} movimientos y {meta.counts.bosses} jefes. El motor y los datos vienen de PokéCatch Lab, que los extrae del código público del juego.</p>
      <p>Es un proyecto de aficionados. No tiene relación con PokéCatch, Nintendo, Game Freak ni The Pokémon Company. Las ilustraciones se cargan desde PokeAPI y los sprites desde el propio juego.</p>
      <p><a href="https://github.com/Ayerdi/pokecatch-calculator">Código en GitHub</a></p>
    </main>
  );
}
