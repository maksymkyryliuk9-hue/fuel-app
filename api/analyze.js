// Meal photo → itemised nutrition estimate, using Claude vision with structured JSON output.
// Needs ANTHROPIC_API_KEY in the Vercel project's environment variables.
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { cors, guard, method, recordUsage, refund, refundDevice, RULES } from './_shared.js';

export const config = { maxDuration: 60 };

// Vercel stops the function at 60 s and answers with an HTML error page the app cannot read.
// The model call gets whatever is left of this budget, so a slow reply ends as a clear
// "timeout" instead. Locally (scripts/serve.js) there is no limit, which is why slow scans
// only failed on the deployed site.
const BUDGET_MS = 52_000;
const RETRY_MIN_MS = 20_000; // retry a failed call only if this much time is left

const MAX_B64 = 4_000_000; // ~3 MB image; the app sends ~200–400 KB

const Estimate = z.object({
  title: z.string().describe('Short name for the whole meal, e.g. "Chicken, rice & broccoli"'),
  confidence: z.number().describe('0 to 1: how sure you are about the overall calorie estimate'),
  items: z.array(
    z.object({
      name: z.string(),
      grams: z.number().describe('Estimated edible weight as served (cooked weight for cooked foods)'),
      kcal: z.number(),
      protein: z.number(),
      carbs: z.number(),
      fat: z.number(),
      matched: z.string().describe("If this item matches one of the user's usual products or past corrections, a short label naming it with the amount used, e.g. \"Lidl Deluxe Ribeye ~230 g\". Otherwise empty.")
    })
  ),
  notes: z.string().describe('One short sentence on the biggest source of uncertainty, or empty')
});

const SYSTEM = `You estimate nutrition from meal photos for a calorie-tracking app used in Ireland.
Identify each distinct food or drink on the plate. Estimate the portion in grams from visual cues (a dinner plate is about 26 cm, a fork about 19 cm, a mug about 300 ml). Use typical Irish and UK supermarket and home-cooking values; assume cooked weights for cooked foods and include visible oil, butter and sauces.
Give kcal, protein, carbs and fat for each item as served. Keep item names short.
If the photo shows no food, return an empty items list, confidence 0 and say so in notes.
Write the title, item names and notes in {LANG}.
{STORES}`;

// Irish supermarkets the app's catalogue covers. The user's own store goes first.
export const STORES = { lidl: 'Lidl Ireland', tesco: 'Tesco Ireland', dunnes: 'Dunnes Stores', aldi: 'Aldi Ireland', supervalu: 'SuperValu' };

/** Prompt text telling the model which shops the food most likely came from. */
export function storeContext(store) {
  const first = STORES[store];
  const names = first ? [first, ...Object.values(STORES).filter((n) => n !== first)] : Object.values(STORES);
  return (
    `The user buys groceries at these Irish supermarkets: ${names.join(', ')}.` +
    (first ? ` They mostly shop at ${first}.` : '') +
    ' When an item looks packaged or store-bought (bread, wraps, yoghurt, cheese, sausages, ready meals, sauces, drinks), base its values on the typical own-brand or common branded version sold at those stores rather than a generic average.'
  );
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : null);

