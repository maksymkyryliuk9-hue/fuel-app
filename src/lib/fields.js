// Editable profile numbers: label keys, units, ranges and quick picks for the editor sheet.
export const FIELDS = {
  h: { label: 'stats.height', unit: 'stats.unit.cm', step: 1, min: 140, max: 220, dp: 0, around: [-5, -1, 1, 5] },
  w: { label: 'stats.weight', unit: 'stats.unit.kg', step: 0.1, min: 40, max: 180, dp: 1, around: [-1, -0.5, 0.5, 1], bigStep: 0.5 },
  bf: { label: 'stats.bodyFat', unit: 'stats.unit.pct', step: 0.5, min: 5, max: 45, dp: 1, around: [-2, -1, 1, 2] },
  age: { label: 'stats.age', unit: 'stats.unit.years', step: 1, min: 14, max: 90, dp: 0, around: [-1, 1, 2, 3] },
  workDays: { label: 'stats.workDays', unit: 'stats.unit.perWeek', step: 1, min: 0, max: 7, dp: 0, presets: [3, 4, 5, 6] },
  lifts: { label: 'stats.lifting', unit: 'stats.unit.sessions', step: 1, min: 0, max: 7, dp: 0, presets: [2, 3, 4, 5] },
  workSteps: { label: 'stats.workSteps', unit: 'stats.unit.steps', step: 500, min: 0, max: 30000, dp: 0, presets: [8000, 10000, 12000, 15000] },
  offSteps: { label: 'stats.offSteps', unit: 'stats.unit.steps', step: 500, min: 0, max: 30000, dp: 0, presets: [3000, 5000, 7000, 10000] }
};

// Grams or millilitres of one food: the same limits when logging it and when editing it.
export const AMOUNT = { min: 1, max: 3000 };

export function roundTo(v, step) {
  const r = Math.round(v / step) * step;
  return Number(r.toFixed(4));
}
