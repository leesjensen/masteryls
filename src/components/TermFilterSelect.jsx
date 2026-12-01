import React from 'react';

// Shared Term dropdown for overseer observation surfaces. "All terms" ('') is always offered;
// the default selection is the current term (set by useTermFilter). Renders nothing when the
// course has no terms, so schedule-less/legacy courses show no filter.
export default function TermFilterSelect({ terms, termId, onChange, className = '', label = 'Term' }) {
  if (!Array.isArray(terms) || terms.length === 0) return null;
  return (
    <label className={`inline-flex items-center gap-1.5 text-xs text-gray-600 ${className}`}>
      <span className="font-medium">{label}</span>
      <select
        aria-label="Filter by term"
        value={termId}
        onChange={(event) => onChange?.(event.target.value)}
        className="rounded border border-gray-300 bg-white px-1.5 py-1 text-xs text-gray-800 focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-400"
      >
        <option value="">All terms</option>
        {terms.map((term) => (
          <option key={term.id} value={term.id}>{term.title || 'Untitled term'}</option>
        ))}
      </select>
    </label>
  );
}
