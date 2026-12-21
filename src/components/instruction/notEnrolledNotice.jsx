import React from 'react';
import { useNavigate } from 'react-router-dom';
import { handleInAppLinkClick } from '../../utils/linkNavigation.js';

// Shown to a signed-in viewer who opened a course they aren't enrolled in. The course is read-only
// for them: progress is never recorded without an enrollment, so interactions are disabled and
// assessment topics (exam, DRA, interview) are replaced by this notice.
export default function NotEnrolledNotice({ assessment = false }) {
  const navigate = useNavigate();
  return (
    <div role="status" data-testid="not-enrolled-notice" className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900">
      You're not enrolled in this course, so it is read-only and your work isn't saved. {assessment ? 'Enroll to take this assessment. ' : ''}
      <a href="/dashboard" onClick={(event) => handleInAppLinkClick(event, () => navigate('/dashboard'))} className="font-semibold underline underline-offset-2 hover:text-amber-950">
        Enroll from your dashboard
      </a>{' '}
      to save your progress.
    </div>
  );
}
