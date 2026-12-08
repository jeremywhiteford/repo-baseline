#!/usr/bin/env node
import { gh } from '../src/gh.mjs'
import { run } from '../src/run.mjs'

try {
  run(process.argv.slice(2), { gh, log: (line) => console.log(line) })
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
