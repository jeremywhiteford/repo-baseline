import { readFileSync } from 'node:fs'

const routes = JSON.parse(readFileSync(process.env.ROUTES_FILE, 'utf8'))
const args = process.argv.slice(2)
const method = args[args.indexOf('--method') + 1]
const path = args[args.indexOf('--method') + 2]
const key = `${method} ${path}`
const error = routes[`ERROR ${key}`]

const include = args.includes('--include')

const respond = (statusLine, body) => {
  const head = include ? `HTTP/2.0 ${statusLine}\r\nContent-Type: application/json; charset=utf-8\r\n\r\n` : ''
  process.stdout.write(`${head}${JSON.stringify(body)}`)
}

const fail = (statusLine, body) => {
  respond(statusLine, body)
  process.stderr.write(`gh: request failed (HTTP ${statusLine.split(' ')[0]})\n`)
  process.exitCode = 1
}

if (error) fail('500 Internal Server Error', error)
else if (Object.hasOwn(routes, key)) respond('200 OK', routes[key])
else fail('404 Not Found', { message: 'Not Found' })
