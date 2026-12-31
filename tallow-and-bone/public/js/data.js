// Everything a designer would want to tweak: classes, abilities, monsters, loot, themes.
// Mechanics follow the familiar d20 shape (attack vs AC, saves, advantage, action + bonus action).

export const STATS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
export const STAT_NAMES = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
export const MAX_HEROES = 8;
export const MAX_LEVEL = 7;
export const FLOORS = 3;
export const SPEED = 6;

export const COLORS = ['#e0523f', '#3f8fe0', '#f0c23c', '#46b36b', '#b06be0', '#f08a3c', '#4fc7c7', '#e37fb1'];

// cost: a = action, b = bonus action, f = free.
// kind: attack (d20 vs AC) · save (target rolls) · auto (always hits) · heal · buff · step (teleport)
// at:   foe · ally · self · tile · dir (a cone or line from the hero)
const A = (id, n, o) => ({ id, n, lv: 1, cost: 'a', rng: 1, uses: 0, ...o });

export const ABILITIES = Object.fromEntries([
  // Fighter
  A('longsword', 'Longsword', { kind: 'attack', at: 'foe', stat: 'str', dmg: '1d8', type: 'blade', basic: 1, text: 'A solid swing at an adjacent foe.' }),
  A('javelin', 'Throw javelin', { kind: 'attack', at: 'foe', rng: 6, stat: 'str', dmg: '1d6', type: 'pierce', basic: 1, text: 'For foes out of reach.' }),
  A('secondwind', 'Second wind', { kind: 'heal', at: 'self', cost: 'b', rng: 0, heal: '1d10', addLevel: 1, uses: 1, text: 'Catch your breath and recover.' }),
  A('shieldbash', 'Shield bash', { kind: 'save', at: 'foe', cost: 'b', stat: 'str', save: 'str', dmg: '1d4', type: 'blunt', push: 1, cond: { id: 'prone', n: 1 }, uses: 2, text: 'Shove a foe back a tile and knock it down.' }),
  A('surge', 'Action surge', { kind: 'buff', at: 'self', cost: 'f', rng: 0, lv: 2, uses: 1, surge: 1, text: 'Take one more action this turn.' }),
  A('whirl', 'Whirling steel', { kind: 'attack', at: 'self', rng: 0, lv: 3, stat: 'str', dmg: '2d6', type: 'blade', area: { s: 'burst', r: 1 }, foesOnly: 1, uses: 2, text: 'Strike every foe around you.' }),
  // Barbarian
  A('greataxe', 'Greataxe', { kind: 'attack', at: 'foe', stat: 'str', dmg: '1d12', type: 'blade', basic: 1, text: 'Heavy, simple, effective.' }),
  A('handaxe', 'Hurl handaxe', { kind: 'attack', at: 'foe', rng: 5, stat: 'str', dmg: '1d6', type: 'blade', basic: 1, text: 'A thrown axe for distant trouble.' }),
  A('rage', 'Rage', { kind: 'buff', at: 'self', cost: 'b', rng: 0, uses: 2, cond: { id: 'raging', n: 5 }, text: 'Half damage from weapons and +2 damage for 5 rounds.' }),
  A('reckless', 'Reckless swing', { kind: 'attack', at: 'foe', lv: 2, stat: 'str', dmg: '1d12', type: 'blade', adv: 1, selfCond: { id: 'exposed', n: 1 }, text: 'Attack with advantage, but foes have advantage on you until your next turn.' }),
  A('slam', 'Ground slam', { kind: 'save', at: 'self', rng: 0, lv: 3, stat: 'str', save: 'str', dmg: '2d8', half: 1, type: 'blunt', area: { s: 'burst', r: 1 }, foesOnly: 1, cond: { id: 'prone', n: 1 }, uses: 2, text: 'Knock down everything beside you.' }),
  // Rogue
  A('shortsword', 'Shortsword', { kind: 'attack', at: 'foe', stat: 'dex', dmg: '1d6', type: 'pierce', basic: 1, sneak: 1, text: 'Sneak attack adds dice when an ally is beside the foe or you have advantage.' }),
  A('shortbow', 'Shortbow', { kind: 'attack', at: 'foe', rng: 10, stat: 'dex', dmg: '1d6', type: 'pierce', basic: 1, sneak: 1, text: 'Sneak attack works from range too.' }),
  A('hide', 'Hide', { kind: 'buff', at: 'self', cost: 'b', rng: 0, cond: { id: 'hidden', n: 2 }, uses: 3, text: 'Foes lose track of you. Your next attack has advantage.' }),
  A('cunning', 'Cunning dash', { kind: 'buff', at: 'self', cost: 'b', rng: 0, lv: 2, move: 6, cond: { id: 'disengaged', n: 1 }, text: 'Move again, without drawing attacks.' }),
  A('venom', 'Envenom blade', { kind: 'buff', at: 'self', cost: 'b', rng: 0, lv: 3, uses: 2, cond: { id: 'envenomed', n: 3 }, text: 'Your next hit deals 3d6 more poison damage.' }),
  // Wizard
  A('firebolt', 'Fire bolt', { kind: 'attack', at: 'foe', rng: 10, stat: 'int', dmg: '1d10', noMod: 1, type: 'fire', basic: 1, text: 'A dart of flame.' }),
  A('missile', 'Magic missile', { kind: 'auto', at: 'foe', rng: 10, dmg: '3d4+3', type: 'force', uses: 3, text: 'Never misses.' }),
  A('burning', 'Burning hands', { kind: 'save', at: 'dir', rng: 3, stat: 'int', save: 'dex', dmg: '3d6', half: 1, type: 'fire', area: { s: 'cone', r: 3 }, uses: 2, text: 'A fan of fire. Mind your friends.' }),
  A('mistystep', 'Misty step', { kind: 'step', at: 'tile', cost: 'b', rng: 6, lv: 2, uses: 2, text: 'Vanish and reappear on a tile you can see.' }),
  A('fireball', 'Fireball', { kind: 'save', at: 'tile', rng: 10, lv: 3, stat: 'int', save: 'dex', dmg: '6d6', half: 1, type: 'fire', area: { s: 'burst', r: 2 }, uses: 1, text: 'Everything in the blast burns, allies included.' }),
  // Cleric
  A('mace', 'Mace', { kind: 'attack', at: 'foe', stat: 'str', dmg: '1d8', type: 'blunt', basic: 1, text: 'Faith, applied directly.' }),
  A('sacredflame', 'Sacred flame', { kind: 'save', at: 'foe', rng: 8, stat: 'wis', save: 'dex', dmg: '1d10', type: 'radiant', basic: 1, text: 'Radiance falls on a foe you can see.' }),
  A('healingword', 'Healing word', { kind: 'heal', at: 'ally', cost: 'b', rng: 8, stat: 'wis', heal: '1d8', addLevel: 1, uses: 3, text: 'Heals at range and gets a downed ally back up.' }),
  A('bless', 'Bless', { kind: 'buff', at: 'self', rng: 0, area: { s: 'burst', r: 4 }, alliesOnly: 1, uses: 1, cond: { id: 'blessed', n: 4 }, text: 'Nearby allies add 1d4 to attacks and saves for 4 rounds.' }),
  A('radiance', 'Radiant burst', { kind: 'save', at: 'self', rng: 0, lv: 2, stat: 'wis', save: 'con', dmg: '2d8', half: 1, type: 'radiant', area: { s: 'burst', r: 2 }, foesOnly: 1, uses: 2, text: 'Light that harms only foes. Undead take double.' }),
  A('masscure', 'Mass cure', { kind: 'heal', at: 'tile', rng: 6, lv: 3, stat: 'wis', heal: '3d8', area: { s: 'burst', r: 2 }, alliesOnly: 1, uses: 1, text: 'Heals every ally in the circle.' }),
  // Ranger
  A('longbow', 'Longbow', { kind: 'attack', at: 'foe', rng: 12, stat: 'dex', dmg: '1d8', type: 'pierce', basic: 1, text: 'The longest reach in the party.' }),
  A('twinblades', 'Twin blades', { kind: 'attack', at: 'foe', stat: 'dex', dmg: '2d4', type: 'blade', basic: 1, text: 'For foes who get close.' }),
  A('mark', "Hunter's mark", { kind: 'buff', at: 'foe', cost: 'b', rng: 12, uses: 3, mark: 1, cond: { id: 'marked', n: 6 }, text: 'Your hits on this foe deal 1d6 more.' }),
  A('snare', 'Bramble snare', { kind: 'save', at: 'tile', rng: 8, stat: 'wis', save: 'str', area: { s: 'burst', r: 1 }, cond: { id: 'restrained', n: 2 }, foesOnly: 1, uses: 2, text: 'Roots hold foes in place. Attacks on them have advantage.' }),
  A('volley', 'Volley', { kind: 'attack', at: 'tile', rng: 10, lv: 2, stat: 'dex', dmg: '1d8', type: 'pierce', area: { s: 'burst', r: 1 }, foesOnly: 1, uses: 2, text: 'An arrow for every foe in the circle.' }),
  A('herbs', 'Field medicine', { kind: 'heal', at: 'ally', rng: 1, lv: 3, stat: 'wis', heal: '3d6', uses: 2, text: 'Tend to someone beside you.' }),
  // Bard
  A('rapier', 'Rapier', { kind: 'attack', at: 'foe', stat: 'dex', dmg: '1d8', type: 'pierce', basic: 1, text: 'With a flourish.' }),
  A('mockery', 'Cutting words', { kind: 'save', at: 'foe', rng: 8, stat: 'cha', save: 'wis', dmg: '1d8', type: 'psychic', cond: { id: 'rattled', n: 1 }, basic: 1, text: 'An insult so good that its next attack has disadvantage.' }),
  A('inspire', 'Inspire', { kind: 'buff', at: 'ally', cost: 'b', rng: 8, uses: 3, cond: { id: 'inspired', n: 10 }, text: 'An ally adds 1d6 to their next attack, save or check.' }),
  A('songofrest', 'Mending verse', { kind: 'heal', at: 'ally', cost: 'b', rng: 6, stat: 'cha', heal: '1d6', addLevel: 1, uses: 2, text: 'A few bars that close wounds.' }),
  A('thunder', 'Thunderous chord', { kind: 'save', at: 'self', rng: 0, lv: 2, stat: 'cha', save: 'con', dmg: '2d8', half: 1, type: 'thunder', area: { s: 'burst', r: 1 }, foesOnly: 1, push: 2, uses: 2, text: 'Blast foes away from you.' }),
  A('lullaby', 'Lullaby', { kind: 'save', at: 'tile', rng: 8, lv: 3, stat: 'cha', save: 'wis', area: { s: 'burst', r: 2 }, foesOnly: 1, cond: { id: 'asleep', n: 2 }, uses: 1, text: 'Foes in the circle sleep until something hurts them.' }),
  // Warlock
  A('eldritch', 'Eldritch blast', { kind: 'attack', at: 'foe', rng: 10, stat: 'cha', dmg: '1d10', type: 'force', push: 1, basic: 1, text: 'Hits hard and shoves the target back.' }),
  A('hex', 'Hex', { kind: 'buff', at: 'foe', cost: 'b', rng: 10, uses: 3, mark: 1, cond: { id: 'marked', n: 6 }, text: 'Your hits on the cursed foe deal 1d6 more.' }),
  A('fiendish', 'Borrowed vigor', { kind: 'buff', at: 'self', cost: 'b', rng: 0, uses: 2, tmp: 8, text: 'Gain temporary hit points from your patron.' }),
  A('hunger', 'Hungry dark', { kind: 'save', at: 'tile', rng: 8, lv: 2, stat: 'cha', save: 'con', dmg: '2d8', half: 1, type: 'necrotic', area: { s: 'burst', r: 1 }, foesOnly: 1, drain: 1, uses: 2, text: 'Drains the circle; you heal for half of the damage.' }),
  A('witchfire', 'Witchfire', { kind: 'save', at: 'dir', rng: 7, lv: 3, stat: 'cha', save: 'dex', dmg: '5d6', half: 1, type: 'fire', area: { s: 'line', r: 7 }, uses: 1, text: 'A line of green fire. Mind your friends.' }),
  // Carried items, used like abilities
  A('potion', 'Healing potion', { kind: 'heal', at: 'ally', cost: 'b', rng: 1, heal: '2d4+4', item: 1, text: 'Drink it, or pour it into a friend beside you.' }),
  A('firebomb', 'Fire flask', { kind: 'save', at: 'tile', rng: 6, save: 'dex', dc: 13, dmg: '3d6', half: 1, type: 'fire', area: { s: 'burst', r: 1 }, item: 1, text: 'Burns everything in the circle, allies included.' }),
  A('scrollice', 'Scroll of frost', { kind: 'save', at: 'dir', rng: 4, save: 'con', dc: 14, dmg: '4d6', half: 1, type: 'cold', area: { s: 'cone', r: 4 }, cond: { id: 'restrained', n: 1 }, item: 1, text: 'A cone of frost that hurts and holds.' }),
].map((a) => [a.id, a]));

