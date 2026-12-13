import { readFileSync } from 'node:fs'

const routes = JSON.parse(readFileSync(process.env.ROUTES_FILE, 'utf8'))
const args = process.argv.slice(2)
const method = args[args.indexOf('--method') + 1]
const path = args[args.indexOf('--method') + 2]
const key = `${method} ${path}`
const error = routes[`ERROR ${key}`]

const fail = (status, body) => {
  process.stdout.write(JSON.stringify(body))
  process.stderr.write(`gh: request failed (HTTP ${status})\n`)
  process.exitCode = 1
}

if (error) fail(500, error)
else if (Object.hasOwn(routes, key)) process.stdout.write(JSON.stringify(routes[key]))
else fail(404, { message: 'Not Found' })
