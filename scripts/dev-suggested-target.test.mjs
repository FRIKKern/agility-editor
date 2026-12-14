import { test } from 'node:test';
import { checkSuggestedTarget } from './lib/suggested-target.mjs';

test('the suggested link target and its focus ring fit the inspector at large text', {
  timeout: 90000,
}, checkSuggestedTarget);
