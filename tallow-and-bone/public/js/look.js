// How a hero figure can look. The engine checks these choices; figures.js sculpts them.
export const SKINS = {
  human: ['#f0c9a4', '#dca57c', '#b87a52', '#8a5637', '#5a3826'], elf: ['#f3d9bf', '#e0b48c', '#b98a63', '#8fa3b8', '#6d5a80'], dwarf: ['#eabb95', '#d2946c', '#a86c48', '#7c4e35', '#8a8a92'],
  halfling: ['#f2cba6', '#dba379', '#b67b50', '#885638', '#5c3a28'], orc: ['#8aa564', '#6d8a52', '#5c7468', '#8b7a5a', '#7f5f6a'],
};
export const HAIRS = ['#2b2020', '#5b3620', '#a5552a', '#d9a94f', '#e6e0d2', '#7c2430', '#3b5f74'];
export const HAIR_NAMES = ['Black', 'Brown', 'Copper', 'Gold', 'White', 'Crimson', 'Slate'];
export const METALS = [['Steel', '#b9c0c8'], ['Gold', '#d9a441'], ['Bronze', '#a8683a'], ['Blackened', '#3a3b42']];
export const STYLES = { hair: ['short', 'long', 'tied', 'curls', 'mohawk', 'bald'], beard: ['none', 'short', 'full', 'braids'] };
// What each class wears on its head, for the "bare head" choice.
export const HEADGEAR = { fighter: 'Helm', barbarian: 'Horns', rogue: 'Hood', wizard: 'Hat', cleric: 'Circlet', ranger: 'Hood', bard: 'Hat', warlock: 'Hood' };
// fig = [skin, hair colour, hair style, beard, bare head, metal]
export const FIG = [5, HAIRS.length, STYLES.hair.length, STYLES.beard.length, 2, METALS.length];
export function defaultFig(cls, anc) {
  const h = [...(cls + anc)].reduce((s, c) => (s * 31 + c.charCodeAt(0)) >>> 0, 7), b = { dwarf: 3, human: [0, 1, 2][h % 3] }[anc] ?? 0;
  return [h % 3, (h >>> 3) % 5, (h >>> 6) % 4, cls === 'wizard' && anc !== 'halfling' ? 2 : cls === 'barbarian' && anc !== 'elf' ? Math.max(b, 2) : b, 0, 0];
}
export const cleanFig = (f, cls, anc) => { const d = defaultFig(cls, anc); return FIG.map((n, i) => (Array.isArray(f) && Number.isInteger(f[i]) && f[i] >= 0 && f[i] < n ? f[i] : d[i])); };
