import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { Text, TextInput, TouchableOpacity, View, Platform } from 'react-native'
import { BEGINNER_LESSONS, BEGINNER_VERSION, CODE_MEANINGS, TOKEN_COLORS, tokenizeLine, beginnerJob, restoreBeginner, type BeginnerResult, type BeginnerDraft } from '../beginner.mjs'

export interface NativeBeginnerTheme {
  text: string; muted: string; accent: string; control: string; selected: string;
  border: string; primary: string; primaryText: string; editor: string;
  editorText: string; warning: string;
}
const defaultTheme: NativeBeginnerTheme = {
  text: '#eef3fb', muted: '#c0ccdc', accent: '#b5d5ff', control: '#131d2c', selected: '#213750',
  border: '#4b5b72', primary: '#b5d5ff', primaryText: '#0b1423', editor: '#080d16',
  editorText: '#eef3fb', warning: '#f5c78e',
}
const TutorialTheme = createContext(defaultTheme)
const mono = Platform.OS === 'ios' ? 'Menlo' : 'monospace'
function Code({ source }: { source: string }) {
  const { editorText: ink } = useContext(TutorialTheme)
  return <Text selectable style={{ color: ink, fontFamily: mono, fontSize: 14, lineHeight: 23 }}>{source.split('\n').map((line, i) => <Text key={i}>{i > 0 ? '\n' : ''}{tokenizeLine(line).map((t, j) => <Text key={j} style={{ color: t.cls ? TOKEN_COLORS[t.cls] ?? ink : ink }}>{t.text}</Text>)}</Text>)}</Text>
}
function Button({ label, onPress, primary = false, disabled = false }: { label: string; onPress: () => void; primary?: boolean; disabled?: boolean }) {
  const t = useContext(TutorialTheme)
  return <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={{ minHeight: 48, justifyContent: 'center', alignItems: 'center', padding: 12, borderWidth: 1, borderColor: primary ? t.primary : t.border, borderRadius: 8, backgroundColor: primary ? t.primary : t.control, opacity: disabled ? .6 : 1 }}><Text style={{ color: primary ? t.primaryText : t.text, fontSize: 15, fontWeight: '600' }}>{label}</Text></TouchableOpacity>
}
interface TutorialProps {
  storage: { getItem: (key: string) => Promise<string | null>; setItem: (key: string, value: string) => Promise<unknown> };
  storageKey?: string; onOpenApp: () => Promise<unknown>;
  theme?: Partial<NativeBeginnerTheme>;
}
export function NativeBeginnerTutorial({ theme, ...props }: TutorialProps) {
  return <TutorialTheme.Provider value={{ ...defaultTheme, ...theme }}><TutorialContent {...props} /></TutorialTheme.Provider>
}
function TutorialContent({ storage, storageKey = 'thunder-beginner-v1', onOpenApp }: TutorialProps) {
  const t = useContext(TutorialTheme), { text: ink, muted, accent: blue } = t
  const key = storageKey
  const [state, setState] = useState<BeginnerDraft>({ version: BEGINNER_VERSION, lessonId: BEGINNER_LESSONS[0].id, drafts: {} })
  const [ready, setReady] = useState(false), [saved, setSaved] = useState(''), [hint, setHint] = useState(false), [legend, setLegend] = useState(false), [busy, setBusy] = useState(false)
  const [undo, setUndo] = useState<string | null>(null), [result, setResult] = useState<BeginnerResult | null>(null)
  const run = useRef(0), alive = useRef(true), writes = useRef(Promise.resolve())
  const index = BEGINNER_LESSONS.findIndex(l => l.id === state.lessonId), lesson = BEGINNER_LESSONS[index], source = state.drafts[lesson.id] ?? lesson.source
  useEffect(() => { alive.current = true; storage.getItem(key).then(raw => { const saved = restoreBeginner(raw); if (saved && alive.current) setState(saved) }).catch(() => {}).finally(() => { if (alive.current) setReady(true) }); return () => { alive.current = false; run.current++ } }, [])
  useEffect(() => { if (!ready) return; writes.current = writes.current.catch(() => {}).then(() => storage.setItem(key, JSON.stringify(state))).then(() => { if (alive.current) setSaved('Draft saved on this device.') }).catch(() => { if (alive.current) setSaved('Storage is unavailable. Copy your code before leaving.') }) }, [state, ready])
  function clear() { run.current++; setResult(null); setBusy(false) }
  function edit(value: string) { clear(); setUndo(source); setState(s => ({ ...s, drafts: { ...s.drafts, [lesson.id]: value } })) }
  function select(id: string) { clear(); setUndo(null); setHint(false); setState(s => ({ ...s, lessonId: id })) }
  function check() {
    const request = ++run.current; setBusy(true); setResult(null)
    setTimeout(() => { if (!alive.current || request !== run.current) return
      try { setResult(beginnerJob({ lessonId: lesson.id, source })) }
      catch { setResult({ ok: false, complete: false, problem: { line: null, code: null, message: 'The program could not run.', hint: 'Your code is kept. Try a smaller change and run again.' } }) }
      finally { setBusy(false) }
    }, 30)
  }
  return <View style={{ gap: 16 }}>
    <Text style={{ color: blue, fontSize: 12, fontWeight: '700' }}>NO CODING EXPERIENCE NEEDED</Text>
    <Text accessibilityRole="header" style={{ color: ink, fontSize: 29, fontWeight: '700' }}>Small steps. Real code.</Text>
    <Text style={{ color: muted, lineHeight: 23 }}>Read it. Change one thing. Run it. See why.</Text>
    <View style={{ gap: 8, flexDirection: 'row', flexWrap: 'wrap' }}>{BEGINNER_LESSONS.map((l, i) => <TouchableOpacity key={l.id} accessibilityRole="button" accessibilityLabel={`Lesson ${i + 1}: ${l.title}`} accessibilityState={{ selected: l.id === lesson.id }} onPress={() => select(l.id)} style={{ minHeight: 44, minWidth: 44, borderRadius: 8, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: l.id === lesson.id ? blue : t.border, backgroundColor: l.id === lesson.id ? t.selected : t.control }}><Text style={{ color: ink, fontWeight: l.id === lesson.id ? '700' : '400' }}>{i + 1}</Text></TouchableOpacity>)}</View>
    <Text accessibilityRole="header" style={{ color: ink, fontSize: 23, fontWeight: '600' }}>{index + 1}. {lesson.title}</Text>
    <Text style={{ color: muted, lineHeight: 24 }}>{lesson.idea}</Text>
    <View style={{ borderLeftWidth: 2, borderLeftColor: blue, paddingLeft: 12, gap: 6 }}>{lesson.picture.map((s,i) => <Text key={s} style={{ color: ink }}>{i + 1}. {s}</Text>)}</View>
    <Text style={{ color: ink, fontWeight: '600', lineHeight: 24 }}>{lesson.task}</Text>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, backgroundColor: t.editor, padding: 12, borderRadius: 8 }}>{CODE_MEANINGS.filter(m => lesson.colors.includes(m.id)).map(m => <Text key={m.id} style={{ color: t.editorText }}><Text style={{ color: m.color, fontFamily: mono }}>{m.example}</Text> · {m.label}</Text>)}</View>
    <Button label={legend ? 'Hide color meanings' : 'What the colors mean'} onPress={() => setLegend(!legend)} />
    {legend && <View style={{ gap: 10, backgroundColor: t.editor, padding: 12, borderRadius: 8 }}><Text style={{ color: t.editorText }}>Color tells you a word’s job, not whether the code is correct.</Text>{CODE_MEANINGS.map(m => <Text key={m.id} style={{ color: t.editorText, lineHeight: 22 }}><Text style={{ color: m.color }}>{m.label}</Text>: {m.meaning}</Text>)}</View>}
    <Text style={{ color: ink, fontWeight: '600' }}>Your Thunder code</Text>
    <TextInput accessibilityLabel="Your Thunder code" multiline value={source} editable={ready} onChangeText={edit} maxLength={4000} autoCorrect={false} autoCapitalize="none" spellCheck={false} textAlignVertical="top" selectionColor={blue} style={{ minHeight: 130, color: t.editorText, backgroundColor: t.editor, borderColor: t.border, borderWidth: 1, borderRadius: 8, padding: 12, fontFamily: mono, fontSize: 15, lineHeight: 24 }} />
    <View style={{ borderRadius: 8, backgroundColor: t.editor, padding: 12, gap: 8 }}><Text style={{ color: t.editorText, fontSize: 12 }}>Read with colors · same code</Text><Code source={source} /></View>
    <Button label={busy ? 'Running…' : 'Run my code'} primary disabled={busy || !ready} onPress={check} />
    <View accessibilityLiveRegion="polite" style={{ gap: 10 }}>
      {result?.ok && <><Text style={{ color: ink, fontWeight: '700' }}>{result.complete ? 'Lesson checked' : 'Keep going'}</Text><Text selectable style={{ color: ink, fontFamily: mono }}>{result.output || (result.tests ? result.tests.passed ? 'Test passed' : 'Test failed' : 'Nothing displayed.')}</Text><Text style={{ color: muted, lineHeight: 24 }}>{result.feedback}</Text>{result.tests && !result.tests.passed && <Text selectable style={{ color: muted }}>{result.tests.output}</Text>}</>}
      {result?.problem && <><Text style={{ color: t.warning, fontWeight: '700' }}>{result.problem.line ? `Check line ${result.problem.line}` : 'The program stopped'}</Text><Text style={{ color: ink }}>{result.problem.message}</Text>{result.problem.excerpt ? <View style={{ backgroundColor: t.editor, padding: 12, borderRadius: 8 }}><Code source={result.problem.excerpt} /></View> : null}<Text style={{ color: muted, lineHeight: 24 }}>{result.problem.hint}</Text></>}
    </View>
    {result?.complete && (index < 5 ? <Button primary label={`Next: ${BEGINNER_LESSONS[index + 1].title}`} onPress={() => select(BEGINNER_LESSONS[index + 1].id)} /> : <><Text style={{ color: muted }}>Try these ideas in the working app workshop. It opens in your browser.</Text><Button primary label="Open the working app workshop" onPress={() => { onOpenApp().catch(() => setSaved('Could not open the browser. Try again when connected.')) }} /></>)}
    <Button label={hint ? 'Hide hint' : 'Show a hint'} onPress={() => setHint(!hint)} />
    {hint && <Text style={{ color: muted, lineHeight: 23 }}>{lesson.hint}</Text>}
    <Button label="Start this lesson again" onPress={() => edit(lesson.source)} />
    {undo !== null && <Button label="Undo edit" onPress={() => { edit(undo); setUndo(null) }} />}
    <Text accessibilityLiveRegion="polite" style={{ color: muted, fontSize: 12 }}>{saved}</Text>
    <Text style={{ color: muted, fontSize: 12 }}>Examples run on this device. These checks cover the lesson, not programming mastery.</Text>
  </View>
}
