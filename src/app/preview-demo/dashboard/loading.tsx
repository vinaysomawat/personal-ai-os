import Card from '@/components/Card'
import { Bone, LoadingHeader, LoadingLines, LoadingPair, LoadingScreen } from '@/components/Skeleton'

export default function Loading() {
  return <LoadingScreen><LoadingHeader title="Dashboard" action={<Bone className="h-4 w-40" />} />
    <LoadingPair><Card title="Your turn"><LoadingLines /></Card><Card title="Daily Mission"><LoadingLines /></Card></LoadingPair>
  </LoadingScreen>
}
