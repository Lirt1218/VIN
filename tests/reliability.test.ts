import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { calculateCheckDigit, validateVin, fixVinCheckDigit, sanitizeVinInput, extractVinFromFilename } from '../src/utils/vin';
import { getImageExtension, packSingleVinZip, packMultipleVinZipsIndividually, packAllVinsIntoConsolidatedZip, type PackItem } from '../src/utils/zip';

const VIN = '1M8GDM9AXKP042788';
const makeItem = (name: string, vin = VIN, type = 'image/png', contents = 'synthetic') => ({
  id: '1', file: new File([contents], name, { type }), vin, previewUrl: '',
} satisfies PackItem);

test('mod 11 check digit X, warnings and repair retain all other characters', () => {
  assert.equal(calculateCheckDigit(VIN), 'X');
  assert.equal(validateVin(VIN.toLowerCase()).status, 'valid');
  const wrong = VIN.slice(0, 8) + '0' + VIN.slice(9);
  assert.equal(validateVin(wrong).status, 'warning');
  assert.equal(fixVinCheckDigit(wrong), VIN);
  assert.equal(validateVin('  ' + VIN + '  ').status, 'valid');
});

test('malformed VIN never silently changes to a valid VIN', () => {
  for (const invalid of [VIN + '1', VIN.slice(0, 4) + 'I' + VIN.slice(4), VIN.slice(0, 4) + '-' + VIN.slice(4), VIN.replace('M', 'ß')]) {
    assert.equal(validateVin(sanitizeVinInput(invalid)).status, 'error');
    assert.equal(calculateCheckDigit(invalid), null);
  }
});

test('VIN inference accepts only one complete token', () => {
  assert.equal(extractVinFromFilename('camera_' + VIN.toLowerCase() + '_detail.jpeg'), VIN);
  assert.equal(extractVinFromFilename('AB' + VIN + '.jpg'), '');
  assert.equal(extractVinFromFilename(VIN + 'I.png'), '');
  assert.equal(extractVinFromFilename(VIN + '_' + VIN + '.png'), '');
  assert.equal(extractVinFromFilename('photograph.png'), '');
});

test('supported MIME wins over filename; strict fallback for unnamed MIME', () => {
  assert.equal(getImageExtension(makeItem('unsafe.bin').file), 'png');
  assert.equal(getImageExtension(makeItem('photo.JPEG', VIN, '').file), 'jpg');
  assert.equal(getImageExtension(makeItem('photo.jpg', VIN, 'image/svg+xml').file), null);
  assert.equal(getImageExtension(makeItem('photo.gif', VIN, '').file), null);
});

test('ZIPs have one actual download each, safe paths and duplicate filenames', async () => {
  const clicks: string[] = [];
  const previousDocument = globalThis.document;
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    createElement: () => ({
      download: '',
      click() { clicks.push(this.download); },
      remove() {},
    }),
    body: { appendChild() {} },
  } });
  // Avoid keeping Node's event loop alive for the browser's delayed cleanup.
  const originalTimeout = globalThis.setTimeout;
  globalThis.setTimeout = ((callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => {
    const timer = originalTimeout(callback, delay, ...args);
    if (delay === 60000) timer.unref();
    return timer;
  }) as typeof setTimeout;
  const inputs = [makeItem('one.png', VIN, 'image/png', 'A'), makeItem('same-vin.png', VIN, 'image/png', 'B')];
  try {
    const result = await packSingleVinZip(inputs[0]);
    assert.deepEqual(clicks, [VIN + '.zip']);
    const zip = await JSZip.loadAsync(await result.blob.arrayBuffer());
    assert.equal(await zip.file(VIN + '/' + VIN + '.png')?.async('string'), 'A');
    URL.revokeObjectURL(result.url);
    const individual = await packMultipleVinZipsIndividually(inputs);
    assert.deepEqual(individual.map(result => result.filename), [VIN + '.zip', VIN + '_2.zip']);
    assert.equal(clicks.length, 3);
    for (const result of individual) URL.revokeObjectURL(result.url);
    const progress: number[] = [];
    const consolidated = await packAllVinsIntoConsolidatedZip(inputs, 'test.zip', percent => progress.push(percent));
    const grouped = await JSZip.loadAsync(await consolidated.blob.arrayBuffer());
    assert.equal(await grouped.file(VIN + '/' + VIN + '.png')?.async('string'), 'A');
    assert.equal(await grouped.file(VIN + '/' + VIN + '_2.png')?.async('string'), 'B');
    assert.ok(progress.every((p, i) => i === 0 || progress[i-1] <= p), 'progress never regresses');
    assert.equal(progress.at(-1), 100);
    URL.revokeObjectURL(consolidated.url);
    assert.equal(clicks.length, 4);
    await assert.rejects(packSingleVinZip(makeItem('x.png', '../escape')), /VIN/);
    await assert.rejects(packSingleVinZip(makeItem('a.svg', VIN, 'image/svg+xml')), /JPG/);
    await assert.rejects(packAllVinsIntoConsolidatedZip([]), /没有/);
    assert.equal(clicks.length, 4, 'rejected input never downloads');
  } finally {
    globalThis.setTimeout = originalTimeout;
    if (previousDocument) Object.defineProperty(globalThis, 'document', { configurable: true, value: previousDocument });
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
