import { BadRequestException } from '@nestjs/common'

export type RegisterStudentDto = {
  name: string
  fatherName: string
  classLevel: '11th' | '12th' | 'Dropper'
  guardianMobile: string
}

const fields = ['name', 'fatherName', 'classLevel', 'guardianMobile'] as const

function invalid(): never {
  throw new BadRequestException({
    error: { code: 'INVALID_INPUT', message: 'Check the registration fields.' },
  })
}

function parseName(value: unknown): string {
  // Count Unicode code points, as in OpenAPI maxLength.
  if (typeof value !== 'string' || !value.trim() || /[\p{Cc}\p{Cs}]/u.test(value) ||
      Array.from(value).length > 120) invalid()
  return value.trim()
}

export function parseRegistration(body: unknown): RegisterStudentDto {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).length !== fields.length || !fields.every(key => Object.hasOwn(body, key))) invalid()

  const { name, fatherName, classLevel, guardianMobile } = body as Record<string, unknown>
  if (classLevel !== '11th' && classLevel !== '12th' && classLevel !== 'Dropper') invalid()
  if (typeof guardianMobile !== 'string' || !/^\+[1-9][0-9]{7,14}$/.test(guardianMobile)) invalid()

  return { name: parseName(name), fatherName: parseName(fatherName), classLevel, guardianMobile }
}

export function parseRegistrationKey(key: unknown): string {
  if (typeof key !== 'string' || !key.trim() || key.length > 128) invalid()
  return key
}
