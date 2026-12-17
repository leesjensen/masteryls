import React from 'react';
import { ChevronLeft, ChevronRight, Eye } from 'lucide-react';
import TermFilterSelect from '../TermFilterSelect';
import { handleInAppLinkClick } from '../../utils/linkNavigation';

// The shared filter/navigation controls for staff review surfaces (interaction learner responses
// and interview All evaluations), so both read the same way:
//   Term (default current term; hidden when the course has no terms) · Learner (type part of a name
//   or email to keep only matching learners) · Observe (a link when `observeHref` is given, so it can
//   open in a new tab; a plain click calls onObserve) ·
//   Prev / N of M / Next (shown even at 0 of 0). Callers render it in one fixed place above the
//   content, so typing a filter that matches nobody never unmounts the input or loses focus.
export default function LearnerReviewToolbar({ termFilter, learnerQuery = '', onLearnerQueryChange, onObserve = null, observeHref = null, index = 0, count = 0, showPaging = true, onPrev, onNext }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {termFilter && <TermFilterSelect terms={termFilter.terms} termId={termFilter.termId} onChange={termFilter.setTermId} />}
      <label className="inline-flex items-center gap-1.5 text-xs text-gray-600">
        <span className="font-medium">Learner</span>
        <input type="search" aria-label="Filter by learner" value={learnerQuery} onChange={(event) => onLearnerQueryChange?.(event.target.value)} placeholder="Name or email" className="w-36 rounded border border-gray-300 bg-white px-1.5 py-1 text-xs text-gray-800 focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-400" />
      </label>
      {typeof onObserve === 'function' && (
        <a href={observeHref || undefined} onClick={(event) => (observeHref ? handleInAppLinkClick(event, onObserve) : onObserve())} aria-label="Observe" title="Observe this learner (right-click to open in a new tab)" className="inline-flex items-center rounded border border-blue-300 bg-white p-1 text-blue-700 hover:bg-blue-50">
          <Eye size={14} aria-hidden="true" />
        </a>
      )}
      {showPaging && (
        <>
          <button type="button" onClick={onPrev} disabled={index === 0 || count === 0} aria-label="Previous learner" title="Previous learner" className="inline-flex items-center rounded border border-gray-300 bg-white p-1 text-xs text-gray-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50">
            <ChevronLeft size={14} aria-hidden="true" />
          </button>
          {/* Sized (measured in the app font) for the widest "N of M" in this list, so paging never shifts the controls. */}
          <span className="inline-block whitespace-nowrap text-center text-xs tabular-nums text-gray-600" style={{ minWidth: `${String(count).length * 1.85 + 2.6}ch` }}>
            {count === 0 ? 0 : index + 1} of {count}
          </span>
          <button type="button" onClick={onNext} disabled={index >= count - 1} aria-label="Next learner" title="Next learner" className="inline-flex items-center rounded border border-gray-300 bg-white p-1 text-xs text-gray-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50">
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  );
}
