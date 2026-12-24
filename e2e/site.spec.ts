import { test, expect } from '@playwright/test';

const CASES = [
  { file: 'tests/fixtures/guardian-greathelm.webp', tiers: ['T5 из 6', 'T5 из 7', 'T5 из 10'], ar: [1060, 1277, 964], best: 2 },
  { file: 'tests/fixtures/gladiatorial-helm.webp', tiers: ['T7 из 10', 'T3 из 9', 'T1 из 3'], ar: [742, 742, 742], best: 2 },
];

for (const c of CASES) {
  test(`screenshot → result: ${c.file}`, async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (r) => requests.push(`${r.method()} ${r.url()}`));
    await page.goto('./');
    await expect(page.locator('footer')).toContainText('Данные собраны');
    const t0 = Date.now();
    await page.setInputFiles('#file', c.file);
    await expect(page.locator('#app .card')).toHaveCount(3, { timeout: 90000 });
    const ms = Date.now() - t0;
    console.log(c.file, 'result in', ms, 'ms (includes first load of the language file)');
    const tiers = await page.locator('.card .vtier .tier').allTextContents();
    expect(tiers).toEqual(c.tiers);
    const ar = await page.locator('.card .def b').evaluateAll((els) => els.filter((_, i) => i % 1 === 0).map((e) => +e.textContent!));
    for (let i = 0; i < 3; i++) expect(Math.abs(ar.filter((_, k) => k % (ar.length / 3) === 0)[i] - c.ar[i])).toBeLessThanOrEqual(2);
    await expect(page.locator('.card').nth(c.best)).toHaveClass(/best/);
    // trade link
    const href = await page.locator('.card').nth(c.best).locator('a.btn').first().getAttribute('href');
    expect(href).toMatch(/^https:\/\/ru\.pathofexile\.com\/trade2\/search\/poe2\/Conquerors%20of%20Wraeclast\?q=/);
    // no request leaves the site, nothing is POSTed
    const origin = new URL(page.url()).origin;
    const external = requests.filter((r) => !/^(blob|data):/.test(r.split(' ')[1]) && !r.split(' ')[1].startsWith(origin));
    expect(external).toEqual([]);
    expect(requests.filter((r) => !r.startsWith('GET '))).toEqual([]);
    // no horizontal scroll
    const sw = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(sw).toBeLessThanOrEqual(0);
  });
}

test('manual number edit recalculates immediately', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('footer')).toContainText('Данные собраны');
  await page.setInputFiles('#file', CASES[0].file);
  await expect(page.locator('#app .card')).toHaveCount(3, { timeout: 90000 });
  const life = page.locator('.card').nth(2).locator('input.num');
  await life.fill('150');
  await expect(page.locator('.card').nth(2).locator('.vtier .tier')).toHaveText('T2 из 10');
  await life.fill('500');
  await expect(page.locator('.card').nth(2)).toContainText('не попадает ни в один тир');
});

test('screenshot of the page', async ({ page }, info) => {
  await page.goto('./');
  await expect(page.locator('footer')).toContainText('Данные собраны');
  await page.setInputFiles('#file', CASES[0].file);
  await expect(page.locator('#app .card')).toHaveCount(3, { timeout: 90000 });
  await page.screenshot({ path: `test-results/page-${info.project.name}.png`, fullPage: true });
});

test('craft: item from screenshot, Well of Souls options, trade link', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('footer')).toContainText('Данные собраны');
  await page.setInputFiles('#file', CASES[0].file);
  await expect(page.locator('#app .card')).toHaveCount(3, { timeout: 90000 });
  await page.click('#b-tocraft');
  await expect(page.locator('#craft')).toBeVisible();
  await expect(page.locator('#app')).toBeHidden();
  await expect(page.locator('#cr-base')).toHaveValue('Большой шлем стража');
  await expect(page.locator('.cr-mods li')).toHaveCount(7); // 6 mods + unrevealed
  await expect(page.locator('.cr-reveal .card')).toHaveCount(3);
  await page.locator('.cr-reveal .card').nth(2).locator('button').click();
  await expect(page.locator('.cr-mods li.veiled')).toHaveCount(0);
  const href = await page.locator('#craft a.btn', { hasText: 'трейде' }).getAttribute('href');
  expect(href).toMatch(/^https:\/\/ru\.pathofexile\.com\/trade2\/search\/poe2\//);
  // chaos orb on the finished item: every removal listed, chances shown
  await page.click('[data-cur="CurrencyRerollRare"]');
  await expect(page.locator('.cr-rem li')).toHaveCount(7);
  const before = await page.locator('.cr-sum .ok b').textContent();
  await page.click('[data-top="2"]');
  await expect(page.locator('.cr-sum .ok b')).not.toHaveText(before!);
  const sw = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sw).toBeLessThanOrEqual(0);
});

