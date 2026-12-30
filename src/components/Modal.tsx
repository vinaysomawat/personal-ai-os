import { type ReactNode } from 'react'

export const modalLabelClass = 'ui-field-label'

export function modalInputClass(invalid?: boolean): string {
  return `ui-field ${invalid ? 'ui-field-invalid' : ''}`
}

export const modalSelectClass = 'ui-field'
export const modalCancelButtonClass = 'ui-button ui-button-secondary'
export const modalSaveButtonClass = 'ui-button ui-button-primary'

interface ModalProps {
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  // Design's data-entry modals are all 440px; the Quiz modal is the one
  // exception at 520px (more horizontal room for its 4-option question rows).
  maxWidthClass?: string
}

export default function Modal({ title, onClose, children, footer, maxWidthClass = 'max-w-[440px]' }: ModalProps) {
  return (
    <div className="fixed inset-0 bg-overlay flex items-center justify-center z-[60] p-4" onClick={onClose}>
      <div
        className={`os-card p-[var(--modal-pad)] w-full ${maxWidthClass} max-h-[85vh] overflow-y-auto shadow-popover animate-in fade-in zoom-in-95 duration-200`}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-[18px]">
          <h2 className="text-base font-bold text-fg-primary">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="text-[18px] leading-none text-fg-tertiary hover:text-fg-secondary">✕</button>
        </div>
        {children}
        {footer && <div className="flex justify-end gap-2.5 mt-5">{footer}</div>}
      </div>
    </div>
  )
}
