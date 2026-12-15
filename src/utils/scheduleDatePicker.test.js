import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultPickerDate, isCommittablePickerValue, pickerValueFromTextDate, textDateFromPickerValue } from './scheduleDatePicker.js';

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

test('isCommittablePickerValue skips the partial years Chrome reports while a year is typed', () => {
  // Typing "2027" into the year segment reports these one keystroke at a time.
  assert.deepEqual(['0002-09-05', '0020-09-05', '0202-09-05', '2027-09-05'].map(isCommittablePickerValue), [false, false, false, true]);
  assert.equal(isCommittablePickerValue(''), true, 'clearing the date is saved');
  assert.equal(isCommittablePickerValue('1999-01-01'), true);
  assert.equal(isCommittablePickerValue('2027-9-5'), false);
});
