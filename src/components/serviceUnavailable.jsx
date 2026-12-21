import React from 'react';
import Button from './ui/Button.jsx';

// Full-screen notice for when the classroom can't confirm the learner's enrollment (the lookup
// failed twice). Opening the course anyway would treat an enrolled learner as unenrolled, so the
// classroom stops here instead and offers a retry.
export default function ServiceUnavailable({ onRetry }) {
  return (
    <div role="alert" data-testid="service-unavailable" className="flex min-h-dvh flex-col items-center justify-center gap-4 p-4 text-center">
      <h1 className="text-3xl font-bold text-blue-500">MasteryLS is currently unavailable</h1>
      <p className="text-lg text-gray-500">We couldn't load your course enrollment. Please try again later.</p>
      <Button onClick={onRetry}>Try again</Button>
    </div>
  );
}
