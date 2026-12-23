import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { normaliseGtin, checkDigitOk, expandUpcE } from '../src/lib/gtin.js';
import catalogue from '../api/catalogue.js';
import { _resetMemory } from '../api/_shared.js';
import { startScan, decodeImage } from '../src/lib/barcode.js';

function mockRes() {
  const r = { code: 0, body: null, headers: {} };
  r.status = (c) => ((r.code = c), r);
  r.json = (o) => ((r.body = o), r);
  r.setHeader = (k, v) => (r.headers[k] = v);
  r.end = () => r;
  return r;
}
const req = (barcode) => ({ method: 'GET', headers: { 'x-device-id': 'device-bbbbbbbbbbbbbbbb' }, query: { barcode } });

describe('GTIN codes', () => {
  it('accepts valid EAN-13, EAN-8 and UPC-A, padding UPC-A to 13 digits', () => {
    expect(normaliseGtin('5449000000996')).toBe('5449000000996');
    expect(normaliseGtin('5449 0000-00996')).toBe('5449000000996');
    expect(normaliseGtin('96385074')).toBe('96385074');
    expect(normaliseGtin('036000291452')).toBe('0036000291452');
    expect(normaliseGtin('05449000000996')).toBe('5449000000996');
  });
  it('rejects bad check digits, letters and odd lengths', () => {
    expect(normaliseGtin('5449000000997')).toBe('');
    expect(normaliseGtin('54490000009x6')).toBe('');
    expect(normaliseGtin('12345')).toBe('');
    expect(normaliseGtin('')).toBe('');
    expect(checkDigitOk('4006381333931')).toBe(true);
  });
  it('expands UPC-E to UPC-A', () => {
    expect(expandUpcE('04252614')).toBe('042100005264');
    expect(normaliseGtin('04252614', 'upc_e')).toBe('0042100005264');
    expect(normaliseGtin('04252614')).toBe('0042100005264');
  });
});

describe('barcode lookup endpoint', () => {
  beforeEach(() => _resetMemory());
  afterEach(() => vi.unstubAllGlobals());

  it('returns the product with nutrition per 100 g', async () => {
    const seen = [];
    vi.stubGlobal('fetch', async (url) => {
      seen.push(String(url));
      return new Response(JSON.stringify({ status: 1, product: { code: '5449000000996', product_name: 'Coca-Cola', brands: 'Coca-Cola', quantity: '330 ml', nutriments: { 'energy-kcal_100g': 42, proteins_100g: 0, carbohydrates_100g: 10.6, fat_100g: 0 } } }), { status: 200 });
    });
    const res = mockRes();
    await catalogue(req('5449000000996'), res);
    expect(res.code).toBe(200);
    expect(res.body.product).toMatchObject({ code: '5449000000996', name: 'Coca-Cola', liquid: true, per100: { kcal: 42, c: 10.6 } });
    expect(seen[0]).toContain('/api/v2/product/5449000000996');
    expect(res.headers['Cache-Control']).toContain('s-maxage=86400');
  });

  it('answers 404 when Open Food Facts does not know the code', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ status: 0, status_verbose: 'product not found' }), { status: 404 }));
    const res = mockRes();
    await catalogue(req('4006381333931'), res);
    expect(res.code).toBe(404);
    expect(res.body).toEqual({ error: 'not_found', code: '4006381333931' });
  });

  it('says when a product is listed but has no nutrition values', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ status: 1, product: { code: '4006381333931', product_name: 'Pen', nutriments: {} } }), { status: 200 }));
    const res = mockRes();
    await catalogue(req('4006381333931'), res);
    expect(res.code).toBe(404);
    expect(res.body).toEqual({ error: 'no_nutrition', code: '4006381333931' });
  });

  it('rejects an invalid code without calling out', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    const res = mockRes();
    await catalogue(req('123'), res);
    expect(res.code).toBe(400);
    expect(res.body.error).toBe('bad_barcode');
    expect(f).not.toHaveBeenCalled();
  });

  it('reports the database being down as 502, not as not-found', async () => {
    vi.stubGlobal('fetch', async () => new Response('busy', { status: 503 }));
    const res = mockRes();
    await catalogue(req('5449000000996'), res);
    expect(res.code).toBe(502);
  });
});

describe('camera scanning', () => {
  const track = { stop: vi.fn() };
  const video = () => ({ setAttribute() {}, play: async () => {}, readyState: 0, srcObject: null });
  let getUserMedia;
  beforeEach(() => {
    track.stop.mockClear();
    getUserMedia = vi.fn(async () => ({ getTracks: () => [track] }));
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: (...a) => getUserMedia(...a) } });
    vi.stubGlobal('BarcodeDetector', class {
      static getSupportedFormats = async () => ['ean_13'];
      detect = async () => [];
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('stops when told to', async () => {
    const ctrl = new AbortController();
    await startScan(video(), () => {}, ctrl.signal);
    expect(track.stop).not.toHaveBeenCalled();
    ctrl.abort();
    expect(track.stop).toHaveBeenCalledTimes(1);
  });

  it('switches off a camera that only starts after the scanner was left', async () => {
    const ctrl = new AbortController();
    let allow;
    getUserMedia = () => new Promise((resolve) => (allow = () => resolve({ getTracks: () => [track] })));
    const v = video();
    const started = startScan(v, () => {}, ctrl.signal);
    await vi.waitFor(() => expect(allow).toBeTypeOf('function'));
    ctrl.abort();
    allow();
    await expect(started).rejects.toMatchObject({ name: 'AbortError' });
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(v.srcObject).toBeNull();
  });

  it('tells a file that is not a picture apart from a photo without a barcode', async () => {
    vi.stubGlobal('createImageBitmap', async () => { throw new DOMException('no', 'InvalidStateError'); });
    await expect(decodeImage({})).rejects.toMatchObject({ code: 'bad_image' });
    vi.stubGlobal('createImageBitmap', async () => ({ close() {} }));
    await expect(decodeImage({})).resolves.toBe('');
  });
});
