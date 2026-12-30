import { todayIST } from '@/lib/date'
import FinanceView from '@/features/finance/components/FinanceView'
import { getPaymentCalendar } from '@/features/finance/payment-actions'
import { getFinanceData } from '@/features/finance/actions'

export default async function FinancePage() {
  const [data, paymentCalendar] = await Promise.all([getFinanceData(), getPaymentCalendar()])
  return <FinanceView {...data} paymentCalendar={{ ...paymentCalendar, today: todayIST() }} />
}
