import { Injectable, OnModuleInit } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream, type WriteStream } from 'node:fs'
import { lstat, mkdir, realpath, rename, stat, unlink } from 'node:fs/promises'
import * as path from 'node:path'
import type { Readable } from 'node:stream'
import { FilePurpose } from '../../generated/prisma/client'
import { failFile, isValidStorageKey } from './validation'

export interface WriteSession {
  write(chunk: Buffer): Promise<void>
  commit(): Promise<void>
  abort(): Promise<void>
}

export abstract class FileStorage {
  abstract createWriteSession(key: string): Promise<WriteSession>
  abstract openRead(key: string): Promise<Readable>
  abstract delete(key: string): Promise<void>
}

export class DisabledStorage extends FileStorage {
  async createWriteSession(): Promise<WriteSession> {
    failFile(503, 'FILE_STORAGE_UNAVAILABLE', 'File storage is temporarily unavailable.')
  }
  async openRead(): Promise<Readable> {
    failFile(503, 'FILE_STORAGE_UNAVAILABLE', 'File storage is temporarily unavailable.')
  }
  async delete(): Promise<void> {
    failFile(503, 'FILE_STORAGE_UNAVAILABLE', 'File storage is temporarily unavailable.')
  }
}

export class LocalPrivateStorage extends FileStorage implements OnModuleInit {
  private readonly stagingDir: string
  private rootReal?: string

  constructor(private readonly rootDir: string) {
    super()
    if (!path.isAbsolute(rootDir)) {
      throw new Error('LOCAL_STORAGE_DIR must be an absolute path')
    }
    this.stagingDir = path.join(rootDir, '.staging')
  }

  async onModuleInit() {
    await mkdir(this.rootDir, { recursive: true, mode: 0o700 })
    await mkdir(this.stagingDir, { recursive: true, mode: 0o700 })
    const resolved = await realpath(this.rootDir)
    const stagingResolved = await realpath(this.stagingDir)
    if (!this.isInside(resolved, stagingResolved)) {
      throw new Error('Private storage staging directory escaped root')
    }
    this.rootReal = resolved
  }

  private async ensureRoot(): Promise<string> {
    if (!this.rootReal) await this.onModuleInit()
    return this.rootReal!
  }

  private isInside(root: string, candidate: string): boolean {
    const normalizedRoot = root.endsWith(path.sep) ? root : root + path.sep
    return candidate.startsWith(normalizedRoot)
  }

  private async resolveSafePath(key: string, createParents: boolean): Promise<string> {
    if (!isValidStorageKey(key)) {
      failFile(400, 'INVALID_INPUT', 'Invalid storage key.')
    }
    const root = await this.ensureRoot()
    const target = path.resolve(root, key)
    if (!this.isInside(root, target)) {
      failFile(400, 'INVALID_INPUT', 'Invalid storage key.')
    }
    const parentDir = path.dirname(target)
    if (createParents) {
      await mkdir(parentDir, { recursive: true, mode: 0o700 })
    }
    // Reject symlink escapes on existing parent directories and target files.
    const parentStat = await lstat(parentDir).catch(() => null)
    if (parentStat) {
      if (parentStat.isSymbolicLink() || !parentStat.isDirectory()) {
        failFile(503, 'FILE_STORAGE_UNAVAILABLE', 'File storage is temporarily unavailable.')
      }
      const parentReal = await realpath(parentDir)
      if (!this.isInside(root, parentReal) && parentReal !== root) {
        failFile(503, 'FILE_STORAGE_UNAVAILABLE', 'File storage is temporarily unavailable.')
      }
    }
    const targetStat = await lstat(target).catch(() => null)
    if (targetStat && (targetStat.isSymbolicLink() || !targetStat.isFile())) {
      failFile(503, 'FILE_STORAGE_UNAVAILABLE', 'File storage is temporarily unavailable.')
    }
    return target
  }

  private async closeStream(stream: WriteStream): Promise<void> {
    if (stream.closed) return
    await new Promise<void>((resolve, reject) => {
      const onError = (err: Error) => {
        stream.off('close', onClose)
        reject(err)
      }
      const onClose = () => {
        stream.off('error', onError)
        resolve()
      }
      stream.once('error', onError)
      stream.once('close', onClose)
      if (!stream.writableEnded && !stream.destroyed) {
        stream.end()
      } else if (stream.closed) {
        stream.off('error', onError)
        stream.off('close', onClose)
        resolve()
      }
    })
  }

  private async destroyAndClose(stream: WriteStream): Promise<void> {
    if (stream.closed) return
    await new Promise<void>(resolve => {
      const done = () => {
        stream.off('close', done)
        stream.off('error', done)
        resolve()
      }
      stream.once('close', done)
      stream.once('error', done)
      stream.destroy()
      if (stream.closed) done()
    })
  }

