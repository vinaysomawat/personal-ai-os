import { runwayMonths } from '@/features/finance/calculations'
import type { GrowthSnapshot } from './core'

export function compareScenario(finance: GrowthSnapshot['finance'], input: { cost: number; monthly: number; loanId: string; months: number; annualReturn: number; inflation: number }) {
  const loan = finance.loans.find(l => l.id === input.loanId)
  const cost = Math.max(0, input.cost) + (loan?.outstanding ?? 0)
  const monthly = Math.max(0, input.monthly)
  const spend = Math.max(0, finance.averageSpend - (loan?.emi ?? 0))
  const liquid = finance.liquid === null ? null : finance.liquid - cost
  const months = Math.max(0, Math.min(360, Math.floor(input.months)))
  const rate = Math.max(-100, Math.min(100, input.annualReturn)) / 1200
  const inflation = Math.max(0, Math.min(100, input.inflation)) / 100
  let balance = 0
  for (let m = 0; m < months; m++) balance = (balance + monthly) * (1 + rate)
  return {
    cost, liquid, monthlySpend: spend + monthly,
    runway: runwayMonths(liquid, spend + monthly),
    contributions: monthly * months, projected: Math.round(balance),
    realProjected: Math.round(balance / Math.pow(1 + inflation, months / 12)),
  }
}
