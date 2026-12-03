import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createCanvas } from '@napi-rs/canvas';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import zxing from '@zxing/library';
import {
  addDaysIso,
  applyDatePlan,
  createDocumentPdf,
  getDocumentGeometry,
  parseFlexibleDate,
} from '../shared/index.mjs';

const { BitArray, Code128Reader } = zxing;
const DPI = 300;
const SCALE = DPI / 72;
const PIXELS_PER_MM = DPI / 25.4;
const A4_POINTS = { width: 595.2755905512, height: 841.8897637795 };

function decodeScanline(image, width, height, yMm) {
  const center = Math.round(yMm * PIXELS_PER_MM);
  for (const offset of [0, -2, 2, -5, 5]) {
    const y = Math.min(height - 1, Math.max(0, center + offset));
    const row = new BitArray(width);
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      if ((image[index] + image[index + 1] + image[index + 2]) / 3 < 128) row.set(x);
    }
    try {
      return new Code128Reader().decodeRow(y, row).getText();
    } catch {
      // Try an adjacent scanline inside the bar height.
    }
  }
  throw new Error(`No se pudo decodificar el código a ${yMm.toFixed(2)} mm.`);
}

test('parseFlexibleDate and addDaysIso handle flexible separators, leap years and business days', () => {
  assert.equal(parseFlexibleDate('5/8/2026'), '2026-08-05');
  assert.equal(parseFlexibleDate('05-08-2026'), '2026-08-05');
  assert.equal(parseFlexibleDate('5.8.2026'), '2026-08-05');
  assert.equal(parseFlexibleDate('2026-08-05'), '2026-08-05');
  assert.equal(parseFlexibleDate('31/02/2026'), null);

  assert.equal(addDaysIso('28/02/2024', 1), '2024-02-29');
  assert.equal(addDaysIso('28/02/2025', 1), '2025-03-01');
  // 2026-11-13 is Friday -> +1 business day (L-V) jumps to Monday 2026-11-16.
  assert.equal(addDaysIso('2026-11-13', 1, { skipWeekends: 'sat-sun' }), '2026-11-16');
  // Saturday start normalized to Monday when L-V is enabled.
  assert.equal(addDaysIso('2026-11-14', 0, { skipWeekends: 'sat-sun' }), '2026-11-16');
  // L-S keeps Saturday 2026-11-14 and skips Sunday 2026-11-15 -> Monday 2026-11-16.
  assert.equal(addDaysIso('2026-11-13', 1, { skipWeekends: 'sun' }), '2026-11-14');
  assert.equal(addDaysIso('2026-11-14', 1, { skipWeekends: 'sun' }), '2026-11-16');
});

test('applyDatePlan supports custom segments, remainder behaviors, automatic blocks, single dates and scopes', () => {
  // Segments: 2 codes on 10/11, jump to 15/11 for 3 codes, leave rest empty
  assert.deepEqual(
    applyDatePlan({
      count: 7,
      mode: 'segments',
      segments: [
        { date: '10/11/2026', count: 2 },
        { date: '15/11/2026', count: 3 },
      ],
      remainder: 'leave-empty',
    }),
    ['2026-11-10', '2026-11-10', '2026-11-15', '2026-11-15', '2026-11-15', '', ''],
  );

  // Remainder: repeat-last
  assert.deepEqual(
    applyDatePlan({
      count: 6,
      mode: 'segments',
      segments: [{ date: '10/11/2026', count: 2 }, { date: '20/11/2026', count: 2 }],
      remainder: 'repeat-last',
    }),
    ['2026-11-10', '2026-11-10', '2026-11-20', '2026-11-20', '2026-11-20', '2026-11-20'],
  );

  // Remainder: advance by blocks using last segment size (2) and business days
  assert.deepEqual(
    applyDatePlan({
      count: 6,
      mode: 'segments',
      segments: [{ date: '13/11/2026', count: 2 }], // Friday
      remainder: 'advance',
      stepDays: 1,
      skipWeekends: 'sat-sun',
    }),
    ['2026-11-13', '2026-11-13', '2026-11-16', '2026-11-16', '2026-11-17', '2026-11-17'],
  );

  // Blocks mode with scope = 'empty' preserves manual dates and fills gaps in sequence
  assert.deepEqual(
    applyDatePlan({
      count: 5,
      currentDates: ['', '2026-12-25', '', '', '2026-12-31'],
      mode: 'blocks',
      startDate: '01/11/2026',
      blockSize: 2,
      stepDays: 3,
      scope: 'empty',
    }),
    ['2026-11-01', '2026-12-25', '2026-11-01', '2026-11-04', '2026-12-31'],
  );

  // Single mode with custom startNumber range (#18..#19 when startNumber=17)
  assert.deepEqual(
    applyDatePlan({
      count: 4,
      currentDates: ['2026-01-01', '', '', ''],
      mode: 'single',
      startDate: '9/11/2026',
      scope: 'range',
      startNumber: 17,
      rangeStart: 18,
      rangeEnd: 19,
    }),
    ['2026-01-01', '2026-11-09', '2026-11-09', ''],
  );

  assert.throws(() => applyDatePlan({ count: 3, mode: 'segments', segments: [{ date: '31/02/2026', count: 2 }] }), /tramo 1/);
  assert.throws(() => applyDatePlan({ count: 3, mode: 'single', startDate: '10/11/2026', scope: 'range', startNumber: 1, rangeStart: 5, rangeEnd: 6 }), /rango/);
});

