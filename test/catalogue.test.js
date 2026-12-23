import { describe, it, expect } from 'vitest';
import { clean, toProduct } from '../api/catalogue.js';

describe('catalogue helpers', () => {
  it('strips search syntax from queries', () => {
    expect(clean('skyr" stores:tesco (x)')).toBe('skyr stores tesco x');
    expect(clean('творог 5%')).toBe('творог 5');
  });
  it('maps label data and drops products without nutrition', () => {
    const p = toProduct({ code: '20692230', product_name: 'SKYR NATURAL', brands: 'xx:Milbona', quantity: '450 g', serving_quantity: 150, nutriments: { 'energy-kcal_100g': 60, proteins_100g: 11, carbohydrates_100g: 4, fat_100g: 0.2 } });
    expect(p).toMatchObject({ name: 'Skyr Natural', brand: 'Milbona', servingG: 150, liquid: false, per100: { kcal: 60, p: 11, c: 4, f: 0.2 } });
    expect(toProduct({ code: '1', product_name: 'Mystery', nutriments: {} })).toBeNull();
    expect(toProduct({ code: '2', product_name: 'Milk', quantity: '1 l', nutriments: { energy_100g: 268, proteins_100g: 3.3, carbohydrates_100g: 4.8, fat_100g: 3.5 } })).toMatchObject({ liquid: true, per100: { kcal: 64.1 } });
  });
  it('accepts water and diet drinks, but not a 0 that contradicts the rest of the label', () => {
    const drink = (nutriments) => toProduct({ code: '3', product_name: 'Drink', quantity: '500 ml', nutriments });
    expect(drink({ 'energy-kcal_100g': 0, proteins_100g: 0, carbohydrates_100g: 0, fat_100g: 0 })).toMatchObject({ per100: { kcal: 0, p: 0, c: 0, f: 0 } });
    expect(drink({ 'energy-kcal_100g': 0 })).toMatchObject({ per100: { kcal: 0, p: 0, c: 0, f: 0 } });
    expect(drink({ 'energy-kcal_100g': 0, proteins_100g: 20, carbohydrates_100g: 3, fat_100g: 5 })).toBeNull();
    expect(drink({ 'energy-kcal_100g': 40 })).toBeNull();
  });
});
