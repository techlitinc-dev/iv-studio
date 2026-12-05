import Help from './Help'

// A compact strip for the page's navigation and main controls. The title remains available to assistive technology.
export default function Stage({ art, title, back, help, children }) {
  if (!back && !children && help === false) return null
  return (
    <header className="stage" aria-label={title || undefined}>
      {back && (
        <button className="link-btn mono hero-back" onClick={back.onClick}>
          ← {back.label}
        </button>
      )}
      {children && (
        <div className="stage-body">
          <div className="stage-bar">{children}</div>
        </div>
      )}
      {help !== false && (
        <div className="hero-help">
          <Help art={art} page={help} />
        </div>
      )}
    </header>
  )
}
