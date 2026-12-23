import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { openSlots, SLOTS } from '../src/lib/nativeStorage.js';
import { isNative, nativePhoto, shareText } from '../src/lib/native.js';

const camera = vi.hoisted(() => ({ takePhoto: vi.fn(), chooseFromGallery: vi.fn() }));
const share = vi.hoisted(() => vi.fn());
const writeFile = vi.hoisted(() => vi.fn(async () => ({ uri: 'file:///cache/fuel.json' })));
const rmdir = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@capacitor/camera', () => ({ Camera: camera }));
vi.mock('@capacitor/share', () => ({ Share: { share } }));
vi.mock('@capacitor/filesystem', () => ({ Filesystem: { writeFile, rmdir }, Directory: { Cache: 'CACHE' }, Encoding: { UTF8: 'utf8' } }));

/** In-memory stand-in for the phone's Documents folder. */
function fakeFs(files = {}) {
  return {
    files,
    read: async (n) => (n in files ? files[n] : null),
    write: async (n, text) => void (files[n] = text),
    remove: async (n) => void delete files[n]
  };
}

describe('native storage', () => {
  it('starts empty, then loads back what was saved', async () => {
    const fs = fakeFs();
    const first = await openSlots(fs);
    expect(first.data).toBe(null);
    expect(await first.save({ v: 1, n: 1 })).toBe(true);
    expect((await openSlots(fs)).data).toEqual({ v: 1, n: 1 });
  });

  it('keeps the newest save across relaunches', async () => {
    const fs = fakeFs();
    for (let n = 1; n <= 5; n++) {
      const s = await openSlots(fs);
      expect(s.data).toEqual(n === 1 ? null : { n: n - 1 });
      await s.save({ n });
    }
    expect((await openSlots(fs)).data).toEqual({ n: 5 });
  });

  it('falls back to the previous save when the newest file was cut off mid-write', async () => {
    const fs = fakeFs();
    const s = await openSlots(fs);
    await s.save({ n: 1 });
    await s.save({ n: 2 });
    const newest = SLOTS.find((f) => fs.files[f].includes('"n":2'));
    fs.files[newest] = fs.files[newest].slice(0, 8);
    const again = await openSlots(fs);
    expect(again.data).toEqual({ n: 1 });
    // The next save must replace the damaged file, not the only good one.
    await again.save({ n: 3 });
    expect(Object.values(fs.files).some((t) => t.includes('"n":1'))).toBe(true);
    expect((await openSlots(fs)).data).toEqual({ n: 3 });
  });

  it('refuses to open, and touches nothing, when files exist but none can be read', async () => {
    const files = { [SLOTS[0]]: 'garbage' };
    await expect(openSlots(fakeFs(files))).rejects.toThrow();
    expect(files).toEqual({ [SLOTS[0]]: 'garbage' });
    const locked = { ...fakeFs(), read: async () => { throw new Error('locked'); } };
    await expect(openSlots(locked)).rejects.toThrow();
  });

  it('writes one at a time and skips to the latest when saves pile up', async () => {
    const fs = fakeFs();
    let active = 0;
    let most = 0;
    const write = fs.write;
    let writes = 0;
    fs.write = async (n, text) => {
      writes++;
      most = Math.max(most, ++active);
      await new Promise((r) => setTimeout(r, 5));
      await write(n, text);
      active--;
    };
    const s = await openSlots(fs);
    await Promise.all([1, 2, 3, 4].map((n) => s.save({ n })));
    expect(most).toBe(1);
    expect(writes).toBeLessThan(4);
    expect((await openSlots(fs)).data).toEqual({ n: 4 });
  });

  it('reports a failed write and keeps the last good save', async () => {
    const fs = fakeFs();
    const s = await openSlots(fs);
    await s.save({ n: 1 });
    const write = fs.write;
    fs.write = async () => { throw new Error('disk full'); };
    expect(await s.save({ n: 2 })).toBe(false);
    fs.write = write;
    expect((await openSlots(fs)).data).toEqual({ n: 1 });
    expect(await s.save({ n: 3 })).toBe(true);
    expect((await openSlots(fs)).data).toEqual({ n: 3 });
  });

  it('clear removes the data, even with a save still running', async () => {
    const fs = fakeFs();
    const s = await openSlots(fs);
    await s.save({ n: 1 });
    s.save({ n: 2 });
    await s.clear();
    expect(fs.files).toEqual({});
  });
});

describe('native helpers', () => {
  afterEach(() => vi.unstubAllGlobals());
  beforeEach(() => vi.clearAllMocks());

  it('is off in a browser and on inside the app', () => {
    expect(isNative()).toBe(false);
    vi.stubGlobal('Capacitor', { isNativePlatform: () => true });
    expect(isNative()).toBe(true);
  });

  it('returns the chosen photo as a blob', async () => {
    const blob = new Blob(['x']);
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, blob: async () => blob })));
    camera.takePhoto.mockResolvedValue({ webPath: 'capacitor://localhost/_capacitor_file_/a.jpg' });
    expect(await nativePhoto('camera')).toBe(blob);
    camera.chooseFromGallery.mockResolvedValue({ results: [{ webPath: 'capacitor://localhost/_capacitor_file_/b.jpg' }] });
    expect(await nativePhoto('library')).toBe(blob);
    camera.chooseFromGallery.mockResolvedValue({ results: [] });
    expect(await nativePhoto('library')).toBe(null);
  });

  it('treats cancelling as no photo, and names a refused camera', async () => {
    camera.takePhoto.mockRejectedValue({ code: 'OS-PLUG-CAMR-0006' });
    expect(await nativePhoto('camera')).toBe(null);
    camera.chooseFromGallery.mockRejectedValue({ code: 'OS-PLUG-CAMR-0020' });
    expect(await nativePhoto('library')).toBe(null);
    camera.takePhoto.mockRejectedValue({ code: 'OS-PLUG-CAMR-0003' });
    await expect(nativePhoto('camera')).rejects.toMatchObject({ code: 'camera_denied' });
  });

  it('shares a file, and closing the share sheet is not an error', async () => {
    share.mockResolvedValue({});
    await shareText('fuel.json', '{}');
    expect(share).toHaveBeenCalledWith({ title: 'fuel.json', files: ['file:///cache/fuel.json'] });
    share.mockRejectedValue(new Error('Share canceled'));
    await shareText('fuel.json', '{}');
    share.mockRejectedValue(new Error('boom'));
    await expect(shareText('fuel.json', '{}')).rejects.toThrow('boom');
  });

  it('leaves no copy of the backup behind, however sharing ends', async () => {
    const shared = { path: 'exports', directory: 'CACHE', recursive: true };
    for (const end of [() => Promise.resolve({}), () => Promise.reject(new Error('Share canceled')), () => Promise.reject(new Error('boom'))]) {
      rmdir.mockClear();
      share.mockImplementation(async () => {
        expect(rmdir).not.toHaveBeenCalled(); // still there while the share sheet is open
        return end();
      });
      await shareText('fuel.json', '{}').catch(() => {});
      expect(writeFile).toHaveBeenLastCalledWith(expect.objectContaining({ path: 'exports/fuel.json', directory: 'CACHE' }));
      expect(rmdir).toHaveBeenCalledWith(shared);
    }
  });
});
