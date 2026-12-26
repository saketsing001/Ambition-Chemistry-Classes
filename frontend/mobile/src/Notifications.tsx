import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import {
  errorText,
  formatShortIst,
  listNotices,
  markNoticeRead,
  noticeCategory,
  noticeDestination,
  type NoticeItem,
} from './courseworkData'
import { withTimeout } from './homeData'
import { refreshNotices } from './queryClient'
import { day } from './records'
import type { ScreenProps } from './StudentShell'
import { colors as c, Icon, Label, Message, space } from './ui'

type Filter = 'all' | 'academic' | 'attendance'
const PAGE_SIZE = 25

function noticeTint(kind: string) {
  if (kind === 'ASSIGNMENT_PUBLISHED') return c.amber
  if (kind === 'ATTENDANCE_ABSENT') return c.red
  if (kind === 'ANNOUNCEMENT_PUBLISHED') return c.violet
  return c.blue
}

function noticeIcon(kind: string): 'list' | 'bell' | 'check' {
  if (kind === 'ASSIGNMENT_PUBLISHED') return 'list'
  if (kind === 'ATTENDANCE_ABSENT') return 'check'
  return 'bell'
}

export function Notifications({ session, go }: ScreenProps) {
  const client = useQueryClient()
  const [filter, setFilter] = useState<Filter>('all')
  const [actionError, setActionError] = useState('')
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

  const query = useInfiniteQuery({
    queryKey: ['notices', session.role, session.studentId, PAGE_SIZE],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      withTimeout(signal, timed => listNotices(session, timed, { cursor: pageParam, limit: PAGE_SIZE })),
    getNextPageParam: lastPage => lastPage.nextCursor ?? undefined,
  })

  const markReadMutation = useMutation({
    mutationFn: (notice: NoticeItem) => {
      const controller = new AbortController()
      controllersRef.current.add(controller)
      return withTimeout(controller.signal, timed => markNoticeRead(session, timed, notice.id))
        .finally(() => controllersRef.current.delete(controller))
    },
    onSuccess: async (_result, notice) => {
      if (!mountedRef.current) return
      setActionError('')
      await refreshNotices(client)
      if (!mountedRef.current) return
      const dest = noticeDestination(notice.kind)
      if (dest) go(dest)
    },
    onError: err => {
      if (!mountedRef.current) return
      if (err instanceof Error && err.name === 'AbortError') return
      setActionError(errorText(err, 'Could not update notification status. Please try again.'))
    },
  })

  const refresh = () => {
    setActionError('')
    void query.refetch()
  }

  const allItems: NoticeItem[] = []
  const seenIds = new Set<string>()
  for (const page of query.data?.pages ?? []) {
    for (const item of page.items) {
      if (!seenIds.has(item.id)) {
        seenIds.add(item.id)
        allItems.push(item)
      }
    }
  }
  const visible = allItems.filter(item => filter === 'all' || noticeCategory(item.kind) === filter)

  const todayIst = day(Date.now())
  const todayItems = visible.filter(item => day(item.createdAt) === todayIst)
  const earlierItems = visible.filter(item => day(item.createdAt) !== todayIst)

  const renderCard = (item: NoticeItem) => {
    const unread = !item.readAt
    const busy = markReadMutation.isPending && markReadMutation.variables?.id === item.id
    return (
      <Pressable
        key={item.id}
        accessibilityRole="button"
        accessibilityLabel={`${item.title}. ${unread ? 'Unread.' : 'Read.'}`}
        disabled={busy}
        onPress={() => markReadMutation.mutate(item)}
        style={({ pressed }) => [
          s.card,
          { backgroundColor: unread ? noticeTint(item.kind) : c.surface, opacity: pressed || busy ? 0.78 : 1 },
        ]}
      >
        <View style={[s.iconTile, { backgroundColor: unread ? c.surface : noticeTint(item.kind) }]}>
          <Icon name={noticeIcon(item.kind)} />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <View style={s.titleRow}>
            <Label weight={700} style={{ flex: 1 }}>{item.title}</Label>
            {unread && (
              <View style={s.unreadChip}>
                <Label size={11} color={c.deep}>Unread</Label>
              </View>
            )}
          </View>
          <Label size={12} color={c.muted}>{item.summary}</Label>
          <Label size={11} color={c.muted}>{formatShortIst(item.createdAt)}</Label>
        </View>
      </Pressable>
    )
  }

  return (
    <ScrollView
      contentContainerStyle={s.screen}
      refreshControl={<RefreshControl refreshing={query.isRefetching && !query.isFetchingNextPage} onRefresh={refresh} />}
    >
      <Label accessibilityRole="header" size={24} weight={700}>Notifications</Label>
      <Label color={c.muted}>Updates from Ambition Chemistry Classes</Label>

      <View style={s.filters}>
        {([
          ['all', 'All'],
          ['academic', 'Academic'],
          ['attendance', 'Attendance'],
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
              <Label size={13} color={active ? c.surface : c.ink}>{label}</Label>
            </Pressable>
          )
        })}
      </View>

      {!!actionError && <Message tone="error" text={actionError} />}

      {query.isLoading ? (
        <Message text="Loading notifications…" />
      ) : query.isError ? (
        <Message tone="error" text={errorText(query.error, 'Could not load notifications. Check your connection.')} retry={refresh} />
      ) : visible.length === 0 ? (
        <Message text={filter === 'all' ? 'No notifications yet.' : 'No notifications in this category.'} />
      ) : (
        <>
          {todayItems.length > 0 && (
            <View style={{ gap: 10 }}>
              <Label accessibilityRole="header" size={16} weight={700}>Today</Label>
              {todayItems.map(renderCard)}
            </View>
          )}
          {earlierItems.length > 0 && (
            <View style={{ gap: 10 }}>
              <Label accessibilityRole="header" size={16} weight={700}>Earlier</Label>
              {earlierItems.map(renderCard)}
            </View>
          )}
        </>
      )}

      {query.hasNextPage && (
        <Pressable
          accessibilityRole="button"
          disabled={query.isFetchingNextPage}
          onPress={() => { void query.fetchNextPage() }}
          style={[s.moreBtn, { opacity: query.isFetchingNextPage ? 0.6 : 1 }]}
        >
          <Label color={c.deep}>{query.isFetchingNextPage ? 'Loading…' : 'Load earlier'}</Label>
        </Pressable>
      )}

      <View style={s.infoBox}>
        <Icon name="check" color={c.greenInk} />
        <Label size={12} color={c.greenInk} style={{ flex: 1 }}>
          Attendance alerts are also sent to your linked guardian.
        </Label>
      </View>
    </ScrollView>
  )
}

const s = StyleSheet.create({
  screen: { padding: space.inset, paddingBottom: 32, gap: 12 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  chip: { minHeight: 48, paddingHorizontal: 16, borderRadius: 12, justifyContent: 'center', alignItems: 'center', borderWidth: 1 },
  chipActive: { backgroundColor: c.royal, borderColor: c.royal },
  chipIdle: { backgroundColor: c.surface, borderColor: c.line },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.line },
  iconTile: { width: 42, height: 42, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  unreadChip: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: c.surface, borderWidth: 1, borderColor: c.royal },
  moreBtn: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: c.royal, justifyContent: 'center', alignItems: 'center', backgroundColor: c.surface },
  infoBox: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 14, backgroundColor: c.sage, marginTop: 4 },
})
