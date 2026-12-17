import { expect, test, type Page } from '@playwright/test';

const VIEWPORTS = [
  { name: '320x568', width: 320, height: 568 },
  { name: '375x812', width: 375, height: 812 },
  { name: '390x844', width: 390, height: 844 },
  { name: '430x932', width: 430, height: 932 },
  { name: '768x1024', width: 768, height: 1024 },
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1024x768', width: 1024, height: 768 },
  { name: '1280x800', width: 1280, height: 800 },
  { name: '1920x1080', width: 1920, height: 1080 },
];
async function openDemo(page: Page, title: string) {
  await page.getByRole('button', { name: /demo/i }).first().click();
  const scenarios = page.locator('.demo-list > li');
  await expect(scenarios).toHaveCount(6);
  await expect(scenarios.first()).toHaveCSS('list-style-type', 'none');
  await expect(scenarios.nth(1)).toHaveCSS('border-top-width', '1px');
  await expect(page.locator('.demo-list')).toHaveCSS('padding-inline-start', '0px');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: new RegExp(title) })
    .click();
  await expect(page.getByRole('dialog')).toBeHidden();
}

async function noHorizontalOverflow(page: Page) {
  const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(scroll, 'page must not scroll sideways').toBeLessThanOrEqual(inner);
}

async function go(page: Page, route: string) {
  await page.locator('nav:visible a[href="#/' + route + '"]').click();
  await expect(page.locator('.screen h1')).toBeVisible();
}

for (const vp of VIEWPORTS) {
  test.describe(vp.name, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });
    for (const lang of ['en', 'hi']) {
      test(lang + ' fog demo fits all four screens', async ({ page }) => {
        await page.goto('/');
        await openDemo(page, 'Dense fog');
        if (lang === 'hi') await page.locator('button[lang=hi]').click();
        await expect(page.locator('html')).toHaveAttribute('lang', lang);
        await expect(page.locator('.hero-time')).toContainText('6:00');
        await expect(page.locator('.break-time')).toBeVisible();
        if (lang === 'hi') await expect(page.getByText('डेमो डेटा, असली पूर्वानुमान नहीं।')).toBeVisible();
        await noHorizontalOverflow(page);
        await go(page, 'compare');
        await expect(page.locator('.cmp-lead')).toContainText('2');
        await expect(page.getByRole('slider')).toBeVisible();
        await page.locator('.disclosures summary').first().click();
        await expect(page.locator('.map-row')).toHaveCount(5);
        await noHorizontalOverflow(page);
        await go(page, 'saved');
        await expect(page.locator('.empty-state')).toBeVisible();
        await noHorizontalOverflow(page);
        await go(page, 'plan');
        await expect(page.locator('.plan-submit button')).toBeVisible();
        await noHorizontalOverflow(page);
      });
    }
  });
}

