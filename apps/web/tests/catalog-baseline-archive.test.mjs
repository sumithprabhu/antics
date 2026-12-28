import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { baselineArchive } from './baseline-archive.mjs'

test('baseline archive fallback rejects mismatched or missing controller checksums', () => {
  const directory = mkdtempSync(join(tmpdir(), 'antics-baseline-check-'))
  try {
    const path = join(directory, 'baseline.tar')
    const expected = Buffer.from('expected upstream archive')
    writeFileSync(path, 'different archive')
    const environment = {
      ANTICS_BASELINE_ARCHIVE: path,
      ANTICS_BASELINE_ARCHIVE_SHA256: createHash('sha256').update(expected).digest('hex'),
    }
    assert.throws(() => baselineArchive(directory, 'unused', environment), /Baseline archive SHA-256 mismatch/)
    assert.throws(() => baselineArchive(directory, 'unused', {
      ANTICS_BASELINE_ARCHIVE: path,
    }), /requires ANTICS_BASELINE_ARCHIVE_SHA256/)
    writeFileSync(path, expected)
    assert.deepEqual(baselineArchive(directory, 'unused', environment), expected)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('without runner variables the baseline comes from the recorded Git commit', () => {
  const directory = mkdtempSync(join(tmpdir(), 'antics-baseline-git-'))
  const git = (...args) => execFileSync('git', args, { cwd: directory })
  try {
    git('init', '--quiet')
    writeFileSync(join(directory, 'fixture.txt'), 'recorded baseline\n')
    git('add', 'fixture.txt')
    git('-c', 'user.name=Catalogue Test', '-c', 'user.email=catalog@example.invalid',
      '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'baseline fixture')
    const base = git('rev-parse', 'HEAD').toString().trim()
    writeFileSync(join(directory, 'fixture.txt'), 'uncommitted change\n')
    assert.deepEqual(baselineArchive(directory, base, {}), git('archive', '--format=tar', base))
    assert.throws(() => baselineArchive(directory, 'missing-recorded-base', {}))
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
