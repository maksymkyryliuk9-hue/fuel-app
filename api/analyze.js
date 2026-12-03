// Meal photo → itemised nutrition estimate, using Claude vision with structured JSON output.
// Needs ANTHROPIC_API_KEY in the Vercel project's environment variables.
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { checkAccess, method } from './_shared.js';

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
Write the title, item names and notes in {LANG}.
{STORES}`;

// Irish supermarkets the app's catalogue covers. The user's own store goes first.
export const STORES = { lidl: 'Lidl Ireland', tesco: 'Tesco Ireland', dunnes: 'Dunnes Stores', aldi: 'Aldi Ireland', supervalu: 'SuperValu' };

/** Prompt text telling the model which shops the food most likely came from, and which products the user buys. */
export function storeContext(store, recent) {
  const first = STORES[store];
  const names = first ? [first, ...Object.values(STORES).filter((n) => n !== first)] : Object.values(STORES);
  let s =
    `The user buys groceries at these Irish supermarkets: ${names.join(', ')}.` +
    (first ? ` They mostly shop at ${first}.` : '') +
    ' When an item looks packaged or store-bought (bread, wraps, yoghurt, cheese, sausages, ready meals, sauces, drinks), base its values on the typical own-brand or common branded version sold at those stores rather than a generic average.';
  const lines = (Array.isArray(recent) ? recent : [])
    .slice(0, 12)
    .map((p) => {
      const n = p?.per100;
      if (!p?.name || !n || ![n.kcal, n.p, n.c, n.f].every(Number.isFinite)) return null;
      return `- ${clip(p.name, 60)}${p.brand ? ` (${clip(p.brand, 30)})` : ''}: per 100 g ${n.kcal} kcal, ${n.p} g protein, ${n.c} g carbs, ${n.f} g fat`;
    })
    .filter(Boolean);
  if (lines.length) s += `\nProducts the user recently bought (label values). If one of these matches something in the photo, use its values:\n${lines.join('\n')}`;
  return s;
}

const clip = (v, n) => String(v).replace(/[\r\n]+/g, ' ').trim().slice(0, n);

let client;
function getClient() {
  // Trim stray spaces or line breaks that often sneak in when a key is pasted into a dashboard.
  client ||= new Anthropic({ apiKey: (process.env.ANTHROPIC_API_KEY || '').trim() });
  return client;
}

export function createHandler(clientFactory = getClient) {
  return async function handler(req, res) {
    if (!method(req, res, 'POST') || !checkAccess(req, res)) return;
    if (!process.env.ANTHROPIC_API_KEY?.trim() && clientFactory === getClient) return res.status(503).json({ error: 'not_configured' });

    const image = typeof req.body?.image === 'string' ? req.body.image : '';
    const lang = req.body?.lang === 'ru' ? 'Russian' : 'English';
    const clarify = typeof req.body?.clarify === 'string' ? clip(req.body.clarify, 600) : '';
    const previous = summarise(req.body?.previous);
    if (!image || image.length > MAX_B64 || !/^[A-Za-z0-9+/=]+$/.test(image.slice(0, 200))) {
      return res.status(400).json({ error: 'bad_image' });
    }

    try {
      const response = await clientFactory().beta.messages.create({
        model: 'claude-opus-5-5',
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'medium', format: betaZodOutputFormat(Estimate) },
        system: SYSTEM.replace('{LANG}', lang).replace('{STORES}', storeContext(req.body?.store, req.body?.recent)),
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image } },
              { type: 'text', text: clarify ? clarifyPrompt(clarify, previous) : 'Estimate the nutrition of this meal.' }
            ]
          }
        ]
      });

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
