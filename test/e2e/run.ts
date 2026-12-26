// Recorrido completo en Chromium contra la build de producción.
// Uso: npm run build && npm run test:e2e  (CHROMIUM=/ruta para otro navegador, URL=… para probar la web publicada)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { preview } from 'vite';
import { formOfWeek } from '../../src/core/week.ts';

const OUT = path.resolve(import.meta.dirname, '../../.tmp');
fs.mkdirSync(OUT, { recursive: true });
const server = process.env.URL ? null : await preview({ preview: { port: 4317, strictPort: true } });
const URL_ = process.env.URL ?? 'http://localhost:4317/';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium' });
const problems: string[] = [];

async function open(hash: string, options: Parameters<typeof browser.newContext>[0]): Promise<Page> {
  const ctx = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'], ...options });
  const page = await ctx.newPage();
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); });
  page.on('pageerror', e => problems.push(String(e)));
  // Guarda lo que se escribe en la tarjeta para comprobar su contenido.
  await page.addInitScript(() => {
    const drawn: string[] = (window as any).drawn = [];
    const { fillText } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.fillText = function (...args) { drawn.push(args[0]); return fillText.apply(this, args); };
  });
  await page.goto(URL_ + hash);
  await page.waitForSelector('main');
  return page;
}
const rateOf = async (page: Page) => Number((await page.locator('.big-rate').innerText()).replace(/[^\d,]/g, '').replace(',', '.'));
const settled = (page: Page) => page.waitForSelector('.result[aria-busy=false] .key-win', { timeout: 60_000 });
const images = (page: Page) => page.waitForFunction(() => [...document.images].filter(i => i.getBoundingClientRect().top < innerHeight).every(i => i.complete), null, { timeout: 30_000 });
const shot = async (page: Page, name: string, fullPage = true) => {
  await images(page);
  await page.waitForTimeout(450);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage });
};
const noOverflow = async (page: Page, name: string) => {
  // En móvil innerWidth crece con el contenido: se compara con el ancho pedido.
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(wide <= page.viewportSize()!.width, `desborde horizontal: ${name}, ${wide} px`);
};
/** Un equipo bueno sin naturalezas: tiene margen de mejora, así que sirve para probar las búsquedas. */
const UNTUNED = '#/?jefe=73831&equipo=382,226,272,279,131,70801';
const species: { id: number; name: string }[] = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../public/data/game.json'), 'utf8')).species;
const dexName = (id: number) => species.find(s => s.id === id)!.name;
const step = (text: string) => console.log('✔', text);

