// The Solidity editor, adapted from packages/web/src/pages/Studio.tsx with the app's (light) tokens.
import { basicSetup, EditorView } from 'codemirror'
import { EditorSelection } from '@codemirror/state'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { tags as t } from '@lezer/highlight'
import { solidity } from '@replit/codemirror-lang-solidity'
import { C, FONT } from '../theme'

const theme = EditorView.theme({
  '&': { color: C.ink, backgroundColor: C.surface, height: '100%' },
  '.cm-scroller': { fontFamily: FONT.mono, fontSize: '13px' },
  '.cm-content': { caretColor: C.accent },
  '.cm-cursor': { borderLeftColor: C.accent },
  '&.cm-focused': { outline: `2px solid ${C.accent}`, outlineOffset: '-2px' },
  '.cm-gutters': { backgroundColor: C.surface, color: C.faint, border: 'none' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: C.hover },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: C.accentSoft },
  '&.cm-editor.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': { backgroundColor: C.accentSoft },
  '&.cm-editor.cm-focused .cm-matchingBracket': { backgroundColor: C.accentSoft, outline: `1px solid ${C.accent}` },
  '&.cm-editor.cm-focused .cm-nonmatchingBracket': { backgroundColor: C.errorBg, outline: `1px solid ${C.error}` },
})

const highlight = syntaxHighlighting(HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.controlKeyword, t.definitionKeyword], color: C.accent, fontWeight: '600' },
  { tag: [t.string, t.regexp, t.number, t.bool, t.null], color: C.warn },
  { tag: [t.typeName, t.className], color: C.accentHover },
  { tag: [t.comment, t.lineComment, t.blockComment], color: C.faint, fontStyle: 'italic' },
  { tag: [t.operator, t.punctuation], color: C.muted },
]))

/** A Solidity editor in `parent`; `onChange` gets the whole document on each edit. */
export const mountEditor = (parent: HTMLElement, doc: string, onChange: (source: string) => void) => new EditorView({
  doc, parent,
  extensions: [basicSetup, solidity, theme, highlight, EditorView.updateListener.of((u) => { if (u.docChanged) onChange(u.state.doc.toString()) })],
})

/** Put the cursor at the start of `line` (1-based), scrolled into view. */
export function jumpTo(v: EditorView, line: number) {
  if (line < 1 || line > v.state.doc.lines) return
  const l = v.state.doc.line(line)
  v.dispatch({ selection: EditorSelection.cursor(l.from), effects: EditorView.scrollIntoView(l.from, { y: 'center' }) })
  v.focus()
}
