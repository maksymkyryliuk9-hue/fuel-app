// The iOS app keeps its data in files in the app's Documents folder: that folder is part of the phone's
// backups, and iOS never clears it to free space the way it can clear a web view's localStorage.
//
// Saves alternate between two files, each stamped with a rising number. If the app is killed mid-write,
// only the older copy is damaged and the previous save still loads.
export const SLOTS = ['fuel-a.json', 'fuel-b.json'];

function parse(text) {
  try {
    const x = JSON.parse(text);
    return Number.isInteger(x?.seq) && x.data && typeof x.data === 'object' ? x : null;
  } catch {
    return null;
  }
}

/**
 * fs: { read(name) -> text, or null when there is no such file; write(name, text); remove(name) }.
 * Throws when files exist but none can be read, so the caller never saves over data it couldn't see.
 */
export async function openSlots(fs) {
  let found = false;
  let newest = null;
  for (const [i, name] of SLOTS.entries()) {
    let slot = null;
    try {
      const text = await fs.read(name);
      if (text === null) continue;
      slot = parse(text);
    } catch {
      // Unreadable: counts as found, below.
    }
    found = true;
    if (slot && (!newest || slot.seq > newest.seq)) newest = { ...slot, i };
  }
  if (found && !newest) throw new Error('saved data could not be read');

  let seq = newest?.seq ?? 0;
  let next = newest ? 1 - newest.i : 0;
  let queue = Promise.resolve();
  let waiting = null; // the latest data not yet being written

  return {
    data: newest?.data ?? null,

    /** Resolves to true once this data, or a newer save that replaced it, is on disk. */
    save(data) {
      if (waiting) {
        waiting.data = data;
        return waiting.done;
      }
      const job = { data };
      waiting = job;
      job.done = queue.then(async () => {
        if (waiting === job) waiting = null;
        try {
          await fs.write(SLOTS[next], JSON.stringify({ seq: seq + 1, data: job.data }));
          seq++;
          next = 1 - next;
          return true;
        } catch {
          return false;
        }
      });
      queue = job.done;
      return job.done;
    },

    clear() {
      waiting = null;
      queue = queue.then(async () => {
        for (const name of SLOTS) await fs.remove(name).catch(() => {});
      });
      return queue;
    }
  };
}

/** The app's Documents folder, through the Filesystem plugin. */
export async function documents() {
  const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
  const directory = Directory.Documents;
  return {
    async read(path) {
      try {
        return (await Filesystem.readFile({ path, directory, encoding: Encoding.UTF8 })).data;
      } catch (e) {
        if (e?.code === 'OS-PLUG-FILE-0008') return null; // no such file
        throw e;
      }
    },
    write: (path, data) => Filesystem.writeFile({ path, data, directory, encoding: Encoding.UTF8 }),
    remove: (path) => Filesystem.deleteFile({ path, directory })
  };
}
