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
