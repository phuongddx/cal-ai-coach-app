/**
 * Guard (U-84 B): two exact rules over the sources under src/features/**.
 *
 *  1. A file that calls `useSyncExternalStore` must use what it returns. The app compiles with the
 *     React Compiler, which memoizes reads of a mutable model; a view that subscribes, throws the
 *     result away and reads `model.something()` in render freezes on the first value. Jest does not
 *     run the compiler, so the shape is invisible to `npm test`.
 *  2. `.getSnapshot(` is never CALLED outside the model that defines it. A snapshot is read through
 *     `useSyncExternalStore(model.subscribe, model.getSnapshot)`; `model.getSnapshot()` in a view is
 *     the read of the unfixed snapshot (U-84 A). A reference (`model.getSnapshot` as an argument)
 *     passes. On the tree at cfa35a5 it flags four lines in three files: coach/screens/CoachView.tsx
 *     (65 and 74, twice), progress/screens/AchievementsView.tsx (61) and
 *     diary/screens/DiaryDayView.tsx (91).
 *
 * WHAT THIS GUARD CANNOT SEE (the review of U-84, finding B2). It is a text scan, not a compiler.
 *  - Rule 1 looks only at files that contain the text `useSyncExternalStore(`. A component that
 *    reads a model in render and has no subscription at all is invisible to it: that was the shape
 *    of WeeklyEnergyView and AchievementsView before U-84 B fixed them (it flags 7 files on the tree
 *    before the fixes, and neither of those two is among them).
 *  - A file that uses the snapshot AND reads `model.x()` beside it passes; so does a `useMemo` keyed
 *    on the model, a destructured binding that is never read, a binding whose name is read in
 *    another component of the same file, and an aliased import or a wrapper hook.
 *  - It fails on code that is sound: `React.useSyncExternalStore(` with its result used, a call
 *    inside a JSX brace or an array, and a call quoted in a string (only comments are blanked,
 *    not strings).
 *  - It scans src/features only; src/app (the Profile tab reads `model.stats` in render) is out.
 *
 * THE LIMITS OF RULE 2 (the review of PR 74, note 3). Also a text scan.
 *  - A file named `*Model.ts` is exempt whole, not only for its own accessor: a model that calls the
 *    accessor of another model passes.
 *  - A reference called under another name passes (`const read = model.getSnapshot; read()`, a
 *    destructured `getSnapshot`), and so do `model.getSnapshot?.()` and `model.getSnapshot!()`,
 *    because the pattern wants `(` right after the name.
 *  - A `.getSnapshot(` inside a string literal is flagged: only comments are blanked.
 *  - A hook path `useXModel.ts` is NOT exempt: it is scanned and its call is flagged (one assertion
 *    in 'lets a model call its own accessor, and ignores comments' pins it).
 * The reliable check is `npm run test:compiler` with a mounted-change test per view.
 *
 * Run: `npm run test:guard` (Node's own runner, no Jest, no compiler).
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const FEATURES = fileURLToPath(new URL('.', import.meta.url));
const APP_ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** Source files only: tests and the story/fixture helpers do not ship in the bundle. */
function sourceFiles(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name === '__tests__' || name === '__snapshots__' || name === 'node_modules') continue;
      files.push(...sourceFiles(path));
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) {
      files.push(path);
    }
  }
  return files;
}

/** Comments blanked out (strings are not), same length, so offsets and line numbers stay true. */
function blank(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, (m) => ' '.repeat(m.length));
}

/**
 * The calls of `useSyncExternalStore(` whose result is not used. Two shapes count as unused:
 * a bare statement (`useSyncExternalStore(...)`), and a binding that is never read again
 * (`const x = useSyncExternalStore(...)` with no other `x` in the file).
 */
