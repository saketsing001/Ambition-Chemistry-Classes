'use client'

import { useEffect, useId, useRef, useState, type ClipboardEvent, type FormEvent } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isApiError, requestOtpChallenge, verifyOtpChallenge } from '../../lib/api'
import {
  formatPhoneDisplay,
  maskPhone,
  normalizePhoneToE164,
  safeNextPath,
} from '../../lib/format'
import { queryKeys } from '../../lib/query-keys'
import { useSession } from '../../lib/session'
import type { ChallengeResponse, StaffRole } from '../../lib/types'

const DEFAULT_RESEND_SECONDS = 60

function formatCountdown(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return m > 0 ? `${m}:${String(s).padStart(2, '0')}` : `${s}s`
}

function getSafeAuthMessage(error: unknown, stage: 'challenge' | 'verify'): string {
  if (isApiError(error)) {
    if (error.isRateLimited) {
      return error.retryAfterSeconds
        ? `Too many attempts. Wait ${formatCountdown(error.retryAfterSeconds)} before trying again.`
        : 'Too many attempts. Please wait a minute before trying again.'
    }
    if (error.code === 'TEST_NUMBER_REQUIRED') {
      return error.message
    }
    if (error.code === 'AUTH_UNAVAILABLE' || error.status === 503) {
      return 'Sign-in is temporarily unavailable. Please try again shortly.'
    }
    if (error.isForbidden) {
      return 'This request was blocked. Reload the page and try again.'
    }
    if (stage === 'verify' && (error.isUnauthorized || error.code === 'VERIFICATION_FAILED')) {
      return 'Unable to verify this code. Check the 6-digit OTP or request a new one.'
    }
    if (error.isValidationError) {
      return stage === 'challenge'
        ? 'Enter a valid mobile number and staff role.'
        : 'Enter the 6-digit verification code.'
    }
    if (error.isNetworkError) {
      return 'Unable to reach the server. Check your connection and try again.'
    }
  }
  return stage === 'challenge'
    ? 'Unable to send verification code. Please try again.'
    : 'Unable to verify this sign-in. Please try again.'
}

