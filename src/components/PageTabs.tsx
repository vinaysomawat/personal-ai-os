export default function PageTabs<T extends string>({ tabs, active, onChange }: {
  tabs: { key: T; label: string }[]
  active: T
  onChange: (key: T) => void
}) {
  return (
    <div className="os-tabs overflow-x-auto no-scrollbar">
      {tabs.map(t => (
        <button
          key={t.key}
          onClick={() => onChange(t.key)}
          aria-current={active === t.key ? 'page' : undefined}
          className="os-tab shrink-0 whitespace-nowrap -mb-px"
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}
