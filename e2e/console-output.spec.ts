import { BrowserContext, expect, test } from '@playwright/test';

/**
 * Passwörter, PINs und Tokens gehören nicht in die Browser-Konsole.
 * Der Test klickt die betroffenen Abläufe durch und liest jede Ausgabe mit.
 * Das Backend ist gemockt, alle Werte sind erfunden.
 *
 * Start: `npx ng serve` (Port 4200), dann `npx playwright test e2e/console-output.spec.ts`.
 */
test.use({ serviceWorkers: 'block' });

const PASSWORD = 'Test-Passwort-4711';
const PIN = '483920';
const LOGIN_TOKEN = 'login-token-e2e-abcdef';
const GUEST_TOKEN = 'gast-token-e2e-abcdef';
const QR_TOKEN = 'qr-token-e2e-abcdef';
const SECRETS = [PASSWORD, PIN, LOGIN_TOKEN, GUEST_TOKEN, QR_TOKEN];

const ARTICLE = {
  id: 1, customer_id: '10001', product_id: 'A-1', article_number: 'A-1', product_database_id: 1,
  article_text: 'Testartikel', category: 'Test', unit_price_net: 2.5, unit_price: 2.5, sale_price: 2.5,
};
const CUSTOMER = { id: 1, customer_number: '10001', last_name_company: 'Testkunde' };

async function setup(context: BrowserContext, role: string | null, storage: Record<string, string> = {}) {
  const output: string[] = [];
  const requests: { path: string; body: string }[] = [];

  await context.exposeBinding('__recordConsole', (_source, text: string) => { output.push(text); });
  await context.addInitScript(values => {
    for (const level of ['log', 'info', 'debug', 'warn', 'error'] as const) {
      const original = console[level].bind(console);
      console[level] = (...args: unknown[]) => {
        const text = args.map(arg => {
          try { return typeof arg === 'string' ? arg : JSON.stringify(arg); } catch { return String(arg); }
        }).join(' ');
        (window as any).__recordConsole(text);
        original(...args);
      };
    }
    if (!sessionStorage.getItem('e2e-setup')) {
      sessionStorage.setItem('e2e-setup', '1');
      for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value);
    }
  }, storage);

  await context.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    requests.push({ path, body: route.request().postData() ?? '' });
    const answers: Record<string, unknown> = {
      '/api/auth/login': { token: LOGIN_TOKEN, role: 'user' },
      '/api/auth/register': { message: 'ok' },
      '/api/auth/validate-pin': { success: true, token: GUEST_TOKEN },
      '/api/auth/generate-link': { link: `https://example.test/verify?token=${GUEST_TOKEN}`, pin: PIN },
      '/api/auth/generate-customer-token': { token: QR_TOKEN },
      '/api/auth/decode-customer-token': { customerNumber: '10001' },
      '/api/customer-article-prices/customer-without-auth': [ARTICLE],
      '/api/products': [{ ...ARTICLE, price: 2.5 }],
      '/api/orders/without-auth': { message: 'ok', orderId: 1 },
    };
    if (path === '/api/auth/validate') {
      return role
        ? route.fulfill({ json: { valid: true, user: { id: 1, role, email: 'e2e@example.com' } } })
        : route.fulfill({ status: 401, json: { error: 'unauthorized' } });
    }
    if (path.startsWith('/api/offers')) return route.fulfill({ json: { data: [], total: 0 } });
    return route.fulfill({ json: answers[path] ?? [] });
  });

  return {
    requests,
    expectClean() {
      // Ohne eine einzige Ausgabe hätte das Mitlesen nicht funktioniert.
      expect(output.length).toBeGreaterThan(0);
      expect(output.filter(text => SECRETS.some(secret => text.includes(secret)))).toEqual([]);
    },
  };
}

test('Anmelden', async ({ page, context }) => {
  const app = await setup(context, 'user');
  await page.goto('/login');
  await page.locator('input[formcontrolname="email"]').fill('e2e@example.com');
  await page.locator('input[formcontrolname="password"]').fill(PASSWORD);
  await page.locator('button.login-btn').click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('token'))).toBe(LOGIN_TOKEN);
  await page.waitForURL('**/products');
  app.expectClean();
});

