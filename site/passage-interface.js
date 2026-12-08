// Measure the textarea using its own typography, including Chinese line wrapping.
let current
let frame = 0

export function mountPassageInterface(editor, toolbar) {
  const previous=current
  current?.observer.disconnect()
  current = null
  if (!editor || !toolbar) return
  const mirror = document.createElement('div')
  mirror.className = 'passage-measure'
  mirror.setAttribute('aria-hidden', 'true')
  const marks = document.createElement('div')
  marks.className = 'passage-marks'
  marks.setAttribute('aria-hidden', 'true')
  editor.parentElement.append(marks, mirror)
  const observer = new ResizeObserver(schedulePassageLayout)
  observer.observe(editor)
  const samePassage=previous?.target && previous.editor.dataset.book===editor.dataset.book &&
    previous.editor.dataset.chapter===editor.dataset.chapter && previous.target.text===editor.value
  current = { editor, toolbar, mirror, marks, observer, target:samePassage?previous.target:null }
  function keepAuthorSelection(){
    if(current?.editor===editor && current.target) current.target.authorSelection=true
  }
  editor.addEventListener('pointerdown',keepAuthorSelection)
  editor.addEventListener('keydown',keepAuthorSelection)
  schedulePassageLayout()
}

export function schedulePassageLayout() {
  if (frame || !current) return
  frame = requestAnimationFrame(() => {
    frame = 0
    if (current?.editor.isConnected) layout(current)
  })
}

// Only release a range created by “定位原句”. A later manual selection belongs to the author.
export function clearReviewHighlight() {
  if (!current) return
  const {editor,target}=current
  current.target=null
  current.marks.replaceChildren()
  if (target && !target.authorSelection && editor.value===target.text && editor.selectionStart===target.start && editor.selectionEnd===target.end) {
    editor.setSelectionRange(target.end,target.end)
  }
  schedulePassageLayout()
}

function measuredRange(ui, start, end) {
  const {editor, mirror} = ui
  const css = getComputedStyle(editor)
  const properties = ['font', 'lineHeight', 'letterSpacing', 'padding', 'textIndent', 'textAlign', 'direction', 'wordBreak', 'overflowWrap', 'tabSize']
  const key = [editor.clientWidth, ...properties.map(name => css[name])].join('|')
  if (ui.key !== key) {
    for (const name of properties) mirror.style[name] = css[name]
    mirror.style.width = editor.clientWidth + 'px'
    ui.key = key
  }
  if (ui.text !== editor.value) {
    mirror.textContent = editor.value
    ui.text = editor.value
  }
  if (!mirror.firstChild) return
  const range = document.createRange()
  range.setStart(mirror.firstChild, start)
  range.setEnd(mirror.firstChild, end)
  return range
}

function readingArea(editor) {
  const viewport = window.visualViewport
  const topbar = document.querySelector('.chapter-toolbar')
  const sheet = document.querySelector('.writing-panel:not([hidden])')
  const box = editor.getBoundingClientRect()
  let top = viewport?.offsetTop || 0
  let bottom = top + (viewport?.height || innerHeight)
  if (topbar && getComputedStyle(topbar).position === 'sticky') top = Math.max(top, topbar.getBoundingClientRect().bottom)
  if (sheet && getComputedStyle(sheet).position === 'fixed') bottom = Math.min(bottom, sheet.getBoundingClientRect().top)
  return {box, top, bottom}
}

function layout(ui) {
  const {editor, toolbar, mirror, marks} = ui
  const start = editor.selectionStart, end = editor.selectionEnd
  const target = ui.target
  const highlighting = target && start === target.start && end === target.end && target.text === editor.value
  if (!highlighting) ui.target = null
  marks.replaceChildren()
  toolbar.classList.remove('beside-passage')
  if (end <= start || (toolbar.hidden && !highlighting)) return
  const {box, top, bottom} = readingArea(editor)
  const edge = editor.selectionDirection === 'backward' ? start : end - 1
  const tip = measuredRange(ui, edge, edge + 1)?.getBoundingClientRect()
  if (!tip) return
  const origin = mirror.getBoundingClientRect()
  const left = box.left + editor.clientLeft - origin.left - editor.scrollLeft
  const baseline = box.top + editor.clientTop - origin.top - editor.scrollTop
  if (highlighting) {
    const surface = marks.getBoundingClientRect()
    const range = measuredRange(ui, start, end)
    for (const rect of range.getClientRects()) {
      const y = rect.top + baseline - surface.top
      if (y + rect.height < 0 || y > surface.height || !rect.width) continue
      const marker = document.createElement('span')
      Object.assign(marker.style, {left: rect.left + left - surface.left + 'px', top: y + 'px', width: rect.width + 'px', height: rect.height + 'px'})
      marks.append(marker)
    }
  }
  if (toolbar.hidden) return
  const minY = Math.max(top, box.top) + 2
  const maxY = Math.min(bottom, box.bottom) - 2
  const tipY = tip.top + baseline
  if (tipY + tip.height < minY || tipY > maxY) return
  const right = Math.min(document.documentElement.clientWidth - 4, box.right)
  toolbar.style.setProperty('--passage-width', Math.max(0, right - box.left) + 'px')
  toolbar.classList.add('beside-passage')
  const height = toolbar.offsetHeight
  if (height + 8 > maxY - minY) {
    toolbar.classList.remove('beside-passage')
    return
  }
  const y = tipY + tip.height + height + 5 < maxY ? tipY + tip.height + 5 : tipY - height - 5
  toolbar.style.left = Math.max(box.left, Math.min(tip.left + left, right - toolbar.offsetWidth)) + 'px'
  toolbar.style.top = Math.max(minY, Math.min(y, maxY - height)) + 'px'
}

export function revealPassage(editor, start, end, {review = false} = {}) {
  if (!editor || current?.editor !== editor) return
  if (!review) editor.focus({preventScroll: true})
  editor.setSelectionRange(start, end)
  if (review) current.target = {start, end, text: editor.value}
  const tip = measuredRange(current, start, Math.min(start + 1, end))?.getBoundingClientRect()
  if (!tip) return
  const {box, top, bottom} = readingArea(editor)
  const offset = tip.top - current.mirror.getBoundingClientRect().top
  const inset = Math.max(12, Math.min(editor.clientHeight / 3, (bottom - top) / 3))
  editor.scrollTop = Math.max(0, offset - inset)
  const y = box.top + editor.clientTop + offset - editor.scrollTop
  if (y < top + 5 || y + tip.height > bottom - 5) window.scrollBy({top: y - top - inset, behavior: 'instant'})
  schedulePassageLayout()
}

document.addEventListener('scroll', schedulePassageLayout, {capture: true, passive: true})
window.addEventListener('resize', schedulePassageLayout)
window.visualViewport?.addEventListener('resize', schedulePassageLayout)