test('craft: manual base, transmutation outcomes, apply and undo', async ({ page }) => {
  await page.goto('./#craft');
  await expect(page.locator('footer')).toContainText('Данные собраны');
  await page.fill('#cr-base', 'Большой шлем стража');
  await page.locator('#cr-base').dispatchEvent('change');
  await expect(page.locator('.cr-mods')).toContainText('Свойств нет');
  await page.click('[data-cur="CurrencyUpgradeToMagic"]');
  await expect(page.locator('.cr-sides .fam').first()).toBeVisible();
  const before = await page.locator('.cr-sum .ok b').textContent();
  expect(before).toBe('0%');
  await page.locator('.fam input[type=checkbox]').first().check();
  await expect(page.locator('.cr-sum .ok b')).not.toHaveText('0%');
  await page.click('#cr-apply');
  await expect(page.locator('.cr-mods li')).toHaveCount(1);
  await expect(page.locator('#cr-rarity')).toHaveValue('magic');
  await page.click('#cr-undo');
  await expect(page.locator('.cr-mods')).toContainText('Свойств нет');
  // bone on a normal item is not allowed
  await page.click('[data-cur="AbyssalBenchTicketArmour"]');
  await expect(page.locator('#craft .panel .warn').first()).toContainText('редкий');
  const sw = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sw).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `test-results/craft-${test.info().project.name}.png`, fullPage: true });
});

test('base picker shows icons and sets the base', async ({ page }) => {
  await page.goto('./#craft');
  await expect(page.locator('footer')).toContainText('Данные собраны');
  await page.locator('#cr-base').click();
  await page.keyboard.type('шлем стр');
  const opt = page.locator('.bp-item', { hasText: 'Большой шлем стража' }).first();
  await expect(opt).toBeVisible();
  await expect(opt.locator('img')).toHaveAttribute('src', /icons\/.+\.webp$/);
  await expect(opt).toContainText('Guardian Greathelm');
  await page.screenshot({ path: `test-results/basepicker-${test.info().project.name}.png` });
  await opt.click();
  await expect(page.locator('#cr-base')).toHaveValue('Большой шлем стража');
  await expect(page.locator('.cr-item .base-icon')).toBeVisible();
  await expect(page.locator('.bp')).toBeHidden();
  // keyboard: arrows + Enter
  await page.locator('#cr-base').fill('');
  await page.keyboard.type('кольцо с руб');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('#cr-base')).toHaveValue('Кольцо с рубином');
});

test('loot filter: presets, prices, probe, download, import', async ({ page }) => {
  await page.goto('./#filter');
  await expect(page.locator('#filter')).toBeVisible();
  await expect(page.locator('#fl-strict')).toBeVisible({ timeout: 30000 });
  await expect(page.locator('footer')).toContainText('poe.ninja');
  // tier S card shows items with chaos prices
  await page.locator('[data-toggle]').first().click();
  await expect(page.locator('.fl-item').first()).toContainText('хаос.');
  await expect(page.locator('.fl-item img').first()).toHaveAttribute('src', /icons\/.+\.webp$/);
  // probe
  await page.fill('#fl-search', 'сфера возв');
  await page.locator('.fl-hit', { hasText: 'Сфера возвышения' }).first().click();
  await expect(page.locator('.fl-probe-res')).toContainText('правило');
  // download
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#fl-download')]);
  const text = await (await dl.createReadStream()).toArray().then((b) => Buffer.concat(b).toString('utf8'));
  expect(text).toContain('"Exalted Orb"');
  expect(text).not.toContain('(Level ');
  expect(text).toMatch(/\nShow\n/);
  expect(dl.suggestedFilename()).toMatch(/\.filter$/);
  // import
  await page.setInputFiles('#fl-file', { name: 'mine.filter', mimeType: 'text/plain', buffer: Buffer.from('# Мои сферы\nShow\n    BaseType == "Divine Orb"\n    SetFontSize 45\nHide\n') });
  await expect(page.locator('.fl-msg')).toContainText('Загружено правил: 2');
  await expect(page.locator('.fl-rule')).toHaveCount(2);
  await page.click('#fl-reset').catch(() => {});
  const sw = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sw).toBeLessThanOrEqual(0);
});

test('craft: currency buttons show chaos prices', async ({ page }) => {
  await page.goto('./#craft');
  await page.fill('#cr-base', 'Большой шлем стража');
  await page.locator('#cr-base').dispatchEvent('change');
  await expect(page.locator('[data-cur="CurrencyAddModToRare"] .price')).toContainText('хаос.', { timeout: 30000 });
});

test('loot filter: NeverSink sounds play and the zip contains filter + sounds', async ({ page }) => {
  await page.goto('./#filter');
  await expect(page.locator('#fl-strict')).toBeVisible({ timeout: 30000 });
  const audio: string[] = [];
  page.on('request', (r) => { if (r.url().endsWith('.mp3')) audio.push(r.url()); });
  await page.locator('summary', { hasText: 'Звуки NeverSink' }).click();
  await page.locator('[data-playfile="6veryvaluable.mp3"]').click();
  await expect.poll(() => audio.length).toBeGreaterThan(0);
  await page.locator('[data-toggle]').first().click();
  await expect(page.locator('[data-csnd]').first()).toHaveValue('6veryvaluable.mp3');
  await page.locator('[data-play]').first().click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#fl-zip')]);
  expect(dl.suggestedFilename()).toMatch(/\.zip$/);
  const buf = Buffer.concat(await (await dl.createReadStream()).toArray());
  expect(buf.length).toBeGreaterThan(100000);
  const s = buf.toString('latin1');
  expect(s).toContain('6veryvaluable.mp3');
  expect(s).toContain('LICENSE-NeverSink.txt');
  expect(s).toContain('CustomAlertSoundOptional');
});