export const CLASSES = {
  fighter: { n: 'Fighter', blurb: 'Front line. Hard to move, hard to kill.', hd: 10, ac: 17, main: 'str', st: { str: 3, dex: 1, con: 2, int: 0, wis: 1, cha: 0 }, saves: ['str', 'con'], abs: ['longsword', 'javelin', 'secondwind', 'shieldbash', 'surge', 'whirl'] },
  barbarian: { n: 'Barbarian', blurb: 'Big damage, and shrugs off blows while raging.', hd: 12, ac: 15, main: 'str', st: { str: 3, dex: 2, con: 3, int: -1, wis: 1, cha: 0 }, saves: ['str', 'con'], abs: ['greataxe', 'handaxe', 'rage', 'reckless', 'slam'] },
  rogue: { n: 'Rogue', blurb: 'Hides, flanks, finds traps, strikes once and hard.', hd: 8, ac: 15, main: 'dex', st: { str: 0, dex: 3, con: 1, int: 2, wis: 1, cha: 1 }, saves: ['dex', 'int'], abs: ['shortsword', 'shortbow', 'hide', 'cunning', 'venom'] },
  wizard: { n: 'Wizard', blurb: 'Fragile, and the reason the room is on fire.', hd: 6, ac: 12, main: 'int', st: { str: -1, dex: 2, con: 1, int: 3, wis: 1, cha: 0 }, saves: ['int', 'wis'], abs: ['firebolt', 'missile', 'burning', 'mistystep', 'fireball'] },
  cleric: { n: 'Cleric', blurb: 'Keeps everyone standing. Terrible news for the undead.', hd: 8, ac: 16, main: 'wis', st: { str: 2, dex: 0, con: 2, int: 0, wis: 3, cha: 1 }, saves: ['wis', 'cha'], abs: ['mace', 'sacredflame', 'healingword', 'bless', 'radiance', 'masscure'] },
  ranger: { n: 'Ranger', blurb: 'Pins foes down and picks them off from range.', hd: 10, ac: 14, main: 'dex', st: { str: 1, dex: 3, con: 1, int: 0, wis: 2, cha: 0 }, saves: ['str', 'dex'], abs: ['longbow', 'twinblades', 'mark', 'snare', 'volley', 'herbs'] },
  bard: { n: 'Bard', blurb: 'Makes everyone better and enemies feel worse.', hd: 8, ac: 14, main: 'cha', st: { str: 0, dex: 2, con: 1, int: 1, wis: 0, cha: 3 }, saves: ['dex', 'cha'], abs: ['rapier', 'mockery', 'inspire', 'songofrest', 'thunder', 'lullaby'] },
  warlock: { n: 'Warlock', blurb: 'Curses one foe at a time and throws it across the room.', hd: 8, ac: 13, main: 'cha', st: { str: 0, dex: 2, con: 2, int: 1, wis: 0, cha: 3 }, saves: ['wis', 'cha'], abs: ['eldritch', 'hex', 'fiendish', 'hunger', 'witchfire'] },
};

