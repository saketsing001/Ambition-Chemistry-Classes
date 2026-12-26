import { Suspense } from 'react'
import { BatchDetailClient } from '../../../../components/batches'
import { LoadingSkeleton } from '../../../../components/ui'

export const metadata = {
  title: 'Batch Details · Ambition Chemistry Classes',
}

export default async function BatchDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  return (
    <Suspense
      fallback={
        <div className="amb-card amb-card--padded-lg">
          <LoadingSkeleton lines={6} height={24} />
        </div>
      }
    >
      <BatchDetailClient batchId={id} />
    </Suspense>
  )
}
