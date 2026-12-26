import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import {
  errorText,
  fetchAuthorizedAsset,
  formatShortIst,
  listEnrolledBatches,
  listMaterials,
  type MaterialItem,
} from './courseworkData'
import { withTimeout } from './homeData'
import type { ScreenProps } from './StudentShell'
import { colors as c, Icon, Label, Message, space } from './ui'

const PAGE_SIZE = 25

export function Materials({ session }: ScreenProps) {
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [feedback, setFeedback] = useState<{ tone: 'error' | 'success'; text: string } | null>(null)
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

  const query = useInfiniteQuery({
    queryKey: ['materials', session.role, session.studentId, activeBatch?.batchId, PAGE_SIZE],
    enabled: !!activeBatch,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      withTimeout(signal, timed => listMaterials(session, timed, activeBatch!.batchId, pageParam, PAGE_SIZE)),
    getNextPageParam: lastPage => lastPage.nextCursor ?? undefined,
  })

  const downloadMutation = useMutation({
    mutationFn: (item: MaterialItem) => {
      const controller = new AbortController()
      controllersRef.current.add(controller)
      return withTimeout(controller.signal, timed => fetchAuthorizedAsset(session, timed, item.assetId))
        .finally(() => controllersRef.current.delete(controller))
    },
    onSuccess: (result, item) => {
      if (!mountedRef.current) return
      const kb = Math.max(1, Math.round(result.bytes.byteLength / 1024))
      setFeedback({ tone: 'success', text: `Verified private download for "${item.title}" (${kb} KB).` })
    },
    onError: err => {
      if (!mountedRef.current) return
      if (err instanceof Error && err.name === 'AbortError') return
      setFeedback({ tone: 'error', text: errorText(err, 'Could not download this material. Please try again.') })
    },
  })

  const refresh = () => {
    setFeedback(null)
    void batchesQuery.refetch()
    if (activeBatch) void query.refetch()
  }

  const all: MaterialItem[] = []
  const seen = new Set<string>()
  for (const page of query.data?.pages ?? []) {
    for (const item of page.items) {
      if (!seen.has(item.id)) {
        seen.add(item.id)
        all.push(item)
      }
    }
  }
  const term = search.trim().toLowerCase()
  const filtered = term ? all.filter(item => item.title.toLowerCase().includes(term)) : all

  return (
    <ScrollView
      contentContainerStyle={s.screen}
      refreshControl={<RefreshControl refreshing={query.isRefetching && !query.isFetchingNextPage} onRefresh={refresh} />}
    >
      <Label accessibilityRole="header" size={24} weight={700}>Study materials</Label>
      <Label color={c.muted}>
        {activeBatch ? `${activeBatch.classLevel} · ${activeBatch.batchName}` : 'Batch notes and resources'}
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
                onPress={() => { setSelectedBatchId(batch.batchId); setFeedback(null) }}
                style={[s.chip, active ? s.chipActive : s.chipIdle]}
              >
                <Label size={12} color={active ? c.surface : c.ink}>{batch.batchName}</Label>
              </Pressable>
            )
          })}
        </View>
      )}

      <TextInput
        accessibilityLabel="Search study materials"
        placeholder="Search chapter or topic"
        placeholderTextColor={c.muted}
        value={search}
        onChangeText={setSearch}
        style={s.search}
      />

      {feedback && <Message tone={feedback.tone} text={feedback.text} />}

      {batchesQuery.isLoading || query.isLoading ? (
        <Message text="Loading study materials…" />
      ) : batchesQuery.isError ? (
        <Message tone="error" text={errorText(batchesQuery.error, 'Could not load batches.')} retry={refresh} />
      ) : !activeBatch ? (
        <Message text="No active batch enrollment found." />
      ) : query.isError ? (
        <Message tone="error" text={errorText(query.error, 'Could not load study materials.')} retry={refresh} />
      ) : filtered.length === 0 ? (
        <Message text={term ? 'No materials match your search.' : 'No study materials published yet.'} />
      ) : (
        <>
          {filtered.map((item, idx) => (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              accessibilityLabel={`Download ${item.title}`}
              disabled={downloadMutation.isPending && downloadMutation.variables?.id === item.id}
              onPress={() => downloadMutation.mutate(item)}
              style={({ pressed }) => [
                s.row,
                { backgroundColor: idx < 2 ? (idx === 0 ? c.blue : c.sage) : c.surface, opacity: pressed ? 0.8 : 1 },
              ]}
            >
              <View style={[s.iconTile, { backgroundColor: idx < 2 ? c.surface : c.blue }]}>
                <Icon name="book" color={idx === 1 ? c.greenInk : c.deep} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Label weight={700}>{item.title}</Label>
                <Label size={12} color={c.muted}>Published {formatShortIst(item.publishedAt)}</Label>
              </View>
              <Label size={12} color={c.deep}>
                {downloadMutation.isPending && downloadMutation.variables?.id === item.id ? 'Fetching…' : 'Open'}
              </Label>
            </Pressable>
          ))}
        </>
      )}

      {query.hasNextPage && (
        <Pressable
          accessibilityRole="button"
          disabled={query.isFetchingNextPage}
          onPress={() => { void query.fetchNextPage() }}
          style={s.moreBtn}
        >
          <Label color={c.deep}>{query.isFetchingNextPage ? 'Loading…' : 'Load more'}</Label>
        </Pressable>
      )}

      <View style={s.infoBox}>
        <Icon name="book" color={c.deep} />
        <Label size={12} color={c.deep} style={{ flex: 1 }}>
          Materials are fetched privately using your active batch membership.
        </Label>
      </View>
    </ScrollView>
  )
}

const s = StyleSheet.create({
  screen: { padding: space.inset, paddingBottom: 32, gap: 12 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 48, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, justifyContent: 'center' },
  chipActive: { backgroundColor: c.royal, borderColor: c.royal },
  chipIdle: { backgroundColor: c.surface, borderColor: c.line },
  search: { minHeight: 52, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface, color: c.ink, fontFamily: 'Manrope500', fontSize: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.line, minHeight: 72 },
  iconTile: { width: 42, height: 42, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  moreBtn: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: c.royal, justifyContent: 'center', alignItems: 'center', backgroundColor: c.surface },
  infoBox: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 14, backgroundColor: c.blue, marginTop: 4 },
})