  async createWriteSession(key: string): Promise<WriteSession> {
    const root = await this.ensureRoot()
    const target = await this.resolveSafePath(key, false)
    const stagingDir = path.join(root, '.staging')
    await mkdir(stagingDir, { recursive: true, mode: 0o700 })
    const tempPath = path.join(stagingDir, `${randomUUID()}.tmp`)
    if (!this.isInside(root, path.resolve(tempPath))) {
      failFile(503, 'FILE_STORAGE_UNAVAILABLE', 'File storage is temporarily unavailable.')
    }

    const stream = createWriteStream(tempPath, { flags: 'wx', mode: 0o600 })
    let finished = false
    let streamError: unknown = null
    stream.once('error', err => { streamError = err })

    const cleanupTemp = async () => {
      await unlink(tempPath).catch(() => {})
    }

    return {
      write: async (chunk: Buffer) => {
        if (finished) throw new Error('Write session already closed')
        if (streamError) throw streamError
        if (!stream.write(chunk)) {
          await new Promise<void>((resolve, reject) => {
            const onDrain = () => {
              stream.off('error', onError)
              resolve()
            }
            const onError = (err: Error) => {
              stream.off('drain', onDrain)
              reject(err)
            }
            stream.once('drain', onDrain)
            stream.once('error', onError)
          })
        }
      },
      commit: async () => {
        if (finished) return
        finished = true
        try {
          if (streamError) throw streamError
          await this.closeStream(stream)
          const safeTarget = await this.resolveSafePath(key, true)
          if (safeTarget !== target) {
            failFile(503, 'FILE_STORAGE_UNAVAILABLE', 'File storage is temporarily unavailable.')
          }
          await rename(tempPath, safeTarget)
        } catch (err) {
          await this.destroyAndClose(stream)
          await cleanupTemp()
          throw err
        }
      },
      abort: async () => {
        if (finished) return
        finished = true
        await this.destroyAndClose(stream)
        await cleanupTemp()
      },
    }
  }

  async openRead(key: string): Promise<Readable> {
    const target = await this.resolveSafePath(key, false)
    const info = await stat(target).catch(() => null)
    if (!info || !info.isFile()) {
      failFile(404, 'ASSET_NOT_FOUND', 'File not found.')
    }
    return createReadStream(target)
  }

  async delete(key: string): Promise<void> {
    const target = await this.resolveSafePath(key, false)
    await unlink(target).catch(() => {})
  }
}

const FORBIDDEN_ROOT_SEGMENTS = new Set(['public', 'dist', 'src', 'static', '.next'])

function parseBoundedInt(raw: string | undefined, fallback: number, min: number, max: number, name: string): number {
  if (raw === undefined || raw === '') return fallback
  if (!/^\d+$/.test(raw)) throw new Error(`Invalid ${name}`)
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`Invalid ${name}`)
  }
  return value
}

@Injectable()
export class FilesConfig {
  readonly mode = process.env.FILE_STORAGE_PROVIDER || 'disabled'
  // Proposed defaults pending D6 team approval.
  readonly maxAttendanceBytes = parseBoundedInt(
    process.env.FILE_MAX_ATTENDANCE_BYTES, 2 * 1024 * 1024, 1024, 10 * 1024 * 1024, 'FILE_MAX_ATTENDANCE_BYTES')
  readonly maxCourseworkBytes = parseBoundedInt(
    process.env.FILE_MAX_COURSEWORK_BYTES, 10 * 1024 * 1024, 1024, 50 * 1024 * 1024, 'FILE_MAX_COURSEWORK_BYTES')
  readonly attendanceRetentionDays = parseBoundedInt(
    process.env.ATTENDANCE_RETENTION_DAYS, 90, 1, 3650, 'ATTENDANCE_RETENTION_DAYS')
  readonly idempotencyTtlHours = parseBoundedInt(
    process.env.FILE_IDEMPOTENCY_HOURS, 24, 1, 168, 'FILE_IDEMPOTENCY_HOURS')

  maxBytesFor(purpose: FilePurpose): number {
    return purpose === FilePurpose.ATTENDANCE ? this.maxAttendanceBytes : this.maxCourseworkBytes
  }

  purgeAfterFor(purpose: FilePurpose, now: Date): Date | null {
    if (purpose !== FilePurpose.ATTENDANCE) return null
    return new Date(now.getTime() + this.attendanceRetentionDays * 86_400_000)
  }

  storage(): FileStorage {
    if (this.mode === 'disabled') {
      return new DisabledStorage()
    }
    if (this.mode === 'local') {
      if (!['development', 'test'].includes(process.env.NODE_ENV || '')) {
        throw new Error('Local private storage is restricted to development and test environments')
      }
      const rawDir = process.env.LOCAL_STORAGE_DIR
      if (!rawDir || !path.isAbsolute(rawDir)) {
        throw new Error('LOCAL_STORAGE_DIR must be an absolute path outside web roots')
      }
      const resolved = path.resolve(rawDir)
      const segments = resolved.split(path.sep).map(s => s.toLowerCase())
      if (segments.some(seg => FORBIDDEN_ROOT_SEGMENTS.has(seg))) {
        throw new Error('LOCAL_STORAGE_DIR must not reside inside a public or build directory')
      }
      return new LocalPrivateStorage(resolved)
    }
    throw new Error('Invalid FILE_STORAGE_PROVIDER configuration')
  }
}
