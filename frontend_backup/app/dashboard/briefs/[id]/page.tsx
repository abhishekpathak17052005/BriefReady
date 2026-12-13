import { BriefDetail } from '@/components/app/brief-detail'
import { useParams } from 'react-router-dom'

export default function Page() {
  const { id = '' } = useParams()
  return <BriefDetail id={decodeURIComponent(id)} />
}
