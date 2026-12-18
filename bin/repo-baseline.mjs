#!/usr/bin/env node
import { readFileSync, readSync } from 'node:fs'
import { isatty } from 'node:tty'
import { gh } from '../src/gh.mjs'
import { paint, wantsColour } from '../src/paint.mjs'
import { printableLine, printableText } from '../src/printable.mjs'
import { HELP } from '../src/args.mjs'
import { run } from '../src/run.mjs'

const VERSION_FLAG = '--version'
const HELP_FLAGS = ['--help', '-h']
const PACKAGE = new URL('../package.json', import.meta.url)
const STDIN = 0
const STDOUT = 1
const NEWLINE = 0x0a

const readLine = () => {
  const byte = Buffer.alloc(1)
  const bytes = []
  while (readSync(STDIN, byte, 0, 1, null) === 1 && byte[0] !== NEWLINE) bytes.push(byte[0])
  return Buffer.from(bytes).toString('utf8')
}

const ask = (question) => {
  process.stdout.write(`${question} `)
  return readLine()
}

const argv = process.argv.slice(2)

if (argv.some((arg) => HELP_FLAGS.includes(arg))) {
  console.log(HELP)
} else if (argv.includes(VERSION_FLAG)) {
  console.log(JSON.parse(readFileSync(PACKAGE, 'utf8')).version)
} else {
  try {
    const style = wantsColour({ isTerminal: isatty(STDOUT), env: process.env }) ? paint : (line) => line
    run(argv, { gh, log: (line) => console.log(style(printableLine(line))), interactive: isatty(STDIN), ask })
  } catch (error) {
    console.error(printableText(error.message))
    process.exitCode = 1
  }
}
