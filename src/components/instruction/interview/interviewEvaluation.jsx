import React from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, ListChecks } from 'lucide-react';
import { EvidenceBadge, getRatingTone, formatWholeNumber } from '../../shared/EvaluationDimension';
import { computeInterviewScore, interviewImprovementTips, readInterviewConcerns, INTERVIEW_CATEGORY_WEIGHTS } from './interviewScore';
import { formatDurationShort } from '../../../utils/metricsRange';
import { coverageLabel } from '../../../utils/assessmentCoverage';
import PasteChip from './pasteChip';

const CONCERN_STYLES = {
  Minor: { badge: 'bg-yellow-100 text-yellow-800 border-yellow-300', row: 'border-yellow-200 bg-yellow-50' },
  Moderate: { badge: 'bg-orange-100 text-orange-800 border-orange-300', row: 'border-orange-200 bg-orange-50' },
  Major: { badge: 'bg-red-100 text-red-800 border-red-300', row: 'border-red-200 bg-red-50' },
};


function CategoryTile({ label, category, weight }) {
  const tone = getRatingTone(category.level);
  return (
    <div className={`rounded-lg border px-3 py-2 ${tone.chip}`} data-testid={`interview-category-${label.toLowerCase()}`}>
      <div className="text-[11px] font-semibold uppercase tracking-wide opacity-80">
        {label} · {Math.round(weight * 100)}%
      </div>
      <div className="mt-1 flex items-baseline gap-2">
        <span className="text-xl font-bold">{formatWholeNumber(category.score)}</span>
        <span className="text-xs font-semibold">{category.level}</span>
      </div>
    </div>
  );
}

function ComponentRow({ component, required }) {
  const [open, setOpen] = React.useState(false);
  const hasEvidence = component.items.length > 0;
  const tone = getRatingTone(component.level);

  return (
    <div className="rounded-md border border-gray-200 bg-white" data-testid="interview-component">
      <button type="button" className={`w-full px-3 py-2 text-left ${hasEvidence ? 'cursor-pointer' : 'cursor-default'}`} onClick={() => hasEvidence && setOpen((value) => !value)} disabled={!hasEvidence}>
        <div className="flex items-start gap-3">
          <div className="pt-0.5 text-gray-400">{hasEvidence ? open ? <ChevronDown size={16} /> : <ChevronRight size={16} /> : <div className="w-4" />}</div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-gray-800">{component.name}</div>
                {component.summary && <div className="text-xs text-gray-500">{component.summary}</div>}
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${tone.chip}`}>{component.level}</span>
                <span className="whitespace-nowrap text-[11px] text-gray-500" data-testid="interview-component-points">
                  {hasEvidence ? `${component.net >= 0 ? '+' : ''}${component.net} of ${required} points` : 'No evidence yet'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </button>
      {open && hasEvidence && (
        <div className="border-t border-gray-100 px-6 py-2">
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Evidence</div>
          <ul className="list-disc space-y-1 pl-4 text-xs text-gray-600">
            {component.items.map((item, index) => (
              <li key={index}>
                {item.detail} <EvidenceBadge item={item} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function CategoryCard({ label, description, category, required }) {
  const tone = getRatingTone(category.level);
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-bold text-gray-900">{label}</div>
          <div className="text-xs text-gray-500">{description}</div>
          {category.summary && <div className="mt-1 text-xs text-gray-700">{category.summary}</div>}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${tone.chip}`}>{category.level}</span>
          <span className="text-[11px] font-medium text-gray-500">{formatWholeNumber(category.score)}/100</span>
        </div>
      </div>
      <div className="mt-3 space-y-2">
        {category.components.map((component) => (
          <ComponentRow key={component.name} component={component} required={required} />
        ))}
      </div>
    </div>
  );
}

