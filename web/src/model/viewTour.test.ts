import test from 'node:test';
import assert from 'node:assert/strict';
import { setLanguage } from '../i18n';
import { markTourSeen, tourSeen, tourSteps } from './viewTour';

test('all six views have localized steps pointing to the same controls in both languages', () => {
  for (const view of ['topology','types','monitoring','pipelines','security','cleanup'] as const) {
    const steps = tourSteps(view);
    assert.ok(steps.length >= 2);
    assert.equal(new Set(steps.map(s => s.target)).size, steps.length);
    try {
      setLanguage('en');
      const translated = tourSteps(view);
      assert.deepEqual(translated.map(s => s.target), steps.map(s => s.target));
      for (const {title, body} of translated) assert.doesNotMatch(title + body, /[가-힣]/);
    } finally { setLanguage('ko'); }
  }
  assert.deepEqual(tourSteps('cleanup', false).map(s => s.target), ['.cleanup-heading button']);
});

test('first visits are remembered per view, with a session fallback if storage is blocked', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const saved = new Map([['orrery.tour.types','1']]);
  try {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: {localStorage: {
      getItem: (key: string) => saved.get(key),
      setItem: (key: string, value: string) => saved.set(key, value),
    }}});
    assert.equal(tourSeen('types'), true);
    assert.equal(tourSeen('security'), false);
    markTourSeen('security');
    assert.equal(saved.get('orrery.tour.security'), '1');
    assert.equal(tourSeen('monitoring'), false);
    Object.defineProperty(globalThis, 'window', { configurable: true, value: {
      get localStorage() { throw new Error('storage unavailable'); }
    }});
    assert.equal(tourSeen('monitoring'), false);
    markTourSeen('monitoring');
    assert.equal(tourSeen('monitoring'), true);
    assert.equal(tourSeen('cleanup'), false);
  } finally {
    if (original) Object.defineProperty(globalThis, 'window', original);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});

test('visiting one tour suppresses automatic dialogs elsewhere while manual steps remain available', async () => {
  const tour = await import('./viewTour');
  markTourSeen('types');
  assert.equal(tour.shouldStartTour(),false);
  assert.ok(tourSteps('cleanup').length > 1);
});
