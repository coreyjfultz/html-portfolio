// The things worth stopping for: what a card says, what a hero can try, and what comes of it.
// Shared by the rules, which roll and apply, and the screen, which shows the odds.
//
// An option: { id, n, check: [stat, dc], gold, ok, bad, once, end, endbad }
//   ok / bad  lists of [weight, words, effects]; one is drawn
//   once      each hero may try it one time
//   end       success finishes the encounter for everybody; endbad finishes it on failure too
// Effects: gold lo hi · item [id] · relic · heal share who · hurt dice type · cond id rounds who
//   spawn kind count · secrets · rests · shield n who

const nothing = (t) => [[1, t, []]];
export const ENCOUNTERS = {
  coffin: { n: 'A stone coffin', text: 'The lid has been moved before, and not by much. There are scratches along the inner lip.', opts: [
    { id: 'open', n: 'Heave the lid aside', check: ['str', 11], end: 1, once: 1, ok: [[4, 'Grave goods, and nobody using them.', [['gold', 8, 22]]], [3, 'A dry hand holds something out to you. It seems rude to refuse.', [['item']]], [3, 'The occupant sits up.', [['spawn', 'skeleton', 1]]]], bad: nothing('It grinds an inch and settles back.') },
    { id: 'listen', n: 'Put an ear to the stone', check: ['wis', 10], once: 1, ok: nothing('Breathing would be bad. This is only the draught.'), bad: nothing('Your own pulse, very loud.') },
  ] },
  shelf: { n: 'Mouldering shelves', text: 'Most of these books have been wet, burned or both. A few have not.', opts: [
    { id: 'read', n: 'Look for anything useful', check: ['int', 12], end: 1, once: 1, ok: [[3, 'A scroll, pressed flat between two sermons.', [['item', 'scrollice']]], [2, 'Someone has drawn a plan of this place in a margin.', [['secrets']]], [2, 'A hollowed-out hymnal, and somebody\u2019s savings.', [['gold', 10, 24]]]], bad: nothing('Four hundred pages on the keeping of bees.') },
  ] },
  mushrooms: { n: 'Glowing mushrooms', text: 'They lean toward you a little when you breathe out.', opts: [
    { id: 'eat', n: 'Eat one', check: ['con', 12], end: 1, endbad: 1, ok: [[1, 'It tastes of rain. Warmth spreads to your fingertips.', [['heal', 0.5, 'me']]]], bad: [[1, 'It tastes of pennies. The room breathes in and does not breathe out.', [['cond', 'poisoned', 3, 'me'], ['hurt', '1d6', 'poison']]]] },
    { id: 'pick', n: 'Gather them for the apothecary', check: ['wis', 11], end: 1, once: 1, ok: [[1, 'A clean cut at the stem, and a pocketful of light.', [['gold', 10, 18]]]], bad: nothing('They crumble to glitter in your hands.') },
  ] },
  cocoon: { n: 'A hanging cocoon', text: 'About the size of a person. It turns slowly, though there is no wind.', opts: [
    { id: 'cut', n: 'Cut it down', check: ['dex', 12], end: 1, endbad: 1, ok: [[2, 'An adventurer, long past helping, with a full pack.', [['item'], ['gold', 5, 15]]], [1, 'It holds a trader\u2019s mule bags. No mule.', [['gold', 16, 34]]]], bad: [[1, 'It splits the wrong way, and it was not empty.', [['spawn', 'spiderling', 2]]]] },
    { id: 'burn', n: 'Burn it from a safe distance', check: null, end: 1, ok: nothing('It goes up like paper. Something inside pops. You decide not to look.') },
  ] },
  urn: { n: 'A sealed urn', text: 'Wax round the lid, and a name worn down to three letters.', opts: [
    { id: 'break', n: 'Smash it', check: null, end: 1, ok: [[3, 'Ash, and coins for the ferryman.', [['gold', 4, 12]]], [2, 'Ash. A great deal of ash.', []], [1, 'A stoppered bottle rolls out unharmed.', [['item', 'potion']]]] },
    { id: 'leave', n: 'Straighten it and say the name', check: ['wis', 12], end: 1, once: 1, ok: [[1, 'The air loosens. Somebody is grateful.', [['cond', 'blessed', 5, 'me']]]], bad: nothing('You get the name wrong. It is quiet about it.') },
  ] },
  rack: { n: 'A weapon rack', text: 'Rust, rust, a broom handle, and one thing wrapped in oiled cloth.', opts: [
    { id: 'take', n: 'Work it free', check: ['dex', 13], end: 1, once: 1, ok: [[3, 'A flask with a rag in its neck. Somebody was planning ahead.', [['item', 'firebomb']]], [1, 'A whetstone from the old quarry, and an edge to match.', [['relic', 'keenedge']]], [2, 'Good steel, worth good money.', [['gold', 12, 26]]]], bad: nothing('The whole rack threatens to come with it.') },
  ] },
  cage: { n: 'Somebody in a cage', text: '\u201cI will be honest,\u201d says the prisoner. \u201cI did do it. But not enough to deserve this.\u201d', opts: [
    { id: 'pick', n: 'Pick the lock', check: ['dex', 13], end: 1, once: 1, ok: [[1, 'The lock gives up. So does the prisoner\u2019s composure. They press a purse into your hand and tell you what they saw from the cage.', [['gold', 18, 32], ['secrets']]]], bad: nothing('The pick snaps. \u201cTake your time,\u201d says the prisoner, not meaning it.') },
    { id: 'bend', n: 'Bend the bars', check: ['str', 14], end: 1, once: 1, ok: [[1, 'Iron groans and a very thin person squeezes out. \u201cTake this. I was going to drink it if you were ugly.\u201d', [['item', 'potion'], ['secrets']]]], bad: [[1, 'Something in your back gives before the iron does.', [['hurt', '1d4', 'blunt']]]] },
    { id: 'ask', n: 'Ask what they know first', check: ['cha', 11], once: 1, ok: [[1, '\u201cThere is a door here that is not a door. Look at the wall again.\u201d', [['secrets']]]], bad: nothing('\u201cOh, a negotiator. Wonderful.\u201d') },
  ] },
  altar: { n: 'A stained altar', text: 'A shallow bowl, a worn blade, and a pile of coins nobody has dared to count.', opts: [
    { id: 'blood', n: 'Give it blood', check: null, end: 1, ok: [[1, 'The blade is sharper than it looks. When the bowl is full, something is lying in it that was not there before.', [['hurt', '2d6', 'necrotic'], ['relic']]]] },
    { id: 'pray', n: 'Pray, to whoever is listening', check: ['wis', 13], end: 1, once: 1, ok: [[1, 'Someone kinder than the owner answers.', [['heal', 0.4, 'all'], ['cond', 'blessed', 4, 'all']]]], bad: [[1, 'The owner answers.', [['cond', 'frightened', 3, 'me']]]] },
    { id: 'steal', n: 'Take the coins', check: ['dex', 13], end: 1, endbad: 1, ok: [[1, 'One smooth sweep, and the bowl never notices.', [['gold', 30, 55]]]], bad: [[1, 'The coins are cold. So is the hand that closes over yours.', [['gold', 10, 20], ['spawn', 'wraith', 1]]]] },
  ] },
  fountain: { n: 'A still fountain', text: 'The water is clear to the bottom, where something has been catching the light for a long time.', opts: [
    { id: 'drink', n: 'Drink', check: ['con', 11], once: 1, ok: [[1, 'So cold it aches, and then nothing aches.', [['heal', 0.5, 'me']]]], bad: [[1, 'It was not entirely water.', [['cond', 'poisoned', 3, 'me']]]] },
    { id: 'reach', n: 'Reach for the shine', check: ['dex', 13], end: 1, once: 1, ok: [[1, 'Your fingers close on it.', [['relic']]]], bad: [[1, 'Something else\u2019s fingers close on you, briefly.', [['hurt', '1d6', 'cold']]]] },
    { id: 'coin', n: 'Toss in a coin', gold: 5, check: null, once: 1, ok: [[2, 'The ripples take a long time to stop. You feel watched over.', [['cond', 'inspired', 10, 'me']]], [1, 'Plop.', []]] },
  ] },
  camp: { n: 'A cold camp', text: 'Bedrolls, a kettle, and boots set out to dry. Whoever left did it without the boots.', opts: [
    { id: 'rest', n: 'Relight the fire and make it safe', check: ['wis', 10], end: 1, once: 1, ok: [[1, 'Dry wood, a barred door, and a kettle. You could sleep here.', [['rests']]]], bad: nothing('Damp wood and a great deal of smoke. Someone else could try.') },
    { id: 'packs', n: 'Go through the packs', check: ['int', 11], end: 1, once: 1, ok: [[1, 'Sorry, whoever you were.', [['item'], ['gold', 4, 12]]]], bad: nothing('Socks. Only socks.') },
  ] },
  forge: { n: 'A forge still burning', text: 'Nobody has fed it in years and it does not seem to mind.', opts: [
    { id: 'temper', n: 'Temper a blade in it', check: ['str', 14], end: 1, once: 1, ok: [[1, 'It rings once, very clearly, and comes out with an edge you can hear.', [['relic', 'keenedge']]]], bad: [[1, 'The fire has opinions about your grip.', [['hurt', '1d8', 'fire']]]] },
    { id: 'coals', n: 'Bottle some of the fire', check: ['dex', 12], end: 1, once: 1, ok: [[1, 'Two flasks full, and both eyebrows kept.', [['item', 'firebomb'], ['item', 'firebomb']]]], bad: [[1, 'One flask, briefly.', [['hurt', '1d6', 'fire']]]] },
  ] },
  oracle: { n: 'A face in the wall', text: 'Stone eyelids grind open. It has been waiting to say this to somebody.', opts: [] }, // the riddle supplies these
  // ---- in town ----
  board: { n: 'The notice board', text: 'Lost cat. Found cat. Found a different cat. And, nailed over the rest, a notice with the town seal.', opts: [
    { id: 'read', n: 'Tear off the advance', check: null, end: 1, ok: [[1, 'The clerk has pinned a purse behind it: half now, for anyone fool enough.', [['gold', 20, 20]]]] },
  ] },
  well: { n: 'The town well', text: 'Harrow drinks from it. Harrow also tells it secrets, which is why it echoes.', opts: [
    { id: 'wish', n: 'Drop in a coin and wish', gold: 5, check: null, once: 1, ok: [[3, 'A long way down, something says thank you.', [['cond', 'inspired', 10, 'me']]], [2, 'You never hear it land.', []], [1, 'The bucket comes up on its own, with something in it.', [['item']]]] },
  ] },
  grave: { n: 'A mossy headstone', text: 'The dates do not add up.', opts: [
    { id: 'read', n: 'Clear the moss and read it', check: ['int', 12], once: 1, end: 1, ok: [[2, '\u201cGone below, back by supper.\u201d There is a coin set into the stone for whoever finishes the job.', [['gold', 5, 10]]], [1, 'It has your name on it. A coincidence, surely.', [['cond', 'inspired', 10, 'me']]]], bad: nothing('Lichen, mostly.') },
  ] },
};

