export default function FieldError({ show, message = 'Required' }: { show: boolean; message?: string }) {
  if (!show) return null
  return <p role="alert" className="text-xs text-risk mt-1">{message}</p>
}
