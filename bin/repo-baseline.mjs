#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { gh } from '../src/gh.mjs'
import { USAGE } from '../src/args.mjs'
import { run } from '../src/run.mjs'

const VERSION_FLAG = '--version'
const HELP_FLAGS = ['--help', '-h']
const PACKAGE = new URL('../package.json', import.meta.url)

const argv = process.argv.slice(2)

if (argv.some((arg) => HELP_FLAGS.includes(arg))) {
  console.log(USAGE)
} else if (argv.includes(VERSION_FLAG)) {
  console.log(JSON.parse(readFileSync(PACKAGE, 'utf8')).version)
} else {
  try {
    run(argv, { gh, log: (line) => console.log(line) })
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
