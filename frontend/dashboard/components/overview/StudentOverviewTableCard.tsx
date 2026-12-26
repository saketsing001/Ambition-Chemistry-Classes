'use client'

import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { apiRequest, isApiError } from '../../lib/api'
import { formatDate } from '../../lib/format'
import { queryKeys } from '../../lib/query-keys'
import { useSession } from '../../lib/session'
import type { DirectoryStudentPage, EnrollmentStatus } from '../../lib/types'
import {
  AccessDeniedState,
  ArrowRightIcon,
  Badge,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  StudentsIcon,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  type BadgeTone,
} from '../ui'

export interface StudentOverviewTableCardProps {
  timeZone: string
}

const STATUS_META: Record<EnrollmentStatus, { label: string; tone: BadgeTone }> = {
  ACTIVE: { label: 'Active', tone: 'sage' },
  PENDING: { label: 'Pending', tone: 'amber' },
  UPCOMING: { label: 'Upcoming', tone: 'blue' },
  REGISTERED: { label: 'Registered', tone: 'neutral' },
  WITHDRAWN: { label: 'Withdrawn', tone: 'error' },
  EXPIRED: { label: 'Expired', tone: 'neutral' },
}

export function StudentOverviewTableCard({ timeZone }: StudentOverviewTableCardProps) {
  const { sessionScope } = useSession()

  const studentsQuery = useQuery({
    queryKey: sessionScope
      ? queryKeys.students.list(sessionScope, { limit: 5 })
      : (['staff', 'anonymous', 'students', 'list', { limit: 5 }] as const),
    enabled: Boolean(sessionScope),
    queryFn: ({ signal }) =>
      apiRequest<DirectoryStudentPage>('/staff/students', {
        query: { limit: 5 },
        signal,
      }),
    staleTime: 30_000,
  })

  const totalLabel =
    studentsQuery.data && studentsQuery.data.total > 0
      ? `${studentsQuery.data.total} authorized student${studentsQuery.data.total === 1 ? '' : 's'}`
      : undefined

  return (
    <Card padding="none">
      <CardHeader
        className="amb-overview-students-header"
        title="Student overview"
        subtitle={totalLabel}
        action={
          <Link href="/students" className="amb-card-action">
            <span>View all</span>
            <ArrowRightIcon size={14} />
          </Link>
        }
      />

      {studentsQuery.isLoading ? (
        <div style={{ padding: '4px 22px 22px' }}>
          <LoadingSkeleton lines={4} height={28} />
        </div>
      ) : studentsQuery.isError ? (
        isApiError(studentsQuery.error) && studentsQuery.error.isForbidden ? (
          <AccessDeniedState
            title="Student directory unavailable"
            description="Your current role does not have permission to view student summaries."
          />
        ) : (
          <ErrorState
            compact
            title="Unable to load students"
            description={
              isApiError(studentsQuery.error)
                ? studentsQuery.error.message
                : 'Please check your connection and try again.'
            }
            onRetry={() => void studentsQuery.refetch()}
            retrying={studentsQuery.isFetching}
          />
        )
      ) : !studentsQuery.data || studentsQuery.data.items.length === 0 ? (
        <EmptyState
          compact
          icon={<StudentsIcon size={20} />}
          title="No students found"
          description="Students within your authorized scope will appear here."
        />
      ) : (
        <Table>
          <TableHead>
            <TableRow>
              <TableHeaderCell>Student</TableHeaderCell>
              <TableHeaderCell>Batch</TableHeaderCell>
              <TableHeaderCell>Status</TableHeaderCell>
              <TableHeaderCell>Level</TableHeaderCell>
              <TableHeaderCell align="right">Registered</TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {studentsQuery.data.items.map((student) => {
              const statusMeta = STATUS_META[student.enrollmentStatus] ?? {
                label: student.enrollmentStatus,
                tone: 'neutral' as BadgeTone,
              }
              return (
                <TableRow key={student.id} hoverable>
                  <TableCell>
                    <Link
                      href={`/students/${encodeURIComponent(student.id)}`}
                      className="amb-overview-student-link"
                    >
                      {student.name?.trim() || 'Unnamed student'}
                    </Link>
                  </TableCell>
                  <TableCell>
                    {student.batch ? (
                      <Link
                        href={`/batches/${encodeURIComponent(student.batch.id)}`}
                        className="amb-overview-batch-link"
                      >
                        {student.batch.name}
                      </Link>
                    ) : (
                      <span className="amb-overview-muted">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge tone={statusMeta.tone} size="sm" dot>
                      {statusMeta.label}
                    </Badge>
                  </TableCell>
                  <TableCell>{student.classLevel}</TableCell>
                  <TableCell align="right" numeric>
                    {formatDate(student.registeredAt, timeZone, { includeYear: true })}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      )}
    </Card>
  )
}
