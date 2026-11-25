export class HttpError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'HttpError'
    this.status = status
  }
}

export const badRequest = (message: string) => new HttpError(400, message)
export const notFound = (message: string) => new HttpError(404, message)
export const conflict = (message: string) => new HttpError(409, message)

interface DbErrorLike {
  code?: string
  message?: string
}

/**
 * Translates Postgres / PostgREST error codes raised by the subscription RPCs
 * into expected HTTP responses so valid user/client mistakes never surface as 500s.
 */
export function throwDbError(error: DbErrorLike): never {
  const code = error.code
  const msg = error.message ?? 'database request failed'

  if (code === 'P0002' || code === '23503') {
    throw notFound('subscription not found')
  }
  if (code === '22P02') {
    throw badRequest('invalid input format')
  }
  if (code === '22023' || code === '23514') {
    if (/status is|paused|cancelled/i.test(msg)) {
      throw conflict(msg)
    }
    throw badRequest(msg)
  }

  throw error
}