test('Anmelden über die Kopfzeile', async ({ page, context }) => {
  const app = await setup(context, 'user');
  await page.goto('/products');
  await page.locator('button.login-button').first().click();
  await page.locator('form.form input[formcontrolname="email"]').first().fill('e2e@example.com');
  await page.locator('form.form input[formcontrolname="password"]').first().fill(PASSWORD);
  // Nach dem Login lädt die Seite neu
  await Promise.all([
    page.waitForEvent('load'),
    page.locator('form.form button[type="submit"]').first().click(),
  ]);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('token'))).toBe(LOGIN_TOKEN);
  app.expectClean();
});

test('Registrieren', async ({ page, context }) => {
  const app = await setup(context, null);
  await page.goto('/registration');
  await page.locator('#name').fill('Testkunde');
  await page.locator('#email').fill('e2e@example.com');
  await page.locator('#password').fill(PASSWORD);
  await page.locator('#confirmPassword').fill(PASSWORD);
  await page.locator('button.registration-btn').click();
  await expect.poll(() => app.requests.some(r => r.path === '/api/auth/register' && r.body.includes(PASSWORD))).toBe(true);
  app.expectClean();
});

test('Gastzugang mit PIN bestätigen', async ({ page, context }) => {
  const app = await setup(context, null);
  await page.goto(`/verify?token=${GUEST_TOKEN}`);
  await page.locator('.pin-container input').fill(PIN);
  await page.locator('.pin-container button').click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('token'))).toBe(GUEST_TOKEN);
  app.expectClean();
});

test('Gastzugang erstellen', async ({ page, context }) => {
  const app = await setup(context, 'admin', { token: LOGIN_TOKEN, 'gastro.role': 'admin' });
  await page.goto('/guest-link');
  await page.locator('form input').first().fill('Testkunde');
  await page.locator('form select').selectOption('user');
  await page.locator('button.primary-button').click();
  await expect.poll(() => page.locator('form input').evaluateAll(
    inputs => inputs.map(input => (input as HTMLInputElement).value).join(' ')
  )).toContain(PIN);
  app.expectClean();
});

test('QR-Code für einen Kunden erzeugen', async ({ page, context }) => {
  const app = await setup(context, 'admin', {
    token: LOGIN_TOKEN, 'gastro.role': 'admin', selectedCustomerForOrders: JSON.stringify(CUSTOMER),
  });
  await page.goto('/customer-orders');
  await page.locator('button[title="Kundenpreise"]').first().dispatchEvent('click');
  await page.locator('button[title="QR-Code"]').first().dispatchEvent('click');
  await expect.poll(() => app.requests.some(r => r.path === '/api/auth/generate-customer-token')).toBe(true);
  await page.waitForTimeout(1500); // PDF wird erst nach der Antwort erzeugt
  app.expectClean();
});

test('Über den QR-Code bestellen', async ({ page, context }) => {
  const app = await setup(context, null);
  const category = page.locator('.category-header:visible, .category-header-mobile:visible').first();
  const quantity = page.locator('input.quantity-input:visible').first();
  await page.goto(`/customer-order/${QR_TOKEN}`);
  await category.click();
  await quantity.fill('2');
  await quantity.blur();
  await page.reload(); // gespeicherte Bestellung wird wiederhergestellt
  await expect(category).toBeVisible();
  if (!(await quantity.isVisible())) await category.click();
  await expect(quantity).toHaveValue('2');
  await page.locator('button.order-review-button').click();
  await page.waitForURL('**/review');
  await page.locator('#delivery').check({ force: true });
  await page.locator('#deliveryDate').fill('2030-01-15');
  await page.locator('button.submit').click();
  await page.getByRole('button', { name: 'Bestellen', exact: true }).click();
  await expect.poll(() => app.requests.some(r => r.path === '/api/orders/without-auth' && r.body.includes(QR_TOKEN))).toBe(true);
  app.expectClean();
});