test('createDocumentPdf builds scannable 300-dpi vector A4 PDFs with centered identifiers across layouts', async () => {
  const logoBytes = await readFile(new URL('../assets/phonegest-reference.png', import.meta.url));
  const logoDataUrl = `data:image/png;base64,${logoBytes.toString('base64')}`;
  const codes = ['L3A5KA9806994060129590B', 'L3A5KA9806994140129590X', 'L3A5KA9807022320129590Q', 'PG-ENVIO-004', 'PG-ENVIO-005'];
  const dates = ['2026-11-10', '', '2026-11-12', '2026-11-15', ''];

  for (const layout of ['comfortable', 'large', 'compact']) {
    const settings = {
      layout,
      startNumber: 10,
      showNumbers: true,
      showCheckboxes: true,
      showDates: true,
      showText: true,
      documentTitle: 'Envío de {total} códigos · {fecha}',
    };
    const geometry = getDocumentGeometry(settings);
    const pdfBytes = createDocumentPdf({
      codes,
      dates,
      settings,
      logoDataUrl,
      now: new Date(2026, 10, 12, 10, 30),
    });
    assert.equal(Buffer.from(pdfBytes.subarray(0, 8)).toString('ascii'), '%PDF-1.4');

    const task = getDocument({ data: new Uint8Array(pdfBytes), useSystemFonts: true, isEvalSupported: false });
    const pdf = await task.promise;
    try {
      const expectedPages = Math.ceil(codes.length / geometry.rowsPerPage);
      assert.equal(pdf.numPages, expectedPages, `${layout}: page count`);

      const decoded = [];
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        const page = await pdf.getPage(pageNumber);
        const physical = page.getViewport({ scale: 1 });
        assert.ok(Math.abs(physical.width - A4_POINTS.width) < 0.1, `${layout}: A4 width`);
        assert.ok(Math.abs(physical.height - A4_POINTS.height) < 0.1, `${layout}: A4 height`);

        const viewport = page.getViewport({ scale: SCALE });
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        const context = canvas.getContext('2d');
        await page.render({ canvasContext: context, viewport, background: '#ffffff' }).promise;
        const image = context.getImageData(0, 0, canvas.width, canvas.height);

        const textContent = await page.getTextContent();
        const fullText = textContent.items.map((item) => item.str || '').join(' ');
        assert.ok(fullText.includes('Envío de 5 códigos · 12-11-26'), `${layout}: Spanish header title`);

        const pageSlice = codes.slice((pageNumber - 1) * geometry.rowsPerPage, pageNumber * geometry.rowsPerPage);
        const expectedCenterPt = (geometry.paddingLeftMm + geometry.barcodeAreaWidthMm / 2) * (72 / 25.4);
        for (let row = 0; row < pageSlice.length; row += 1) {
          const globalIdx = (pageNumber - 1) * geometry.rowsPerPage + row;
          const scanY = geometry.labelsTopMm + row * geometry.rowHeightMm + geometry.barcodeHeightMm / 2;
          const scanned = decodeScanline(image.data, image.width, image.height, scanY);
          assert.equal(scanned, pageSlice[row], `${layout}: ZXing scan row ${globalIdx + 1}`);
          decoded.push(scanned);

          const expectedLabel = `${10 + globalIdx}. ${pageSlice[row]}`;
          const item = textContent.items.find((entry) => entry.str === expectedLabel);
          assert.ok(item, `${layout}: identifier text present for ${expectedLabel}`);
          const itemCenterPt = item.transform[4] + item.width / 2;
          assert.ok(Math.abs(itemCenterPt - expectedCenterPt) < 2.5, `${layout}: identifier centered at barcode center`);
        }

        if (pageNumber === 1) {
          assert.ok(fullText.includes('10/11/2026'), `${layout}: first date present`);
        }
        canvas.width = 1;
        canvas.height = 1;
        page.cleanup();
      }
      assert.deepEqual(decoded, codes, `${layout}: all barcodes decoded`);
    } finally {
      await task.destroy();
    }
  }
});
