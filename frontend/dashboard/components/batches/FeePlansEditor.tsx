'use client'

import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { apiRequest, createIdempotencyKey } from '../../lib/api'
import { formatDateOnly, formatPaiseToInr, parseInrToPaise, sumPaise } from '../../lib/format'
import { queryKeys } from '../../lib/query-keys'
import { useSessionScope } from '../../lib/session'
import type { FeePlan, FeePlanInput, PlanKind, StaffBatchDetail, StaffRole } from '../../lib/types'
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  EditIcon,
  EmptyState,
  Input,
  Modal,
  PlusIcon,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TrashIcon,
  useToast,
} from '../ui'
import {
  getStaffBatchErrorText,
  paiseToInrInputValue,
  validatePlanDraft,
  type PlanDraft,
  type PlanDraftPart,
} from './schedule-helpers'

function makePartId(): string {
  return `part-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function createEmptyPlanDraft(kind: PlanKind, defaultDueOn: string): PlanDraft {
  if (kind === 'ONE_TIME') {
    return {
      kind,
      totalInr: '',
      parts: [{ id: makePartId(), amountInr: '', dueOn: defaultDueOn }],
    }
  }
  return {
    kind,
    totalInr: '',
    parts: [
      { id: makePartId(), amountInr: '', dueOn: defaultDueOn },
      { id: makePartId(), amountInr: '', dueOn: defaultDueOn },
    ],
  }
}

export function planToDraft(plan: FeePlan): PlanDraft {
  return {
    kind: plan.kind,
    totalInr: paiseToInrInputValue(plan.totalPaise),
    parts: plan.parts.map(part => ({
      id: makePartId(),
      amountInr: paiseToInrInputValue(part.amountPaise),
      dueOn: part.dueOn,
    })),
  }
}

function planKindLabel(kind: PlanKind): string {
  return kind === 'ONE_TIME' ? 'One-time payment' : 'Installment plan'
}

interface PlanDraftFieldsProps {
  draft: PlanDraft
  onChange: (next: PlanDraft) => void
  disabled?: boolean
}

export function PlanDraftFields({ draft, onChange, disabled = false }: PlanDraftFieldsProps) {
  const totalPaise = parseInrToPaise(draft.totalInr)
  const validPartPaise = draft.parts
    .map(part =>
      draft.kind === 'ONE_TIME' ? totalPaise : parseInrToPaise(part.amountInr),
    )
    .filter((value): value is string => value !== null)

  const partsSumPaise =
    validPartPaise.length > 0 ? sumPaise(validPartPaise) : null

  const mismatch =
    draft.kind === 'INSTALLMENT' &&
    totalPaise !== null &&
    partsSumPaise !== null &&
    validPartPaise.length === draft.parts.length &&
    BigInt(partsSumPaise) !== BigInt(totalPaise)

  const exactMatch =
    draft.kind === 'INSTALLMENT' &&
    totalPaise !== null &&
    partsSumPaise !== null &&
    validPartPaise.length === draft.parts.length &&
    BigInt(partsSumPaise) === BigInt(totalPaise)

  function updatePart(index: number, patch: Partial<PlanDraftPart>) {
    const nextParts = draft.parts.map((part, i) => (i === index ? { ...part, ...patch } : part))
    onChange({ ...draft, parts: nextParts })
  }

  function addInstallment() {
    const lastDue = draft.parts[draft.parts.length - 1]?.dueOn ?? ''
    onChange({
      ...draft,
      parts: [...draft.parts, { id: makePartId(), amountInr: '', dueOn: lastDue }],
    })
  }

  function removeInstallment(index: number) {
    if (draft.parts.length <= 2) return
    onChange({
      ...draft,
      parts: draft.parts.filter((_, i) => i !== index),
    })
  }

  return (
    <div className="amb-form-stack">
      <Input
        label="Total fee amount (INR)"
        type="text"
        inputMode="decimal"
        placeholder="e.g. 24000 or 24000.50"
        value={draft.totalInr}
        onChange={e => onChange({ ...draft, totalInr: e.target.value })}
        disabled={disabled}
        required
        helperText={
          totalPaise
            ? `Stored strictly as ${totalPaise} paise (${formatPaiseToInr(totalPaise)})`
            : 'Enter a positive INR amount (up to 2 decimal places). Zero floating-point math is used.'
        }
      />

      {draft.kind === 'ONE_TIME' ? (
        <Input
          label="Due date"
          type="date"
          value={draft.parts[0]?.dueOn ?? ''}
          onChange={e => updatePart(0, { dueOn: e.target.value })}
          disabled={disabled}
          required
        />
      ) : (
        <div className="amb-form-stack">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
              Installment schedule
            </span>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<PlusIcon size={14} />}
              onClick={addInstallment}
              disabled={disabled}
            >
              Add installment
            </Button>
          </div>

          {draft.parts.map((part, idx) => (
            <div key={part.id} className="amb-plan-part-row">
              <div className="amb-plan-seq" aria-label={`Installment ${idx + 1}`}>
                {idx + 1}
              </div>
              <Input
                label={`Installment ${idx + 1} (INR)`}
                type="text"
                inputMode="decimal"
                placeholder="e.g. 12000"
                value={part.amountInr}
                onChange={e => updatePart(idx, { amountInr: e.target.value })}
                disabled={disabled}
                required
              />
              <Input
                label="Due date"
                type="date"
                value={part.dueOn}
                onChange={e => updatePart(idx, { dueOn: e.target.value })}
                disabled={disabled}
                required
              />
              <Button
                variant="ghost"
                size="sm"
                disabled={disabled || draft.parts.length <= 2}
                onClick={() => removeInstallment(idx)}
                aria-label={`Remove installment ${idx + 1}`}
                leftIcon={<TrashIcon size={14} />}
              >
                Remove
              </Button>
            </div>
          ))}

          {totalPaise && partsSumPaise ? (
            <div
              className={`amb-notice ${mismatch ? 'amb-notice--error' : exactMatch ? 'amb-notice--sage' : 'amb-notice--info'}`}
              role="status"
            >
              <span>
                Sum of installments:{' '}
                <strong className="tabular-nums">{formatPaiseToInr(partsSumPaise)}</strong>
                {' / '}
                Target total:{' '}
                <strong className="tabular-nums">{formatPaiseToInr(totalPaise)}</strong>
                {exactMatch ? ' — matches exactly.' : mismatch ? ' — amounts must match exactly.' : ''}
              </span>
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}

export interface FeePlansEditorProps {
  batchId: string
  batchStartsOn: string
  plans: FeePlan[] | null
  role: StaffRole
}

export function FeePlansEditor({
  batchId,
  batchStartsOn,
  plans,
  role,
}: FeePlansEditorProps) {
  const scope = useSessionScope()
  const queryClient = useQueryClient()
  const { notify } = useToast()

  const [editingKind, setEditingKind] = useState<PlanKind | null>(null)
  const [draft, setDraft] = useState<PlanDraft | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [confirmReplaceOpen, setConfirmReplaceOpen] = useState(false)
  const [pendingPlan, setPendingPlan] = useState<FeePlanInput | null>(null)

  const idempotencyRef = useRef<{ fingerprint: string; key: string } | null>(null)

  // Defense-in-depth: never expose fee plan UI to TEACHER role.
  if (role !== 'ADMIN') return null

  const activePlans = plans ?? []
  const oneTimePlan = activePlans.find(p => p.kind === 'ONE_TIME') ?? null
  const installmentPlan = activePlans.find(p => p.kind === 'INSTALLMENT') ?? null

  const updatePlanMutation = useMutation({
    mutationFn: async (planInput: FeePlanInput) => {
      const fingerprint = JSON.stringify({ batchId, plans: [planInput] })
      if (!idempotencyRef.current || idempotencyRef.current.fingerprint !== fingerprint) {
        idempotencyRef.current = {
          fingerprint,
          key: createIdempotencyKey('plan'),
        }
      }
      return apiRequest<StaffBatchDetail>(`/staff/batches/${encodeURIComponent(batchId)}`, {
        method: 'PATCH',
        idempotencyKey: idempotencyRef.current.key,
        body: { plans: [planInput] },
      })
    },
    onSuccess: async (updated, planInput) => {
      idempotencyRef.current = null
      setConfirmReplaceOpen(false)
      setPendingPlan(null)
      setEditingKind(null)
      setDraft(null)
      setFormError(null)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.batches.all(scope) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.overview.all(scope) }),
      ])
      const saved = updated.plans.find(p => p.kind === planInput.kind)
      notify({
        tone: 'success',
        title: 'Fee plan saved',
        description: saved
          ? `${planKindLabel(saved.kind)} is now active at version v${saved.version}.`
          : 'The updated fee plan version is now active.',
      })
    },
    onError: error => {
      setConfirmReplaceOpen(false)
      setFormError(getStaffBatchErrorText(error, 'Could not save fee plan.'))
    },
  })

  function openEditor(kind: PlanKind, existing: FeePlan | null) {
    setFormError(null)
    idempotencyRef.current = null
    setEditingKind(kind)
    setDraft(existing ? planToDraft(existing) : createEmptyPlanDraft(kind, batchStartsOn))
  }

  function closeEditor() {
    if (updatePlanMutation.isPending) return
    setEditingKind(null)
    setDraft(null)
    setPendingPlan(null)
    setConfirmReplaceOpen(false)
    setFormError(null)
  }

  function handleSaveRequest() {
    if (!draft) return
    const result = validatePlanDraft(draft)
    if (!result.plan) {
      setFormError(result.error)
      return
    }
    setFormError(null)
    const hasExisting = draft.kind === 'ONE_TIME' ? Boolean(oneTimePlan) : Boolean(installmentPlan)
    if (hasExisting) {
      setPendingPlan(result.plan)
      setConfirmReplaceOpen(true)
      return
    }
    updatePlanMutation.mutate(result.plan)
  }

  return (
    <Card>
      <CardHeader
        title="Fee plans"
        subtitle="Admin only · Versioned amounts stored strictly in integer paise"
        action={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {!oneTimePlan ? (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<PlusIcon size={14} />}
                onClick={() => openEditor('ONE_TIME', null)}
              >
                Add one-time plan
              </Button>
            ) : null}
            {!installmentPlan ? (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<PlusIcon size={14} />}
                onClick={() => openEditor('INSTALLMENT', null)}
              >
                Add installment plan
              </Button>
            ) : null}
          </div>
        }
      />

      <div className="amb-notice amb-notice--info" style={{ marginBottom: 16 }}>
        <span>
          Updating an active fee plan automatically retires its previous version and creates the
          next version (for example, v1 → v2). Existing student enrollment records are preserved.
        </span>
      </div>

      {activePlans.length === 0 ? (
        <EmptyState
          compact
          title="No active fee plans configured"
          description="Batches without an active fee plan remain hidden from the public student catalog until a one-time or installment plan is added."
        />
      ) : (
        <div className="amb-stack--sm" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {activePlans.map(plan => (
            <div key={plan.id} className="amb-plan-card">
              <div className="amb-plan-card-head">
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <h3 style={{ fontSize: 15.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                      {planKindLabel(plan.kind)}
                    </h3>
                    <Badge tone="blue" size="sm">
                      v{plan.version}
                    </Badge>
                    <Badge tone="sage" size="sm" dot>
                      Active
                    </Badge>
                  </div>
                  <div className="amb-plan-amount" style={{ marginTop: 6 }}>
                    {formatPaiseToInr(plan.totalPaise)}
                  </div>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<EditIcon size={14} />}
                  onClick={() => openEditor(plan.kind, plan)}
                >
                  Publish new version
                </Button>
              </div>

              <Table compact>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>Part</TableHeaderCell>
                    <TableHeaderCell>Due date</TableHeaderCell>
                    <TableHeaderCell align="right">Amount (INR)</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {plan.parts.map(part => (
                    <TableRow key={part.sequence}>
                      <TableCell>
                        {plan.kind === 'ONE_TIME'
                          ? 'Full payment'
                          : `Installment ${part.sequence}`}
                      </TableCell>
                      <TableCell>{formatDateOnly(part.dueOn)}</TableCell>
                      <TableCell numeric>{formatPaiseToInr(part.amountPaise)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={editingKind !== null && draft !== null}
        onClose={closeEditor}
        title={
          editingKind
            ? `${(editingKind === 'ONE_TIME' ? oneTimePlan : installmentPlan) ? 'Retire & replace' : 'Add'} ${planKindLabel(editingKind).toLowerCase()}`
            : 'Fee plan'
        }
        description={
          editingKind && (editingKind === 'ONE_TIME' ? oneTimePlan : installmentPlan)
            ? 'Saving creates a new plan version and retires the previous active version for this plan kind.'
            : 'All rupee inputs are converted to integer paise strings before submission.'
        }
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={closeEditor} disabled={updatePlanMutation.isPending}>
              Cancel
            </Button>
            <Button onClick={handleSaveRequest} loading={updatePlanMutation.isPending}>
              {editingKind && (editingKind === 'ONE_TIME' ? oneTimePlan : installmentPlan)
                ? 'Continue & publish version'
                : 'Save fee plan'}
            </Button>
          </>
        }
      >
        {draft ? (
          <div className="amb-form-stack">
            {formError ? (
              <div className="amb-notice amb-notice--error" role="alert">
                <span>{formError}</span>
              </div>
            ) : null}
            <PlanDraftFields
              draft={draft}
              onChange={next => {
                setDraft(next)
                setFormError(null)
              }}
              disabled={updatePlanMutation.isPending}
            />
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={confirmReplaceOpen}
        title="Retire current version and publish update?"
        description={
          pendingPlan ? (
            <>
              The current active <strong>{planKindLabel(pendingPlan.kind).toLowerCase()}</strong>{' '}
              will be retired and replaced with a new version totalling{' '}
              <strong className="tabular-nums">{formatPaiseToInr(pendingPlan.totalPaise)}</strong>.
              Existing enrollments are not modified.
            </>
          ) : null
        }
        confirmLabel="Retire & publish"
        loading={updatePlanMutation.isPending}
        onCancel={() => {
          if (!updatePlanMutation.isPending) setConfirmReplaceOpen(false)
        }}
        onConfirm={() => {
          if (pendingPlan) updatePlanMutation.mutate(pendingPlan)
        }}
      />
    </Card>
  )
}
