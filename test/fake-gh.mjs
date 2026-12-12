const NOT_FOUND = { ok: false, status: 404, data: null }

const answer = (data) => (data === null ? NOT_FOUND : { ok: true, status: 200, data })

export const fakeGh = (routes) => {
  const calls = []
  const gh = (method, path, body) => {
    calls.push({ method, path, body })
    const key = `${method} ${path}`
    if (Object.hasOwn(routes, key)) return answer(routes[key])
    if (method === 'GET') return NOT_FOUND
    throw new Error(`The fake gh has no route for ${key}`)
  }
  return { gh, calls }
}

export const writesOf = (calls) => calls.filter((call) => call.method !== 'GET')
