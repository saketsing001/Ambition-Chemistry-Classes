import { StudentProfileClient } from '../../../../components/directory/StudentProfileClient'

export const metadata = {
  title: 'Student profile · Ambition Staff',
}

export default async function StudentProfilePage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  return <StudentProfileClient studentId={id} />
}
