// Meal photo → itemised nutrition estimate, using Claude vision with structured JSON output.
// Needs ANTHROPIC_API_KEY in the Vercel project's environment variables.
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { cors, guard, method, recordUsage, refund, RULES } from './_shared.js';

export const config = { maxDuration: 60 };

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
      fat: z.number()
    })
  ),
  notes: z.string().describe('One short sentence on the biggest source of uncertainty, or empty')
});

const SYSTEM = `You estimate nutrition from meal photos for a calorie-tracking app used in Ireland.
Identify each distinct food or drink on the plate. Estimate the portion in grams from visual cues (a dinner plate is about 26 cm, a fork about 19 cm, a mug about 300 ml). Use typical Irish and UK supermarket and home-cooking values; assume cooked weights for cooked foods and include visible oil, butter and sauces.
Give kcal, protein, carbs and fat for each item as served. Keep item names short.
If the photo shows no food, return an empty items list, confidence 0 and say so in notes.
Write the title, item names and notes in {LANG}.`;

let client;
function getClient() {
  // Trim stray spaces or line breaks that often sneak in when a key is pasted into a dashboard.
  client ||= new Anthropic({ apiKey: (process.env.ANTHROPIC_API_KEY || '').trim() });
  return client;
}

export function createHandler(clientFactory = getClient) {
  return async function handler(req, res) {
    if (cors(req, res) || !method(req, res, 'POST')) return;
    if (!process.env.ANTHROPIC_API_KEY?.trim() && clientFactory === getClient) return res.status(503).json({ error: 'not_configured' });

    // Check the photo before the rate limit, so a bad upload doesn't use up one of the day's scans.
    const image = typeof req.body?.image === 'string' ? req.body.image : '';
    const lang = req.body?.lang === 'ru' ? 'Russian' : 'English';
    if (!image || image.length > MAX_B64 || !/^[A-Za-z0-9+/=]+$/.test(image.slice(0, 200))) {
      return res.status(400).json({ error: 'bad_image' });
    }
    if (!(await guard(req, res, RULES.scan))) return;

    try {
      const started = Date.now();
      const response = await clientFactory().beta.messages.create({
        model: 'claude-opus-5-5',
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'medium', format: betaZodOutputFormat(Estimate) },
        system: SYSTEM.replace('{LANG}', lang),
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image } },
              { type: 'text', text: 'Estimate the nutrition of this meal.' }
            ]
          }
        ]
      });

      // Token counts per scan feed the daily usage totals (see /api/usage), which set the subscription price.
      await recordUsage({ model: response.model, usage: response.usage, stop: response.stop_reason, ms: Date.now() - started, owner: req.owner });

      // Check why the model stopped before reading the JSON: a refusal or a cut-off reply has none.
      if (response.stop_reason === 'refusal') return res.status(422).json({ error: 'refused' });
      if (response.stop_reason !== 'end_turn') return res.status(502).json({ error: 'unreadable' });
      const text = response.content.find((b) => b.type === 'text')?.text ?? '';
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        return res.status(502).json({ error: 'unreadable' });
      }
      const checked = Estimate.safeParse(json);
      if (!checked.success) return res.status(502).json({ error: 'unreadable' });
      const out = checked.data;

      const items = out.items
        .map((i) => ({ name: i.name, grams: pos(i.grams), kcal: pos(i.kcal), protein: pos(i.protein), carbs: pos(i.carbs), fat: pos(i.fat) }))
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
      if (e instanceof Anthropic.APIError) console.error('anthropic', e.status, e.error?.error?.type, e.error?.error?.message);
      const detail = String(e?.error?.error?.message || '').slice(0, 200);
      // The photo never got analysed, so the scan shouldn't count against today's limit.
      await refund(req);
      if (e instanceof Anthropic.AuthenticationError) return res.status(503).json({ error: 'bad_key', status: 401, detail });
      if (e instanceof Anthropic.PermissionDeniedError) return res.status(503).json({ error: 'bad_key', status: 403, detail });
      if (e instanceof Anthropic.RateLimitError) return res.status(429).json({ error: 'busy' });
      if (e instanceof Anthropic.BadRequestError && /credit|billing|balance/i.test(detail)) return res.status(402).json({ error: 'no_credit', detail });
      if (e instanceof Anthropic.BadRequestError) return res.status(400).json({ error: 'bad_image', detail });
      if (e instanceof Anthropic.APIError) return res.status(502).json({ error: 'model_error' });
      return res.status(500).json({ error: 'server_error' });
    }
  };
}

const pos = (v) => (Number.isFinite(v) && v > 0 ? Math.round(v * 10) / 10 : 0);

export default createHandler();
