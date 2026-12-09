import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { EMPTY_VALUE, FORM_NAME, formHref, formName, formWords } from './form-words.js';

test('a form reads as its title, intro, field rows and submit action; never its id', () => {
  const form = {
    id: 'rsvp-form', type: 'form', kind: 'questionnaire', title: ' RSVP ', intro: 'Tell us\nif you can come.',
    submit: { label: 'Send RSVP', href: 'https://example.test/rsvp' },
    questions: [
      { id: 'q1', type: 'text', prompt: 'Your name' },
      { id: 'q2', type: 'text', prompt: 'Email', placeholder: 'you@example.test' },
      { id: 'q3', type: 'yesno', prompt: 'Coming?' },
      { id: 'q4', type: 'single', prompt: 'Meal', options: ['Fish', { label: 'Vegetarian' }, ' '] },
      { id: 'q5', type: 'text', prompt: 'Guests', value: 2 },
      { id: 'q6', type: 'text' },
      'not a question',
    ],
  };
  deepEqual(formWords(form), {
    title: 'RSVP', intro: 'Tell us if you can come.', submit: 'Send RSVP', href: 'https://example.test/rsvp',
    fields: [
      { label: 'Your name', value: EMPTY_VALUE }, { label: 'Email', value: 'you@example.test' },
      { label: 'Coming?', value: 'Yes / No' }, { label: 'Meal', value: 'Fish / Vegetarian' },
      { label: 'Guests', value: '2' }, { label: 'Field 6', value: EMPTY_VALUE },
    ],
  });
  equal(JSON.stringify(formWords(form)).includes('rsvp-form'), false);
  equal(formName(form), 'RSVP');
});

test('a bare form is named "Form", submits with "Submit" and links nowhere unsafe', () => {
  const bare = { id: 'f', type: 'form' };
  deepEqual(formWords(bare), { title: '', intro: '', fields: [], submit: 'Submit', href: '' });
  equal(formName(bare), FORM_NAME);
  equal(formWords({ ...bare, submit: 'Join' })?.submit, 'Join');
  for (const href of ['#', 'javascript:alert(1)', '//evil.test', 'https://a b', 'mailto:x@example.test', 42]) {
    equal(formHref(href), '', String(href));
  }
  const kept = ['/rsvp', '#rsvp', 'https://example.test/rsvp'];
  deepEqual(kept.map(formHref), kept);
  equal(formWords({ id: 'p', type: 'paragraph', text: 'x' }), null);
  equal(formWords(null), null);
});

test('form words collapse whitespace and controls and fall back when no visible text remains', () => {
  deepEqual(formWords({
    type: 'form', title: '\u202e RSVP\u001b', intro: 'Tell\u001b\u0007\u202e us', submit: '\u0007\u202e',
    questions: [
      { prompt: '\u001b', label: 'Your\u202e name', value: '\u0007', placeholder: 'First\tname' },
      { prompt: 'Meal', options: ['\u0007', 'Fish\u001b', { label: 'Plant\u202ebased' }] },
    ],
  }), {
    title: 'RSVP', intro: 'Tell us', submit: 'Submit', href: '',
    fields: [{ label: 'Your name', value: 'First name' }, { label: 'Meal', value: 'Fish / Plant based' }],
  });
});
