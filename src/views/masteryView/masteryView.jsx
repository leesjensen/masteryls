import React from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowUp, ArrowDown, ArrowUpDown, Eye, UserMinus } from 'lucide-react';
import { deriveProgressSummary } from '../../utils/progressSummary.js';
import { buildPulseRosterEvidence } from '../../utils/pulseEvidence.js';
import { resolveCurrentTermId } from '../../utils/termFilter.js';
import Button from '../../components/ui/Button.jsx';
import Input from '../../components/ui/Input.jsx';
import Modal from '../../components/ui/Modal.jsx';
import Tabs from '../../components/Tabs.jsx';
import PulseArchive from './PulseArchive.jsx';
import MetricsPanel from './MetricsPanel.jsx';

const PAGE_SIZE = 50;

function formatDuration(seconds) {
  const s = Number(seconds);
  if (!Number.isFinite(s) || s <= 0) return '-';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return sec > 0 ? `${m}m ${sec}s` : `${m}m`;
  return `${sec}s`;
}

// Compares two already-derived rows by a column. Names/emails are trimmed so a stray leading
// space (invisible in the table, but significant to localeCompare) can't push a learner to an
// extreme; dates and the numeric columns compare naturally.
function compareRows(a, b, key) {
  switch (key) {
    case 'learnerName':
      return String(a.learnerName || '').trim().localeCompare(String(b.learnerName || '').trim());
    case 'learnerEmail':
      return String(a.learnerEmail || '').trim().localeCompare(String(b.learnerEmail || '').trim());
    case 'lastActivityAt': {
      const ad = a.lastActivityAt ? new Date(a.lastActivityAt).getTime() : 0;
      const bd = b.lastActivityAt ? new Date(b.lastActivityAt).getTime() : 0;
      return ad - bd;
    }
    default:
      return Number(a[key] || 0) - Number(b[key] || 0);
  }
}

// Manage-enrollment value for taking course staff out of every section (never a real section id).
const NO_SECTION = '__no-section__';

