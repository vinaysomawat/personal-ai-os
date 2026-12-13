/** Keep a substantial overdue backlog ahead of unseen questions. */
export function orderQuestionGroups(due, unseen, review, redoFirst) {
  const substantial = due.length >= Math.max(3, redoFirst * 2)
  const dueIds = new Set(due.map(question => question.id))
  const lead = substantial ? due : due.slice(0, redoFirst)
  const newQuestions = substantial ? [] : unseen
  const remainingReview = review.filter(question => !lead.some(item => item.id === question.id)
    && (!substantial || !dueIds.has(question.id)))
  return [...lead, ...newQuestions, ...remainingReview, ...(substantial ? unseen : [])]
}
