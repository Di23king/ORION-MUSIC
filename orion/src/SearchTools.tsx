export function SearchTools({
  hide,
  setHide,
  hidden,
}: {
  hide: boolean
  setHide: (v: boolean) => void
  hidden: number
}) {
  return (
    <div className="searchTools">
      <div className="filterBar">
        <button
          role="switch"
          aria-checked={hide}
          title="Скрывает версии с пометками Remix, Type Beat, Slowed и похожими. Треки из коллекции остаются в списке."
          onClick={() => setHide(!hide)}
        >
          <span className="switch" />
          Скрыть ремиксы и биты
        </button>
        {hide && hidden > 0 && <small>Скрыто {hidden}</small>}
      </div>
    </div>
  )
}