export const ANCESTRIES = {
  human: { n: 'Human', perk: '+1 to every skill check and save' },
  elf: { n: 'Elf', perk: 'Moves 7 tiles and spots traps easily' },
  dwarf: { n: 'Dwarf', perk: '+5 hit points and half damage from poison' },
  halfling: { n: 'Halfling', perk: 'Rerolls any natural 1' },
  orc: { n: 'Orc', perk: 'Once per rest, drops to 1 hit point instead of 0' },
};

export const CONDITIONS = {
  prone: { n: 'Prone', bad: 1, text: 'Standing up costs half its move. Attacks from beside it have advantage.' },
  stunned: { n: 'Stunned', bad: 1, text: 'Loses its turn. Attacks on it have advantage.' },
  asleep: { n: 'Asleep', bad: 1, text: 'Loses its turn until something hurts it.' },
  restrained: { n: 'Held', bad: 1, text: "Can't move. Attacks on it have advantage; its own have disadvantage." },
  poisoned: { n: 'Poisoned', bad: 1, text: 'Attacks with disadvantage.' },
  burning: { n: 'Burning', bad: 1, text: 'Takes 1d6 fire damage each turn.' },
  frightened: { n: 'Frightened', bad: 1, text: 'Attacks with disadvantage.' },
  rattled: { n: 'Rattled', bad: 1, text: 'Next attack has disadvantage.' },
  marked: { n: 'Marked', bad: 1, text: 'Takes 1d6 more from whoever marked it.' },
  exposed: { n: 'Exposed', bad: 1, text: 'Attacks on it have advantage.' },
  raging: { n: 'Raging', text: 'Half damage from weapons, +2 damage.' },
  hidden: { n: 'Hidden', text: "Foes can't target it. Next attack has advantage." },
  disengaged: { n: 'Slippery', text: 'Moving draws no attacks.' },
  envenomed: { n: 'Envenomed', text: 'Next hit deals 3d6 more poison damage.' },
  blessed: { n: 'Blessed', text: '+1d4 on attacks and saves.' },
  inspired: { n: 'Inspired', text: '+1d6 on the next roll.' },
};