// ---- riddles: the first answer is the right one; the screen shuffles them -----------------------------
export const RIDDLES = [
  ['I have a bed and never sleep, a mouth and never eat.', 'A river', 'A grave', 'A lazy king'],
  ['The more you take, the more you leave behind.', 'Footsteps', 'Coins', 'Friends'],
  ['I am carried by the one who made me, bought by the one who does not want me, and used by the one who never sees me.', 'A coffin', 'A crown', 'A secret'],
  ['Feed me and I live. Give me a drink and I die.', 'Fire', 'A dog', 'A debt'],
  ['I speak without a mouth and answer in your voice.', 'An echo', 'A ghost', 'A mirror'],
  ['I follow you all day and leave when the light does.', 'A shadow', 'A guard', 'A regret'],
  ['Break me and I am better than whole; without breaking I am no use at all.', 'An egg', 'A promise', 'A sword'],
  ['I have cities without houses, woods without trees and water without fish.', 'A map', 'A dream', 'A battlefield'],
  ['The one who has it says nothing. The one who tells it has it no longer.', 'A secret', 'A purse', 'A wound'],
  ['Taller sitting than standing.', 'A dog', 'A giant', 'A candle'],
];

// ---- people -----------------------------------------------------------------------------------------
// body: which figure they are. shop: what they sell and how many each visit. lines: small talk, by visit.
export const PEOPLE = {
  innkeeper: { n: 'Marn Candle', body: { cls: 'bard', anc: 'human', color: '#b5653a', fig: [2, 2, 2, 0, 1, 1] }, about: 'Marn Candle keeps the taproom, the peace, and a cudgel under the bar for when they disagree.', lines: ['You look like people about to do something stupid. Eat first. And if you have a blade handy, there are rats in my cellar the size of my apprentice.', 'Back in one piece! Most of one piece. Sit, sit.', 'The whole town heard it last night, whatever you did. Nobody slept. Well done, I think.'], opts: [
    { id: 'meal', n: 'A hot meal for everyone', gold: 15, check: null, ok: [[1, 'Stew, black bread, and a fire at your back. You could fight a bear. Please do not.', [['shield', 8, 'all']]]] },
    { id: 'rumour', n: 'Ask what people are saying', check: ['cha', 10], once: 1, ok: [[1, '\u201cThere is always a wall down there that is not a wall. Knock. And buy the warehouse watchman nothing: there is no watchman.\u201d', [['gold', 3, 6]]]], bad: nothing('\u201cThey are saying you ask a lot of questions.\u201d') },
  ] },
  gambler: { n: 'Quick Osk', body: { cls: 'rogue', anc: 'halfling', color: '#5d6f3f', fig: [1, 1, 0, 1, 1, 2] }, about: 'Quick Osk has a cup, two dice, and an honest face he has practised.', lines: ['One throw. Ten gold. Beat the cup and I pay double. What could be fairer?', 'Again? I admire that in a person.', 'You are bad for my retirement.'], opts: [
    { id: 'dice', n: 'Bet 10 gold on one throw', gold: 10, check: ['cha', 12], once: 1, ok: [[1, 'Osk looks at the dice, then at you, then pays.', [['gold', 20, 20]]]], bad: nothing('\u201cOh, bad luck,\u201d says Osk, who knows exactly how much luck was in it.') },
    { id: 'cheat', n: 'Swap the dice while he blinks', gold: 10, check: ['dex', 15], once: 1, ok: [[1, 'He never blinks again without wondering.', [['gold', 40, 40]]]], bad: [[1, 'His thumb is suddenly on your wrist. It hurts more than a thumb should.', [['hurt', '1d4', 'blunt']]]] },
  ] },
  smith: { n: 'Hild Dunmarrow', body: { cls: 'fighter', anc: 'dwarf', color: '#7a4a2c', fig: [1, 2, 2, 0, 1, 3] }, about: 'Hild Dunmarrow judges you by your boots, then by your blade, and does not say which is worse.', lines: ['If it needs an edge, I sell edges. If it needs courage, try the Candle.', 'What did you do to that? No, do not tell me. Hand it over.', 'Last trip, is it? Then buy the good one.'], shop: { keenedge: 1, wardring: 1, firebomb: 2 }, opts: [] },
  apothecary: { n: 'Ysa Vell', body: { cls: 'wizard', anc: 'elf', color: '#4c7a5a', fig: [0, 4, 1, 0, 1, 1] }, about: 'Ysa Vell labels everything twice, since the incident.', lines: ['Red for wounds. Not the other red. The other red is for drains.', 'You drank them all? In one go? Interesting. Sit down. How many of me are there?', 'I made extra. I had a feeling, and it was not a good one.'], shop: { potion: 4, scrollice: 2, heartstone: 1 }, opts: [] },
  priest: { n: 'Brother Anselm', body: { cls: 'cleric', anc: 'human', color: '#d8cba8', fig: [3, 0, 5, 2, 1, 1] }, about: 'Brother Anselm keeps the small hours, when nobody else will.', lines: ['The bell rings itself now. I have stopped apologising for it.', 'You came back. I had started a list. I am glad to cross you off it.', 'Whatever is under us, it was here before the chapel. Go gently. Or, failing that, go armed.'], opts: [
    { id: 'bless', n: 'Give alms, and be blessed', gold: 12, check: null, ok: [[1, 'He says each of your names once, as if writing them down somewhere.', [['cond', 'blessed', 6, 'all']]]] },
    { id: 'kneel', n: 'Kneel a while', check: null, once: 1, ok: [[1, 'It is very quiet. Your hands stop shaking. You had not noticed they were.', [['heal', 1, 'me']]]] },
  ] },
  widow: { n: 'Widow Tarrant', body: { cls: 'warlock', anc: 'human', color: '#4a4458', fig: [1, 4, 2, 0, 1, 0] }, about: 'Widow Tarrant sets a second cup out of habit.', lines: ['My Edric went down there with a lantern and a sandwich. If you find the lantern, I would like it back.', 'No lantern? No. Well. Have some tea.', 'I dreamed he was laughing. That is something, is it not?'], opts: [
    { id: 'tea', n: 'Sit and drink the tea', check: null, once: 1, ok: [[1, 'It is terrible tea. You feel better anyway, and she presses something wrapped in cloth on you as you leave.', [['item', 'potion']]]] },
  ] },
  guard: { n: 'Sergeant Pell', body: { cls: 'fighter', anc: 'human', color: '#a8412f', fig: [2, 1, 0, 1, 0, 0] }, about: 'Sergeant Pell has been told not to let anyone out. Pell has also been told to let you out.', lines: ['The road goes through that gate and then down. Mostly down.', 'You again. I had money on you. Against, but still.', 'Finish it this time, will you? I am tired of holding this gate.'], opts: [
    { id: 'ask', n: 'Ask what came up the road last night', check: ['wis', 11], once: 1, ok: [[1, '\u201cTracks. Going out, not in. So it is hungry, and it is emptier than it was.\u201d You feel readier.', [['cond', 'inspired', 10, 'me']]]], bad: nothing('\u201cFog,\u201d says Pell, firmly.') },
  ] },
  peddler: { n: 'Nim of the Long Road', body: { cls: 'ranger', anc: 'halfling', color: '#c08a3a', fig: [2, 2, 3, 0, 1, 2] }, about: 'Nim has walked here from somewhere warmer and is already sorry.', lines: ['Boots! Best boots north of the salt! One careful owner, and he does not need them now.', 'Still alive? Then you are a returning customer. That is my favourite kind.', 'I leave tomorrow. If there is a tomorrow. Prices reflect this.'], shop: { boots: 1, potion: 2, firebomb: 2 }, opts: [] },
  oldman: { n: 'Old Fennick', body: { cls: 'wizard', anc: 'human', color: '#7a7f8a', fig: [1, 4, 5, 2, 1, 0] }, about: 'Old Fennick talks to pigeons. He says they started it.', lines: ['In my day the dungeon stayed where it was put.', 'Lift the coffin lids. Everybody forgets the coffin lids.', 'If a chest looks at you, hit it first.'], opts: [] },
  child: { n: 'Pip', body: { cls: 'bard', anc: 'halfling', color: '#d6a13c', fig: [0, 3, 3, 0, 1, 1] }, about: 'Pip is not supposed to talk to adventurers and has a list of questions.', lines: ['Is it true you sleep in the dungeon? Is it true you eat the rats?', 'Did you bring me a skull? You said. You did say.', 'When I grow up I am going to be a mimic.'], opts: [
    { id: 'skull', n: 'Tell the one about the ogre', check: ['cha', 11], once: 1, ok: [[1, 'Pip laughs so hard the pigeons leave. You feel ten feet tall.', [['cond', 'inspired', 10, 'me']]]], bad: nothing('\u201cThat is not how ogres work,\u201d says Pip.') },
  ] },
  fisher: { n: 'Bess Eel', body: { cls: 'ranger', anc: 'human', color: '#3f6a7a', fig: [3, 1, 2, 0, 0, 0] }, about: 'Bess Eel has fished the canal for thirty years and has rules about which fish to put back.', lines: ['Water comes up from under the hill. So do the fish. So do other things.', 'Caught a boot. Then a leg. Did not go back for the other boot.', 'It has gone quiet down there. I do not like quiet.'], opts: [
    { id: 'fish', n: 'Try a cast', check: ['dex', 12], once: 1, ok: [[2, 'A fat silver eel, and a fair price for it.', [['gold', 6, 12]]], [1, 'A bottle, corked, still good.', [['item', 'potion']]]], bad: nothing('The canal keeps your bait and offers nothing back.') },
  ] },
  // Met in the dungeon. The dungeon master may give them another name and other words.
  wanderer: { n: 'Wen the lamplighter', body: { cls: 'ranger', anc: 'human', color: '#d9c48f', fig: [2, 1, 1, 1, 0, 2] }, lines: [], shop: { potion: 2, firebomb: 1, scrollice: 1 }, opts: [] },
};
for (const t of [ENCOUNTERS, PEOPLE]) Object.setPrototypeOf(t, null);

