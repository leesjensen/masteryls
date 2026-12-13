import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultPickerDate, pickerValueFromTextDate, textDateFromPickerValue } from './scheduleDatePicker.js';

test('defaultPickerDate uses the nearest earlier entry that has a date', () => {
  assert.equal(defaultPickerDate(['Tue Jan 13 2026', 'Thu Jan 15 2026', ''], new Date(2026, 5, 1)), '2026-01-15');
});

test('defaultPickerDate falls back to today (local date) when no earlier entry has a date', () => {
  assert.equal(defaultPickerDate([], new Date(2026, 11, 12, 23, 30)), '2026-12-12');
  assert.equal(defaultPickerDate(['', '  '], new Date(2026, 0, 5)), '2026-01-05');
});

test('picker and text dates round-trip', () => {
  assert.equal(textDateFromPickerValue('2026-01-15'), 'Thu Jan 15, 2026');
  assert.equal(pickerValueFromTextDate('Thu Jan 15, 2026'), '2026-01-15');
  assert.equal(pickerValueFromTextDate(''), '');
});
