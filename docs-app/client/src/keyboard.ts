// The on-screen keyboard of phones and tablets: how much of the screen it covers, for whatever has to stay above it.
let last = -1
export function watchKeyboard() {
  const v = window.visualViewport
  if (!v || !matchMedia('(pointer: coarse)').matches) return
  const f = () => {
    // Zooming in with two fingers also makes the view smaller, and that is no keyboard.
    const open = v.scale < 1.05 && innerHeight - v.height > 110, kb = open ? Math.max(0, Math.round(innerHeight - v.height - v.offsetTop)) : 0
    if (kb === last) return
    last = kb
    document.documentElement.style.setProperty('--kb', kb + 'px')
    document.body.classList.toggle('kb', open)
    if (open && scrollY) scrollTo(0, 0)
    dispatchEvent(new Event('keyboard'))
  }
  v.addEventListener('resize', f); v.addEventListener('scroll', f)
  f()
}
