import { describe, expect, it } from 'vitest';
import { classifyName } from './dictionary';

const aisle = (n: string) => classifyName(n)?.aisleId ?? null;

describe('classifyName', () => {
  it('range les articles courants dans le bon rayon', () => {
    expect(aisle('lait')).toBe('lait');
    expect(aisle('lait de coco')).toBe('cuisine-monde');
    expect(aisle('baguette')).toBe('boulangerie-fraiche');
    expect(aisle('poulet')).toBe('volailles');
  });
  it('ignore accents, pluriel et casse', () => {
    expect(aisle('POMMES')).toBe(aisle('pomme'));
    expect(aisle('Œufs')).toBe(aisle('oeuf'));
  });
  it('préfère le terme le plus spécifique', () => {
    expect(aisle('pomme de terre')).not.toBe(aisle('pomme'));
  });
  it('renvoie null pour un article inconnu', () => {
    expect(classifyName('zzzxqv')).toBeNull();
  });
});
