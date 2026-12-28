import React from 'react';
import Button from './ui/Button.jsx';
import { describeGitHubContentError } from '../utils/githubRawFetch.js';

// Shown in place of a topic or schedule whose Markdown couldn't be read from GitHub even after
// retrying (GitHub's raw-file servers occasionally fail). It says what failed and offers a retry.
export default function ContentLoadError({ onRetry, error, what = 'topic' }) {
  const { title, message, statusUrl } = describeGitHubContentError(error, what);
  return (
    <div role="alert" data-testid="content-load-error" className="mx-auto my-12 flex max-w-md flex-col items-center gap-3 rounded-md border border-amber-300 bg-amber-50 p-6 text-center text-amber-900">
      <p className="font-semibold">{title}.</p>
      <p className="text-sm">{message}</p>
      {statusUrl && (
        <a href={statusUrl} target="_blank" rel="noopener noreferrer" className="text-sm underline">
          Check GitHub's status
        </a>
      )}
      <Button onClick={onRetry}>Try again</Button>
    </div>
  );
}
