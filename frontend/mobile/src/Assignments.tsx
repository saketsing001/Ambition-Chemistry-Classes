import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { BackHandler, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import {
  errorText,
  fetchAuthorizedAsset,
  formatShortIst,
  getAssignmentDetail,
  listAssignments,
  listEnrolledBatches,
  submitHomework,
  type AssignmentItem,
  type SubmissionStatus,
} from './courseworkData'
import { withTimeout } from './homeData'
import { refreshCoursework } from './queryClient'
import type { ScreenProps } from './StudentShell'
import { Button, colors as c, Icon, Label, Message, space } from './ui'

type Filter = 'ALL' | SubmissionStatus
const PAGE_SIZE = 25

function statusPalette(status: SubmissionStatus) {
  if (status === 'COMPLETED') return { bg: c.sage, ink: c.greenInk, label: 'Completed' }
  if (status === 'SUBMITTED') return { bg: c.blue, ink: c.deep, label: 'Submitted' }
  return { bg: c.amber, ink: c.amberInk, label: 'Pending' }
}

function makeKey(assignmentId: string, assetId: string) {
  return `mob-sub-${assignmentId}-${assetId}`
}

export function Assignments({ session }: ScreenProps) {
  const client = useQueryClient()
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>('ALL')
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string | null>(null)
  const [attachmentFeedback, setAttachmentFeedback] = useState<{ tone: 'error' | 'success'; text: string } | null>(null)
  const [submitFeedback, setSubmitFeedback] = useState<{ tone: 'error' | 'success'; text: string } | null>(null)
  const pendingKeysRef = useRef<Map<string, string>>(new Map())
  const mountedRef = useRef(true)
  const controllersRef = useRef<Set<AbortController>>(new Set())

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      for (const ctrl of controllersRef.current) ctrl.abort()
      controllersRef.current.clear()
    }
  }, [])

  const batchesQuery = useQuery({
    queryKey: ['enrolled-batches', session.role, session.studentId],
    queryFn: ({ signal }) => withTimeout(signal, timed => listEnrolledBatches(session, timed)),
  })
  const batches = batchesQuery.data ?? []
  const activeBatch = batches.find(b => b.batchId === selectedBatchId) ?? batches[0] ?? null

  const listQuery = useInfiniteQuery({
    queryKey: ['assignments', session.role, session.studentId, activeBatch?.batchId, PAGE_SIZE],
    enabled: !!activeBatch && !selectedAssignmentId,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      withTimeout(signal, timed => listAssignments(session, timed, activeBatch!.batchId, pageParam, PAGE_SIZE)),
    getNextPageParam: lastPage => lastPage.nextCursor ?? undefined,
  })

  const detailQuery = useQuery({
    queryKey: ['assignment', session.role, session.studentId, selectedAssignmentId],
    enabled: !!selectedAssignmentId,
    queryFn: ({ signal }) => withTimeout(signal, timed => getAssignmentDetail(session, timed, selectedAssignmentId!)),
  })

  const attachmentMutation = useMutation({
    mutationFn: (assetId: string) => {
      const controller = new AbortController()
      controllersRef.current.add(controller)
      return withTimeout(controller.signal, timed => fetchAuthorizedAsset(session, timed, assetId))
        .finally(() => controllersRef.current.delete(controller))
    },
    onSuccess: result => {
      if (!mountedRef.current) return
      const kb = Math.max(1, Math.round(result.bytes.byteLength / 1024))
      setAttachmentFeedback({ tone: 'success', text: `Verified private attachment (${kb} KB).` })
    },
    onError: err => {
      if (!mountedRef.current) return
      if (err instanceof Error && err.name === 'AbortError') return
      setAttachmentFeedback({ tone: 'error', text: errorText(err, 'Could not download attachment.') })
    },
  })

  const submitMutation = useMutation({
    mutationFn: (vars: { assignmentId: string; assetId: string }) => {
      const attemptKey = `${vars.assignmentId}:${vars.assetId}`
      const key = pendingKeysRef.current.get(attemptKey) ?? makeKey(vars.assignmentId, vars.assetId)
      pendingKeysRef.current.set(attemptKey, key)
      const controller = new AbortController()
      controllersRef.current.add(controller)
      return withTimeout(controller.signal, timed => submitHomework(session, timed, vars.assignmentId, vars.assetId, key))
        .finally(() => controllersRef.current.delete(controller))
    },
    onSuccess: async (_result, vars) => {
      pendingKeysRef.current.delete(`${vars.assignmentId}:${vars.assetId}`)
      if (!mountedRef.current) return
      setSubmitFeedback({ tone: 'success', text: 'Homework submitted successfully.' })
      await refreshCoursework(client)
    },
    onError: err => {
      if (!mountedRef.current) return
      if (err instanceof Error && err.name === 'AbortError') return
      setSubmitFeedback({ tone: 'error', text: errorText(err, 'Upload interrupted. Tap retry to reuse the same submission safely.') })
    },
  })

  const closeDetail = () => {
    setSelectedAssignmentId(null)
    setAttachmentFeedback(null)
    setSubmitFeedback(null)
    submitMutation.reset()
  }

  useEffect(() => {
    if (!selectedAssignmentId) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeDetail()
      return true
    })
    return () => sub.remove()
  }, [selectedAssignmentId])

  if (selectedAssignmentId) {
    const detail = detailQuery.data
    const subStatus: SubmissionStatus = detail?.submission?.status ?? 'PENDING'
    const palette = statusPalette(subStatus)
    const pastDeadline = !!detail && Date.parse(detail.dueAt) < Date.now()
    const canRetryHere = submitMutation.isError && submitMutation.variables?.assignmentId === detail?.id
    return (
      <ScrollView
        contentContainerStyle={s.screen}
        refreshControl={<RefreshControl refreshing={detailQuery.isRefetching} onRefresh={() => { void detailQuery.refetch() }} />}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to Assignments list"
          onPress={closeDetail}
          style={s.backRow}
        >
          <Icon name="back" />
          <Label>All assignments</Label>
        </Pressable>

        <Label accessibilityRole="header" size={24} weight={700}>Assignment details</Label>

        {detailQuery.isLoading ? (
          <Message text="Loading assignment…" />
        ) : detailQuery.isError || !detail ? (
          <Message tone="error" text={errorText(detailQuery.error, 'Could not load assignment details.')} retry={() => { void detailQuery.refetch() }} />
        ) : (
          <>
            <View style={[s.heroCard, { backgroundColor: palette.bg }]}>
              <View style={[s.badge, { backgroundColor: c.surface, alignSelf: 'flex-start' }]}>
                <Label size={11} color={palette.ink}>{palette.label.toUpperCase()}</Label>
              </View>
              <Label size={20} weight={700}>{detail.title}</Label>
              <Label size={12} color={palette.ink}>Due {formatShortIst(detail.dueAt)}</Label>
            </View>

            <Label accessibilityRole="header" size={16} weight={700}>Instructions</Label>
            <View style={s.card}>
              <Label weight={500} style={{ lineHeight: 21 }}>{detail.instructions}</Label>
            </View>

            {detail.assetId && (
              <>
                <Label accessibilityRole="header" size={16} weight={700}>Attachment</Label>
                <Pressable
                  accessibilityRole="button"
                  disabled={attachmentMutation.isPending}
                  onPress={() => attachmentMutation.mutate(detail.assetId!)}
                  style={s.rowCard}
                >
                  <View style={[s.iconTile, { backgroundColor: c.blue }]}>
                    <Icon name="book" color={c.deep} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Label weight={700}>Assignment sheet</Label>
                    <Label size={12} color={c.muted}>Private batch attachment</Label>
                  </View>
                  <Label size={12} color={c.deep}>{attachmentMutation.isPending ? 'Fetching…' : 'Open'}</Label>
                </Pressable>
                {attachmentFeedback && <Message tone={attachmentFeedback.tone} text={attachmentFeedback.text} />}
              </>
            )}

            <Label accessibilityRole="header" size={16} weight={700}>Your submission</Label>
            {submitFeedback && <Message tone={submitFeedback.tone} text={submitFeedback.text} />}

            {subStatus === 'COMPLETED' ? (
              <View style={[s.card, { backgroundColor: c.sage }]}>
                <Label weight={700} color={c.greenInk}>Completed</Label>
                {detail.submission?.completedAt && (
                  <Label size={12} color={c.greenInk}>Reviewed {formatShortIst(detail.submission.completedAt)}</Label>
                )}
              </View>
            ) : subStatus === 'SUBMITTED' ? (
              <View style={[s.card, { backgroundColor: c.blue, gap: 10 }]}>
                <Label weight={700} color={c.deep}>Submitted · Awaiting teacher review</Label>
                {detail.submission?.submittedAt && (
                  <Label size={12} color={c.deep}>Submitted {formatShortIst(detail.submission.submittedAt)}</Label>
                )}
                <Button inverse label="Refresh status" onPress={() => { void detailQuery.refetch(); void refreshCoursework(client) }} />
              </View>
            ) : pastDeadline ? (
              <View style={[s.card, { backgroundColor: c.red }]}>
                <Label weight={700} color={c.redInk}>Deadline passed</Label>
                <Label size={12} color={c.redInk}>New submissions are closed after the due time.</Label>
              </View>
            ) : (
              <View style={s.uploadBox}>
                <Icon name="list" color={c.deep} />
                <Label weight={700} color={c.deep}>File picker pending native package approval</Label>
                <Label size={12} color={c.muted} style={{ textAlign: 'center' }}>
                  Supported formats: PDF, JPEG, PNG or WebP. Submissions use an idempotency key so interrupted uploads can retry safely.
                </Label>
                {canRetryHere && (
                  <Button
                    label="Retry submission"
                    onPress={() => submitMutation.mutate(submitMutation.variables!)}
                  />
                )}
              </View>
            )}
          </>
        )}
      </ScrollView>
    )
  }

  const all: AssignmentItem[] = []
  const seen = new Set<string>()
  for (const page of listQuery.data?.pages ?? []) {
    for (const item of page.items) {
      if (!seen.has(item.id)) {
        seen.add(item.id)
        all.push(item)
      }
    }
  }
  const suffix = listQuery.hasNextPage ? '+' : ''
  const counts = {
    PENDING: all.filter(i => (i.submissionStatus ?? 'PENDING') === 'PENDING').length,
    SUBMITTED: all.filter(i => i.submissionStatus === 'SUBMITTED').length,
    COMPLETED: all.filter(i => i.submissionStatus === 'COMPLETED').length,
  }
  const nowMs = Date.now()
  const dueNext =
    all.find(i => (i.submissionStatus ?? 'PENDING') === 'PENDING' && Date.parse(i.dueAt) >= nowMs) ??
    all.find(i => (i.submissionStatus ?? 'PENDING') === 'PENDING') ??
    null
  const dueNextOverdue = !!dueNext && Date.parse(dueNext.dueAt) < nowMs
  const visible = all.filter(i => filter === 'ALL' || (i.submissionStatus ?? 'PENDING') === filter)
  const listItems = filter === 'ALL' && dueNext ? visible.filter(i => i.id !== dueNext.id) : visible

  const refresh = () => {
    setAttachmentFeedback(null)
    setSubmitFeedback(null)
    void batchesQuery.refetch()
    if (activeBatch) void listQuery.refetch()
  }

  const openAssignment = (id: string) => {
    setAttachmentFeedback(null)
    setSubmitFeedback(null)
    submitMutation.reset()
    setSelectedAssignmentId(id)
  }

  return (
    <ScrollView
      contentContainerStyle={s.screen}
      refreshControl={<RefreshControl refreshing={listQuery.isRefetching && !listQuery.isFetchingNextPage} onRefresh={refresh} />}
    >
      <Label accessibilityRole="header" size={24} weight={700}>Assignments</Label>
      <Label color={c.muted}>
        {activeBatch ? `${activeBatch.classLevel} · ${activeBatch.batchName}` : 'Homework & submissions'}
      </Label>

      {batches.length > 1 && (
        <View style={s.chipRow}>
          {batches.map(batch => {
            const active = activeBatch?.batchId === batch.batchId
            return (
              <Pressable
                key={batch.batchId}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  setSelectedBatchId(batch.batchId)
                  closeDetail()
                }}
                style={[s.chip, active ? s.chipActive : s.chipIdle]}
              >
                <Label size={12} color={active ? c.surface : c.ink}>{batch.batchName}</Label>
              </Pressable>
            )
          })}
        </View>
      )}

      <View style={s.summaryRow}>
        {([
          ['Pending', `${counts.PENDING}${suffix}`, c.amber, c.amberInk],
          ['Submitted', `${counts.SUBMITTED}${suffix}`, c.blue, c.deep],
          ['Completed', `${counts.COMPLETED}${suffix}`, c.sage, c.greenInk],
        ] as const).map(([label, value, bg, ink]) => (
          <View key={label} style={[s.summaryTile, { backgroundColor: bg }]}>
            <Label size={12} color={ink}>{label}</Label>
            <Label size={24} weight={700} color={ink}>{value}</Label>
          </View>
        ))}
      </View>
      {listQuery.hasNextPage && (
        <Label size={11} color={c.muted}>Counts reflect loaded assignments so far.</Label>
      )}

      <View style={s.chipRow}>
        {([
          ['ALL', 'All'],
          ['PENDING', 'Pending'],
          ['SUBMITTED', 'Submitted'],
          ['COMPLETED', 'Completed'],
        ] as const).map(([key, label]) => {
          const active = filter === key
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => setFilter(key)}
              style={[s.chip, active ? s.chipActive : s.chipIdle]}
            >
              <Label size={12} color={active ? c.surface : c.ink}>{label}</Label>
            </Pressable>
          )
        })}
      </View>

      {batchesQuery.isLoading || listQuery.isLoading ? (
        <Message text="Loading assignments…" />
      ) : batchesQuery.isError ? (
        <Message tone="error" text={errorText(batchesQuery.error, 'Could not load batches.')} retry={refresh} />
      ) : !activeBatch ? (
        <Message text="No active batch enrollment found." />
      ) : listQuery.isError ? (
        <Message tone="error" text={errorText(listQuery.error, 'Could not load assignments.')} retry={refresh} />
      ) : visible.length === 0 ? (
        <Message text={filter === 'ALL' ? 'No assignments published yet.' : 'No assignments in this status.'} />
      ) : (
        <>
          {dueNext && filter === 'ALL' && (
            <View style={[s.heroCard, { backgroundColor: dueNextOverdue ? c.red : c.amber }]}>
              <View style={s.heroTop}>
                <View style={[s.badge, { backgroundColor: c.surface }]}>
                  <Label size={11} color={dueNextOverdue ? c.redInk : c.amberInk}>
                    {dueNextOverdue ? 'OVERDUE' : 'DUE NEXT'}
                  </Label>
                </View>
                <Label size={12} color={dueNextOverdue ? c.redInk : c.amberInk}>
                  Due {formatShortIst(dueNext.dueAt)}
                </Label>
              </View>
              <Label size={18} weight={700}>{dueNext.title}</Label>
              <Button label="View assignment" onPress={() => openAssignment(dueNext.id)} />
            </View>
          )}

          {listItems.map(item => {
            const st = item.submissionStatus ?? 'PENDING'
            const palette = statusPalette(st)
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                onPress={() => openAssignment(item.id)}
                style={s.rowCard}
              >
                <View style={[s.iconTile, { backgroundColor: palette.bg }]}>
                  <Icon name="list" color={palette.ink} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Label weight={700}>{item.title}</Label>
                  <Label size={12} color={c.muted}>Due {formatShortIst(item.dueAt)}</Label>
                </View>
                <View style={[s.badge, { backgroundColor: palette.bg }]}>
                  <Label size={11} color={palette.ink}>{palette.label}</Label>
                </View>
              </Pressable>
            )
          })}
        </>
      )}

      {listQuery.hasNextPage && (
        <Pressable
          accessibilityRole="button"
          disabled={listQuery.isFetchingNextPage}
          onPress={() => { void listQuery.fetchNextPage() }}
          style={s.moreBtn}
        >
          <Label color={c.deep}>{listQuery.isFetchingNextPage ? 'Loading…' : 'Load more'}</Label>
        </Pressable>
      )}
    </ScrollView>
  )
}

const s = StyleSheet.create({
  screen: { padding: space.inset, paddingBottom: 32, gap: 12 },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
  summaryRow: { flexDirection: 'row', gap: 10 },
  summaryTile: { flex: 1, padding: 12, borderRadius: 14, gap: 4, borderWidth: 1, borderColor: c.line },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 48, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, justifyContent: 'center' },
  chipActive: { backgroundColor: c.royal, borderColor: c.royal },
  chipIdle: { backgroundColor: c.surface, borderColor: c.line },
  heroCard: { padding: 16, borderRadius: 16, gap: 10, borderWidth: 1, borderColor: c.line },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  card: { padding: 14, borderRadius: 16, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line },
  rowCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, minHeight: 72 },
  iconTile: { width: 40, height: 40, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  uploadBox: { padding: 20, borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.royal, backgroundColor: c.blue, alignItems: 'center', gap: 8 },
  moreBtn: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: c.royal, justifyContent: 'center', alignItems: 'center', backgroundColor: c.surface },
})
