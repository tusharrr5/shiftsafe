import { expect, test, type Page } from '@playwright/test';

const VIEWPORTS = [
  { name: '320x568', width: 320, height: 568 },
  { name: '375x812', width: 375, height: 812 },
  { name: '390x844', width: 390, height: 844 },
  { name: '430x932', width: 430, height: 932 },
  { name: '768x1024', width: 768, height: 1024 },
  { name: '1440x900', width: 1440, height: 900 },
];
const isDesktop = (w: number) => w >= 1024;

async function openDemo(page: Page, title: string) {
  await page.getByRole('button', { name: /demo/i }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: new RegExp(title) }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
}

async function noHorizontalOverflow(page: Page) {
  const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(scroll, 'page must not scroll sideways').toBeLessThanOrEqual(inner);
}

for (const vp of VIEWPORTS) {
  test.describe(`viewport ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test('fog demo: shift, optimizer and timeline render without overflow', async ({ page }) => {
      await page.goto('/');
      await openDemo(page, 'Dense fog');

      // Simulated data is always labelled as such.
      await expect(page.getByText('Demo data, not a real forecast.')).toBeVisible();
      await expect(page.getByText(/Dense fog is forecast around 8:00 am/)).toBeVisible();
      await expect(page.getByText(/Starting 2 h later keeps your 8-hour shift/).first()).toBeVisible();
      await noHorizontalOverflow(page);
      await page.screenshot({ path: `docs/screenshots/${vp.name}-shift.png` });

      if (!isDesktop(vp.width)) {
        await page.getByRole('navigation').getByRole('button', { name: 'Compare' }).click();
      }
      const optimizer = page.locator('.optimizer');
      await expect(optimizer.getByRole('heading', { name: 'Could a different start time help?' })).toBeVisible();
      await expect(optimizer.locator('.map-row')).toHaveCount(5);
      await optimizer.getByRole('button', { name: 'Use suggested shift' }).click();
      await expect(optimizer.getByText('2 h later: 8:00 am – 4:00 pm')).toBeVisible();
      await noHorizontalOverflow(page);
      await optimizer.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `docs/screenshots/${vp.name}-compare.png` });
    });

    test('Hindi renders every main label', async ({ page }) => {
      await page.goto('/');
      await openDemo(page, 'Dense fog');
      await page.getByRole('button', { name: 'हिंदी' }).click();
      await expect(page.getByText('डेमो डेटा, असली पूर्वानुमान नहीं।')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
      await noHorizontalOverflow(page);
      if (vp.name === '390x844' || vp.name === '1440x900') {
        await page.screenshot({ path: `docs/screenshots/${vp.name}-hindi.png` });
      }
    });
  });
}

test.describe('behaviour', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('a failed forecast request shows an honest error, not old or invented data', async ({ page }) => {
    await page.route('**/api/forecast**', (r) => r.abort('failed'));
    await page.goto('/');
    await expect(page.getByRole('alert').getByText('No forecast right now')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(page.getByText(/Open-Meteo forecast, fetched/)).toHaveCount(0);
  });

  test('save, simulate a forecast update, and accept it', async ({ page }) => {
    await page.goto('/');
    await openDemo(page, 'Forecast changes after saving');
    await page.getByRole('button', { name: 'Save this plan' }).first().click();
    await expect(page.getByText('Plan saved')).toBeVisible();
    await page.getByRole('navigation').getByRole('button', { name: 'Saved' }).click();
    await page.getByRole('button', { name: 'Simulate forecast update' }).click();
    await expect(page.getByText('The forecast has changed since you saved')).toBeVisible();
    await expect(page.getByText(/Your suggested break has moved from 8:00 am to 9:00 am/)).toBeVisible();
    await page.screenshot({ path: 'docs/screenshots/390x844-forecast-change.png' });
    await page.getByRole('button', { name: 'Update my plan' }).click();
    await expect(page.getByText('Plan updated with the latest forecast')).toBeVisible();
  });

  test('missing data demo refuses to guess', async ({ page }) => {
    await page.goto('/');
    await openDemo(page, 'Missing weather information');
    await expect(page.getByText(/Not enough data to compare hours/)).toBeVisible();
    await page.getByRole('navigation').getByRole('button', { name: 'Compare' }).click();
    await expect(page.getByText('Too much forecast data is missing to compare start times reliably.')).toBeVisible();
  });

  test('timeline hours are keyboard navigable and explain the hour', async ({ page }) => {
    await page.goto('/');
    await openDemo(page, 'Dense fog');
    const first = page.locator('.hour-chip').first();
    await first.click();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.hour-chip').nth(2)).toBeFocused();
    await expect(page.locator('.hour-detail')).toContainText('8:00 am');
    await expect(page.locator('.hour-detail')).toContainText('below 200 m');
  });

});