export function unusedResults(source) {
  const text = blank(source);
  const found = [];
  const call = /\buseSyncExternalStore\s*\(/g;
  for (let match = call.exec(text); match !== null; match = call.exec(text)) {
    const before = text.slice(0, match.index);
    const line = before.split('\n').length;
    const prefix = before.trimEnd();
    const last = prefix.slice(-1);
    const word = /([A-Za-z_$][\w$]*)$/.exec(prefix)?.[1];
    if (word === 'return' || prefix.endsWith('=>')) continue;
    if (last === '=' && !prefix.endsWith('==')) {
      const binding = /([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=$/.exec(prefix)?.[1];
      if (binding !== undefined) {
        const reads = text.match(new RegExp(`(?<![\\w$.])${binding.replace('$', '\\$')}(?![\\w$])`, 'g')) ?? [];
        // One occurrence is the declaration itself.
        if (reads.length <= 1) found.push({ line, why: `\`${binding}\` is assigned and never read` });
      }
      continue;
    }
    // An argument, a property value or a ternary branch uses the result.
    if (last === '(' || last === ',' || last === ':' || last === '?') continue;
    found.push({ line, why: 'the result is thrown away (a bare statement)' });
  }
  return found;
}

/**
 * The calls of `.getSnapshot(` in a file that is not a model. The model that defines a snapshot
 * (`xModel.ts`, not the `useXModel.ts` hook) may call its own accessor; a view or a hook may not.
 */
export function snapshotCalls(source, file = 'View.tsx') {
  if (/(^|\/)(?!use)[A-Za-z]*Model\.ts$/.test(file)) return [];
  const text = blank(source);
  const found = [];
  const call = /\.getSnapshot\s*\(/g;
  for (let match = call.exec(text); match !== null; match = call.exec(text)) {
    found.push({ line: text.slice(0, match.index).split('\n').length });
  }
  return found;
}

describe('the detector', () => {
  test('flags a bare statement', () => {
    const source = `import { useSyncExternalStore } from 'react';\nexport function V({ model }) {\n  useSyncExternalStore(model.subscribe, model.getRevision);\n  return model.title();\n}\n`;
    assert.equal(unusedResults(source).length, 1);
  });
  test('flags a binding that is never read', () => {
    const source = `function V({ model }) {\n  const snapshot = useSyncExternalStore(model.subscribe, model.getSnapshot);\n  return model.title();\n}\n`;
    assert.equal(unusedResults(source).length, 1);
  });
  test('passes a returned result, a read binding and a destructured binding', () => {
    assert.deepEqual(unusedResults(`export function useX(m) {\n  return useSyncExternalStore(m.subscribe, m.getSnapshot);\n}\n`), []);
    assert.deepEqual(unusedResults(`function V() {\n  const snapshot = useSyncExternalStore(a, b);\n  return snapshot.title;\n}\n`), []);
    assert.deepEqual(unusedResults(`function V() {\n  const { a, b } = useSyncExternalStore(x, y);\n  return a + b;\n}\n`), []);
  });
  test('ignores the import and comments', () => {
    const source = `import { useSyncExternalStore } from 'react';\n// useSyncExternalStore(a, b);\n/* useSyncExternalStore(a, b) */\n`;
    assert.deepEqual(unusedResults(source), []);
  });
  test('flags a model.getSnapshot() call in a view, not a reference to it', () => {
    assert.equal(snapshotCalls(`function V({ model }) {\n  const snapshot = model.getSnapshot();\n  return snapshot.title;\n}\n`).length, 1);
    assert.deepEqual(snapshotCalls(`const s = useSyncExternalStore(model.subscribe, model.getSnapshot, model.getSnapshot);\n`), []);
  });
  test('lets a model call its own accessor, and ignores comments', () => {
    assert.deepEqual(snapshotCalls(`const x = this.getSnapshot();\nconst y = model.getSnapshot();\n`, 'src/features/x/xModel.ts'), []);
    assert.deepEqual(snapshotCalls(`// model.getSnapshot()\n/* model.getSnapshot() */\n`), []);
    // A hook (`useXModel.ts`) is scanned, not exempt: its call is flagged.
    assert.equal(snapshotCalls(`const s = model.getSnapshot();\n`, 'src/features/today/useTodayModel.ts').length, 1);
  });
});

describe('src/features/**', () => {
  const files = sourceFiles(FEATURES);

  test('the scan sees the feature sources', () => {
    assert.ok(files.length > 50, `expected more than 50 source files, found ${files.length}`);
  });

  test('no file calls useSyncExternalStore without using its result', () => {
    const offences = [];
    for (const file of files) {
      for (const { line, why } of unusedResults(readFileSync(file, 'utf8'))) {
        offences.push(`${relative(APP_ROOT, file)}:${line}: ${why}`);
      }
    }
    assert.deepEqual(offences, [], `useSyncExternalStore result unused:\n${offences.join('\n')}`);
  });
});

describe('src/features/** (rule 2)', () => {
  test('no view or hook calls model.getSnapshot()', () => {
    const offences = [];
    for (const file of sourceFiles(FEATURES)) {
      const path = relative(APP_ROOT, file);
      for (const { line } of snapshotCalls(readFileSync(file, 'utf8'), path)) {
        offences.push(`${path}:${line}: model.getSnapshot() is called; read it through useSyncExternalStore`);
      }
    }
    assert.deepEqual(offences, [], `getSnapshot() called outside its model:\n${offences.join('\n')}`);
  });
});
