import React from 'react';
import Button from './ui/Button.jsx';

// Full-screen notice for when the classroom can't load something it needs even after retrying:
// the learner's enrollment (opening the course anyway would treat an enrolled learner as
// unenrolled) or the course's content from GitHub. The classroom stops here and offers a retry.
// `title`/`message`/`statusUrl` explain what failed (see describeGitHubContentError).
export default function ServiceUnavailable({ onRetry, title = 'MasteryLS is currently unavailable', message = "We couldn't load your course enrollment. Please try again later.", statusUrl = null }) {
  return (
    <div role="alert" data-testid="service-unavailable" className="flex min-h-dvh flex-col items-center justify-center gap-4 p-4 text-center">
      <h1 className="text-3xl font-bold text-blue-500">{title}</h1>
      <p className="max-w-xl text-lg text-gray-500">{message}</p>
      {statusUrl && (
        <a href={statusUrl} target="_blank" rel="noopener noreferrer" className="text-sm text-blue-600 underline">
          Check GitHub's status
        </a>
      )}
      <Button onClick={onRetry}>Try again</Button>
    </div>
  );
}