// w = how much of an encounter budget it uses (1.0 is roughly one hero's worth of trouble).
export const MONSTERS = {
  rat: { n: 'Giant rat', w: 0.4, hp: 7, ac: 12, spd: 6, hit: 4, dmg: '1d4+2', type: 'pierce', st: { str: -1, dex: 2, con: 0, wis: 0 }, pack: 1, look: 'beast', col: '#6d5a4c', size: 0.7, tags: ['cavern', 'keep', 'crypt'] },
  goblin: { n: 'Goblin', w: 0.6, hp: 9, ac: 14, spd: 6, hit: 4, dmg: '1d6+2', type: 'blade', st: { str: -1, dex: 2, con: 0, wis: -1 }, nimble: 1, look: 'human', col: '#7d9a4a', gear: 'sword', size: 0.78, tags: ['keep', 'cavern', 'wilds'] },
  goblinarcher: { n: 'Goblin archer', w: 0.7, hp: 8, ac: 13, spd: 6, hit: 4, dmg: '1d6+2', rng: 8, type: 'pierce', st: { str: -1, dex: 2, con: 0, wis: -1 }, look: 'human', col: '#8aa552', gear: 'bow', size: 0.78, tags: ['keep', 'cavern', 'wilds'] },
  skeleton: { n: 'Skeleton', w: 0.7, hp: 13, ac: 13, spd: 6, hit: 4, dmg: '1d6+2', type: 'blade', undead: 1, st: { str: 0, dex: 2, con: 1, wis: -1 }, look: 'bones', col: '#ddd2b8', gear: 'sword', size: 0.98, tags: ['crypt', 'temple'] },
  boneshot: { n: 'Skeleton archer', w: 0.8, hp: 11, ac: 12, spd: 6, hit: 4, dmg: '1d6+2', rng: 9, type: 'pierce', undead: 1, st: { str: 0, dex: 2, con: 1, wis: -1 }, look: 'bones', col: '#cfc4a4', gear: 'bow', size: 0.98, tags: ['crypt'] },
  zombie: { n: 'Shambler', w: 0.8, hp: 20, ac: 9, spd: 4, hit: 3, dmg: '1d8+1', type: 'blunt', undead: 1, relentless: 1, st: { str: 1, dex: -2, con: 3, wis: -2 }, look: 'human', col: '#7f8c6c', gear: 'none', size: 1, tags: ['crypt', 'cavern'] },
  cultist: { n: 'Cultist', w: 0.6, hp: 10, ac: 12, spd: 6, hit: 3, dmg: '1d6+1', type: 'pierce', st: { str: 0, dex: 1, con: 0, wis: 0 }, look: 'robe', col: '#8c2f45', gear: 'dagger', size: 0.96, tags: ['temple', 'forge'] },
  adept: { n: 'Cult adept', w: 1.1, hp: 16, ac: 12, spd: 5, hit: 5, dmg: '1d10+1', rng: 8, type: 'necrotic', st: { str: 0, dex: 1, con: 1, wis: 2 }, look: 'robe', col: '#5a2a6d', gear: 'staff', size: 1, tags: ['temple', 'crypt'] },
  sporeling: { n: 'Sporeling', w: 0.8, hp: 12, ac: 10, spd: 4, hit: 3, dmg: '1d6+1', type: 'poison', burst: { dmg: '1d6', type: 'poison', cond: { id: 'poisoned', n: 2 }, save: 'con', dc: 11 }, st: { str: 0, dex: -1, con: 2, wis: 0 }, look: 'shroom', col: '#c4694f', size: 0.85, tags: ['cavern', 'wilds'] },
  orc: { n: 'Orc raider', w: 1.2, hp: 18, ac: 13, spd: 7, hit: 5, dmg: '1d10+3', type: 'blade', st: { str: 3, dex: 1, con: 2, wis: 0 }, look: 'human', col: '#5f7a5a', gear: 'axe', size: 1.1, tags: ['keep', 'forge'] },
  imp: { n: 'Cinder imp', w: 1, hp: 12, ac: 14, spd: 7, hit: 5, dmg: '1d6+2', rng: 6, type: 'fire', onHit: { id: 'burning', n: 2, save: 'dex', dc: 11 }, st: { str: -1, dex: 3, con: 1, wis: 1 }, look: 'imp', col: '#d9552b', size: 0.72, tags: ['forge', 'temple'] },
  spider: { n: 'Pit spider', w: 1.4, hp: 24, ac: 13, spd: 6, hit: 5, dmg: '1d8+3', type: 'poison', onHit: { id: 'poisoned', n: 2, save: 'con', dc: 11 }, web: 1, st: { str: 2, dex: 3, con: 1, wis: 0 }, look: 'spider', col: '#4a3a4d', size: 1.05, tags: ['cavern', 'crypt', 'wilds'] },
  ghoul: { n: 'Ghoul', w: 1.4, hp: 22, ac: 12, spd: 6, hit: 4, dmg: '2d6+2', type: 'blade', undead: 1, onHit: { id: 'stunned', n: 1, save: 'con', dc: 10 }, st: { str: 1, dex: 2, con: 0, wis: 0 }, look: 'human', col: '#9aa595', gear: 'claws', size: 1, tags: ['crypt'] },
  ooze: { n: 'Grave ooze', w: 1.5, hp: 38, ac: 8, spd: 3, hit: 4, dmg: '2d6+1', type: 'acid', resist: ['blade', 'pierce'], st: { str: 2, dex: -3, con: 4, wis: -2 }, look: 'ooze', col: '#6fae8a', size: 1.1, tags: ['cavern', 'crypt', 'forge'] },
  armor: { n: 'Hollow armor', w: 1.8, hp: 28, ac: 17, spd: 5, hit: 5, dmg: '1d10+3', type: 'blade', resist: ['poison', 'psychic'], st: { str: 3, dex: 0, con: 2, wis: 1 }, look: 'armor', col: '#8f959c', gear: 'halberd', size: 1.12, tags: ['keep', 'temple', 'forge'] },
  wraith: { n: 'Wraith', w: 1.7, hp: 24, ac: 13, spd: 7, hit: 5, dmg: '2d6+2', type: 'necrotic', undead: 1, resist: ['blade', 'pierce', 'blunt'], drain: 1, nimble: 1, st: { str: 0, dex: 3, con: 1, wis: 2 }, look: 'wraith', col: '#5d6f8f', size: 1.1, tags: ['crypt', 'temple'] },
  wolf: { n: 'Grey wolf', w: 0.8, hp: 14, ac: 12, spd: 8, hit: 4, dmg: '1d6+2', type: 'pierce', pack: 1, st: { str: 1, dex: 2, con: 1, wis: 1 }, look: 'beast', col: '#7d7f86', size: 1, tags: ['wilds'] },
  bandit: { n: 'Cutpurse', w: 0.8, hp: 13, ac: 13, spd: 6, hit: 4, dmg: '1d6+2', type: 'blade', nimble: 1, st: { str: 0, dex: 2, con: 1, wis: 0 }, look: 'robe', col: '#4b5a4a', gear: 'dagger', size: 0.97, tags: ['wilds', 'town'] },
  twigling: { n: 'Twigling', w: 0.5, hp: 9, ac: 11, spd: 5, hit: 4, dmg: '1d6+1', type: 'blunt', st: { str: 1, dex: 0, con: 1, wis: 0 }, look: 'treant', col: '#6d5638', size: 0.62, tags: ['wilds'] },
  mimic: { n: 'Mimic', w: 1.4, hp: 24, ac: 12, spd: 4, hit: 5, dmg: '1d8+3', type: 'acid', st: { str: 3, dex: 0, con: 2, wis: 1 }, look: 'mimic', col: '#7d4d29', size: 1, tags: [] },
  spiderling: { n: 'Spiderling', w: 0.4, hp: 6, ac: 12, spd: 6, hit: 4, dmg: '1d4+1', type: 'poison', st: { str: -2, dex: 3, con: 0, wis: 0 }, look: 'spider', col: '#6a4a5d', size: 0.55, tags: [] },
};