// A hero's card for a prop or a person, or null when there is nothing (left) to do. `off` says why an
// option cannot be chosen; `out` holds what the rules need.
export function cardFor(o, st, u, gold) {
  const src = o.who ? PEOPLE[o.who] : ENCOUNTERS[o.type];
  if (!src || st?.done || st?.gone) return null;
  let { n, text, opts } = src;
  if (o.type === 'oracle') {
    const [q, ...a] = RIDDLES[o.riddle || 0], turn = (o.riddle || 0) % 3;
    text = `Stone eyelids grind open. \u201c${q} What am I?\u201d`;
    opts = a.map((t, i) => ({ id: 'a' + i, n: t, end: 1, check: null, ok: i ? [[1, '\u201cNo,\u201d it says, sounding almost sorry, and the wall hums through your teeth.', [['hurt', '2d6', 'psychic']]]] : [[1, 'The stone lips curve. Something drops from between them into your hand.', [['relic'], ['secrets']]]] }));
    opts = [...opts.slice(turn), ...opts.slice(0, turn)];
  }
  if (o.type === 'fountain' && o.town) { n = 'The fountain in the square'; text = 'Three stone children pour water from three stone jugs. Somebody has given one of them a hat.'; opts = opts.filter((x) => x.id === 'coin'); }
  return { n: o.name || n, text: o.who ? o.about : text, opts: (opts || []).map((x) => ({ ...x, off: x.once && st?.tried?.[x.id]?.includes(u?.id) ? `${u.name} has tried` : x.gold > gold ? 'Not enough gold' : '' })) };
}
