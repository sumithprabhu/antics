import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

export function baselineArchive(repository, base, environment = process.env) {
  if (!environment.ANTICS_BASELINE_ARCHIVE) {
    return execFileSync('git', ['archive', '--format=tar', base], {
      cwd: repository,
      maxBuffer: 128 * 1024 * 1024,
    })
  }
  const expected = environment.ANTICS_BASELINE_ARCHIVE_SHA256
  assert.match(expected ?? '', /^[a-f0-9]{64}$/i,
    'Runner archive requires ANTICS_BASELINE_ARCHIVE_SHA256 from the controller')
  const archive = readFileSync(environment.ANTICS_BASELINE_ARCHIVE)
  const actual = createHash('sha256').update(archive).digest('hex')
  assert.equal(actual, expected.toLowerCase(), 'Baseline archive SHA-256 mismatch')
  return archive
}
