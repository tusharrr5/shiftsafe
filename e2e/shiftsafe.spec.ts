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
      // The product name stays readable from 375 px; below that it is kept for screen readers only.
      const nameWidth = (await page.locator('.brand-text').boundingBox())!.width;
      if (vp.width >= 375) expect(nameWidth).toBeGreaterThan(40);
      else expect(nameWidth).toBeLessThanOrEqual(1);
      await noHorizontalOverflow(page);
      await page.screenshot({ path: `docs/screenshots/${vp.name}-shift.png` });

      if (!isDesktop(vp.width)) {
        await page.getByRole('navigation').getByRole('button', { name: 'Compare' }).click();
      }
      const optimizer = page.locator('.optimizer');
      await expect(optimizer.getByRole('heading', { name: 'Could a different start time help?' })).toBeVisible();
      // Summary first: the main improvement, both times and the kept duration, without scrolling past cards.
      const summary = optimizer.locator('.cmp-summary');
      await expect(summary.locator('.cmp-lead')).toHaveText('2 fewer high-concern hours');
      await expect(summary.locator('.cmp-row').nth(0)).toContainText('6:00 am – 2:00 pm');
      await expect(summary.locator('.cmp-row').nth(1)).toContainText('8:00 am – 4:00 pm');
      await expect(summary.locator('.cmp-metrics')).toContainText(/4 →\s?(to)?\s?2/);
      await expect(summary.locator('.cmp-metrics')).toContainText(/6 →\s?(to)?\s?4/);
      await expect(summary.locator('.cmp-metrics')).toContainText('8 h');
      await expect(summary.getByRole('img', { name: /Hour-by-hour conditions/ })).toBeVisible();
      if (!isDesktop(vp.width)) {
        const box = await summary.locator('.cmp-metrics').boundingBox();
        const nav = await page.getByRole('navigation').boundingBox();
        expect(box!.y + box!.height, 'key numbers visible without scrolling').toBeLessThanOrEqual(nav!.y);
      }
      await noHorizontalOverflow(page);
      await page.screenshot({ path: `docs/screenshots/${vp.name}-compare.png` });

      // Details are behind progressive disclosure on phones, open by default on desktop.
      const more = optimizer.locator('details.opt-more');
      if (!isDesktop(vp.width)) await more.locator('summary').click();
      await expect(optimizer.locator('.map-row')).toHaveCount(5);
      await optimizer.getByRole('button', { name: 'Use suggested shift' }).click();
      await expect(optimizer.getByText('2 h later: 8:00 am – 4:00 pm')).toBeVisible();
      await noHorizontalOverflow(page);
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
    await expect(page.getByText('Plan saved')).toBeHidden({ timeout: 8_000 });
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


  test('the break recommendation keeps WCAG AA contrast from the first paint', async ({ page }) => {
    await page.goto('/');
    await openDemo(page, 'Dense fog');
    const ratio = await page.locator('.break-box').evaluate((box) => {
      const rgb = (c: string) => c.match(/\d+(\.\d+)?/g)!.slice(0, 3).map(Number);
      const lum = ([r, g, b]: number[]) => {
        const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
        return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
      };
      const fg = lum(rgb(getComputedStyle(box.querySelector('.break-main')!).color));
      const bg = lum(rgb(getComputedStyle(box).backgroundColor));
      return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    });
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  test('a shift already underway cannot be moved, and the slider never lands on an unavailable time', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Already working' }).click();
    await page.getByRole('navigation').getByRole('button', { name: 'Compare' }).click();
    const optimizer = page.locator('.optimizer');
    await expect(optimizer.getByText(/Your shift has already started/).first()).toBeVisible();
    await optimizer.locator('details.opt-more summary').click();
    const slider = optimizer.locator('#whatif');
    await slider.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(slider).toHaveValue('0');
    await expect(optimizer.getByText(/^Not available:/)).toBeVisible();
    await expect(optimizer.getByRole('button', { name: 'Use suggested shift' })).toHaveCount(0);
  });

  test('fixed shift: nothing is moved', async ({ page }) => {
    await page.goto('/');
    await openDemo(page, 'Dense fog');
    await page.getByRole('button', { name: 'Fixed' }).click();
    await page.getByRole('navigation').getByRole('button', { name: 'Compare' }).click();
    await expect(page.getByText(/Your shift is fixed/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Use suggested shift' })).toHaveCount(0);
  });

  test('Replan: a saved shift underway offers options and saves only on confirmation', async ({ page }) => {
    await page.goto('/');
    await openDemo(page, 'Shift already underway');
    await page.getByRole('button', { name: 'Save this plan' }).first().click();
    await expect(page.getByText('Plan saved')).toBeVisible();
    await page.getByRole('navigation').getByRole('button', { name: 'Saved' }).click();
    const replan = page.locator('.replan');
    await expect(replan.getByRole('heading', { name: 'Shift underway' })).toBeVisible();
    await expect(replan.getByRole('progressbar')).toBeVisible();
    await expect(replan.getByText('1. Keep current schedule')).toBeVisible();
    await expect(replan.getByText('2. Move my remaining break')).toBeVisible();
    await expect(replan.getByText(/3\. Pause, then finish later/)).toBeVisible();
    await expect(page.getByText('Plan saved')).toBeHidden({ timeout: 8_000 });
    await page.evaluate(() => {
      document.querySelector('.replan-break')!.scrollIntoView({ block: 'start' });
      window.scrollBy(0, -76);
    });
    await page.screenshot({ path: 'docs/screenshots/390x844-replan.png', fullPage: false });
    // Choosing an option asks first; cancelling changes nothing.
    await replan.getByRole('button', { name: /Pause, then finish later/ }).click();
    await expect(replan.getByText('Save this change to your plan?')).toBeVisible();
    await replan.getByRole('button', { name: 'Cancel' }).click();
    await expect(replan.getByText('Save this change to your plan?')).toHaveCount(0);
    await replan.getByRole('button', { name: /Pause, then finish later/ }).click();
    await replan.getByRole('button', { name: 'Yes, save change' }).click();
    await expect(page.getByText('Plan updated for the rest of your shift.')).toBeVisible();
    await expect(replan.getByText(/Changed during the shift: pause/)).toBeVisible();
  });

  test('overnight demo crosses midnight', async ({ page }) => {
    await page.goto('/');
    await openDemo(page, 'Overnight winter shift');
    await expect(page.locator('.hero-title')).toContainText('10:00 pm – 6:00 am');
    await noHorizontalOverflow(page);
  });

  test('Hindi voice briefing shows all sections as text', async ({ page }) => {
    await page.goto('/');
    await openDemo(page, 'Dense fog');
    await page.getByRole('button', { name: 'हिंदी' }).click();
    await page.getByRole('button', { name: 'मेरी शिफ्ट सुनें' }).click();
    const text = page.locator('.voice-text');
    for (const title of ['तय शिफ्ट', 'मौसम की मुख्य चिंता', 'सुझाया गया ब्रेक', 'समय में बदलाव']) {
      await expect(text.locator('dt', { hasText: title })).toBeVisible();
    }
    await expect(text).toContainText('यह सिम्युलेटेड डेमो डेटा है');
  });

  test('offline: the forecast is labelled as not current', async ({ page, context }) => {
    await page.goto('/');
    await expect(page.getByText(/Open-Meteo forecast, fetched|Forecast too old/)).toBeVisible({ timeout: 15_000 });
    await context.setOffline(true);
    await expect(page.locator('.chip-offline')).toBeVisible();
    await expect(page.getByText(/Offline\. Forecast from .* not current\./)).toBeVisible();
    await context.setOffline(false);
  });

  test('a forecast older than 6 hours gives no weather advice', async ({ page }) => {
    await page.route('**/api/forecast**', async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      body.data.fetchedAt = new Date(Date.now() - 7 * 3_600_000).toISOString();
      body.data.source = 'stale';
      await route.fulfill({ response: res, json: body });
    });
    await page.goto('/');
    await expect(page.getByText('Forecast too old to advise')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Consider your 30-minute break/)).toHaveCount(0);
  });
});