/** The user's food memory (built on their device from their log) as prompt text. Past corrections come first and outrank habits. */
export function memoryContext(memory) {
  const corrections = (Array.isArray(memory?.corrections) ? memory.corrections : [])
    .slice(0, 15)
    .map((c) => {
      if (!c?.title) return null;
      const title = `"${clip(c.title, 60)}"`;
      const guess = c.guess ? ` you guessed ${clip(c.guess, 200)};` : '';
      const parts = [];
      if (c.note) parts.push(`the user said it was actually: ${clip(c.note, 400)}`);
      const portion = num(c.portion);
      if (portion && portion > 0 && portion <= 10) parts.push(`the user logged ${portion}x the portion you estimated`);
      return parts.length ? `- ${title}:${guess} ${parts.join('; ')}` : null;
    })
    .filter(Boolean);
  const usual = (Array.isArray(memory?.usual) ? memory.usual : [])
    .slice(0, 30)
    .map((u) => {
      const n = u?.per100;
      const v = n && [n.kcal, n.p, n.c, n.f].map(num);
      if (!u?.name || !v || v.some((x) => x === null)) return null;
      const unit = u.unit === 'ml' ? 'ml' : 'g';
      const where = [u.brand, u.store].filter(Boolean).map((x) => clip(x, 30)).join(', ');
      const count = num(u.count);
      const typical = num(u.typical);
      return (
        `- ${clip(u.name, 60)}${where ? ` (${where})` : ''}: ` +
        (count ? `picked ${Math.round(count)}x, ` : '') +
        (typical ? `usually ~${typical} ${unit}, ` : '') +
        `per 100 ${unit} ${v[0]} kcal, ${v[1]} g protein, ${v[2]} g carbs, ${v[3]} g fat`
      );
    })
    .filter(Boolean);
  if (!corrections.length && !usual.length) return '';
  let s = "\nFOOD MEMORY: this user's own history. Use it to recognise what they usually eat.";
  if (corrections.length) {
    s +=
      "\nPast corrections (most important; these outrank everything below). If the photo shows a similar meal, assume the same foods, products, amounts and cooking fats the user described, unless the photo clearly shows otherwise:\n" +
      corrections.join('\n');
  }
  if (usual.length) {
    s +=
      '\nUsual products, most picked first, with label values. If something in the photo looks like one of these, use its label values and start from its usual amount, adjusting for what the photo shows. If several match (e.g. steaks from different shops), pick the one picked most often unless the photo points to another:\n' +
      usual.join('\n');
  }
  s += '\nFor each item that you based on this memory, fill in matched; leave matched empty for everything else.';
  return s;
}

const clip = (v, n) => String(v).replace(/[\r\n]+/g, ' ').trim().slice(0, n);

/** Error text for the logs. Some runtimes quote a malformed header, and with it the API key. */
function safe(text) {
  const key = (process.env.ANTHROPIC_API_KEY || '').trim();
  const s = String(text ?? '');
  return (key ? s.split(key).join('[key]') : s).replace(/sk-ant-[\w-]+/g, '[key]');
}

let client;
function getClient() {
  // Trim stray spaces or line breaks that often sneak in when a key is pasted into a dashboard.
  // No automatic retries: the SDK's default (2 retries, 10 min timeout) can outlast the function.
  client ||= new Anthropic({ apiKey: (process.env.ANTHROPIC_API_KEY || '').trim(), maxRetries: 0 });
  return client;
}