export default function MasteryView({ courseOps, startObserveSession = null }) {
  const navigate = useNavigate();
  const { courseId: routeCourseId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedSectionId = searchParams.get('section') || '';
  const requestedTermId = searchParams.get('term') || '';
  const [selectedCourseId, setSelectedCourseId] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState(null);
  // The full set of enrollments for the course (identity + trimmed progress). The client derives
  // metrics, then sorts/filters/paginates locally so ordering always matches the displayed values.
  const [allRows, setAllRows] = React.useState([]);
  const [enrolledCourseIds, setEnrolledCourseIds] = React.useState(new Set());
  const [filterText, setFilterText] = React.useState('');
  // The course's terms and the one the Roster, Metrics and Pulses tabs are scoped to. It defaults to
  // the current term; there is no "all terms" view. Only learners in that term's sections are shown,
  // so staff (who have no section) and past cohorts never load. Courses without terms show everyone.
  const [terms, setTerms] = React.useState([]);
  const [selectedTermId, setSelectedTermId] = React.useState('');
  // The section the roster is scoped to ('' = all sections in the selected term). The server
  // restricts the roster to this section (or term), so changing either refetches.
  const [selectedSectionId, setSelectedSectionId] = React.useState('');
  const [sort, setSort] = React.useState({ key: null, direction: 'asc' });
  const [selectedCourse, setSelectedCourse] = React.useState(null);
  const [masteryTab, setMasteryTab] = React.useState(() => {
    const t = searchParams.get('tab');
    return ['roster', 'metrics', 'pulses'].includes(t) ? t : 'roster';
  });
  // Reflect the active tab in the URL so it is shareable and survives a refresh (keeps ?section).
  const changeMasteryTab = (id) => {
    setMasteryTab(id);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('tab', id);
        return next;
      },
      { replace: true },
    );
  };
  const enrollmentDialogRef = React.useRef(null);
  const [enrollmentActionRow, setEnrollmentActionRow] = React.useState(null);
  const [moveSectionId, setMoveSectionId] = React.useState('');
  const [enrollmentActionBusy, setEnrollmentActionBusy] = React.useState(false);
  const [enrollmentActionError, setEnrollmentActionError] = React.useState(null);


  const courseOpsRef = React.useRef(courseOps);
  courseOpsRef.current = courseOps;

  const user = courseOps?.user;
  const canViewLearnerFilters = React.useMemo(() => {
    if (!user) {
      return false;
    }
    if (user.isRoot()) {
      return true;
    }
    return selectedCourseId ? user.isStaff?.(selectedCourseId) : user.isEditor() || user.isMentor?.();
  }, [user, selectedCourseId]);

  const availableCourses = React.useMemo(() => {
    const catalog = courseOpsRef.current?.service?.courseCatalog?.() || [];
    if (!user) {
      return [];
    }
    if (user.isRoot()) {
      return catalog;
    }
    return catalog.filter((entry) => user.isStaff?.(entry.id) || enrolledCourseIds.has(entry.id));
  }, [enrolledCourseIds, user]);

  const hasCourseAccess = React.useMemo(() => {
    if (!user || !selectedCourseId) {
      return false;
    }
    return user.isStaff?.(selectedCourseId) || enrolledCourseIds.has(selectedCourseId);
  }, [enrolledCourseIds, selectedCourseId, user]);
  const canObserveLearners = React.useMemo(() => Boolean(user && selectedCourseId && user.isStaff?.(selectedCourseId)), [user, selectedCourseId]);
  const canUnenrollLearners = React.useMemo(() => Boolean(user && selectedCourseId && user.canManageCourse?.(selectedCourseId)), [user, selectedCourseId]);
  const canManagePulses = Boolean(user && selectedCourseId && user.canManageCourse?.(selectedCourseId));
  // Mentors can read course/section pulses (any staff), but only root/editors generate or edit them.
  const canViewPulses = Boolean(user && selectedCourseId && user.isStaff?.(selectedCourseId));
  const hasActions = canObserveLearners || canUnenrollLearners;

  // Derive every displayed/sorted metric from the trimmed progress once per course load. This is
  // the single source of truth - the table never sorts on values it doesn't display.
  const derivedRows = React.useMemo(
    () =>
      allRows.map((row) => {
        const summary = deriveProgressSummary(row.progress, selectedCourse);
        return {
          enrollmentId: row.enrollmentId,
          learnerId: row.learnerId,
          progress: row.progress,
          sectionId: row.sectionId,
          selectedScheduleFileId: row.selectedScheduleFileId,
          learnerName: row.learnerName,
          learnerEmail: row.learnerEmail,
          isStaff: Boolean(row.isStaff),
          masteryPercent: summary.mastery,
          completedTopics: summary.completedTopics,
          examCompletedCount: summary.examCompletedCount,
          projectSubmittedCount: summary.projectSubmittedCount,
          totalTimeSpent: summary.totalTimeSpent,
          lastActivityAt: summary.lastActivityAt,
          attendedCount: row.attendedCount,
        };
      }),
    [allRows, selectedCourse],
  );

  // Term/section scope is applied server-side, so the client only text-filters.
  const filteredRows = React.useMemo(() => {
    const query = filterText.trim().toLowerCase();
    if (!query) return derivedRows;
    return derivedRows.filter((row) => String(row.learnerName || '').toLowerCase().includes(query) || String(row.learnerEmail || '').toLowerCase().includes(query));
  }, [derivedRows, filterText]);

  const sortedRows = React.useMemo(() => {
    if (!sort.key) return filteredRows;
    const dir = sort.direction === 'desc' ? -1 : 1;
    return [...filteredRows].sort((a, b) => compareRows(a, b, sort.key) * dir);
  }, [filteredRows, sort]);

  const displayedRows = React.useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return sortedRows.slice(start, start + PAGE_SIZE);
  }, [sortedRows, page]);

  const hasMore = page * PAGE_SIZE < sortedRows.length;

  // Keep the current page in range as the filtered/sorted set shrinks (e.g. filtering or unenroll).
  React.useEffect(() => {
    const maxPage = Math.max(1, Math.ceil(sortedRows.length / PAGE_SIZE));
    if (page > maxPage) {
      setPage(maxPage);
    }
  }, [sortedRows.length, page]);

  React.useEffect(() => {
    let cancelled = false;

    async function loadEnrollments() {
      if (!user || user.isRoot()) {
        setEnrolledCourseIds(new Set());
        return;
      }

      try {
        const enrollmentMap = await courseOpsRef.current.service.enrollments(user.id);
        if (!cancelled) {
          setEnrolledCourseIds(new Set(Array.from(enrollmentMap.keys())));
        }
      } catch {
        if (!cancelled) {
          setEnrolledCourseIds(new Set());
        }
      }
    }

    loadEnrollments();

    return () => {
      cancelled = true;
    };
  }, [user]);

  React.useEffect(() => {
    if (routeCourseId) {
      if (selectedCourseId !== routeCourseId) {
        setSelectedCourseId(routeCourseId);
        setPage(1);
      }
      return;
    }

    if ((!selectedCourseId || !availableCourses.some((course) => course.id === selectedCourseId)) && availableCourses.length > 0) {
      setSelectedCourseId(availableCourses[0].id);
      setPage(1);
    }
  }, [availableCourses, routeCourseId, selectedCourseId]);

  // Load the selected course (its sections drive the section filter) and reset the section scope.
  React.useEffect(() => {
    let cancelled = false;

    async function loadSelectedCourse() {
      if (!selectedCourseId) {
        if (!cancelled) {
          setSelectedCourse(null);
          setTerms([]);
          setSelectedTermId('');
          setSelectedSectionId('');
        }
        return;
      }

      try {
        const [course, courseTerms] = await Promise.all([courseOpsRef.current.getCourse(selectedCourseId), courseOpsRef.current.service.getCourseTerms(selectedCourseId).catch(() => [])]);
        if (cancelled) return;
        const termList = Array.isArray(courseTerms) ? courseTerms : [];
        // A ?section= deep link selects that section and its term; else ?term=, else the current term.
        const requestedSection = course?.sections?.find((section) => section.id === requestedSectionId) || null;
        const termId = requestedSection?.termId || (termList.some((term) => term.id === requestedTermId) ? requestedTermId : resolveCurrentTermId(termList));
        setTerms(termList);
        setSelectedTermId(termId);
        setSelectedSectionId(requestedSection ? requestedSection.id : '');
        setSelectedCourse(course || null);
        setPage(1);
      } catch {
        if (!cancelled) {
          setSelectedCourse(null);
          setTerms([]);
          setSelectedTermId('');
          setSelectedSectionId('');
        }
      }
    }

    loadSelectedCourse();

    return () => {
      cancelled = true;
    };
    // Read the deep-link params only when the course changes, not on every URL update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCourseId]);

  // Fetch the roster, scoped to the selected section ('' = all sections). Refetches when the section
  // changes; sorting, text filtering and pagination all happen client-side against the returned set.
  // Waits for the selected course object to resolve so sections and the attendance flag are ready.
  React.useEffect(() => {
    let cancelled = false;

    async function loadOverview() {
      if (!selectedCourseId || !hasCourseAccess || !selectedCourse || selectedCourse.id !== selectedCourseId) {
        if (!cancelled && (!selectedCourseId || !hasCourseAccess)) {
          setAllRows([]);
        }
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const result = await courseOpsRef.current.getMasteryOverview({ courseId: selectedCourseId, sectionId: selectedSectionId, termId: selectedTermId, includeAttendance: courseOpsRef.current.courseHasAttendance(selectedCourse) });
        if (!cancelled) {
          setAllRows(Array.isArray(result?.rows) ? result.rows : []);
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError.message || String(loadError));
          setAllRows([]);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadOverview();

    return () => {
      cancelled = true;
    };
  }, [hasCourseAccess, selectedCourseId, selectedCourse, selectedSectionId, selectedTermId]);

  function toggleSort(key) {
    setSort((prev) => (prev.key === key ? { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' } : { key, direction: 'asc' }));
    setPage(1);
  }

  function sortLabel(key, label) {
    let indicator;
    if (sort.key !== key) {
      indicator = <ArrowUpDown data-testid="sort-none" size={12} className="ml-1 inline opacity-40" aria-label="Not sorted" />;
    } else if (sort.direction === 'asc') {
      indicator = <ArrowUp data-testid="sort-asc" size={12} className="ml-1 inline" aria-label="Sorted ascending" />;
    } else {
      indicator = <ArrowDown data-testid="sort-desc" size={12} className="ml-1 inline" aria-label="Sorted descending" />;
    }
    return (
      <>
        {label}
        {indicator}
      </>
    );
  }

  function onSelectLearner(row) {
    if (!selectedCourseId || !row?.learnerId) return;
    navigate(`/course/${selectedCourseId}/mastery/learner/${row.learnerId}`);
  }

  function onObserveLearner(row, event) {
    event?.stopPropagation?.();
    if (!canObserveLearners || !selectedCourseId || typeof startObserveSession !== 'function') {
      return;
    }
    startObserveSession({
      courseId: selectedCourseId,
      learnerId: row.learnerId,
      learnerName: row.learnerName,
      learnerEmail: row.learnerEmail,
    });
    navigate(`/course/${selectedCourseId}`);
  }

  function openEnrollmentActions(row, event) {
    event?.stopPropagation?.();
    if (!canUnenrollLearners || !row?.enrollmentId) {
      return;
    }
    setEnrollmentActionRow(row);
    setMoveSectionId('');
    setEnrollmentActionError(null);
    enrollmentDialogRef.current?.showModal();
  }

  function closeEnrollmentActions(force = false) {
    if (enrollmentActionBusy && !force) return;
    enrollmentDialogRef.current?.close();
    setEnrollmentActionRow(null);
    setMoveSectionId('');
    setEnrollmentActionError(null);
  }

  async function unenrollSelectedLearner() {
    if (!canUnenrollLearners || !enrollmentActionRow?.enrollmentId) return;
    setEnrollmentActionBusy(true);
    try {
      await courseOpsRef.current.unenrollLearner({ enrollmentId: enrollmentActionRow.enrollmentId });
      setAllRows((prev) => prev.filter((row) => row.enrollmentId !== enrollmentActionRow.enrollmentId));
      setEnrollmentActionBusy(false);
      closeEnrollmentActions(true);
    } catch (actionError) {
      setEnrollmentActionError(actionError.message || String(actionError));
      setEnrollmentActionBusy(false);
    }
  }

  async function moveSelectedLearner() {
    if (!canUnenrollLearners || !enrollmentActionRow?.enrollmentId || !moveSectionId) return;
    const targetSectionId = moveSectionId === NO_SECTION ? null : moveSectionId;
    setEnrollmentActionBusy(true);
    try {
      await courseOpsRef.current.setEnrollmentSection(enrollmentActionRow.enrollmentId, targetSectionId);
      setAllRows((prev) => prev.flatMap((row) => {
        if (row.enrollmentId !== enrollmentActionRow.enrollmentId) return [row];
        // Drop the row once it falls outside the roster's scope (another section, or no section in a term).
        if ((selectedSectionId && selectedSectionId !== targetSectionId) || (selectedTermId && !targetSectionId)) return [];
        return [{ ...row, sectionId: targetSectionId }];
      }));
      setEnrollmentActionBusy(false);
      closeEnrollmentActions(true);
    } catch (actionError) {
      setEnrollmentActionError(actionError.message || String(actionError));
      setEnrollmentActionBusy(false);
    }
  }

  // Mirror a filter choice into the URL so it survives a refresh and can be shared.
  function setUrlParam(key, value) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  }

  // Pick a section from the dropdown to scope the roster ('' = all sections in the term).
  function onSectionSelect(sectionId) {
    setSelectedSectionId(sectionId);
    setUrlParam('section', sectionId);
    setPage(1);
  }

  // Switching term clears the section, since sections belong to one term.
  function onTermSelect(termId) {
    setSelectedTermId(termId);
    setSelectedSectionId('');
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('term', termId);
        next.delete('section');
        return next;
      },
      { replace: true },
    );
    setPage(1);
  }

  if (!user) {
    return (
      <div className="w-full min-w-0 max-w-7xl mx-auto p-4">
        <p className="text-gray-700">Please log in to view mastery.</p>
      </div>
    );
  }

  // Show a per-learner attended-class count only when attendance is enabled for the course.
  const showAttendance = courseOps.courseHasAttendance(selectedCourse);
  const colSpan = (hasActions ? 9 : 8) + (showAttendance ? 1 : 0);
  const isFiltering = filterText.trim().length > 0;
  const allCourseSections = Array.isArray(selectedCourse?.sections) ? selectedCourse.sections : [];
  // The sections offered as filters and pulse targets: the selected term's (all of them when the
  // course has no terms).
  const courseSections = selectedTermId ? allCourseSections.filter((section) => section.termId === selectedTermId) : allCourseSections;
  // Also show the loading row while the selected course is still resolving.
  const showLoading = loading || (Boolean(selectedCourseId) && hasCourseAccess && (!selectedCourse || selectedCourse.id !== selectedCourseId));

  function renderPagination() {
    return (
      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => setPage((prev) => Math.max(1, prev - 1))} disabled={page <= 1 || loading}>
          Previous
        </Button>
        <span className="text-sm text-gray-600">Page {page}</span>
        <Button type="button" variant="outline" size="sm" onClick={() => setPage((prev) => prev + 1)} disabled={!hasMore || loading}>
          Next
        </Button>
      </div>
    );
  }

  return (
    <>
    <div className="w-full min-w-0 max-w-7xl mx-auto self-start p-4 flex flex-col gap-4">
      {canViewLearnerFilters && terms.length > 0 && (
        <div className="flex items-center gap-1">
          <label htmlFor="masteryview-term" className="text-sm font-medium text-gray-700">
            Term
          </label>
          <select id="masteryview-term" value={selectedTermId} onChange={(e) => onTermSelect(e.target.value)} className="px-2 py-1 border border-gray-300 rounded-md text-sm shadow-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent" aria-label="Term">
            {terms.map((term) => (
              <option key={term.id} value={term.id}>
                {term.title || 'Untitled term'}
              </option>
            ))}
          </select>
        </div>
      )}
      <Tabs variant="scroll" active={masteryTab} onChange={changeMasteryTab} tabs={[{ id: 'roster', label: 'Roster' }, { id: 'metrics', label: 'Metrics' }, { id: 'pulses', label: 'Pulses' }]} />
      {masteryTab === 'metrics' && selectedCourse && <MetricsPanel key={selectedTermId || 'course'} courseOps={courseOps} course={selectedCourse} scope="staff" termId={selectedTermId} sections={courseSections} />}
      {masteryTab === 'pulses' && selectedCourse && canViewPulses && <>
        <PulseArchive key={`${selectedCourseId}-${selectedTermId}-${selectedSectionId || 'course'}`} courseOps={courseOps} course={selectedCourse} termId={selectedTermId} targetType={selectedSectionId ? 'section' : 'course'} targetId={selectedSectionId || selectedCourseId} targetName={selectedSectionId ? courseSections.find((section) => section.id === selectedSectionId)?.title : selectedCourse.title} canEdit={canManagePulses} canGenerate={canManagePulses} extraControls={<label className="text-sm">Pulse target<select className="ml-2 rounded border p-1" value={selectedSectionId || 'course'} onChange={(e) => onSectionSelect(e.target.value === 'course' ? '' : e.target.value)}><option value="course">Course</option>{courseSections.map((section) => <option key={section.id} value={section.id}>Section: {section.title}</option>)}</select></label>} evidence={buildPulseRosterEvidence(derivedRows, { sections: selectedSectionId ? courseSections.filter((section) => section.id === selectedSectionId) : courseSections, schedules: selectedCourse.schedules || [] })} rosterRows={derivedRows} sections={courseSections} />
      </>}
      {masteryTab === 'roster' && <>
      <div className={`grid grid-cols-1 ${canViewLearnerFilters ? 'md:grid-cols-2' : 'md:grid-cols-1'} gap-3`}>
        {canViewLearnerFilters && (
          <div className="relative">
            <label htmlFor="masteryview-filter" className="block text-sm font-medium text-gray-700 mb-1">
              Filter learner
            </label>
            <Input
              id="masteryview-filter"
              value={filterText}
              onChange={(e) => {
                setFilterText(e.target.value);
                setPage(1);
              }}
              placeholder="Name or email"
              autoComplete="off"
              aria-label="Filter learner"
            />
          </div>
        )}

        {canViewLearnerFilters && (
          <div className="flex items-end text-sm text-gray-600">
            <span>{isFiltering ? 'Matching learners' : 'Total learners'}: {isFiltering ? filteredRows.length : derivedRows.length}</span>
          </div>
        )}
      </div>

      {canViewLearnerFilters && courseSections.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex items-center gap-1">
            <label htmlFor="masteryview-section" className="text-sm font-medium text-gray-700">
              Section
            </label>
            <select id="masteryview-section" value={selectedSectionId} onChange={(e) => onSectionSelect(e.target.value)} className="px-2 py-1 border border-gray-300 rounded-md text-sm shadow-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent" aria-label="Section">
              <option value="">All sections</option>
              {courseSections.map((section) => (
                <option key={section.id} value={section.id}>
                  {section.title || 'Section'}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {error && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}

      {renderPagination()}

      <div className="overflow-x-auto overflow-y-clip border border-gray-200 rounded-md">
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 text-gray-700">
            <tr>
              {[
                ['learnerName', 'Learner'],
                ['learnerEmail', 'Email'],
                ['masteryPercent', 'Mastery'],
                ['completedTopics', 'Topics', 'Completed Topics'],
                ['examCompletedCount', 'Exams', 'Exams Completed'],
                ['projectSubmittedCount', 'Projects', 'Project Submits'],
                ...(showAttendance ? [['attendedCount', 'Classes', 'Classes Attended']] : []),
                ['totalTimeSpent', 'Time', 'Time Spent'],
                ['lastActivityAt', 'Last Activity'],
              ].map(([key, label, accessibleLabel = label]) => (
                <th key={key} className="text-left px-3 py-2 font-semibold">
                  <button type="button" aria-label={accessibleLabel} className="hover:text-gray-900 whitespace-nowrap" onClick={() => toggleSort(key)}>
                    {sortLabel(key, label)}
                  </button>
                </th>
              ))}
              {hasActions && <th className="text-left px-3 py-2 font-semibold">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {showLoading && (
              <tr>
                <td colSpan={colSpan} className="px-3 py-4 text-gray-500">
                  Loading MasteryView...
                </td>
              </tr>
            )}
            {!showLoading && displayedRows.length === 0 && (
              <tr>
                <td colSpan={colSpan} className="px-3 py-4 text-gray-500">
                  No learners found for this filter.
                </td>
              </tr>
            )}
            {!showLoading &&
              displayedRows.map((row) => (
                <tr key={row.enrollmentId} className="border-t border-gray-100 cursor-pointer hover:bg-gray-50" onClick={() => onSelectLearner(row)}>
                  <td className="px-3 py-2">{row.learnerName || 'Unknown learner'}</td>
                  <td className="px-3 py-2">{row.learnerEmail || '-'}</td>
                  <td className="px-3 py-2">{Number.isFinite(Number(row.masteryPercent)) ? `${Math.round(Number(row.masteryPercent))}%` : '0%'}</td>
                  <td className="px-3 py-2">{Number(row.completedTopics || 0)}</td>
                  <td className="px-3 py-2">{Number(row.examCompletedCount || 0)}</td>
                  <td className="px-3 py-2">{Number(row.projectSubmittedCount || 0)}</td>
                  {showAttendance && <td className="px-3 py-2">{Number(row.attendedCount || 0)}</td>}
                  <td className="px-3 py-2">{formatDuration(row.totalTimeSpent)}</td>
                  <td className="px-3 py-2">{row.lastActivityAt ? new Date(row.lastActivityAt).toLocaleString() : '-'}</td>
                  {hasActions && (
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        {canObserveLearners && (
                          <button
                            type="button"
                            aria-label={`Observe ${row.learnerName || row.learnerEmail || 'learner'}`}
                            title="Observe learner"
                            className="p-1.5 rounded border border-blue-300 text-blue-700 hover:bg-blue-50"
                            onClick={(event) => onObserveLearner(row, event)}
                          >
                            <Eye size={16} aria-hidden="true" />
                          </button>
                        )}
                        {canUnenrollLearners && (
                          <button
                            type="button"
                            aria-label={`Manage enrollment for ${row.learnerName || row.learnerEmail || 'learner'}`}
                            title="Manage enrollment"
                            className="p-1.5 rounded border border-gray-300 text-gray-700 hover:bg-gray-50"
                            onClick={(event) => openEnrollmentActions(row, event)}
                          >
                            <UserMinus size={16} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {renderPagination()}
      </>}
    </div>

    <Modal
      dialogRef={enrollmentDialogRef}
      title="Manage enrollment"
      aria-label="Manage enrollment"
      size="sm"
      onCancel={(event) => {
        event.preventDefault();
        closeEnrollmentActions();
      }}
    >
      {enrollmentActionRow && (
        <div className="space-y-4">
          <p className="text-sm text-gray-700">
            Update {enrollmentActionRow.learnerName || enrollmentActionRow.learnerEmail || 'this learner'}’s enrollment in this course.
          </p>
          <label className="block text-sm font-medium text-gray-700">
            Move to section
            <select
              aria-label="Move to section"
              value={moveSectionId}
              onChange={(event) => setMoveSectionId(event.target.value)}
              className="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Choose a different section…</option>
              {courseSections.filter((section) => section.id !== enrollmentActionRow.sectionId).map((section) => (
                <option key={section.id} value={section.id}>{section.title || 'Section'}</option>
              ))}
              {enrollmentActionRow.sectionId && enrollmentActionRow.isStaff && (
                <option value={NO_SECTION}>No section (staff)</option>
              )}
            </select>
          </label>
          {enrollmentActionError && <p role="alert" className="text-sm text-red-600">{enrollmentActionError}</p>}
          <div className="flex flex-wrap justify-between gap-2">
            <Button type="button" variant="danger" onClick={unenrollSelectedLearner} disabled={enrollmentActionBusy}>
              {enrollmentActionBusy ? 'Working…' : 'Unenroll'}
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={closeEnrollmentActions} disabled={enrollmentActionBusy}>Cancel</Button>
              <Button type="button" onClick={moveSelectedLearner} disabled={!moveSectionId || enrollmentActionBusy}>
                Move learner
              </Button>
            </div>
          </div>
        </div>
      )}
    </Modal>

    </>
  );
}

