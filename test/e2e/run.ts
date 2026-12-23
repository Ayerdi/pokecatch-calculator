// Recorrido completo en Chromium contra la build de producción.
// Uso: npm run build && npm run test:e2e  (CHROMIUM=/ruta para otro navegador, URL=… para probar la web publicada)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { preview } from 'vite';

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
const step = (text: string) => console.log('✔', text);

async function desktop() {
  const page = await open('', { viewport: { width: 1360, height: 900 }, colorScheme: 'light', acceptDownloads: true });
  await settled(page);
  const champion = await rateOf(page);
  assert.ok(Math.abs(champion - 90.4) < 3, `campeón ${champion}`);
  await shot(page, 'escritorio');
  step(`campeón con 2.000 tiradas: ${champion} %`);

  await page.getByRole('button', { name: 'Usar este equipo como referencia' }).click();
  await page.getByRole('button', { name: 'Kyogre shiny' }).click();
  assert.ok(await page.getByText('Has cambiado algo').isVisible());
  await page.getByRole('button', { name: 'Simular 2.000' }).click();
  await page.waitForSelector('.verdict', { timeout: 60_000 });
  assert.match(await page.locator('.verdict').innerText(), /La referencia gana más/);
  step('comparación emparejada');

  await page.getByRole('button', { name: '10.000', exact: true }).click();
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await page.waitForSelector('.result[aria-busy=false]');
  step('cancelar');

  await page.getByRole('button', { name: 'Mis equipos' }).click();
  await page.getByLabel('Nombre del equipo').fill('Prueba');
  await page.getByRole('button', { name: 'Guardar' }).click();
  assert.ok(await page.getByText('Prueba', { exact: true }).isVisible());
  await shot(page, 'mis-equipos', false);
  await page.getByRole('button', { name: 'Cargar Sin Mega y con Kyogre sin shiny' }).click();
  await settled(page);
  const base = await rateOf(page);
  assert.ok(Math.abs(base - 6.05) < 2.5, `sin Mega ${base}`);
  step(`sin Mega con 2.000 tiradas: ${base} %`);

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

async function editing() {
  const page = await open('#/?jefe=717&equipo=0,0,0,0,0,0', { viewport: { width: 1360, height: 900 }, colorScheme: 'dark' });
  assert.ok(await page.getByText('Faltan 6 Pokémon.').isVisible());
  assert.ok(await page.getByRole('button', { name: 'Simular 2.000' }).isDisabled());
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
  await page.getByRole('button', { name: 'Simular 2.000' }).click();
  await settled(page);
  step(`equipo montado con teclado: ${await rateOf(page)} %`);
  await page.getByRole('button', { name: /^Ajustar Magnezone/ }).click();
  await page.getByLabel('Naturaleza: sube 20 %').selectOption('spa');
  await page.getByLabel('Naturaleza: baja 20 %').selectOption('atk');
  await shot(page, 'ajustar', false);
  await page.keyboard.press('Escape');
  assert.match(page.url(), /462\.gea/);
  await shot(page, 'escritorio-oscuro');
  await page.getByRole('button', { name: 'Cambiar de jefe' }).click();
  await shot(page, 'jefes', false);
  await page.keyboard.type('mega lati');
  await page.keyboard.press('Enter');
  assert.match(await page.locator('h1').innerText(), /Mega Latias/);
  step('jefe, naturaleza y vetos de legalidad');
  await page.context().close();
}

async function library() {
  const page = await open('#/equipos', { viewport: { width: 1360, height: 900 }, colorScheme: 'light' });
  assert.equal(await page.locator('.best-list > li').count(), 60);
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

async function natures() {
  const page = await open('#/equipos', { viewport: { width: 1360, height: 900 }, colorScheme: 'light' });
  assert.equal(await page.getByText('Naturaleza neutra (sin especificar)').count(), 60);
  await page.getByRole('button', { name: 'Buscar naturalezas contra Groudon primal' }).click();
  const began = Date.now();
  await page.waitForSelector('.nature-list li', { timeout: 180_000 });
  step(`naturalezas desde Mejores equipos en ${Math.round((Date.now() - began) / 1000)} s`);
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
  const run = page.getByRole('button', { name: 'Simular 2.000' });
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
  step('móvil sin desbordes');
  await page.context().close();
}

let failed = false;
try {
  // ONLY=natures,mobile corre solo esos recorridos.
  const all = { desktop, editing, library, natures, advice, mobile };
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
