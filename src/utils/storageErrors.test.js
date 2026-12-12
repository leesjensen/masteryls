import test from 'node:test';
import assert from 'node:assert/strict';
import { isStorageNotFound } from './storageErrors.js';

test('isStorageNotFound recognizes only a missing object', () => {
  assert.equal(isStorageNotFound({ name: 'StorageApiError', message: 'Object not found', status: 400, statusCode: '404' }), true);
  assert.equal(isStorageNotFound({ status: 404 }), true);
  assert.equal(isStorageNotFound({ message: 'not_found' }), true);
  assert.equal(isStorageNotFound({ message: 'Failed to fetch' }), false);
  assert.equal(isStorageNotFound({ message: 'JWT expired', status: 400, statusCode: '403' }), false);
  assert.equal(isStorageNotFound({ message: 'Internal error', status: 500, statusCode: '500' }), false);
  assert.equal(isStorageNotFound(null), false);
});

test('isTransientStorageError retries network and server failures only', async () => {
  const { isTransientStorageError } = await import('./storageErrors.js');
  assert.equal(isTransientStorageError({ name: 'StorageUnknownError', message: 'NetworkError when attempting to fetch resource.' }), true);
  assert.equal(isTransientStorageError(new Error('Failed to fetch')), true);
  assert.equal(isTransientStorageError(Object.assign(new Error('x'), { cause: { name: 'StorageApiError', status: 503, message: 'Service Unavailable' } })), true);
  assert.equal(isTransientStorageError({ status: 429, message: 'Too many requests' }), true);
  assert.equal(isTransientStorageError({ name: 'StorageApiError', status: 403, statusCode: '403', message: 'new row violates row-level security policy' }), false);
  assert.equal(isTransientStorageError({ name: 'StorageApiError', status: 400, statusCode: '413', message: 'Payload too large' }), false);
  assert.equal(isTransientStorageError(null), false);
});