// Bosses telegraph: the marked tiles are struck on the boss's next turn.
export const BOSSES = {
  bonelord: { n: 'Bone lord', theme: 'crypt', ac: 15, spd: 5, hit: 6, dmg: '2d6+3', rng: 7, type: 'necrotic', undead: 1, st: { str: 2, dex: 1, con: 3, wis: 3, int: 3 }, look: 'lich', col: '#d8cba8', gear: 'staff', size: 1.5, summon: 'skeleton', tele: { n: 'Grave eruption', r: 2, dmg: '3d8', type: 'necrotic', save: 'con', cond: null } },
  broodmother: { n: 'Broodmother', theme: 'cavern', ac: 14, spd: 6, hit: 6, dmg: '2d6+3', type: 'poison', st: { str: 3, dex: 3, con: 3, wis: 1 }, look: 'spider', col: '#6b2f52', size: 1.9, summon: 'spiderling', tele: { n: 'Web storm', r: 2, dmg: '2d8', type: 'poison', save: 'dex', cond: { id: 'restrained', n: 1 } } },
  warchief: { n: 'Ogre warchief', theme: 'keep', ac: 14, spd: 6, hit: 6, dmg: '2d8+3', type: 'blunt', push: 2, st: { str: 5, dex: 0, con: 4, wis: 0 }, look: 'ogre', col: '#8f7a55', gear: 'club', size: 1.75, summon: 'goblin', tele: { n: 'Earthshaker', r: 2, dmg: '3d6', type: 'blunt', save: 'str', cond: { id: 'prone', n: 1 } } },
  cinderking: { n: 'Cinder king', theme: 'forge', ac: 16, spd: 5, hit: 6, dmg: '2d8+2', type: 'fire', st: { str: 4, dex: 1, con: 4, wis: 1 }, look: 'demon', col: '#b8371f', gear: 'sword', size: 1.7, summon: 'imp', tele: { n: 'Slag rain', r: 2, dmg: '3d8', type: 'fire', save: 'dex', cond: { id: 'burning', n: 2 } } },
  hierophant: { n: 'Hierophant', theme: 'temple', ac: 14, spd: 5, hit: 6, dmg: '2d8+2', rng: 8, type: 'psychic', st: { str: 0, dex: 1, con: 3, wis: 4 }, look: 'robe', col: '#a3273f', gear: 'staff', size: 1.55, summon: 'cultist', tele: { n: 'Unmaking word', r: 2, dmg: '3d6', type: 'psychic', save: 'wis', cond: { id: 'frightened', n: 2 } } },
  oakheart: { n: 'Old Oakheart', theme: 'wilds', ac: 14, spd: 4, hit: 6, dmg: '2d8+3', type: 'blunt', push: 1, st: { str: 5, dex: -1, con: 4, wis: 2 }, look: 'treant', col: '#5d4a30', size: 1.6, summon: 'twigling', tele: { n: 'Root surge', r: 2, dmg: '3d6', type: 'blunt', save: 'str', cond: { id: 'restrained', n: 1 } } },
};

