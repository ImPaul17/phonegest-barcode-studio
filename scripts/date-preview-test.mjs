/** Local regression for on-sheet editing and independent browser layout measurements. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { preview } from 'vite';

const server = await preview({ mode: 'web', preview: { host: '127.0.0.1', port: 0 } });
const browser = await chromium.launch(process.platform === 'win32' && !existsSync(chromium.executablePath()) ? { channel: 'msedge' } : {});
const codes = ['L3A5KA9806994060129590B', 'L3A5KA9806994140129590X', 'L'.repeat(45), 'DUPLICATE', 'DUPLICATE', 'CODE-6', 'CODE-7', 'CODE-8'];
try {
  await mkdir('artifacts', { recursive: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(({ codes }) => { if (window.top !== window) return; localStorage.setItem('phonegest-barcode-studio/session', JSON.stringify({
    codes, dates: codes.map(() => ''), settings: { layout: 'comfortable', startNumber: 1, showNumbers: true, showCheckboxes: true, showText: true, showDates: false }, theme: 'light', input: '',
  })); }, { codes });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/phonegest-barcode-studio/`);
  await page.getByText('8 códigos listos para exportar', { exact: true }).waitFor();
  const frame = page.frameLocator('iframe');
  const datesTrigger = page.getByRole('button', { name: 'Fechas', exact: true });
  assert.equal(await page.locator('.document-date-control').count(), 0);
  await datesTrigger.click();
  const datesMenu = page.getByRole('dialog', { name: 'Fechas de las etiquetas', exact: true });
  const dateSwitch = datesMenu.getByRole('checkbox', { name: 'Mostrar fechas en el documento', exact: true });
  await dateSwitch.check();
  await datesMenu.press('Escape');
  await datesMenu.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.document-date-control').count(), 4);
  const measure = async () => frame.locator('.label').evaluateAll(labels => labels.filter(label => getComputedStyle(label.closest('.page')).display !== 'none').map(label => {
    const bar = label.querySelector('svg').getBoundingClientRect();
    const text = label.querySelector('.identifier').getBoundingClientRect();
    return { index: Number(label.dataset.rowIndex), x: bar.x, width: bar.width, height: bar.height, barCenter: bar.x + bar.width / 2, textCenter: text.x + text.width / 2 };
  }));
  const before = await measure();
  const panBefore = await page.locator('.page-wrapper').getAttribute('style');
  const addSecond = page.getByRole('button', { name: 'Añadir fecha al código 2', exact: true });
  await addSecond.click();
  const dialog = page.getByRole('dialog', { name: 'Fecha del código 2', exact: true });
  await dialog.getByRole('grid').waitFor();
  assert.equal(await page.locator('.page-wrapper').getAttribute('style'), panBefore);
  const field = dialog.getByRole('textbox', { name: 'Fecha del código', exact: true });
  await dialog.getByRole('button', { name: 'Guardar fecha', exact: true }).click();
  await dialog.getByRole('alert').waitFor();
  await field.fill('31/02/2009');
  await dialog.getByRole('button', { name: 'Guardar fecha', exact: true }).click();
  await dialog.getByRole('alert').waitFor();
  await field.fill('');
  await dialog.getByRole('combobox', { name: 'Año', exact: true }).click();
  await page.getByRole('option', { name: '2009', exact: true }).click();
  await dialog.getByRole('combobox', { name: 'Mes', exact: true }).click();
  await page.getByRole('option', { name: 'Agosto', exact: true }).click();
  await dialog.getByRole('button', { name: 'Elegir fecha 17/08/2009', exact: true }).click();
  assert.equal(await field.inputValue(), '17/08/2009');
  await page.waitForTimeout(220);
  await page.screenshot({ path: 'artifacts/date-editor-calendar.png' });
  await dialog.getByRole('button', { name: 'Guardar fecha', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await frame.locator('.label-date').first().waitFor();
  assert.deepEqual(await frame.locator('.label-date').allTextContents(), ['17/08/2009']);
  assert.deepEqual(await measure(), before, 'Adding a date cannot move bars or the identifier');
  for (const label of await measure()) assert.ok(Math.abs(label.barCenter - label.textCenter) < 0.5, 'Number and identifier stay centered under the bars');
  const overlayGeometry = await page.locator('[data-date-index="1"]').boundingBox();
  const iframeGeometry = await page.locator('iframe').boundingBox();
  const textGeometry = await frame.locator('.label-date').evaluate(element => { const rect = element.getBoundingClientRect(); return { y: rect.y, height: rect.height }; });
  const factor = iframeGeometry.width / 794;
  assert.ok(Math.abs(overlayGeometry.y + overlayGeometry.height / 2 - (iframeGeometry.y + (textGeometry.y + textGeometry.height / 2) * factor)) < 1.5, 'Editor control follows the actual printed date position');
  assert.equal(await frame.locator('button,input,script').count(), 0, 'The PDF renderer stays free of interactive controls');
  const plusBox = await page.locator('[data-date-index="0"] .document-date-plus').boundingBox();
  const placeholderBox = await page.locator('[data-date-index="0"] .document-date-placeholder').boundingBox();
  assert.ok(plusBox.x + plusBox.width <= placeholderBox.x - 0.5, 'The + button stays cleanly to the left of the Fecha placeholder without overlapping');
  await page.screenshot({ path: 'artifacts/date-editor-sheet.png' });
  await datesTrigger.click();
  await dateSwitch.uncheck();
  await datesMenu.press('Escape');
  assert.equal(await frame.locator('.label-date').count(), 0);
  assert.equal(await page.locator('.document-date-control').count(), 0);
  await datesTrigger.click();
  await dateSwitch.check();
  await datesMenu.press('Escape');
  await frame.locator('.label-date').first().waitFor();
  await page.getByRole('button', { name: 'Cambiar fecha del código 2, 17/08/2009', exact: true }).click();
  await field.fill('01/01/2010');
  await field.press('Escape');
  assert.deepEqual(await frame.locator('.label-date').allTextContents(), ['17/08/2009']);
  assert.equal(await page.getByRole('button', { name: 'Cambiar fecha del código 2, 17/08/2009', exact: true }).evaluate(button => document.activeElement === button), true);
  for (const [label, rows] of [['2 por página', 2], ['7 por página', 7], ['4 por página', 4]]) {
    await page.getByRole('combobox', { name: 'Formato del documento', exact: true }).click();
    await page.getByRole('option', { name: label, exact: true }).click();
    assert.equal(await page.locator('.document-date-control').count(), rows);
    for (const metrics of await measure()) assert.ok(Math.abs(metrics.barCenter - metrics.textCenter) < 0.5);
  }
  await page.getByRole('button', { name: 'Página siguiente', exact: true }).click();
  assert.deepEqual(await page.locator('.document-date-control').evaluateAll(buttons => buttons.map(button => Number(button.dataset.dateIndex))), [4, 5, 6, 7]);
  await page.getByRole('button', { name: 'Añadir fecha al código 5', exact: true }).click();
  const duplicateDialog = page.getByRole('dialog', { name: 'Fecha del código 5', exact: true });
  await duplicateDialog.getByRole('textbox').fill('5/8/2026');
  await duplicateDialog.getByRole('grid', { name: 'Agosto de 2026', exact: true }).waitFor();
  await duplicateDialog.getByRole('textbox').fill('12/11/2026');
  await duplicateDialog.getByRole('button', { name: 'Guardar fecha', exact: true }).click();
  await frame.locator('.page[data-page="2"] .label-date').waitFor();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('phonegest-barcode-studio/session')).dates[4] === '2026-11-12');
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('phonegest-barcode-studio/session')));
  assert.deepEqual(stored.dates, ['', '2009-08-17', '', '', '2026-11-12', '', '', '']);
  assert.equal(stored.settings.showDates, true);
  await page.getByRole('button', { name: 'Cambiar fecha del código 5, 12/11/2026', exact: true }).click();
  await duplicateDialog.getByRole('button', { name: 'Quitar fecha', exact: true }).click();
  assert.equal(await frame.locator('.page[data-page="2"] .label-date').count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Añadir fecha al código 5', exact: true }).count(), 1);

  // Verify automatic date segments, scopes, clear and undo from the integrated Fechas menu
  await page.getByRole('button', { name: 'Página anterior', exact: true }).click();
  await datesTrigger.click();
  await datesMenu.getByRole('textbox', { name: 'Fecha del tramo 1', exact: true }).fill('12/11/2026');
  await datesMenu.getByRole('spinbutton', { name: 'Códigos del tramo 1', exact: true }).fill('3');
  await datesMenu.getByRole('textbox', { name: 'Fecha del tramo 2', exact: true }).fill('20/11/2026');
  await datesMenu.getByRole('spinbutton', { name: 'Códigos del tramo 2', exact: true }).fill('2');
  await datesMenu.getByRole('button', { name: 'Solo vacíos', exact: true }).click();
  await datesMenu.getByRole('button', { name: 'Aplicar fechas', exact: true }).click();
  await datesMenu.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('phonegest-barcode-studio/session')).dates[0] === '2026-11-12');
  assert.deepEqual(
    await page.evaluate(() => JSON.parse(localStorage.getItem('phonegest-barcode-studio/session')).dates),
    ['2026-11-12', '2009-08-17', '2026-11-12', '2026-11-12', '2026-11-20', '2026-11-20', '', ''],
    'Solo vacíos preserves manual dates while assigning segments across empty rows',
  );
  await datesTrigger.click();
  await page.screenshot({ path: 'artifacts/dates-menu-segments.png' });
  await datesMenu.getByRole('button', { name: 'Borrar fechas', exact: true }).click();
  await datesMenu.getByRole('button', { name: 'Cerrar', exact: true }).click();
  assert.equal(await frame.locator('.label-date').count(), 0);
  await page.getByRole('button', { name: 'Deshacer último cambio', exact: true }).click();
  assert.equal(await frame.locator('.page[data-page="1"] .label-date').count(), 4, 'Undo restores cleared dates');

  assert.deepEqual(errors, []);
  await writeFile('artifacts/date-editor-report.json', JSON.stringify({ success: true, checks: ['toolbar opt in', 'in-page per-row controls', 'calendar month/year and historical date', 'date validation', 'no pan on editor click', 'independent bar/text centering', 'shared PDF/editor physical geometry', 'no interactive controls in PDF', 'hide/show preserves dates', 'Escape and focus restore', '2/4/7 layouts', 'paging and duplicate identifiers', 'session persistence', 'remove individual date'], metrics: before }, null, 2));
  console.log('Date editor: calendar, centering, layout, per-row editing and persistence verified locally.');
} finally { await browser.close(); await server.close(); }
