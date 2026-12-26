import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Image, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import {
  errorText,
  formatShortIst,
  listAssignments,
  listEnrolledBatches,
  listMaterials,
} from './courseworkData'
import { withTimeout } from './homeData'
import type { ScreenProps } from './StudentShell'
import { colors as c, Icon, Label, Message, space } from './ui'

function statusPalette(status: string) {
  if (status === 'COMPLETED') return { bg: c.sage, ink: c.greenInk, label: 'Completed' }
  if (status === 'SUBMITTED') return { bg: c.blue, ink: c.deep, label: 'Submitted' }
  return { bg: c.amber, ink: c.amberInk, label: 'Pending' }
}

const MATERIALS_PREVIEW_LIMIT = 2
const ASSIGNMENTS_PREVIEW_LIMIT = 3

export function Academics({ session, go }: ScreenProps) {
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null)

  const batchesQuery = useQuery({
    queryKey: ['enrolled-batches', session.role, session.studentId],
    queryFn: ({ signal }) => withTimeout(signal, timed => listEnrolledBatches(session, timed)),
  })

  const batches = batchesQuery.data ?? []
  const activeBatch = batches.find(b => b.batchId === selectedBatchId) ?? batches[0] ?? null

  const materialsQuery = useQuery({
    queryKey: ['materials', session.role, session.studentId, activeBatch?.batchId, MATERIALS_PREVIEW_LIMIT],
    enabled: !!activeBatch,
    queryFn: ({ signal }) => withTimeout(signal, timed => listMaterials(session, timed, activeBatch!.batchId, null, MATERIALS_PREVIEW_LIMIT)),
  })

  const assignmentsQuery = useQuery({
    queryKey: ['assignments', session.role, session.studentId, activeBatch?.batchId, ASSIGNMENTS_PREVIEW_LIMIT],
    enabled: !!activeBatch,
    queryFn: ({ signal }) => withTimeout(signal, timed => listAssignments(session, timed, activeBatch!.batchId, null, ASSIGNMENTS_PREVIEW_LIMIT)),
  })

  const refreshing = batchesQuery.isRefetching || materialsQuery.isRefetching || assignmentsQuery.isRefetching
  const refresh = () => {
    void batchesQuery.refetch()
    if (activeBatch) {
      void materialsQuery.refetch()
      void assignmentsQuery.refetch()
    }
  }

  const materials = materialsQuery.data?.items ?? []
  const assignments = assignmentsQuery.data?.items ?? []

  return (
    <ScrollView
      contentContainerStyle={s.screen}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
    >
      <View style={s.header}>
        <Image source={require('../assets/ambition-mark.png')} accessible={false} style={{ width: 40, height: 38 }} />
        <View style={{ flex: 1 }}>
          <Label size={22} weight={700}>ambition.</Label>
          <Label size={10} color={c.muted}>CHEMISTRY CLASSES</Label>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Notifications" style={s.control} onPress={() => go('/notifications')}>
          <View style={s.bell}><Icon name="bell" /></View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Profile" style={s.control} onPress={() => go('/profile')}>
          <View style={s.avatar}>
            {session.name?.trim()
              ? <Label color={c.deep} weight={700}>{session.name.trim()[0].toUpperCase()}</Label>
              : <Icon name="user" color={c.deep} />}
          </View>
        </Pressable>
      </View>

      <Label accessibilityRole="header" size={26} weight={700}>Academics</Label>
      <Label color={c.muted}>
        {activeBatch ? `${activeBatch.classLevel} · ${activeBatch.batchName}` : 'Study materials & assignments'}
      </Label>

      {batches.length > 1 && (
        <View style={s.batchRow}>
          {batches.map(batch => {
            const active = activeBatch?.batchId === batch.batchId
            return (
              <Pressable
                key={batch.batchId}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setSelectedBatchId(batch.batchId)}
                style={[s.batchChip, active ? s.batchActive : s.batchIdle]}
              >
                <Label size={12} color={active ? c.surface : c.ink}>{batch.batchName}</Label>
              </Pressable>
            )
          })}
        </View>
      )}

      {batchesQuery.isLoading ? (
        <Message text="Loading your enrolled batches…" />
      ) : batchesQuery.isError ? (
        <Message tone="error" text={errorText(batchesQuery.error, 'Could not load your coursework. Check your connection.')} retry={refresh} />
      ) : !activeBatch ? (
        <Message text="Enroll in a batch to view study materials and assignments." />
      ) : (
        <>
          <View style={s.deferredCard}>
            <Icon name="chart" color={c.deep} />
            <View style={{ flex: 1, gap: 2 }}>
              <Label weight={700}>Online tests</Label>
              <Label size={12} color={c.muted}>Not enabled yet. Use study materials and assignments below.</Label>
            </View>
          </View>

          <View style={s.sectionRow}>
            <Label accessibilityRole="header" size={18} weight={700}>Study materials</Label>
            <Pressable accessibilityRole="button" style={s.control} onPress={() => go('/materials')}>
              <Label color={c.deep}>View all</Label>
            </Pressable>
          </View>

          {materialsQuery.isLoading ? (
            <Message text="Loading materials…" />
          ) : materialsQuery.isError ? (
            <Message text={errorText(materialsQuery.error, 'Could not load materials.')} retry={() => { void materialsQuery.refetch() }} />
          ) : materials.length === 0 ? (
            <Message text="No study materials published yet." />
          ) : (
            <View style={s.grid}>
              {materials.map((item, idx) => (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  onPress={() => go('/materials')}
                  style={[s.materialTile, { backgroundColor: idx % 2 === 0 ? c.blue : c.sage }]}
                >
                  <Icon name="book" color={idx % 2 === 0 ? c.deep : c.greenInk} />
                  <Label size={11} color={idx % 2 === 0 ? c.deep : c.greenInk}>PDF / IMAGE</Label>
                  <Label weight={700} numberOfLines={2}>{item.title}</Label>
                  <Label size={11} color={c.muted}>{formatShortIst(item.publishedAt)}</Label>
                </Pressable>
              ))}
            </View>
          )}

          <View style={s.sectionRow}>
            <Label accessibilityRole="header" size={18} weight={700}>Assignments</Label>
            <Pressable accessibilityRole="button" style={s.control} onPress={() => go('/assignments')}>
              <Label color={c.deep}>View all</Label>
            </Pressable>
          </View>

          {assignmentsQuery.isLoading ? (
            <Message text="Loading assignments…" />
          ) : assignmentsQuery.isError ? (
            <Message text={errorText(assignmentsQuery.error, 'Could not load assignments.')} retry={() => { void assignmentsQuery.refetch() }} />
          ) : assignments.length === 0 ? (
            <Message text="No assignments published yet." />
          ) : (
            <View style={s.groupCard}>
              {assignments.map((item, index) => {
                const status = statusPalette(item.submissionStatus ?? 'PENDING')
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    onPress={() => go('/assignments')}
                    style={[s.assignRow, index > 0 && s.divider]}
                  >
                    <View style={[s.assignIcon, { backgroundColor: status.bg }]}>
                      <Icon name="list" color={status.ink} />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Label weight={700} numberOfLines={1}>{item.title}</Label>
                      <Label size={12} color={c.muted}>Due {formatShortIst(item.dueAt)}</Label>
                    </View>
                    <View style={[s.badge, { backgroundColor: status.bg }]}>
                      <Label size={11} color={status.ink}>{status.label}</Label>
                    </View>
                  </Pressable>
                )
              })}
            </View>
          )}
        </>
      )}
    </ScrollView>
  )
}

const s = StyleSheet.create({
  screen: { padding: space.inset, paddingBottom: 32, gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bell: { borderWidth: 1, borderColor: c.line, borderRadius: 22, backgroundColor: c.surface, padding: 9 },
  avatar: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: c.blue, borderRadius: 20 },
  control: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'center' },
  batchRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  batchChip: { minHeight: 48, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, justifyContent: 'center' },
  batchActive: { backgroundColor: c.royal, borderColor: c.royal },
  batchIdle: { backgroundColor: c.surface, borderColor: c.line },
  deferredCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, backgroundColor: c.blue, borderWidth: 1, borderColor: c.line },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  materialTile: { flexBasis: '46%', flexGrow: 1, minWidth: 130, padding: 14, borderRadius: 16, gap: 6, borderWidth: 1, borderColor: c.line },
  groupCard: { backgroundColor: c.surface, borderRadius: 16, borderWidth: 1, borderColor: c.line, overflow: 'hidden' },
  assignRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, minHeight: 72 },
  divider: { borderTopWidth: 1, borderColor: c.line },
  assignIcon: { width: 40, height: 40, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
})
