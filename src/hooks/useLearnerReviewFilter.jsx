import React from 'react';
import { filterRowsByLearnerQuery } from '../utils/learnerFilter';

// Shared filter state for staff review surfaces: rows are first scoped to the selected term
// (`termFilter.inTerm`), then to learners whose name or email contains the typed query ('' = all).
// `index` pages through the filtered rows and resets whenever the filter or the rows change.
export default function useLearnerReviewFilter({ rows, learnersById, termFilter }) {
  const [query, setQuery] = React.useState('');
  const [index, setIndex] = React.useState(0);

  const termRows = React.useMemo(() => (rows || []).filter((row) => termFilter.inTerm(row.userId)), [rows, termFilter.inTerm]);
  const filtered = React.useMemo(() => filterRowsByLearnerQuery(termRows, query, learnersById), [termRows, query, learnersById]);

  React.useEffect(() => {
    setIndex(0);
  }, [termFilter.termId, query, rows]);

  const safeIndex = Math.min(index, Math.max(0, filtered.length - 1));
  return {
    termRows,
    query,
    setQuery,
    isFiltering: query.trim() !== '',
    filtered,
    index: safeIndex,
    current: filtered[safeIndex] || null,
    prev: () => setIndex(Math.max(0, safeIndex - 1)),
    next: () => setIndex(Math.min(filtered.length - 1, safeIndex + 1)),
  };
}