async function desktop() {
  const page = await open(UNTUNED, { viewport: { width: 1360, height: 900 }, colorScheme: 'light', acceptDownloads: true });
  await settled(page);
  const champion = await rateOf(page);
  assert.ok(champion > 88, `equipo de prueba ${champion}`);
  assert.match(await page.locator('.facts').innerText(), /Tiempo en ganar, a ×3\s+\d+ min/);
  await shot(page, 'escritorio');
  step(`equipo de prueba con 10.000 tiradas: ${champion} %`);

  await page.getByRole('button', { name: 'Usar este equipo como referencia' }).click();
  await page.getByRole('button', { name: 'Kyogre shiny' }).click();
  assert.ok(await page.getByText('Has cambiado algo').isVisible());
  await page.getByRole('button', { name: 'Simular 10.000' }).click();
  await page.waitForSelector('.verdict', { timeout: 60_000 });
  assert.match(await page.locator('.verdict').innerText(), /La referencia gana más/);
  step('comparación emparejada');

  await page.getByRole('button', { name: 'Mis equipos' }).click();
  await page.getByLabel('Nombre del equipo').fill('Prueba');
  await page.getByRole('button', { name: 'Guardar' }).click();
  assert.ok(await page.getByText('Prueba', { exact: true }).isVisible());
  await shot(page, 'mis-equipos', false);
  await page.getByRole('button', { name: 'Cargar Sin Mega y con Kyogre sin shiny' }).click();
  await settled(page);
  const base = await rateOf(page);
  assert.ok(Math.abs(base - 1.16) < 0.06, `sin Mega ${base}`);
  step(`sin Mega con 10.000 tiradas: ${base} %`);

  await page.getByLabel('Sustituir a').selectOption({ label: 'Jellicent' });
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await page.waitForSelector('.search-progress', { state: 'detached' });
  assert.equal(await page.locator('.swap-list li').count(), 0);
  step('cancelar la búsqueda de cambios');
  const began = Date.now();
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await page.waitForSelector('.swap-list li', { timeout: 180_000 });
  step(`búsqueda de cambios con naturalezas en ${Math.round((Date.now() - began) / 1000)} s`);
  assert.ok(await page.getByText('Solo se ha buscado la naturaleza del que entra.').isVisible());
  const first = page.locator('.swap-list li').first();
  step(`mejor cambio: ${(await first.innerText()).replace(/\s+/g, ' ')}`);
  await page.locator('.panel').nth(1).screenshot({ path: path.join(OUT, 'cambios.png') });
  const promised = await first.locator('.swap-rate b').innerText();
  await first.getByRole('button').click();
  await settled(page);
  assert.equal(await page.locator('.big-rate').innerText(), promised);
  step('aplicar un cambio da la cifra prometida');

  await page.getByRole('button', { name: 'Crear tarjeta' }).click();
  await page.waitForSelector('.poster-frame img', { timeout: 60_000 });
  await shot(page, 'dialogo-tarjeta', false);
  for (const [name, file] of [['Clara', 'tarjeta-clara'], ['Oscura', 'tarjeta-oscura']]) {
    await page.getByRole('button', { name }).click();
    await page.waitForSelector('.poster-frame img');
    const download = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Descargar PNG' }).click();
    await (await download).saveAs(path.join(OUT, `${file}.png`));
  }
  const png = fs.readFileSync(path.join(OUT, 'tarjeta-clara.png'));
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.equal(png.readUInt32BE(16), 1800);
  await page.locator('dialog').getByRole('button', { name: 'Copiar enlace' }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  step(`tarjeta PNG y enlace: ${link}`);
  await page.keyboard.press('Escape');
  await page.waitForSelector('dialog', { state: 'detached' });

  const other = await open(link.slice(link.indexOf('#')), { viewport: { width: 1360, height: 900 } });
  await settled(other);
  assert.equal(await other.locator('.big-rate').innerText(), promised);
  await other.context().close();
  step('el enlace reproduce equipo y cifra en otro navegador');
  await page.context().close();
}

/** Elegir jefe basta para ver su equipo recomendado simulado. Un equipo propio no se pierde. */
async function pick() {
  const page = await open('', {});
  await settled(page);
  const change = async (name: string) => {
    await page.getByRole('button', { name: 'Elegir entre los 75 jefes' }).click();
    await page.getByLabel('Buscar jefe').fill(name);
    await page.keyboard.press('Enter');
    await page.waitForFunction(n => document.querySelector('h1')?.textContent === n, name);
  };
  await change('Yveltal');
  await settled(page);
  // El mejor equipo sale siempre debajo del jefe, y dice si es el que ya llevas.
  assert.equal(await page.locator('.advised-on').count(), 1);
  const direct = await page.locator('.big-rate').innerText();
  await shot(page, 'jefe-directo', false);
  // Con un cambio hecho a mano ya es un equipo propio.
  await page.goto(`${URL_}${UNTUNED}`);
  await settled(page);
  const mine = /equipo=([^&]*)/.exec(page.url())?.[1];
  await change('Yveltal');
  assert.equal(/equipo=([^&]*)/.exec(page.url())?.[1], mine);
  assert.equal(await page.locator('.advised-on').count(), 0);
  await shot(page, 'recomendado-arriba', false);
  await page.setViewportSize({ width: 390, height: 844 });
  await noOverflow(page, 'recomendado arriba');
  await page.locator('.advised').screenshot({ path: path.join(OUT, 'movil-recomendado-arriba.png') });
  assert.ok((await page.locator('.advised').innerText()).includes(direct));
  await page.getByRole('button', { name: 'Usar el seguro' }).click();
  await settled(page);
  assert.equal(await page.locator('.big-rate').innerText(), direct);
  assert.equal(await page.locator('.advised-on').count(), 1);
  // Con otra etapa se avisa de que la cifra es de la VI, y al usarlo no te cambia la etapa.
  await change('Volcanion');
  await page.goto(`${URL_}#/?jefe=721&etapa=2&equipo=382,0,272,279,0,70801`);
  await settled(page);
  assert.match(await page.locator('.advised').innerText(), /medido en Élite VI/);
  await page.getByRole('button', { name: 'Usar el seguro' }).click();
  await settled(page);
  assert.match(page.url(), /etapa=2/);
  assert.equal(await page.locator('.advised-on').count(), 1);
  step(`elegir jefe da el recomendado simulado: ${direct}`);
  // Los que merodean tienen sus seis etapas. Genesect con módulo solo sale en la VI.
  for (const [name, stages] of [['Raikou', 6], ['Entei', 6], ['Suicune', 6], ['Genesect (Módulo Aqua)', 0]] as const) {
    await change(name);
    await settled(page);
    assert.equal(await page.getByLabel('Etapa').locator('option').count(), stages, name);
    assert.ok(await rateOf(page) > 99, name);
    await noOverflow(page, name);
  }
  await shot(page, 'genesect-modulo', false);
  step('Raikou, Entei, Suicune y Genesect con módulo');
  // Deoxys: si no es la forma de esta semana, dice cuál sale y lleva a ella.
  const out = formOfWeek([386, 38601, 38602, 38603], Date.now());
  await change(out === 38601 ? 'Deoxys (Defensa)' : 'Deoxys (Ataque)');
  assert.match(await page.locator('.plate-week').innerText(), /Esta semana sale Deoxys/);
  await noOverflow(page, 'Deoxys');
  await shot(page, 'deoxys', false);
  await page.getByRole('button', { name: 'Verla' }).click();
  await page.getByText('Es la forma de esta semana.').waitFor();
  await settled(page);
  assert.match(page.url(), new RegExp(`jefe=${out}&`));
  step('Deoxys marca la forma de la semana');
  await page.context().close();
}

async function editing() {
  const page = await open('#/?jefe=717&equipo=0,0,0,0,0,0', { viewport: { width: 1360, height: 900 }, colorScheme: 'dark' });
  assert.ok(await page.getByText('Pon al menos un Pokémon.').isVisible());
  assert.ok(await page.getByRole('button', { name: 'Simular 10.000' }).isDisabled());
  for (const name of ['kyurem blanco', 'magnezone', 'rampardos', 'muk', 'mega ampharos', '618']) {
    await page.getByRole('button', { name: 'Añadir Pokémon' }).first().click();
    await page.keyboard.type(name);
    await page.waitForTimeout(80);
    if (name === 'muk') await shot(page, 'buscador', false);
    await page.keyboard.press('Enter');
    await page.waitForSelector('dialog', { state: 'detached' });
  }
  assert.equal(await page.locator('.issues').count(), 0);
  await page.getByRole('button', { name: 'Cambiar Muk' }).click();
  await page.keyboard.type('gengar');
  assert.ok(await page.getByRole('button', { name: /Mega Gengar.*Ya llevas Mega/ }).isDisabled());
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Simular 10.000' }).click();
  await settled(page);
  step(`equipo montado con teclado: ${await rateOf(page)} %`);
  await page.getByRole('button', { name: /^Ajustar Magnezone/ }).click();
  await page.getByLabel('Naturaleza: sube 20 %').selectOption('spa');
  await page.getByLabel('Naturaleza: baja 20 %').selectOption('atk');
  await shot(page, 'ajustar', false);
  await page.keyboard.press('Escape');
  assert.match(page.url(), /462\.gea/);
  await shot(page, 'escritorio-oscuro');
  await page.getByRole('button', { name: 'Elegir entre los 75 jefes' }).click();
  await shot(page, 'jefes', false);
  await page.keyboard.type('mega lati');
  await page.keyboard.press('Enter');
  assert.match(await page.locator('h1').innerText(), /Mega Latias/);
  step('jefe, naturaleza y vetos de legalidad');
  await page.context().close();
}

async function library() {
  const page = await open('#/equipos', { viewport: { width: 1360, height: 900 }, colorScheme: 'light' });
  assert.equal(await page.locator('.best-list > li').count(), 75);
  await shot(page, 'mejores', false);
  await page.getByRole('button', { name: 'Incursiones Mega' }).click();
  assert.equal(await page.locator('.best-list > li').count(), 8);
  const listed = await page.locator('.best-list > li', { hasText: 'Mega Latias' }).locator('.best-rate b').innerText();
  await page.getByRole('button', { name: 'Crear tarjeta contra Mega Latias' }).click();
  await page.waitForSelector('.poster-frame img', { timeout: 90_000 });
  assert.equal(await page.locator('.big-rate').innerText(), listed);
  step(`tarjeta desde Mejores equipos con la misma cifra del listado: ${listed}`);
  await page.goto(`${URL_}#/metodo`);
  await page.waitForSelector('.prose');
  await shot(page, 'metodo');
  await page.context().close();
}

/** «Ajustar» dice qué naturaleza le va a ese Pokémon, y la cifra es la que sale al ponerla. */
async function nature() {
  const page = await open(UNTUNED, { viewport: { width: 1360, height: 900 }, colorScheme: 'light' });
  await settled(page);
  const before = await rateOf(page);
  await page.getByRole('button', { name: `¿Cuál le va mejor a ${dexName(382)}?` }).click();
  const began = Date.now();
  const rows = page.locator('.nature-advice li');
  await rows.first().waitFor({ timeout: 90_000 });
  step(`mejor naturaleza de uno en ${((Date.now() - began) / 1000).toFixed(1)} s`);
  await shot(page, 'mejor-naturaleza', false);
  const promised = await rows.first().locator('b').innerText();
  const label = await rows.first().locator('.nature').innerText();
  await rows.first().getByRole('button').click();
  assert.match(await page.locator('.nature-advice [role=status]').innerText(), /ya lleva la que mejor le va/);
  assert.match(await rows.first().innerText(), /Puesta/);
  assert.notEqual(await page.getByLabel('Naturaleza: sube 20 %').inputValue(), '');
  // Otra que no estaba medida: se vuelve a medir sola y la mejor sigue siendo la misma.
  await page.getByLabel('Naturaleza: sube 20 %').selectOption('');
  await page.getByLabel('Naturaleza: baja 20 %').selectOption('spa');
  await page.getByLabel('Naturaleza: sube 20 %').selectOption('atk');
  await page.waitForFunction(() => /↑ Ataque\s*↓ At. Esp./.test(document.querySelector('.nature-advice ul')?.textContent ?? ''), null, { timeout: 90_000 });
  assert.equal(await rows.first().locator('.nature').innerText(), label);
  await rows.first().getByRole('button').click();
  await page.getByRole('button', { name: 'Cerrar' }).click();
  await page.getByRole('button', { name: 'Simular 10.000' }).click();
  await settled(page);
  assert.equal(await page.locator('.big-rate').innerText(), promised);
  assert.ok(await rateOf(page) > before);
  step(`Kyogre con ${label}: de ${before} % a ${promised}`);
  await page.locator('.team').scrollIntoViewIfNeeded();
  await shot(page, 'tarjetas-naturaleza', false);

  // Con uno menos sigue habiendo cifras.
  await page.getByRole('button', { name: `Quitar ${dexName(226)}` }).click();
  await page.getByRole('button', { name: `¿Cuál le va mejor a ${dexName(272)}?` }).click();
  await page.locator('.nature-advice .nature-option b').first().waitFor({ timeout: 90_000 });
  await page.getByRole('button', { name: 'Cerrar' }).click();
  // Dos legendarios no pueden pelear juntos: ahí solo cabe una orientativa.
  await page.goto(`${URL_}#/?jefe=73831&equipo=382,483,272,279,131,70801`);
  await page.getByText('Solo cabe un legendario').waitFor();
  await page.getByRole('button', { name: `¿Cuál le va mejor a ${dexName(272)}?` }).click();
  assert.match(await page.locator('.nature-advice').innerText(), /orientativa/);
  assert.equal(await page.locator('.nature-advice').getByRole('button', { name: 'Poner' }).count(), 2);
  await page.locator('.nature-advice').getByRole('button', { name: 'Poner' }).first().click();
  await shot(page, 'naturaleza-orientativa', false);
  assert.match(await page.locator('.nature-advice').innerText(), /Puesta/);
  step('con cinco se mide la naturaleza, y con un equipo ilegal sale una orientativa');

  const phone = await open(UNTUNED, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await settled(phone);
  await phone.getByRole('button', { name: `¿Cuál le va mejor a ${dexName(382)}?` }).click();
  await phone.locator('.nature-advice li').first().waitFor({ timeout: 90_000 });
  assert.ok((await phone.locator('.nature-advice').boundingBox())!.y < 200, 'el enlace baja hasta la naturaleza');
  await noOverflow(phone, 'mejor naturaleza');
  await shot(phone, 'movil-mejor-naturaleza', false);
}

async function natures() {
  const page = await open(UNTUNED, { viewport: { width: 1360, height: 900 }, colorScheme: 'light' });
  await settled(page);
  await page.getByRole('button', { name: 'Buscar naturalezas' }).click();
  const began = Date.now();
  await page.waitForSelector('.nature-list li', { timeout: 180_000 });
  step(`naturalezas en ${Math.round((Date.now() - began) / 1000)} s`);
  const before = await rateOf(page);
  const promised = await page.locator('.nature-total b').innerText();
  await page.locator('.panel', { has: page.locator('.nature-list') }).screenshot({ path: path.join(OUT, 'naturalezas.png') });
  await page.getByRole('button', { name: 'Aplicar naturalezas' }).click();
  await settled(page);
  assert.equal(await page.locator('.big-rate').innerText(), promised);
  const after = await rateOf(page);
  assert.ok(after > before, `${after} frente a ${before}`);
  assert.match(page.url(), /\.g[adefv]{2}/);
  step(`aplicar naturalezas: de ${before} % a ${after} %, la cifra prometida`);
  await shot(page, 'con-naturalezas');

  const cards = await page.locator('.team .nature').allInnerTexts();
  const tuned = cards.filter(x => x.startsWith('↑'));
  assert.equal(cards.length, 6);
  assert.ok(tuned.length > 0);
  await page.getByRole('button', { name: 'Mis equipos' }).click();
  await page.getByLabel('Nombre del equipo').fill('Con naturalezas');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await page.getByRole('button', { name: 'Cargar Sin Mega y con Kyogre sin shiny' }).click();
  await settled(page);
  assert.equal(await page.locator('.team .nature:not(.is-neutral)').count(), 0);
  await page.getByRole('button', { name: 'Mis equipos' }).click();
  await page.getByRole('button', { name: 'Cargar Con naturalezas' }).click();
  await settled(page);
  assert.deepEqual(await page.locator('.team .nature').allInnerTexts(), cards);
  step('guardar y cargar conserva las naturalezas');

  const link = page.url();
  await page.evaluate(() => { (window as any).drawn.length = 0; });
  await page.getByRole('button', { name: 'Crear tarjeta' }).click();
  await page.waitForSelector('.poster-frame img', { timeout: 60_000 });
  const drawn: string[] = await page.evaluate(() => (window as any).drawn);
  for (const nature of tuned) assert.ok(drawn.includes(nature), `falta en la tarjeta: ${nature}`);
  assert.match(await page.locator('.poster-frame img').getAttribute('alt') ?? '', /naturaleza sube/);
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Descargar PNG' }).click();
  await (await download).saveAs(path.join(OUT, 'tarjeta-naturalezas.png'));
  const other = await open(link.slice(link.indexOf('#')), { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await settled(other);
  assert.deepEqual(await other.locator('.team .nature').allInnerTexts(), cards);
  assert.equal(await other.locator('.big-rate').innerText(), promised);
  await noOverflow(other, 'equipo con naturalezas');
  await shot(other, 'movil-naturalezas');
  await other.context().close();
  step('tarjeta y enlace llevan las naturalezas');
  await page.context().close();
}

async function advice() {
  const page = await open('#/?jefe=73831&equipo=382.n,80,226,272,593,365', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.waitForSelector('.slot-main');
  const run = page.getByRole('button', { name: 'Simular 10.000' });
  if (await run.isVisible()) await run.click();
  await settled(page);
  const began = Date.now();
  await page.getByRole('button', { name: 'Recomiéndame un cambio' }).click();
  await page.waitForSelector('.advice', { timeout: 240_000 });
  const text = (await page.locator('.advice').innerText()).replace(/\s+/g, ' ');
  assert.match(text, /^Quita a .+ y mete a .+ Pasas del .+ al .+ de victorias/);
  const first = page.locator('.swap-list li').first();
  assert.equal(await page.locator('.advice b').innerText(), await first.locator('.swap-rate b').innerText());
  await noOverflow(page, 'recomendación');
  await page.locator('.panel', { has: page.locator('.advice') }).screenshot({ path: path.join(OUT, 'recomendacion.png') });
  step(`recomendación en ${Math.round((Date.now() - began) / 1000)} s: ${text}`);
  await page.context().close();
}

/** En un equipo publicado, los botones no pueden encontrar nada mejor. `npm run data:check-best` lo mira en los 75. */
async function published() {
  const page = await open('#/equipos', { viewport: { width: 1360, height: 900 }, colorScheme: 'light' });
  const names = (await page.locator('.best-list h2').allInnerTexts()).slice(0, 4);
  for (const name of names) {
    await page.goto(`${URL_}#/equipos`);
    const row = page.locator('.best-list > li', { has: page.getByRole('heading', { name, exact: true }) });
    const listed = await row.locator('.best-rate b').innerText();
    await row.getByRole('button', { name: `Buscar naturalezas contra ${name}`, exact: true }).click();
    await page.waitForSelector('.nature-total', { timeout: 180_000 });
    assert.equal(await page.locator('.big-rate').innerText(), listed);
    assert.match(await page.locator('.nature-total').innerText(), /Ninguna naturaleza mejora este equipo con claridad/, name);
    const began = Date.now();
    await page.getByRole('button', { name: 'Recomiéndame un cambio' }).click();
    await page.waitForSelector('.advice', { timeout: 240_000 });
    assert.match(await page.locator('.advice').innerText(), /Ningún cambio de los probados mejora tu equipo con claridad/, name);
    step(`${name}, ${listed}: ningún cambio lo mejora (${Math.round((Date.now() - began) / 1000)} s)`);
  }
  await shot(page, 'sin-mejora');
  await page.context().close();
}

/** Avisa si el juego va por delante de los datos, y calla si no. */
async function version() {
  const { gameBuild } = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../public/data/meta.json'), 'utf8'));
  for (const [build, shown] of [[gameBuild, 0], ['abc123def0', 1]] as const) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.route('**/boot.js', route => route.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: `window.BUILD="${build}"` }));
    const read = page.waitForResponse('**/boot.js');
    await page.goto(URL_ + UNTUNED);
    await read;
    await settled(page);
    assert.equal(await page.locator('.notice').count(), shown, build);
    assert.equal(await page.getByText('Cifra sin comprobar').count(), shown, build);
    if (shown) { await noOverflow(page, 'aviso'); await shot(page, 'aviso', false); }
    await ctx.close();
  }
  step('aviso de versión nueva del juego');
}

/** «¿Te falta alguno?»: cargar un sustituto da la cifra del listado y se puede volver al recomendado. */
async function subs() {
  for (const [name, size] of [['escritorio', { width: 1360, height: 900 }], ['movil', { width: 390, height: 844 }]] as const) {
    const page = await open('#/equipos', { viewport: size, colorScheme: 'light' });
    const row = page.locator('.best-list > li', { has: page.getByRole('heading', { name: 'Mega Latias', exact: true }) });
    const listed = await row.locator('.best-rate b').innerText();
    assert.equal(await page.locator('.subs summary').count(), 75);
    assert.equal(await page.locator('.subs li').count(), 0);
    await row.locator('summary').click();
    await row.locator('.subs li').first().waitFor();
    assert.equal(await row.locator('.subs li').count(), 6);
    const hard = row.locator('.subs li', { hasText: 'Difícil de sustituir' }).filter({ has: page.getByText('Escavalier', { exact: true }) });
    assert.match(await hard.innerText(), /bajas al [\d,]+ %/);
    await noOverflow(page, `sustitutos ${name}`);
    await row.scrollIntoViewIfNeeded();
    await images(page);
    await row.screenshot({ path: path.join(OUT, `sustitutos-${name}.png`) });
    const button = hard.getByRole('button');
    const other = await button.locator('b').innerText();
    const promised = await button.locator('small').innerText();
    await button.click();
    await settled(page);
    assert.equal(await page.locator('.big-rate').innerText(), promised);
    assert.match(await page.locator('.variant').innerText(), new RegExp(`Variante del recomendado: ${other} por Escavalier`));
    await noOverflow(page, `variante ${name}`);
    await shot(page, `variante-${name}`, false);
    await page.getByRole('button', { name: 'Volver al recomendado' }).click();
    await page.waitForSelector('.variant', { state: 'detached' });
    await settled(page);
    assert.equal(await page.locator('.big-rate').innerText(), listed);
    step(`sustitutos en ${name}: ${other} por Escavalier, ${promised}, y vuelta al recomendado, ${listed}`);
    await page.context().close();
  }
}

/** Sin WebAssembly se juega con el motor en JS: tarda más y da la misma cifra. */
async function fallback() {
  const size = { viewport: { width: 1360, height: 900 } };
  const fast = await open(UNTUNED, size);
  await settled(fast);
  const want = await fast.locator('.key-win').innerText() + await fast.locator('.big-rate').innerText();
  await fast.context().close();
  const ctx = await browser.newContext(size);
  const page = await ctx.newPage();
  await page.route('**/*.wasm', route => route.fulfill({ status: 200, contentType: 'application/wasm', body: 'nada' }));
  await page.goto(URL_ + UNTUNED);
  await settled(page);
  assert.equal(await page.locator('.key-win').innerText() + await page.locator('.big-rate').innerText(), want);
  step('sin el núcleo rápido sale la misma cifra');
  await page.getByRole('button', { name: '100.000', exact: true }).click();
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await page.waitForSelector('.result[aria-busy=false]');
  step('cancelar');
  await ctx.close();
}

async function mobile() {
  const page = await open('', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'light' });
  await settled(page);
  await noOverflow(page, 'simular');
  await shot(page, 'movil');
  await page.getByRole('button', { name: 'Cambiar Mantine' }).click();
  await shot(page, 'movil-buscador', false);
  await page.keyboard.press('Escape');
  await page.goto(`${URL_}#/equipos`);
  await page.waitForSelector('.best-list');
  await noOverflow(page, 'equipos');
  await page.evaluate(() => document.querySelector('.best-list')!.scrollIntoView());
  await shot(page, 'movil-mejores', false);
  await page.goto(`${URL_}#/metodo`);
  await noOverflow(page, 'metodo');
  await page.getByRole('link', { name: 'Novedades' }).click();
  await page.getByRole('heading', { name: 'Novedades' }).waitFor();
  assert.ok(await page.locator('.prose section').count() > 5);
  await noOverflow(page, 'novedades');
  await shot(page, 'movil-novedades', false);
  step('móvil sin desbordes');
  await page.context().close();
}

/** Importar la partida con el botón y pegándola, y usar esos Pokémon en el selector, los cambios y las búsquedas. */
async function pc() {
  const real = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../fixtures/partida.json'), 'utf8'));
  const GAME = 'https://pokecatch-online.app/';
  const page = await open('#/pc', { viewport: { width: 1360, height: 900 }, colorScheme: 'light' });
  await shot(page, 'mis-pokemon-vacio');
  const href = await page.locator('a[href^="javascript:"]').getAttribute('href');
  const code = decodeURIComponent(href!.replace('javascript:', ''));
  // Una web que hace de juego: misma dirección, con la partida inventada en su navegador.
  const ctx = page.context();
  await ctx.route(GAME, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Juego</title>' }));
  const play = await ctx.newPage();
  await play.goto(GAME);
  play.once('dialog', d => { assert.match(d.message(), /Abre PokéCatch con tu partida/); void d.accept(); });
  await play.evaluate(code);
  const before = JSON.stringify(real.packed);
  await play.evaluate(text => localStorage.setItem('gachamon-save-v1', text), before);
  const [calc] = await Promise.all([ctx.waitForEvent('page'), play.evaluate(code)]);
  calc.on('pageerror', e => problems.push(String(e)));
  await calc.waitForSelector('#pc-title');
  assert.equal(await calc.locator('#pc-title').innerText(), `${real.mons.length} Pokémon importados`);
  assert.match((await calc.locator('.pc-regions').innerText()).replace(/\s+/g, ' '), /Hoenn \+16 % 100 de 125 shinies/);
  assert.equal(await play.evaluate(() => localStorage.getItem('gachamon-save-v1')), before);
  await calc.setViewportSize({ width: 1360, height: 900 });
  await shot(calc, 'mis-pokemon');
  step(`botón de marcadores: ${real.mons.length} Pokémon importados y la partida intacta`);

  // Otra web que imite el mensaje no puede meter nada.
  await calc.evaluate(() => postMessage({ pcc: 'partida', texto: '{"mons":[{"id":1}]}' }, '*'));
  await calc.waitForTimeout(200);
  assert.equal(await calc.locator('#pc-title').innerText(), `${real.mons.length} Pokémon importados`);

  await calc.goto(`${URL_}${UNTUNED}`);
  await settled(calc);
  await calc.getByRole('button', { name: 'Cambiar Lapras' }).click();
  const first = calc.locator('.mon-row').first();
  assert.match(await first.innerText(), /Tuyo/);
  await calc.getByRole('button', { name: 'Míos', exact: true }).click();
  await calc.getByLabel('Buscar Pokémon').fill('slowbro');
  await calc.waitForFunction(() => document.querySelectorAll('.mon-row').length === 2);
  await shot(calc, 'selector-mios', false);
  await calc.locator('.mon-row', { hasText: 'Nv. 72' }).waitFor();
  // Ludicolo: el tuyo a rango 4 sin shiny, el shiny por subir y el de referencia, a tope.
  await calc.keyboard.press('Escape');
  await calc.getByRole('button', { name: 'Cambiar Ludicolo' }).click();
  await calc.getByLabel('Buscar Pokémon').fill('ludicolo');
  await calc.waitForFunction(() => document.querySelectorAll('.mon-row').length === 3);
  await shot(calc, 'selector-copias', false);
  const card = calc.locator('.slot', { hasText: 'Ludicolo' });
  const pick = async (text: string) => { await calc.locator('.mon-row', { hasText: text }).click(); return [await card.innerText(), await card.locator('.shiny').getAttribute('aria-pressed')]; };
  const again = async () => { await calc.getByRole('button', { name: 'Cambiar Ludicolo' }).click(); await calc.getByLabel('Buscar Pokémon').fill('ludicolo'); };
  const [weak, weakShiny] = await pick('4 ★');
  assert.ok(/4 ★/.test(weak!) && weakShiny === 'false');
  await again();
  const [later, laterShiny] = await pick('Nv. 82');
  assert.ok(/Nv. 82/.test(later!) && laterShiny === 'true');
  await again();
  const [full, fullShiny] = await pick('nv. 100, 5 ★');
  assert.ok(/Nv. 100 · 5 ★/.test(full!) && fullShiny === 'true');
  assert.equal(await card.getByLabel('Shinydex de Ludicolo').inputValue(), '16');
  step('en el selector salen primero los tuyos, y también el shiny a tope');

  // Desde la página de importar: elegir jefe y que la búsqueda arranque sola.
  await calc.goto(`${URL_}#/pc`);
  await shot(calc, 'pc-siguiente', false);
  await calc.getByLabel('Jefe').selectOption({ label: 'Yveltal' });
  await calc.getByRole('button', { name: 'Buscar mi mejor equipo' }).click();
  await calc.waitForSelector('.mine-list > li', { timeout: 90_000 });
  assert.equal(await calc.locator('h1').innerText(), 'Yveltal');
  assert.ok(await calc.locator('#mine-title').evaluate(e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; }));
  await settled(calc);
  assert.equal(await calc.locator('.big-rate').innerText(), await calc.locator('.mine-rate b').first().innerText());
  await shot(calc, 'busqueda-directa', false);
  await calc.goto(`${URL_}${UNTUNED}`);
  await calc.getByRole("button", { name: "Simular 10.000" }).click();
  await settled(calc);
  step('elegir jefe al importar lanza la búsqueda');

  await calc.getByRole('button', { name: 'Buscar', exact: true }).click();
  await calc.waitForSelector('.swap-list li', { timeout: 120_000 });
  assert.ok(await calc.getByLabel('Solo mis Pokémon').isChecked());
  assert.ok(await calc.getByText('El que entra lleva la naturaleza que tiene en tu partida.').isVisible());
  const names = new Set<string>(real.mons.map((m: any) => dexName(m.id)));
  for (const n of await calc.locator('.swap-list .swap-pair b').allInnerTexts()) assert.ok(names.has(n), `${n} no es tuyo`);
  step('los cambios salen solo de los tuyos');

  await calc.getByRole('button', { name: 'Buscar mi mejor equipo' }).click();
  await calc.waitForSelector('.mine-list > li', { timeout: 180_000 });
  await calc.locator('.panel', { has: calc.locator('#mine-title') }).screenshot({ path: path.join(OUT, 'mi-mejor-equipo.png') });
  assert.match(await calc.locator('.mine-list .strip').first().innerText(), /5 ★[\s\S]*Neutra/);
  await calc.waitForSelector('.upgrades .mine-list > li', { timeout: 90_000 });
  await calc.locator('.panel', { has: calc.locator('#mine-title') }).screenshot({ path: path.join(OUT, 'a-quien-subir.png') });
  const goal = calc.locator('.upgrades .mine-list > li').last();
  const reach = await goal.locator('.mine-rate b').innerText();
  await goal.getByRole('button').click();
  await settled(calc);
  assert.equal(await calc.locator('.big-rate').innerText(), reach);
  assert.match(await goal.innerText(), /naturaleza/i);
  step(`a quién subir: hasta el ${reach}, la misma cifra al probarlo`);
  const promised = await calc.locator('.mine-rate b').first().innerText();
  await calc.locator('.mine-list > li').first().getByRole('button').click();
  await settled(calc);
  assert.equal(await calc.locator('.big-rate').innerText(), promised);
  await shot(calc, 'equipo-mio', false);
  step(`mi mejor equipo: ${promised}, la misma cifra al usarlo`);

  // El más rápido: parte del seguro, los compara, y al cambiar de uno a otro no hay que buscar otra vez.
  const mineRows = calc.locator('.mine-list').first().locator(':scope > li');
  const panel = calc.locator('.panel', { has: calc.locator('#mine-title') });
  const seconds = async () => {
    const [, min, s] = /(?:(\d+) min)?\s*(?:(\d+) s)? por victoria/.exec(await mineRows.first().innerText())!;
    return Number(min ?? 0) * 60 + Number(s ?? 0);
  };
  const safest = await seconds();
  await panel.getByRole('button', { name: 'Más rápido' }).click();
  assert.equal(await calc.locator('.mine-list').count(), 0);
  await panel.getByRole('button', { name: 'Buscar mi mejor equipo' }).click();
  await calc.waitForSelector('.mine-list > li', { timeout: 180_000 });
  assert.match(await mineRows.first().innerText(), /El más rápido/);
  const quickest = await seconds();
  assert.ok(quickest > 0 && quickest <= safest, `${quickest} s frente a ${safest} s`);
  assert.match(await panel.innerText(), /menos que con el más seguro|tarda casi lo mismo que el más rápido|quédate con el más rápido/);
  assert.equal(await calc.locator('.upgrades').count(), 0);
  await panel.screenshot({ path: path.join(OUT, 'mi-mas-rapido.png') });
  await calc.setViewportSize({ width: 390, height: 844 });
  await noOverflow(calc, 'mi más rápido');
  await panel.screenshot({ path: path.join(OUT, 'movil-mi-mas-rapido.png') });
  await calc.setViewportSize({ width: 1360, height: 900 });
  const quickRate = await mineRows.first().locator('.mine-rate b').innerText();
  await mineRows.first().getByRole('button').click();
  await settled(calc);
  assert.equal(await calc.locator('.big-rate').innerText(), quickRate);
  await panel.getByRole('button', { name: 'Más seguro' }).click();
  assert.equal(await seconds(), safest);
  await calc.waitForSelector('.upgrades');
  step(`mi equipo más rápido: ${quickest} s por victoria, el seguro ${safest} s`);

  // Pegando: una partida cortada avisa, y una buena sustituye a la anterior.
  const best = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../public/data/best-teams.json'), 'utf8')).teams.find((t: any) => t.bossId === 73801);
  await calc.goto(`${URL_}#/pc`);
  await calc.getByLabel('Tu partida').fill(before.slice(0, 500));
  await calc.getByRole('button', { name: 'Importar' }).click();
  assert.match(await calc.getByRole('alert').innerText(), /no es una partida completa/);
  await calc.getByLabel('Tu partida').fill(JSON.stringify({ mons: best.team.map((id: number) => ({ id, level: 100, rank: 3, shiny: true })) }));
  await calc.getByRole('button', { name: 'Importar' }).click();
  await calc.waitForFunction(() => document.querySelector('#pc-title')?.textContent === '6 Pokémon importados');
  await calc.goto(`${URL_}#/equipos`);
  await calc.waitForSelector('.best-list');
  await shot(calc, 'mejores-con-los-mios', false);
  await calc.getByLabel('Solo los que puedo montar').check();
  const row = calc.locator('.best-list > li', { has: calc.getByRole('heading', { name: 'Mega Latias', exact: true }) });
  // El rápido es otro equipo, y la cifra de la lista es la que sale al cargarlo.
  await calc.getByLabel('Solo los que puedo montar').uncheck();
  await calc.getByRole('button', { name: 'Más rápido' }).click();
  assert.match(await row.innerText(), /por victoria, a ×3\s+.* menos que el más seguro/);
  const quick = await row.locator('.best-rate b').innerText();
  await shot(calc, 'mas-rapidos', false);
  await calc.setViewportSize({ width: 390, height: 844 });
  await noOverflow(calc, 'más rápidos');
  await shot(calc, 'movil-mas-rapidos', false);
  await calc.setViewportSize({ width: 1360, height: 900 });
  await row.getByRole('button', { name: 'Cargar el equipo contra Mega Latias' }).click();
  await settled(calc);
  assert.equal(await calc.locator('.big-rate').innerText(), quick);
  // El coste de las derrotas solo se explica por debajo del 95 %.
  assert.equal(/Contando los que pierdes/.test(await calc.locator('.result').innerText()), Number(quick.replace(/[^\d,]/g, '').replace(',', '.')) < 95);
  step(`el más rápido contra Mega Latias: ${quick}`);
  await calc.goto(`${URL_}#/equipos`);
  await calc.getByRole('button', { name: 'Más seguro' }).click();
  await calc.getByLabel('Solo los que puedo montar').check();
  assert.match(await row.innerText(), /Los tienes todos/);
  await row.getByRole('button', { name: 'Cargar con los tuyos contra Mega Latias' }).click();
  await settled(calc);
  assert.equal(await calc.locator('.slot', { hasText: '3 ★' }).count(), 6);
  await calc.getByRole('button', { name: 'Buscar mi mejor equipo' }).click();
  await calc.getByRole('heading', { name: 'El recomendado con los tuyos' }).waitFor({ timeout: 60_000 });
  await calc.locator('.panel', { has: calc.locator('#mine-title') }).screenshot({ path: path.join(OUT, 'recomendado-tuyo.png') });
  await calc.getByRole('button', { name: 'Probar el recomendado con los tuyos a tope' }).click();
  await settled(calc);
  assert.equal(await calc.locator('.slot', { hasText: '5 ★' }).count(), 6);
  step('pegar la partida y cargar un recomendado con los tuyos');

  await calc.setViewportSize({ width: 390, height: 844 });
  await calc.reload();
  await settled(calc);
  await noOverflow(calc, 'simular con los míos');
  for (const hash of ['#/pc', '#/equipos']) {
    await calc.goto(`${URL_}${hash}`);
    await calc.waitForSelector('main.page');
    await noOverflow(calc, hash);
    await shot(calc, `movil-${hash.slice(2)}`, hash === '#/pc');
  }
  await calc.goto(`${URL_}#/pc`);
  await calc.getByRole('button', { name: 'Borrarlos de aquí' }).click();
  assert.equal(await calc.evaluate(() => localStorage.getItem('pcc.pc')), null);
  step('móvil sin desbordes y borrar los Pokémon');
  await ctx.close();
}

/** Equipos de menos de seis: se simulan, se les puede añadir a alguien y la tarjeta sale entera. */
async function fewer() {
  const page = await open('#/?jefe=73831&equipo=382,0,272,279,0,70801', { viewport: { width: 1360, height: 900 } });
  await settled(page);
  const before = await rateOf(page);
  assert.match(await page.locator('.team').innerText(), /Van 4 Pokémon.*la furia 1,5 en lugar de 1/);
  assert.equal(await page.locator('.slot-empty').count(), 2);
  await shot(page, 'cuatro', true);
  await page.getByRole('button', { name: /tarjeta/i }).first().click();
  await page.locator('dialog img, dialog canvas').first().waitFor();
  await shot(page, 'cuatro-tarjeta', false);
  await page.keyboard.press('Escape');
  await page.getByLabel('Sustituir a').selectOption({ label: 'Nadie: añadir uno' });
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await page.locator('.swap-list li').first().waitFor({ timeout: 120_000 });
  assert.match(await page.locator('.advice-title').innerText(), /^Añade a /);
  const promised = await page.locator('.swap-list li').first().locator('.swap-rate b').innerText();
  await page.locator('.swap-list').getByRole('button').first().click();
  await settled(page);
  assert.equal(await page.locator('.slot-empty').count(), 1);
  assert.equal(await page.locator('.big-rate').innerText(), promised);
  assert.ok(await rateOf(page) > before);
  await page.setViewportSize({ width: 390, height: 844 });
  await noOverflow(page, 'cinco');
  step(`de cuatro (${before} %) a cinco (${promised}), la cifra prometida`);
  // En «Mejores equipos», los que van con menos se cargan enteros y dan la misma cifra.
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.goto(`${URL_}#/equipos`);
  await page.getByRole('button', { name: 'Más rápido' }).click();
  const row = page.locator('.best-list > li').filter({ hasText: /Con [45] basta/ }).first();
  const [name, listed, size] = [await row.locator('h2').innerText(), await row.locator('.best-rate b').innerText(), Number((await row.innerText()).match(/Con ([45]) basta/)![1])];
  await row.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  await row.screenshot({ path: path.join(OUT, 'equipos-cinco.png') });
  await row.getByRole('button', { name: `Cargar el equipo contra ${name}`, exact: true }).click();
  await settled(page);
  assert.equal(await page.locator('.slot-empty').count(), 6 - size);
  assert.equal(await page.locator('.big-rate').innerText(), listed);
  assert.match(await page.locator('.advised').innerText(), new RegExp(`Con ${size} basta`));
  await page.locator('.advised').screenshot({ path: path.join(OUT, 'simular-cinco.png') });
  step(`${name} con ${size}: ${listed}, como en el listado`);
  await page.context().close();
}

let failed = false;
try {
  // ONLY=natures,mobile corre solo esos recorridos.
  const all = { desktop, pick, editing, library, nature, natures, advice, published, fallback, version, subs, fewer, pc, mobile };
  const only = process.env.ONLY?.split(',');
  await Promise.all(Object.entries(all).filter(([name]) => !only || only.includes(name)).map(([, run]) => run()));
  assert.deepEqual(problems, [], 'consola con avisos o errores');
  step('consola limpia');
} catch (error) {
  failed = true;
  console.error(error, problems);
} finally {
  await browser.close();
  await server?.close();
}
process.exit(failed ? 1 : 0);
