import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException } from '@nestjs/common'
import type { ServerResponse } from 'node:http'

// Never forward database errors or request data to the client or default exception logger.
@Catch()
export class StudentErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<ServerResponse>()
    const known = error instanceof HttpException
    res.writeHead(known ? error.getStatus() : 503, {
      'Content-Type': 'application/json', 'Cache-Control': 'no-store',
    })
    res.end(JSON.stringify(known ? error.getResponse() :
      { error: { code: 'SERVICE_UNAVAILABLE', message: 'Service temporarily unavailable.' } }))
  }
}
