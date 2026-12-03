import { unzlibSync, zlibSync } from 'fflate';
import { encodeCode128, MIN_MODULE_WIDTH_MM, QUIET_ZONE_MODULES } from './barcode.mjs';
import { getDocumentGeometry } from './document.mjs';
import { formatDate, normalizeDates, resolveTemplate } from './metadata.mjs';
import { estimateTextEm, LAYOUTS, normalizeSettings, paginateCodes, safeLogoDataUrl } from './model.mjs';

const MM_TO_PT = 72 / 25.4;
const encoder = new TextEncoder();
const pt = (mm) => mm * MM_TO_PT;
const num = (value) => Number(value.toFixed(4));

const CP1252_EXTRAS = new Map([
  [0x20ac, 0x80], [0x201a, 0x82], [0x0192, 0x83], [0x201e, 0x84], [0x2026, 0x85],
  [0x2020, 0x86], [0x2021, 0x87], [0x02c6, 0x88], [0x2030, 0x89], [0x0160, 0x8a],
  [0x2039, 0x8b], [0x0152, 0x8c], [0x017d, 0x8e], [0x2018, 0x91], [0x2019, 0x92],
  [0x201c, 0x93], [0x201d, 0x94], [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97],
  [0x02dc, 0x98], [0x2122, 0x99], [0x0161, 0x9a], [0x203a, 0x9b], [0x0153, 0x9c],
  [0x017e, 0x9e], [0x0178, 0x9f],
]);

// Standard Adobe AFM glyph widths (1/1000 em) for Helvetica ASCII 0x20..0x7E.
const ASCII_HELVETICA_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

const LATIN1_WIDTH_OVERRIDES = new Map([
  [0x80, 556], [0x85, 1000], [0x95, 350], [0x96, 556], [0x97, 1000], [0xa0, 278],
  [0xa1, 333], [0xa9, 737], [0xaa, 370], [0xab, 556], [0xb0, 400], [0xb7, 278],
  [0xba, 365], [0xbb, 556], [0xbf, 611], [0xc1, 667], [0xc9, 667], [0xcd, 278],
  [0xd1, 722], [0xd3, 778], [0xda, 722], [0xdc, 722], [0xe1, 556], [0xe9, 556],
  [0xed, 278], [0xf1, 556], [0xf3, 556], [0xfa, 556], [0xfc, 556],
]);

function encodeWinAnsi(text) {
  const bytes = [];
  for (const symbol of String(text)) {
    const code = symbol.codePointAt(0);
    if (code >= 0x20 && code <= 0x7e) bytes.push(code);
    else if (code >= 0xa0 && code <= 0xff) bytes.push(code);
    else if (CP1252_EXTRAS.has(code)) bytes.push(CP1252_EXTRAS.get(code));
    else if (code === 0x09 || code === 0x0a || code === 0x0d) bytes.push(0x20);
    else bytes.push(0x3f);
  }
  return Uint8Array.from(bytes);
}

function toHexPdfString(bytes) {
  let hex = '<';
  for (const byte of bytes) hex += byte.toString(16).padStart(2, '0').toUpperCase();
  return `${hex}>`;
}

function toUtf16BeHex(text) {
  const value = String(text);
  let hex = '<FEFF';
  for (let index = 0; index < value.length; index += 1) {
    hex += value.charCodeAt(index).toString(16).padStart(4, '0').toUpperCase();
  }
  return `${hex}>`;
}

export function measureHelveticaEm(text) {
  const bytes = encodeWinAnsi(text);
  let total = 0;
  for (const byte of bytes) {
    if (byte >= 0x20 && byte <= 0x7e) total += ASCII_HELVETICA_WIDTHS[byte - 0x20];
    else total += LATIN1_WIDTH_OVERRIDES.get(byte) ?? 556;
  }
  return total / 1000;
}