export function LoginView() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  const { isAuthenticated, isStaff, isLoading, refetchSession } = useSession()

  const nextTarget = safeNextPath(searchParams.get('next'), '/')

  const phoneId = useId()
  const otpId = useId()
  const roleGroupId = useId()
  const errorId = useId()

  const [step, setStep] = useState<'phone' | 'otp'>('phone')
  const [selectedRole, setSelectedRole] = useState<StaffRole>('ADMIN')
  const [phoneInput, setPhoneInput] = useState('')
  const [normalizedPhone, setNormalizedPhone] = useState<string | null>(null)
  const [challenge, setChallenge] = useState<ChallengeResponse | null>(null)
  const [otpValue, setOtpValue] = useState('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [resendSeconds, setResendSeconds] = useState(0)

  const otpInputRef = useRef<HTMLInputElement | null>(null)

  // Already signed in as staff? Redirect straight to safe target.
  useEffect(() => {
    if (!isLoading && isAuthenticated && isStaff) {
      router.replace(nextTarget)
    }
  }, [isLoading, isAuthenticated, isStaff, nextTarget, router])

  // Countdown timer for resend OTP button.
  useEffect(() => {
    if (resendSeconds <= 0) return
    const timer = window.setTimeout(() => {
      setResendSeconds(prev => Math.max(0, prev - 1))
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [resendSeconds])

  // Move focus to OTP input when entering OTP step.
  useEffect(() => {
    if (step === 'otp') {
      otpInputRef.current?.focus()
    }
  }, [step])

  const challengeMutation = useMutation({
    mutationFn: (vars: { phone: string; role: StaffRole }) => requestOtpChallenge(vars),
    onSuccess: (data, vars) => {
      setChallenge(data)
      setNormalizedPhone(vars.phone)
      setOtpValue('')
      setErrorMessage(null)
      setStep('otp')
      const cooldown =
        typeof data.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0
          ? Math.ceil(data.retryAfterSeconds)
          : DEFAULT_RESEND_SECONDS
      setResendSeconds(cooldown)
      setStatusMessage(`Verification code sent to ${maskPhone(vars.phone)}.`)
    },
    onError: error => {
      if (isApiError(error) && error.retryAfterSeconds && error.retryAfterSeconds > 0) {
        setResendSeconds(error.retryAfterSeconds)
      }
      setStatusMessage(null)
      setErrorMessage(getSafeAuthMessage(error, 'challenge'))
    },
  })

  const verifyMutation = useMutation({
    mutationFn: (vars: { challengeId: string; code: string }) => verifyOtpChallenge(vars),
    onSuccess: async () => {
      setErrorMessage(null)
      setStatusMessage('Signed in. Loading workspace…')
      // Wipe any stale cache before hydrating the newly authenticated staff session.
      await queryClient.cancelQueries()
      queryClient.removeQueries({ predicate: query => query.queryKey[0] !== 'auth' })
      await queryClient.invalidateQueries({ queryKey: queryKeys.session.current() })
      const fresh = await refetchSession()
      if (fresh && (fresh.role === 'ADMIN' || fresh.role === 'TEACHER')) {
        router.replace(nextTarget)
      } else {
        setStatusMessage(null)
        setErrorMessage('This account does not have staff dashboard access.')
      }
    },
    onError: error => {
      setStatusMessage(null)
      setErrorMessage(getSafeAuthMessage(error, 'verify'))
    },
  })

  function handleRequestSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (challengeMutation.isPending) return
    const normalized = normalizePhoneToE164(phoneInput)
    if (!normalized) {
      setErrorMessage('Enter a valid 10-digit Indian mobile number or international E.164 number.')
      return
    }
    setErrorMessage(null)
    challengeMutation.mutate({ phone: normalized, role: selectedRole })
  }

  function handleResend() {
    if (challengeMutation.isPending || resendSeconds > 0 || !normalizedPhone) return
    setErrorMessage(null)
    challengeMutation.mutate({ phone: normalizedPhone, role: selectedRole })
  }

  function handleVerifySubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (verifyMutation.isPending || !challenge) return
    const digits = otpValue.replace(/\D/g, '')
    if (!/^\d{6}$/.test(digits)) {
      setErrorMessage('Enter the 6-digit verification code.')
      return
    }
    setErrorMessage(null)
    verifyMutation.mutate({ challengeId: challenge.challengeId, code: digits })
  }

  function handleOtpChange(raw: string) {
    const digits = raw.replace(/\D/g, '').slice(0, 6)
    setOtpValue(digits)
    if (errorMessage) setErrorMessage(null)
  }

  function handleOtpPaste(event: ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData.getData('text')
    const digits = pasted.replace(/\D/g, '').slice(0, 6)
    if (digits) {
      event.preventDefault()
      setOtpValue(digits)
      if (errorMessage) setErrorMessage(null)
    }
  }

  function handleChangePhone() {
    // Preserve phoneInput and selectedRole so the user doesn't retype unnecessarily.
    setStep('phone')
    setChallenge(null)
    setOtpValue('')
    setErrorMessage(null)
    setStatusMessage(null)
  }

  const busy = challengeMutation.isPending || verifyMutation.isPending

  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--bg-canvas, #F4F6FB)',
        padding: '24px 16px',
        fontFamily: 'var(--font-manrope), system-ui, sans-serif',
      }}
    >
      <section
        aria-labelledby="staff-login-heading"
        style={{
          width: '100%',
          maxWidth: '440px',
          background: 'var(--bg-surface, #FFFFFF)',
          border: '1px solid var(--border-default, #E4E7EC)',
          borderRadius: '20px',
          padding: '32px',
          boxSizing: 'border-box',
        }}
      >
        {/* Ambition Chemistry Classes Brand Lockup */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            marginBottom: '28px',
          }}
        >
          <div
            aria-hidden="true"
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '11px',
              background: 'var(--brand-primary, #3457D5)',
              display: 'grid',
              placeItems: 'center',
              flexShrink: 0,
            }}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M12 4L5.5 19.5H8.6L10.1 15.6H13.9L15.4 19.5H18.5L12 4ZM11 13.1L12 10.1L13 13.1H11Z"
                fill="#FFFFFF"
              />
            </svg>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.1 }}>
            <span
              style={{
                fontSize: '21px',
                fontWeight: 700,
                letterSpacing: '-0.03em',
                color: 'var(--text-primary, #19243D)',
              }}
            >
              ambition<span style={{ color: 'var(--brand-primary, #3457D5)' }}>.</span>
            </span>
            <span
              style={{
                fontSize: '10px',
                fontWeight: 600,
                letterSpacing: '0.14em',
                color: 'var(--text-secondary, #667085)',
                marginTop: '3px',
              }}
            >
              CHEMISTRY CLASSES
            </span>
          </div>
        </div>

        <h1
          id="staff-login-heading"
          style={{
            margin: '0 0 6px',
            fontSize: '24px',
            lineHeight: '32px',
            fontWeight: 700,
            letterSpacing: '-0.02em',
            color: 'var(--text-primary, #19243D)',
          }}
        >
          Staff sign in
        </h1>
        <p
          style={{
            margin: '0 0 24px',
            fontSize: '14px',
            lineHeight: '21px',
            color: 'var(--text-secondary, #667085)',
          }}
        >
          {step === 'phone'
            ? 'Sign in with your pre-authorized Admin or Teacher mobile number.'
            : `Enter the 6-digit verification code sent for ${selectedRole === 'ADMIN' ? 'Admin' : 'Teacher'} access to ${normalizedPhone ? formatPhoneDisplay(normalizedPhone) : 'your phone'}.`}
        </p>

        {errorMessage ? (
          <div
            id={errorId}
            role="alert"
            style={{
              marginBottom: '18px',
              padding: '12px 14px',
              borderRadius: '12px',
              background: 'var(--bg-error, #FBE8E8)',
              border: '1px solid #F2CDCD',
              color: '#963737',
              fontSize: '13px',
              lineHeight: '19px',
              fontWeight: 500,
            }}
          >
            {errorMessage}
          </div>
        ) : null}

        {statusMessage && !errorMessage ? (
          <div
            role="status"
            aria-live="polite"
            style={{
              marginBottom: '18px',
              padding: '12px 14px',
              borderRadius: '12px',
              background: 'var(--bg-blue, #E8EEFF)',
              color: '#203BA5',
              fontSize: '13px',
              lineHeight: '19px',
              fontWeight: 500,
            }}
          >
            {statusMessage}
          </div>
        ) : null}

        {step === 'phone' ? (
          <form onSubmit={handleRequestSubmit} noValidate>
            <fieldset
              aria-labelledby={roleGroupId}
              style={{
                border: 'none',
                padding: 0,
                margin: '0 0 18px',
              }}
            >
              <legend
                id={roleGroupId}
                style={{
                  fontSize: '13px',
                  fontWeight: 600,
                  color: 'var(--text-primary, #19243D)',
                  marginBottom: '8px',
                  padding: 0,
                }}
              >
                Staff role
              </legend>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                {(['ADMIN', 'TEACHER'] as const).map(roleOption => {
                  const selected = selectedRole === roleOption
                  return (
                    <button
                      key={roleOption}
                      type="button"
                      aria-pressed={selected}
                      disabled={busy}
                      onClick={() => {
                        setSelectedRole(roleOption)
                        if (errorMessage) setErrorMessage(null)
                      }}
                      style={{
                        height: '46px',
                        borderRadius: '12px',
                        border: selected
                          ? '1.5px solid var(--brand-primary, #3457D5)'
                          : '1px solid var(--border-default, #E4E7EC)',
                        background: selected
                          ? 'var(--bg-blue, #E8EEFF)'
                          : 'var(--bg-surface, #FFFFFF)',
                        color: selected
                          ? 'var(--brand-primary, #3457D5)'
                          : 'var(--text-primary, #19243D)',
                        fontSize: '14px',
                        fontWeight: 600,
                        cursor: busy ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {roleOption === 'ADMIN' ? 'Admin' : 'Teacher'}
                    </button>
                  )
                })}
              </div>
            </fieldset>

            <div style={{ marginBottom: '20px' }}>
              <label
                htmlFor={phoneId}
                style={{
                  display: 'block',
                  fontSize: '13px',
                  fontWeight: 600,
                  color: 'var(--text-primary, #19243D)',
                  marginBottom: '6px',
                }}
              >
                Mobile number
              </label>
              <input
                id={phoneId}
                name="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="+91 98765 43210"
                value={phoneInput}
                onChange={e => {
                  setPhoneInput(e.target.value)
                  if (errorMessage) setErrorMessage(null)
                }}
                disabled={busy}
                aria-invalid={Boolean(errorMessage)}
                aria-describedby={errorMessage ? errorId : `${phoneId}-hint`}
                style={{
                  width: '100%',
                  height: '50px',
                  padding: '0 14px',
                  borderRadius: '12px',
                  border: '1px solid var(--border-default, #E4E7EC)',
                  background: 'var(--bg-surface, #FFFFFF)',
                  color: 'var(--text-primary, #19243D)',
                  fontSize: '15px',
                  fontWeight: 500,
                  fontVariantNumeric: 'tabular-nums',
                  boxSizing: 'border-box',
                  outlineColor: 'var(--brand-primary, #3457D5)',
                }}
              />
              <p
                id={`${phoneId}-hint`}
                style={{
                  margin: '6px 0 0',
                  fontSize: '12px',
                  lineHeight: '17px',
                  color: 'var(--text-secondary, #667085)',
                }}
              >
                Enter your 10-digit +91 number or full international format.
              </p>
            </div>

            <button
              type="submit"
              disabled={busy}
              style={{
                width: '100%',
                height: '50px',
                borderRadius: '12px',
                border: 'none',
                background: busy ? 'var(--brand-pressed, #2946B6)' : 'var(--brand-primary, #3457D5)',
                color: '#FFFFFF',
                fontSize: '14px',
                fontWeight: 600,
                cursor: busy ? 'not-allowed' : 'pointer',
              }}
            >
              {challengeMutation.isPending ? 'Sending code…' : 'Send verification code'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifySubmit} noValidate>
            <div style={{ marginBottom: '20px' }}>
              <label
                htmlFor={otpId}
                style={{
                  display: 'block',
                  fontSize: '13px',
                  fontWeight: 600,
                  color: 'var(--text-primary, #19243D)',
                  marginBottom: '6px',
                }}
              >
                6-digit verification code
              </label>
              <input
                ref={otpInputRef}
                id={otpId}
                name="otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                placeholder="000000"
                value={otpValue}
                onChange={e => handleOtpChange(e.target.value)}
                onPaste={handleOtpPaste}
                disabled={busy}
                aria-invalid={Boolean(errorMessage)}
                aria-describedby={errorMessage ? errorId : undefined}
                style={{
                  width: '100%',
                  height: '54px',
                  padding: '0 14px',
                  borderRadius: '12px',
                  border: '1px solid var(--border-default, #E4E7EC)',
                  background: 'var(--bg-surface, #FFFFFF)',
                  color: 'var(--text-primary, #19243D)',
                  fontSize: '22px',
                  fontWeight: 700,
                  letterSpacing: '0.32em',
                  textAlign: 'center',
                  fontVariantNumeric: 'tabular-nums',
                  boxSizing: 'border-box',
                  outlineColor: 'var(--brand-primary, #3457D5)',
                }}
              />
            </div>

            <button
              type="submit"
              disabled={busy || otpValue.length !== 6}
              style={{
                width: '100%',
                height: '50px',
                borderRadius: '12px',
                border: 'none',
                background:
                  busy || otpValue.length !== 6
                    ? '#93A8F4'
                    : 'var(--brand-primary, #3457D5)',
                color: '#FFFFFF',
                fontSize: '14px',
                fontWeight: 600,
                cursor: busy || otpValue.length !== 6 ? 'not-allowed' : 'pointer',
              }}
            >
              {verifyMutation.isPending ? 'Verifying…' : 'Verify and sign in'}
            </button>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                marginTop: '16px',
                flexWrap: 'wrap',
              }}
            >
              <button
                type="button"
                onClick={handleChangePhone}
                disabled={busy}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: '8px 0',
                  color: 'var(--text-secondary, #667085)',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: busy ? 'not-allowed' : 'pointer',
                }}
              >
                Change number
              </button>

              <button
                type="button"
                onClick={handleResend}
                disabled={busy || resendSeconds > 0}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: '8px 0',
                  color:
                    resendSeconds > 0 || busy
                      ? 'var(--text-secondary, #667085)'
                      : 'var(--brand-primary, #3457D5)',
                  fontSize: '13px',
                  fontWeight: 600,
                  fontVariantNumeric: 'tabular-nums',
                  cursor: resendSeconds > 0 || busy ? 'not-allowed' : 'pointer',
                }}
              >
                {resendSeconds > 0 ? `Resend code in ${formatCountdown(resendSeconds)}` : 'Resend code'}
              </button>
            </div>
          </form>
        )}

        <p
          style={{
            margin: '24px 0 0',
            paddingTop: '16px',
            borderTop: '1px solid var(--border-default, #E4E7EC)',
            fontSize: '12px',
            lineHeight: '18px',
            color: 'var(--text-secondary, #667085)',
          }}
        >
          Access is restricted to authorized staff accounts. Need access? Contact the institute
          administrator.
        </p>
      </section>
    </main>
  )
}