export function createHandler(clientFactory = getClient) {
  return async function handler(req, res) {
    if (cors(req, res) || !method(req, res, 'POST')) return;
    if (!process.env.ANTHROPIC_API_KEY?.trim() && clientFactory === getClient) {
      console.error('scan unavailable: ANTHROPIC_API_KEY is not set');
      return res.status(503).json({ error: 'not_configured' });
    }

    // Check the photo before the rate limit, so a bad upload doesn't use up one of the day's scans.
    const image = typeof req.body?.image === 'string' ? req.body.image : '';
    const lang = req.body?.lang === 'ru' ? 'Russian' : 'English';
    const clarify = typeof req.body?.clarify === 'string' ? clip(req.body.clarify, 600) : '';
    const previous = summarise(req.body?.previous);
    if (!image || image.length > MAX_B64 || !/^[A-Za-z0-9+/=]+$/.test(image.slice(0, 200))) {
      return res.status(400).json({ error: 'bad_image' });
    }
    if (!(await guard(req, res, RULES.scan))) return;

    const started = Date.now();
    try {
      const params = {
        model: 'claude-opus-5-5',
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        // Low effort keeps a scan well inside the time limit; the longer prompt (stores, food memory)
        // made medium-effort replies run past it.
        output_config: { effort: 'low', format: betaZodOutputFormat(Estimate) },
        system: SYSTEM.replace('{LANG}', lang).replace('{STORES}', storeContext(req.body?.store) + memoryContext(req.body?.memory)),
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image } },
              { type: 'text', text: clarify ? clarifyPrompt(clarify, previous) : 'Estimate the nutrition of this meal.' }
            ]
          }
        ]
      };
      const response = await createWithin(clientFactory(), params, started);

      // Token counts per scan feed the daily usage totals (see /api/usage), which set the subscription price.
      await recordUsage({ model: response.model, usage: response.usage, stop: response.stop_reason, ms: Date.now() - started, owner: req.owner });

      // Check why the model stopped before reading the JSON: a refusal or a cut-off reply has none.
      if (response.stop_reason === 'refusal') return res.status(422).json({ error: 'refused' });
      const unreadable = async (why) => {
        console.error('unreadable estimate:', why);
        await refundDevice(req);
        return res.status(502).json({ error: 'unreadable' });
      };
      if (response.stop_reason !== 'end_turn') return unreadable(`stopped by ${response.stop_reason}`);
      const text = response.content.find((b) => b.type === 'text')?.text ?? '';
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        return unreadable('not JSON');
      }
      const checked = Estimate.safeParse(json);
      if (!checked.success) return unreadable('unexpected fields');
      const out = checked.data;

      const items = out.items
        .map((i) => ({ name: i.name, grams: pos(i.grams), kcal: pos(i.kcal), protein: pos(i.protein), carbs: pos(i.carbs), fat: pos(i.fat), matched: clip(i.matched || '', 80) }))
        .filter((i) => i.kcal > 0 || i.grams > 0);
      if (!items.length) return res.status(422).json({ error: 'no_food', notes: out.notes });
      const total = items.reduce(
        (a, i) => ({ kcal: a.kcal + i.kcal, protein: a.protein + i.protein, carbs: a.carbs + i.carbs, fat: a.fat + i.fat }),
        { kcal: 0, protein: 0, carbs: 0, fat: 0 }
      );
      return res.status(200).json({
        title: out.title,
        confidence: Math.max(0, Math.min(1, out.confidence)),
        items,
        total,
        notes: out.notes
      });
    } catch (e) {
      // Log the API's own error type and message (never the key) so Vercel's logs show the cause.
      // The reply carries only a code: account details are for the owner, not for everyone who scans.
      // The photo never got analysed, so the scan shouldn't count against today's limit.
      await refund(req);
      if (e instanceof Anthropic.APIConnectionTimeoutError) {
        console.error('anthropic timeout after', Date.now() - started, 'ms');
        return res.status(504).json({ error: 'timeout' });
      }
      if (e instanceof Anthropic.APIError) console.error('anthropic', e.status, e.error?.error?.type, safe(e.error?.error?.message || e.message));
      else console.error('scan failed', safe(e?.message || e));
      const detail = String(e?.error?.error?.message || '');
      if (e instanceof Anthropic.AuthenticationError) return res.status(503).json({ error: 'bad_key' });
      if (e instanceof Anthropic.PermissionDeniedError) return res.status(503).json({ error: 'bad_key' });
      if (e instanceof Anthropic.RateLimitError) return res.status(429).json({ error: 'busy' });
      if (e instanceof Anthropic.BadRequestError && /credit|billing|balance/i.test(detail)) return res.status(402).json({ error: 'no_credit' });
      if (e instanceof Anthropic.BadRequestError) return res.status(400).json({ error: 'bad_image' });
      if (e instanceof Anthropic.APIError) return res.status(502).json({ error: 'model_error' });
      return res.status(500).json({ error: 'server_error' });
    }
  };
}

/** One model call inside the time budget, with one retry for a quick transient failure (overloaded, 5xx, dropped connection). */
async function createWithin(client, params, started) {
  for (let attempt = 0; ; attempt++) {
    const left = BUDGET_MS - (Date.now() - started);
    try {
      return await client.beta.messages.create(params, { timeout: Math.max(1000, left), maxRetries: 0 });
    } catch (e) {
      const transient =
        e instanceof Anthropic.InternalServerError || (e instanceof Anthropic.APIConnectionError && !(e instanceof Anthropic.APIConnectionTimeoutError));
      if (!transient || attempt > 0 || BUDGET_MS - (Date.now() - started) < RETRY_MIN_MS) throw e;
    }
  }
}

/** One line per item of the earlier estimate, so a clarification corrects it rather than starting blind. */
function summarise(prev) {
  if (!prev || !Array.isArray(prev.items)) return '';
  return prev.items
    .slice(0, 20)
    .map((i) => (i?.name ? `- ${clip(i.name, 60)}: ~${pos(i.grams)} g, ${pos(i.kcal)} kcal` : null))
    .filter(Boolean)
    .join('\n');
}

export function clarifyPrompt(clarify, previous) {
  return (
    (previous ? `Your earlier estimate for this meal was:\n${previous}\n\n` : '') +
    `The user says this is what was actually in the meal and how it was cooked:\n<user_note>${clarify}</user_note>\n\n` +
    "Re-estimate the nutrition. Treat the user's note as the truth about which foods, products, brands, stores, amounts and cooking fats were used; use the photo for anything the note does not cover (mainly portion sizes). Say briefly in notes what you changed."
  );
}

const pos = (v) => (Number.isFinite(v) && v > 0 ? Math.round(v * 10) / 10 : 0);

export default createHandler();