function formatCompletedDate(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// `completedAt` (date/epoch) and `elapsedSeconds` (start → completion, breaks included) are
// optional; the snapshot shows them only for a completed run (omitted mid-run / unknown).
// `pastes` ({ pasteCount, pastedWords, responseWords }) is passed only for staff viewers.
export default function InterviewEvaluation({ evaluation, difficulty = 3, completedAt = null, elapsedSeconds = null, pastes = null }) {
  if (!evaluation) return null;

  const result = computeInterviewScore(evaluation, difficulty);
  if (!result) return null;

  const { competency, disposition, rawScore, level, coverage, required } = result;
  const concerns = readInterviewConcerns(evaluation);
  const tips = interviewImprovementTips(evaluation, result);
  const summary = typeof evaluation.summary === 'string' ? evaluation.summary.trim() : '';
  const overallTone = getRatingTone(level);

  return (
    <div className="not-prose space-y-4">
      <div className="rounded-2xl border border-gray-200 bg-gradient-to-br from-white to-gray-50 p-4 shadow-sm">
        <div className="text-xs font-semibold uppercase tracking-[0.18em] text-gray-500">Evaluation Snapshot</div>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <div className="text-2xl font-bold text-gray-900" data-testid="interview-total-score">
            {formatWholeNumber(rawScore)} / 100
          </div>
          <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${overallTone.chip}`}>{level}</span>
          <span className="rounded-full border border-gray-300 bg-gray-100 px-2.5 py-1 text-xs font-semibold text-gray-700">Difficulty {difficulty}</span>
          {pastes && <PasteChip {...pastes} />}
        </div>
        {formatCompletedDate(completedAt) && (
          <div className="mt-2 text-sm text-gray-700" data-testid="interview-evaluation-completion">
            Completed {formatCompletedDate(completedAt)}
            {elapsedSeconds != null && <span title="Time from starting the interview to completing it (includes any breaks)"> · Total time {formatDurationShort(elapsedSeconds)}</span>}
          </div>
        )}
        {coverage && (
          <div className="mt-2 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="assessment-coverage-notice">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <span>
              Ended early: {coverageLabel(coverage, 'session')} completed, so the score is scaled to {coverage.total - coverage.notCompleted.length}/{coverage.total}.
            </span>
          </div>
        )}
        <div className="mt-3 grid grid-cols-2 gap-3">
          <CategoryTile label="Competency" category={competency} weight={INTERVIEW_CATEGORY_WEIGHTS.competency} />
          <CategoryTile label="Disposition" category={disposition} weight={INTERVIEW_CATEGORY_WEIGHTS.disposition} />
        </div>
        <div className="mt-3 text-xs text-gray-600" data-testid="interview-score-explanation">
          Each piece of evidence adds or removes the points on its chip. At difficulty {difficulty}, a component needs {required} points to reach Exemplary. Your score is {Math.round(INTERVIEW_CATEGORY_WEIGHTS.competency * 100)}% Competency + {Math.round(INTERVIEW_CATEGORY_WEIGHTS.disposition * 100)}% Disposition{coverage ? ', scaled by the sessions you completed' : ''}.
        </div>
      </div>

      {concerns.length > 0 && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3" data-testid="interview-concerns">
          <div className="mb-2 flex items-center gap-2 text-sm font-bold text-red-800">
            <AlertTriangle size={16} />
            Concerns
          </div>
          <div className="space-y-2">
            {concerns.map((c, i) => {
              const s = CONCERN_STYLES[c.severity] || CONCERN_STYLES.Minor;
              return (
                <div key={i} className={`rounded-lg border px-3 py-2 ${s.row}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-gray-800">{c.name}</span>
                    <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${s.badge}`}>{c.severity}</span>
                  </div>
                  {c.description && <p className="mt-1 text-xs text-gray-700">{c.description}</p>}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {(summary || tips.length > 0) && (
        <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4" data-testid="interview-feedback">
          {summary && <p className="text-sm leading-relaxed text-gray-800">{summary}</p>}
          {tips.length > 0 && (
            <div className={summary ? 'mt-3' : ''}>
              <div className="mb-1 flex items-center gap-2 text-sm font-bold text-blue-900">
                <ListChecks size={16} />
                How to improve
              </div>
              <ol className="list-decimal space-y-2 pl-6 text-sm text-gray-800">
                {tips.map((t, index) => (
                  <li key={index} data-testid="interview-improvement-tip">
                    {t.component && (
                      <span className="mr-1.5 inline-flex items-center gap-1 align-middle">
                        <span className="font-semibold text-gray-900">{t.component}</span>
                        <span className={`rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${getRatingTone(t.level).chip}`}>{t.level}</span>
                      </span>
                    )}
                    {t.tip}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}

      <CategoryCard label="Competency" description="Can you do the job?" category={competency} required={required} />
      <CategoryCard label="Disposition" description="How do you show up: curiosity, collaboration, and demeanor." category={disposition} required={required} />
    </div>
  );
}