export const THEMES = {
  crypt: { n: 'Crypt', floor: ['#8b8577', '#7c776b', '#969080'], wall: '#5d594f', cap: '#a49d8b', accent: '#c9b98d', light: '#ffc27a' },
  cavern: { n: 'Fungal caves', floor: ['#6f6d62', '#66655c', '#7a776a'], wall: '#54605e', cap: '#72807a', accent: '#c4694f', light: '#ffc27a' },
  keep: { n: 'Ruined keep', floor: ['#94806a', '#87745f', '#a08c74'], wall: '#5b4a3e', cap: '#a68f76', accent: '#8a9f5a', light: '#ffca85' },
  forge: { n: 'Drowned forge', floor: ['#6e6262', '#625757', '#7a6c6a'], wall: '#3f3335', cap: '#7e6863', accent: '#e0562b', light: '#ff8a4a' },
  temple: { n: 'Buried temple', floor: ['#a39a94', '#968c89', '#aea59c'], wall: '#5c4a55', cap: '#a08f97', accent: '#b8405a', light: '#ffc0a8' },
  wilds: { n: 'Thornwood', floor: ['#6f7a45', '#66713f', '#7b8450'], wall: '#5c5f50', cap: '#7d8068', accent: '#a86a3c', light: '#ffd48a' },
};
// Harrow is not a dungeon, so it is never drawn as one.
export const TOWN = { n: 'Harrow', floor: ['#97897a', '#8b7e70', '#a39584'], wall: '#8a8074', cap: '#a89c8c', accent: '#a8412f', light: '#ffc274' };
export const palette = (theme) => (theme === 'town' ? TOWN : THEMES[theme] || THEMES.crypt);
// How each place is lit: sun, sky and what lies beyond the edge of the board.
export const LIGHTS = {
  crypt: { sun: '#ffe6c4', k: 2.5, sky: '#cdd6f2', ground: '#4a2f26', h: 0.5 }, cavern: { sun: '#d8f0e0', k: 2.1, sky: '#a8e0d8', ground: '#2a3a30', h: 0.6 },
  keep: { sun: '#ffdcae', k: 2.7, sky: '#d6d2e6', ground: '#4a2f26', h: 0.52 }, forge: { sun: '#ffc9a0', k: 2.2, sky: '#d8b0a8', ground: '#5a2416', h: 0.5 },
  temple: { sun: '#ffdcd0', k: 2.4, sky: '#d0c4f0', ground: '#4a2636', h: 0.55 }, wilds: { sun: '#ffe2a8', k: 3.5, sky: '#bcd8ee', ground: '#3f4a24', h: 0.85 },
  town: { sun: '#ffcf94', k: 3.7, sky: '#b4c4f0', ground: '#5a4030', h: 0.8 },
};