async function localForecast(page: Page, stale = false) {
  await page.route('**/api/forecast**', async (route) => {
    const url = new URL(route.request().url());
    url.searchParams.set('scenario', 'fog');
    const response = await route.fetch({ url: url.href });
    const body = await response.json();
    body.data.scenario = 'live';
    body.data.source = stale ? 'stale' : 'live';
    body.data.fetchedAt = new Date(Date.now() - (stale ? 7 * 3600000 : 0)).toISOString();
    await route.fulfill({ response, json: body });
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
    await page.getByText('Keep my shift').click();
    await page.getByRole('button', { name: 'Save this plan' }).first().click();
    await expect(page.getByText('Plan saved')).toBeVisible();
    await go(page, 'saved');
    await page.getByRole('button', { name: 'Simulate forecast update' }).click();
    await page.locator('.update-banner button').click();
    await expect(page.getByText(/Your suggested break has moved from 8:00 am to 9:00 am/)).toBeVisible();
    await expect(page.getByText('Plan saved')).toBeHidden({ timeout: 8_000 });

    await page.getByRole('button', { name: 'Update my plan' }).click();
    await expect(page.getByText('Plan updated with the latest forecast')).toBeVisible();
  });

  test('missing data demo refuses to guess', async ({ page }) => {
    await page.goto('/');
    await openDemo(page, 'Missing weather information');
    await expect(page.getByText(/Not enough data to compare hours/)).toBeVisible();
    await go(page, 'compare');
    await expect(
      page.getByText('Too much forecast data is missing to compare start times reliably.'),
    ).toBeVisible();
  });

  test('timeline hours are keyboard navigable and explain the hour', async ({ page }) => {
    await page.goto('/');
    await openDemo(page, 'Dense fog');
    await page.locator('.hourly-toggle').click();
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
    const ratio = await page.locator('.ov-main').evaluate((box) => {
      const rgb = (c: string) =>
        c
          .match(/\d+(\.\d+)?/g)!
          .slice(0, 3)
          .map(Number);
      const lum = ([r, g, b]: number[]) => {
        const f = (v: number) => {
          v /= 255;
          return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
      };
      const fg = lum(rgb(getComputedStyle(box.querySelector('.break-time')!).color));
      const bg = lum(rgb(getComputedStyle(box).backgroundColor));
      return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    });
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  test('a shift already underway cannot be moved, and the slider never lands on an unavailable time', async ({
    page,
  }) => {
    await page.goto('/');
    await openDemo(page, 'Shift already underway');
    await go(page, 'compare');
    await expect(page.locator('.cmp-lead')).toHaveText('Your shift has started');
    const slider = page.getByRole('slider');
    await slider.press('ArrowRight');
    await slider.press('ArrowLeft');
    await expect(slider).toHaveAttribute('aria-valuenow', '0');
    await expect(slider).toHaveAttribute('aria-disabled', 'true');
  });

  test('fixed shift cannot move', async ({ page }) => {
    await page.goto('/');
    await openDemo(page, 'Dense fog');
    await go(page, 'compare');
    await page.locator('.flex-pick button').first().click();
    await expect(page.locator('.cmp-lead')).toHaveText('Your shift is fixed');
    await expect(page.getByText('Use recommended shift')).toHaveCount(0);
  });

  test('keyboard selection survives history navigation', async ({ page }) => {
    await page.goto('/');
    await openDemo(page, 'Dense fog');
    await go(page, 'compare');
    const slider = page.getByRole('slider');
    await slider.press('End');
    await expect(slider).toHaveAttribute('aria-valuenow', '2');
    await go(page, 'plan');
    await page.goBack();
    await expect(slider).toHaveAttribute('aria-valuenow', '2');
    await page.goForward();
    await expect(page.locator('.plan-submit')).toBeVisible();
  });

  test('theme persists across reload', async ({ page }) => {
    await page.goto('/');
    await page.locator('.header button').last().click();
    await page.getByRole('menuitemradio', { name: /Dark/ }).click();
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });

  test('Replan: a saved shift underway offers options and saves only on confirmation', async ({ page }) => {
    await page.goto('/');
    await openDemo(page, 'Shift already underway');
    await page.getByRole('button', { name: 'Save this plan' }).first().click();
    await expect(page.getByText('Plan saved')).toBeVisible();
    await go(page, 'saved');
    const replan = page.locator('.replan');
    await expect(replan.getByRole('progressbar')).toBeVisible();
    await replan.locator('.rp-others summary').click();
    await expect(replan.getByText('Keep current schedule')).toBeVisible();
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
    await expect(page.locator('.hero-time')).toContainText(/10:00 pm.*6:00 am/);
    await noHorizontalOverflow(page);
  });

  test('Hindi voice briefing shows all sections as text', async ({ page }) => {
    await page.goto('/');
    await openDemo(page, 'Dense fog');
    await page.locator('button[lang=hi]').click();
    await page.locator('.voice button').first().click();
    const text = page.locator('.voice-text');
    for (const title of ['तय शिफ्ट', 'मौसम की मुख्य चिंता', 'सुझाया गया ब्रेक', 'समय में बदलाव']) {
      await expect(text.locator('dt', { hasText: title })).toBeVisible();
    }
    await expect(text).toContainText('यह सिम्युलेटेड डेमो डेटा है');
  });

  test('offline: the forecast is labelled as not current', async ({ page, context }) => {
    await localForecast(page);
    await page.goto('/');
    await expect(page.getByText(/Open-Meteo forecast, fetched|Forecast too old/)).toBeVisible({ timeout: 15_000 });
    await context.setOffline(true);
    await expect(page.locator('.pill-offline')).toBeVisible();
    await expect(page.getByText(/Offline\. Forecast from .* not current\./)).toBeVisible();
    await context.setOffline(false);
  });

  test('a forecast older than 6 hours gives no weather advice', async ({ page }) => {
    await localForecast(page, true);
    await page.goto('/');
    await expect(page.getByText('Forecast too old to advise')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.break-time')).toHaveCount(0);
  });
});

test('dragging the window updates the selected start and stops at the last allowed hour', async ({ page }) => {
  await page.goto('/');
  await openDemo(page, 'Dense fog');
  await go(page, 'compare');
  const window = page.getByRole('slider');
  await expect(window.locator('svg')).toBeVisible();
  const box = (await window.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width, box.y + box.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(window).toHaveAttribute('aria-valuenow', '2');
});

test('analysing a different shift returns to Overview with the chosen duration', async ({ page }) => {
  await page.goto('/');
  await openDemo(page, 'Dense fog');
  await go(page, 'plan');
  await page.locator('.stepper button').last().click();
  await page.locator('.plan-submit button').click();
  await expect(page.locator('.hero-time')).toContainText('3:00 pm');
});

test('recommended shift keeps all eight hours and can be saved', async ({ page }) => {
  await page.goto('/');
  await openDemo(page, 'Dense fog');
  await go(page, 'compare');
  const metrics = page.locator('.cmp-metrics dd');
  await expect(metrics.nth(0)).toContainText(/4.*2/);
  await expect(metrics.nth(1)).toContainText(/6.*4/);
  await expect(metrics.nth(2)).toContainText(/8 h.*8 h/);
  await page.getByText('Use recommended shift').click();
  await expect(page.getByRole('slider')).toHaveAttribute('aria-valuenow', '2');
  await page.getByText('Save this plan').click();
  await expect(page.getByText('Plan saved')).toBeVisible();
  await go(page, 'saved');
  await expect(page.locator('.plan-time')).toContainText(/8:00 am.*4:00 pm/);
});
