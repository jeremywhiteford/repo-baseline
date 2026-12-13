import { spawnSync } from 'node:child_process'
import { appendFileSync, chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { requestEntry, unexpectedWrites } from './guard.mjs'

const INJECTED_FAILURE = 'gh: Injected failure (HTTP 500)\n'
const INJECTED_RESPONSE = 'HTTP/2.0 500 Internal Server Error\r\nContent-Type: application/json; charset=utf-8\r\n\r\n{"message":"Injected failure"}'
const EXECUTABLE = 0o755

export function shimMain(args, env) {
  const entry = requestEntry(args)
  appendFileSync(env.REQUEST_LOG, `${JSON.stringify(entry)}\n`)
  const [refused] = unexpectedWrites([entry], env.TARGET_REPO)
  if (refused) {
    process.stderr.write(`gh: Refused the write ${refused}. The scenario repo is ${env.TARGET_REPO}.\n`)
    return 1
  }
  if (env.INJECT_FAILURE && env.INJECT_FAILURE === `${entry.method} ${entry.path}`) {
    if (args.includes('--include')) process.stdout.write(INJECTED_RESPONSE)
    process.stderr.write(INJECTED_FAILURE)
    return 1
  }
  return spawnSync(env.REAL_GH, args, { stdio: 'inherit', env: { ...env, PATH: env.REAL_PATH } }).status ?? 1
}

export function installShim(dir) {
  const path = join(dir, 'gh')
  const source = new URL(import.meta.url).href
  const script = [`#!${process.execPath}`, `import(${JSON.stringify(source)}).then((shim) => { process.exitCode = shim.shimMain(process.argv.slice(2), process.env) })`].join('\n')
  writeFileSync(path, script)
  chmodSync(path, EXECUTABLE)
  return path
}