export const LOOT = {
  potion: { n: 'Healing potion', use: 1, w: 5, cost: 15 },
  firebomb: { n: 'Fire flask', use: 1, w: 3, cost: 20 },
  scrollice: { n: 'Scroll of frost', use: 1, w: 2, cost: 25 },
  keenedge: { n: 'Keen edge', w: 2, cost: 70, text: '+1 to hit and damage' },
  wardring: { n: 'Warding ring', w: 2, cost: 70, text: '+1 armor class' },
  boots: { n: 'Quickstep boots', w: 1, cost: 55, text: '+1 tile of movement' },
  heartstone: { n: 'Heartstone', w: 2, cost: 60, text: '+8 maximum hit points' },
};
export const RELICS = ['keenedge', 'wardring', 'boots', 'heartstone'];

export const abilitiesOf = (u) => (CLASSES[u.cls]?.abs || []).map((id) => ABILITIES[id]).filter((a) => a.lv <= u.lvl);

// These tables are looked up with ids that come from players and from the AI, so they must not
// inherit anything: TABLE['constructor'] has to be undefined.
for (const t of [ABILITIES, CLASSES, ANCESTRIES, CONDITIONS, MONSTERS, BOSSES, THEMES, LOOT, LIGHTS]) Object.setPrototypeOf(t, null);
