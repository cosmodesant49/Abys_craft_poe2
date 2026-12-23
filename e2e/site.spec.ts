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
    await expect(page.locator('.card')).toHaveCount(3, { timeout: 90000 });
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
  await expect(page.locator('.card')).toHaveCount(3, { timeout: 90000 });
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
  await expect(page.locator('.card')).toHaveCount(3, { timeout: 90000 });
  await page.screenshot({ path: `test-results/page-${info.project.name}.png`, fullPage: true });
});