function wrapLines(text, maxWidthMm, fontSizeMm, maxLines = 2) {
  const clean = String(text).trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines = [];
  let current = '';
  const fits = (candidate) => measureHelveticaEm(candidate) * fontSizeMm <= maxWidthMm;
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (fits(next)) {
      current = next;
      continue;
    }
    if (current) {
      lines.push(current);
      if (lines.length >= maxLines) return lines;
      current = '';
    }
    if (fits(word)) {
      current = word;
    } else {
      let chunk = '';
      for (const ch of word) {
        if (chunk && !fits(chunk + ch)) {
          lines.push(chunk);
          if (lines.length >= maxLines) return lines;
          chunk = ch;
        } else {
          chunk += ch;
        }
      }
      current = chunk;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

let cachedLogoSource = '';
let cachedLogoDecoded = null;

function paethPredictor(left, above, upperLeft) {
  const initial = left + above - upperLeft;
  const distLeft = Math.abs(initial - left);
  const distAbove = Math.abs(initial - above);
  const distUpperLeft = Math.abs(initial - upperLeft);
  if (distLeft <= distAbove && distLeft <= distUpperLeft) return left;
  if (distAbove <= distUpperLeft) return above;
  return upperLeft;
}

function decodePngDataUrl(dataUrl) {
  if (!dataUrl || !dataUrl.startsWith('data:image/png;base64,')) return null;
  if (dataUrl === cachedLogoSource) return cachedLogoDecoded;
  try {
    const binary = atob(dataUrl.slice('data:image/png;base64,'.length));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    if (bytes.length < 33 || signature.some((value, index) => bytes[index] !== value)) return null;

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let width = 0;
    let height = 0;
    let bitDepth = 0;
    let colorType = 0;
    let interlace = 0;
    let palette = null;
    let trns = null;
    const idatParts = [];
    let idatLength = 0;

    for (let offset = 8; offset + 12 <= bytes.length;) {
      const length = view.getUint32(offset);
      const type = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);
      const dataStart = offset + 8;
      const dataEnd = dataStart + length;
      if (dataEnd + 4 > bytes.length) return null;
      const chunk = bytes.subarray(dataStart, dataEnd);
      if (type === 'IHDR') {
        width = view.getUint32(dataStart);
        height = view.getUint32(dataStart + 4);
        bitDepth = chunk[8];
        colorType = chunk[9];
        interlace = chunk[12];
      } else if (type === 'PLTE') {
        palette = chunk;
      } else if (type === 'tRNS') {
        trns = chunk;
      } else if (type === 'IDAT') {
        idatParts.push(chunk);
        idatLength += chunk.length;
      } else if (type === 'IEND') {
        break;
      }
      offset = dataEnd + 4;
    }

    if (!width || !height || bitDepth !== 8 || interlace !== 0 || !idatLength) return null;
    const channelsByType = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
    const channels = channelsByType[colorType];
    if (!channels || (colorType === 3 && !palette)) return null;

    const compressed = new Uint8Array(idatLength);
    let cursor = 0;
    for (const part of idatParts) {
      compressed.set(part, cursor);
      cursor += part.length;
    }
    const raw = unzlibSync(compressed);
    const stride = width * channels;
    if (raw.length < height * (stride + 1)) return null;

    const unfiltered = new Uint8Array(height * stride);
    for (let row = 0; row < height; row += 1) {
      const filter = raw[row * (stride + 1)];
      const srcOffset = row * (stride + 1) + 1;
      const dstOffset = row * stride;
      for (let col = 0; col < stride; col += 1) {
        const current = raw[srcOffset + col];
        const left = col >= channels ? unfiltered[dstOffset + col - channels] : 0;
        const above = row > 0 ? unfiltered[dstOffset - stride + col] : 0;
        const upperLeft = row > 0 && col >= channels ? unfiltered[dstOffset - stride + col - channels] : 0;
        let reconstructed = current;
        if (filter === 1) reconstructed = (current + left) & 0xff;
        else if (filter === 2) reconstructed = (current + above) & 0xff;
        else if (filter === 3) reconstructed = (current + ((left + above) >> 1)) & 0xff;
        else if (filter === 4) reconstructed = (current + paethPredictor(left, above, upperLeft)) & 0xff;
        else if (filter !== 0) return null;
        unfiltered[dstOffset + col] = reconstructed;
      }
    }

    const pixelCount = width * height;
    const rgb = new Uint8Array(pixelCount * 3);
    const alpha = new Uint8Array(pixelCount);
    let hasTransparency = false;

    for (let px = 0; px < pixelCount; px += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 255;
      if (colorType === 6) {
        r = unfiltered[px * 4];
        g = unfiltered[px * 4 + 1];
        b = unfiltered[px * 4 + 2];
        a = unfiltered[px * 4 + 3];
      } else if (colorType === 2) {
        r = unfiltered[px * 3];
        g = unfiltered[px * 3 + 1];
        b = unfiltered[px * 3 + 2];
      } else if (colorType === 4) {
        r = g = b = unfiltered[px * 2];
        a = unfiltered[px * 2 + 1];
      } else if (colorType === 0) {
        r = g = b = unfiltered[px];
      } else if (colorType === 3) {
        const entry = unfiltered[px];
        r = palette[entry * 3] ?? 0;
        g = palette[entry * 3 + 1] ?? 0;
        b = palette[entry * 3 + 2] ?? 0;
        if (trns && entry < trns.length) a = trns[entry];
      }
      rgb[px * 3] = r;
      rgb[px * 3 + 1] = g;
      rgb[px * 3 + 2] = b;
      alpha[px] = a;
      if (a < 255) hasTransparency = true;
    }

    cachedLogoSource = dataUrl;
    cachedLogoDecoded = {
      width,
      height,
      rgbCompressed: zlibSync(rgb, { level: 6 }),
      alphaCompressed: hasTransparency ? zlibSync(alpha, { level: 6 }) : null,
    };
    return cachedLogoDecoded;
  } catch {
    return null;
  }
}

/**
 * Generate a 100% local, script-free A4 vector PDF matching `renderDocument` geometry.
 * @param {{codes?: string[], dates?: string[], settings?: Partial<import('./model.mjs').DocumentSettings>, logoDataUrl?: string, now?: Date | string | number}} [options]
 * @returns {Uint8Array}
 */
export function createDocumentPdf({ codes = [], dates = [], settings = {}, logoDataUrl = '', now } = {}) {
  const normalized = normalizeSettings(settings);
  const normalizedDates = normalizeDates(dates, codes.length);
  if (settings?.showDates === undefined && normalizedDates.some(Boolean)) normalized.showDates = true;
  const layout = LAYOUTS[normalized.layout];
  const geometry = getDocumentGeometry(normalized);
  const identifierWidthMm = normalized.showDates
    ? geometry.barcodeAreaWidthMm - 2 * (geometry.dateWidthMm + geometry.dateGapMm)
    : geometry.barcodeAreaWidthMm;
  const pages = paginateCodes(codes, normalized);
  const pageList = pages.length ? pages : [[]];
  const logoUrl = safeLogoDataUrl(logoDataUrl);
  const logoAsset = decodePngDataUrl(logoUrl);
  const documentTitle = resolveTemplate(normalized.documentTitle, { codes, settings: normalized, now });

  const pageWidthPt = pt(geometry.widthMm);
  const pageHeightPt = pt(geometry.heightMm);
  const yFromTop = (topMm, heightMm = 0) => pt(geometry.heightMm - topMm - heightMm);
  const barcodeCenterMm = geometry.paddingLeftMm + geometry.barcodeAreaWidthMm / 2;
  const contentWidthMm = geometry.widthMm - 2 * geometry.paddingLeftMm;

  const objects = [];
  const reserveObject = () => {
    objects.push(null);
    return objects.length;
  };
  const setObject = (id, parts) => {
    objects[id - 1] = parts;
  };

  const catalogId = reserveObject();
  const infoId = reserveObject();
  const pagesId = reserveObject();
  const fontRegularId = reserveObject();
  const fontBoldId = reserveObject();

  let logoImageId = 0;
  if (logoAsset) {
    let smaskEntry = '';
    if (logoAsset.alphaCompressed) {
      const smaskId = reserveObject();
      setObject(smaskId, [
        `<< /Type /XObject /Subtype /Image /Width ${logoAsset.width} /Height ${logoAsset.height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${logoAsset.alphaCompressed.length} >>\nstream\n`,
        logoAsset.alphaCompressed,
        '\nendstream',
      ]);
      smaskEntry = ` /SMask ${smaskId} 0 R`;
    }
    logoImageId = reserveObject();
    setObject(logoImageId, [
      `<< /Type /XObject /Subtype /Image /Width ${logoAsset.width} /Height ${logoAsset.height} /ColorSpace /DeviceRGB /BitsPerComponent 8${smaskEntry} /Filter /FlateDecode /Length ${logoAsset.rgbCompressed.length} >>\nstream\n`,
      logoAsset.rgbCompressed,
      '\nendstream',
    ]);
  }

  setObject(fontRegularId, ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>']);
  setObject(fontBoldId, ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>']);

  const pageIds = [];
  const drawText = (ops, text, xMm, baselineTopMm, fontSizeMm, fontName = '/F1') => {
    if (!text) return;
    const hex = toHexPdfString(encodeWinAnsi(text));
    ops.push(`BT ${fontName} ${num(pt(fontSizeMm))} Tf 1 0 0 1 ${num(pt(xMm))} ${num(pt(geometry.heightMm - baselineTopMm))} Tm ${hex} Tj ET`);
  };

  for (let pageIndex = 0; pageIndex < pageList.length; pageIndex += 1) {
    const pageCodes = pageList[pageIndex];
    const ops = [
      `1 1 1 rg 0 0 ${num(pageWidthPt)} ${num(pageHeightPt)} re f`,
      '0 0 0 rg 0 0 0 RG',
    ];

    if (logoAsset && logoImageId) {
      const scale = Math.min(51.15 / logoAsset.width, 9.26 / logoAsset.height);
      const drawWidthMm = logoAsset.width * scale;
      const drawHeightMm = logoAsset.height * scale;
      const logoLeftMm = (geometry.widthMm - drawWidthMm) / 2;
      const logoTopMm = geometry.paddingTopMm + (9.26 - drawHeightMm) / 2;
      ops.push(`q ${num(pt(drawWidthMm))} 0 0 ${num(pt(drawHeightMm))} ${num(pt(logoLeftMm))} ${num(yFromTop(logoTopMm, drawHeightMm))} cm /Im1 Do Q`);
    } else {
      const wordmark = 'PhoneGest';
      const wordmarkSizeMm = 8.4;
      const wordmarkLeftMm = geometry.widthMm / 2 - (measureHelveticaEm(wordmark) * wordmarkSizeMm * 1.04) / 2;
      drawText(ops, wordmark, wordmarkLeftMm, geometry.paddingTopMm + 7.4, wordmarkSizeMm, '/F2');
    }

    if (documentTitle) {
      const titleFontMm = 3.5;
      const titleLines = wrapLines(documentTitle, contentWidthMm, titleFontMm, 2);
      titleLines.forEach((line, lineIndex) => {
        const lineWidthMm = measureHelveticaEm(line) * titleFontMm;
        const leftMm = geometry.widthMm / 2 - lineWidthMm / 2;
        drawText(ops, line, leftMm, geometry.paddingTopMm + 9.26 + 4.8 + lineIndex * 4.3, titleFontMm, '/F1');
      });
    }

    for (let rowIndex = 0; rowIndex < pageCodes.length; rowIndex += 1) {
      const code = pageCodes[rowIndex];
      const globalIndex = pageIndex * layout.rowsPerPage + rowIndex;
      const number = normalized.startNumber + globalIndex;
      const rowTopMm = geometry.labelsTopMm + rowIndex * layout.rowHeightMm;

      const data = encodeCode128(code);
      const modules = data.length + QUIET_ZONE_MODULES * 2;
      const preferredModuleWidth = normalized.layout === 'compact' ? 0.30 : 0.34;
      const moduleWidthMm = Math.min(preferredModuleWidth, 157 / modules);
      if (moduleWidthMm < MIN_MODULE_WIDTH_MM) {
        throw new RangeError('El código es demasiado largo para este tamaño de etiqueta.');
      }
      const barcodeWidthMm = modules * moduleWidthMm;
      const barcodeLeftMm = barcodeCenterMm - barcodeWidthMm / 2;
      const barY = num(yFromTop(rowTopMm, layout.barcodeHeightMm));
      const barH = num(pt(layout.barcodeHeightMm));

      ops.push('0 0 0 rg');
      const barRects = [];
      for (let bit = 0; bit < data.length;) {
        if (data[bit] === '0') {
          bit += 1;
          continue;
        }
        let end = bit + 1;
        while (data[end] === '1') end += 1;
        const barLeftPt = num(pt(barcodeLeftMm + (bit + QUIET_ZONE_MODULES) * moduleWidthMm));
        const barWidthPt = num(pt((end - bit) * moduleWidthMm));
        barRects.push(`${barLeftPt} ${barY} ${barWidthPt} ${barH} re`);
        bit = end;
      }
      if (barRects.length) ops.push(`${barRects.join(' ')} f`);

      const date = normalized.showDates ? formatDate(normalizedDates[globalIndex]) : '';
      const plainText = `${normalized.showNumbers ? `${number}.` : ''}${normalized.showText ? `${normalized.showNumbers ? ' ' : ''}${code}` : ''}`;
      const detailsBaselineMm = rowTopMm + layout.barcodeHeightMm + geometry.detailsGapMm + 3.7;

      if (date) {
        drawText(ops, date, geometry.paddingLeftMm, detailsBaselineMm, 3.2, '/F1');
      }
      if (plainText) {
        const emWidth = Math.max(estimateTextEm(plainText), measureHelveticaEm(plainText));
        const fontSizeMm = Math.min(3.88, identifierWidthMm / emWidth);
        const exactWidthMm = measureHelveticaEm(plainText) * fontSizeMm;
        drawText(ops, plainText, barcodeCenterMm - exactWidthMm / 2, detailsBaselineMm, fontSizeMm, '/F1');
      }

      if (normalized.showCheckboxes) {
        const boxLeftMm = geometry.paddingLeftMm + 166.96;
        const boxTopMm = rowTopMm + Math.max(1, (layout.barcodeHeightMm - 4.94) / 2);
        ops.push(`0 0 0 RG ${num(pt(0.35))} w ${num(pt(boxLeftMm))} ${num(yFromTop(boxTopMm, 4.94))} ${num(pt(4.94))} ${num(pt(4.94))} re S`);
      }

      const dividerTopMm = rowTopMm + (normalized.layout === 'comfortable' ? 34 : layout.rowHeightMm - 5);
      const dividerYPt = num(pt(geometry.heightMm - dividerTopMm));
      ops.push(`0.4667 0.4667 0.4667 RG ${num(pt(0.21))} w ${num(pt(geometry.paddingLeftMm))} ${dividerYPt} m ${num(pt(geometry.widthMm - geometry.paddingLeftMm))} ${dividerYPt} l S`);
      ops.push('0 0 0 rg 0 0 0 RG');
    }

    const footerBaselineMm = geometry.heightMm - 12;
    const footerLeft = codes.length ? `${codes.length} ${codes.length === 1 ? 'código' : 'códigos'}` : '';
    const footerRight = `${pageIndex + 1} / ${pageList.length}`;
    if (footerLeft) {
      drawText(ops, footerLeft, geometry.paddingLeftMm, footerBaselineMm, 2.7, '/F1');
    }
    const footerRightWidthMm = measureHelveticaEm(footerRight) * 2.7;
    drawText(ops, footerRight, geometry.widthMm - geometry.paddingLeftMm - footerRightWidthMm, footerBaselineMm, 2.7, '/F1');

    const streamCompressed = zlibSync(encoder.encode(ops.join('\n')), { level: 6 });
    const contentId = reserveObject();
    setObject(contentId, [
      `<< /Length ${streamCompressed.length} /Filter /FlateDecode >>\nstream\n`,
      streamCompressed,
      '\nendstream',
    ]);

    const xObjectResources = logoImageId ? ` /XObject << /Im1 ${logoImageId} 0 R >>` : '';
    const pageId = reserveObject();
    setObject(pageId, [
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${num(pageWidthPt)} ${num(pageHeightPt)}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >>${xObjectResources} >> /Contents ${contentId} 0 R >>`,
    ]);
    pageIds.push(pageId);
  }

  setObject(catalogId, [`<< /Type /Catalog /Pages ${pagesId} 0 R >>`]);
  setObject(infoId, [`<< /Title ${toUtf16BeHex(documentTitle || 'PhoneGest · Códigos de barras')} /Producer ${toUtf16BeHex('PhoneGest Barcode Studio')} >>`]);
  setObject(pagesId, [`<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] >>`]);

  const chunks = [];
  let byteLength = 0;
  const pushBytes = (bytes) => {
    chunks.push(bytes);
    byteLength += bytes.length;
  };
  const pushText = (text) => pushBytes(encoder.encode(text));

  pushBytes(Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  const offsets = [0];
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(byteLength);
    pushText(`${index + 1} 0 obj\n`);
    for (const part of objects[index]) {
      if (typeof part === 'string') pushText(part);
      else pushBytes(part);
    }
    pushText('\nendobj\n');
  }

  const xrefOffset = byteLength;
  pushText(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (let id = 1; id <= objects.length; id += 1) {
    pushText(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  }
  pushText(`trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const output = new Uint8Array(byteLength);
  let writeOffset = 0;
  for (const chunk of chunks) {
    output.set(chunk, writeOffset);
    writeOffset += chunk.length;
  }
  return output;
}
