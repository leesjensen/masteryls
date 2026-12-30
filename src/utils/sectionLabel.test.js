import test from 'node:test';
import assert from 'node:assert/strict';
import { learnerSectionLabel } from './sectionLabel.js';

const terms = [
  { id: 'fall', title: 'Fall 2026' },
  { id: 'winter', title: 'Winter 2027' },
];
const sections = [
  { id: 's1', termId: 'winter', title: 'Section 1 online' },
  { id: 's2', termId: 'fall', title: '📅 Fall 2026 TTh' },
  { id: 's3', termId: null, title: 'Founding Cohort' },
  { id: 's4', termId: 'fall', title: '  ' },
];

test('the label leads with the term, since section names repeat across terms', () => {
  assert.deepEqual(learnerSectionLabel({ sectionId: 's1', sections, terms }), { sectionTitle: 'Section 1 online', termTitle: 'Winter 2027', text: 'Winter 2027 · Section 1 online' });
});

test('the term is not repeated when the section name already includes it', () => {
  assert.equal(learnerSectionLabel({ sectionId: 's2', sections, terms }).text, '📅 Fall 2026 TTh');
});

test('a section without a term, or terms not loaded, shows the section alone', () => {
  assert.equal(learnerSectionLabel({ sectionId: 's3', sections, terms }).text, 'Founding Cohort');
  assert.equal(learnerSectionLabel({ sectionId: 's1', sections }).text, 'Section 1 online');
});

test('an unnamed section still says it is a section', () => {
  assert.equal(learnerSectionLabel({ sectionId: 's4', sections, terms }).text, 'Fall 2026 · Unnamed section');
});

test('no section (unsectioned course or staff) or an unknown one gives no label', () => {
  assert.equal(learnerSectionLabel({ sectionId: null, sections, terms }), null);
  assert.equal(learnerSectionLabel({ sectionId: 'gone', sections, terms }), null);
  assert.equal(learnerSectionLabel(), null);
});
