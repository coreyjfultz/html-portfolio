// The dungeon master through the Claude API. Structured outputs keep every reply in shape;
// dm.js still checks each value against the rules before the engine sees it.
import Anthropic from '@anthropic-ai/sdk';
import { ClaudeDM } from '../public/js/dm.js';
import { THEMES, BOSSES, MONSTERS, STATS, CONDITIONS, LOOT } from '../public/js/data.js';

const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-6';
const S = { type: 'string' }, I = { type: 'integer' };
const obj = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const one = (...values) => ({ type: 'string', enum: values });
const orNull = (s) => ({ anyOf: [s, { type: 'null' }] });
const does = (name, props = {}) => obj({ do: one(name), ...props });

const effect = {
  anyOf: [
    does('damage', { who: S, dice: S, type: one('fire', 'cold', 'blunt', 'blade', 'pierce', 'poison', 'necrotic', 'radiant', 'psychic', 'force', 'thunder', 'acid') }),
    does('heal', { who: S, dice: S }),
    does('condition', { who: S, id: one(...Object.keys(CONDITIONS).filter((c) => !['marked', 'envenomed', 'raging'].includes(c))), rounds: I }),
    does('push', { who: S, tiles: I }),
    does('flee', { who: S }),
    does('item', { item: one(...Object.keys(LOOT).filter((k) => LOOT[k].use)) }),
    does('gold', { amount: I }),
    does('smash', { prop: S }),
    does('reveal'),
  ],
};
const outcome = obj({ say: S, effects: { type: 'array', items: effect } });
export const SCHEMAS = {
  floor: obj({
    title: S, theme: one(...Object.keys(THEMES)), intro: S,
    boss: obj({ kind: one(...Object.keys(BOSSES)), name: S, taunt: S }),
    rooms: { type: 'array', items: obj({ id: I, name: S, read: S, monsters: { type: 'array', items: one(...Object.keys(MONSTERS).filter((k) => MONSTERS[k].tags.length)) }, secret: S, npc: orNull(obj({ name: S, about: S })) }) },
  }),
  try: obj({ say: S, cost: one('action', 'free'), check: orNull(obj({ stat: one(...STATS), dc: I, why: S })), success: outcome, failure: outcome }),
  narrate: obj({ say: S }),
};
// Designing a floor is worth some thought. Rulings hold up a player's turn, so they stay quick.
const EFFORT = { floor: 'medium', try: 'low', narrate: 'low' };

export function apiDM(client = null) {
  if (!client) {
    if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) return null;
    client = new Anthropic();
  }
  return new ClaudeDM(async (kind, rules, scene, signal) => {
    let res;
    try {
      res = await client.beta.messages.create({
        model: MODEL,
        max_tokens: kind === 'floor' ? 16000 : 6000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default', // if a safety check declines a scene, another Claude model answers it
        system: [{ type: 'text', text: rules, cache_control: { type: 'ephemeral' } }],
        output_config: { effort: EFFORT[kind], format: { type: 'json_schema', schema: SCHEMAS[kind] } },
        messages: [{ role: 'user', content: scene }],
      }, { signal, maxRetries: 1 });
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw Object.assign(new Error('Claude API key was rejected'), { code: 'auth' });
      if (e instanceof Anthropic.RateLimitError) throw Object.assign(new Error('Claude API rate limit'), { code: 'rate_limited' });
      throw e;
    }
    if (res.stop_reason !== 'end_turn') throw new Error(`no usable reply: ${res.stop_reason}`);
    return JSON.parse(res.content.filter((b) => b.type === 'text').at(-1).text);
  });
}
