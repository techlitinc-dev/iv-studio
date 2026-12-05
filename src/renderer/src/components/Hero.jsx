import Help from './Help'
import eyeArt from '../assets/eye.webp'

// Artwork shared by quick-start cards and settings (assets/pages/<name>.webp, docs/art/README.md).
export const ART = {
  ...Object.fromEntries(Object.entries(import.meta.glob('../assets/pages/*.webp', { eager: true, import: 'default' })).map(([file, url]) => [file.split('/').pop().replace('.webp', ''), url])),
  eye: eyeArt
}

// A compact strip for editable names, navigation and help. The title remains available to assistive technology;
// help selects the page's tour (tours.js), defaulting to the tour for its art.
export default function Hero({ art, title, back, children, help }) {
  if (!back && !children && help === false) return null
  return (
    <header className="hero" aria-label={title || undefined}>
      {back && (
        <button className="link-btn mono hero-back" onClick={back.onClick}>
          ← {back.label}
        </button>
      )}
      {children && <div className="hero-text">{children}</div>}
      {help !== false && (
        <div className="hero-help">
          <Help art={art} page={help} />
        </div>
      )}
    </header>
  )
}
