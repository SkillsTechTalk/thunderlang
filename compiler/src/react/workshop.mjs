// A shared task-oriented workspace. Hosts supply a worker runner; the same compiler executes every result.
import { createElement as h, useEffect, useId, useRef, useState } from 'react';
import { SUPPLY_PLANNER, changeReserve, reserveOf, restoreWorkshop, reviewMarkdown, recordAction, isNumberText } from '../workshop.mjs';
import { Code, CodeEditor, ColorKey, Problem } from './workshop-code.mjs';
import { DesignRecipe } from './workshop-recipe.mjs';
const e = h;
const fresh = () => ({ version: 1, source: SUPPLY_PLANNER, before: SUPPLY_PLANNER, actions: [] });
const answer = a => a.ok ? `${a.value} units` : `Stopped: ${a.error}`;
const button = (label, onClick, props = {}) => e('button', { type: 'button', onClick, ...props }, label);
const download = (name, text) => e('a', { download: name, href: `data:text/plain;charset=utf-8,${encodeURIComponent(text)}` }, `Download ${name}`);

// Typing stays in the box; the app receives the value when the box loses focus or Enter is pressed, so one edit is
// one interaction. A number box only sends a complete number.
function AppField({ node, change }) {
  const id = useId();
  const numeric = node.k === 'numberbox';
  const [value, setValue] = useState(String(node.value));
  const [note, setNote] = useState('');
  useEffect(() => { setValue(String(node.value)); setNote(''); }, [node.value]);
  const send = () => {
    if (value === String(node.value)) { setNote(''); return; }
    if (numeric && !isNumberText(value)) { setNote('Enter a number, such as 12. The app still has its previous value.'); return; }
    setNote('');
    change(value);
  };
  return e('label', { className: 'tws-field' }, node.label, e('input', {
    value, inputMode: numeric ? 'decimal' : undefined, 'aria-describedby': note ? `${id}-note` : undefined,
    onChange: ev => setValue(ev.target.value),
    onBlur: send,
    onKeyDown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); send(); } }
  }), note && e('span', { id: `${id}-note`, className: 'tws-small', role: 'status' }, note));
}
const cancelRun = run => { try { run?.cancel?.(); } catch { /* already finished */ } };

export function AppWorkshop({ execute, storageKey = 'thunder-supply-workshop-v1' }) {
  const id = useId();
  const [draft, setDraft] = useState(fresh);
  const [loaded, setLoaded] = useState(false);
  const [saved, setSaved] = useState('');
  const [tab, setTab] = useState('app');
  const [values, setValues] = useState(['20', '30']);
  const [reserve, setReserve] = useState('10');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(true);
  const [review, setReview] = useState(null);
  const [reviewing, setReviewing] = useState(false);
  const [notice, setNotice] = useState('');
  const [undo, setUndo] = useState(null);
  const [editor, setEditor] = useState(false);
  useEffect(() => { const value = reserveOf(draft.source); if (value !== null) setReserve(String(value)); }, [draft.source]);
  useEffect(() => {
    try { const raw = localStorage.getItem(storageKey); const restored = restoreWorkshop(raw); if (restored) { setDraft(restored); setReserve(String(reserveOf(restored.source) ?? 10)); setSaved('Restored your program and app data from this browser.'); } else if (raw) setSaved('The saved draft could not be restored. Your downloaded sessions can still be imported.'); }
    catch { setSaved('Browser storage is unavailable. Download your session to keep it.'); }
    setLoaded(true);
  }, [storageKey]);
  useEffect(() => {
    if (!loaded) return;
    try { localStorage.setItem(storageKey, JSON.stringify(draft)); setSaved('Saved locally · program and app data'); }
    catch { setSaved('Could not save in this browser. Download your session to keep it.'); }
  }, [draft, loaded, storageKey]);
  useEffect(() => {
    let live = true, run = null;
    setBusy(true);
    const t = setTimeout(() => { run = execute({ source: draft.source, values, actions: draft.actions }); run.then(r => { if (live) { setResult(r); setBusy(false); } }, err => { if (live) { setResult({ ok: false, error: err.message }); setBusy(false); } }); }, 180);
    // A newer version replaces this run: stop its worker, not only ignore its answer.
    return () => { live = false; clearTimeout(t); cancelRun(run); };
  }, [draft.source, draft.actions, values, execute]);
  useEffect(() => { setReview(null); setReviewing(false); }, [draft.source, draft.before, values]);
  // Undo returns to the version before the latest change. Typing in the program is one change until another
  // kind of change (or an undo) ends it, so undo does not step back one keystroke at a time.
  const typing = useRef(false);
  const commit = next => { typing.current = false; setUndo(draft); setDraft(next); setNotice(''); };
  const edit = source => { if (!typing.current) { typing.current = true; setUndo(draft); } setDraft(d => ({ ...d, source })); setNotice('Updated. Your app data is kept.'); };
  const compare = () => { setTab('review'); setNotice(''); };
  useEffect(() => {
    if (tab !== 'review') return;
    let live = true, run = null;
    setReviewing(true);
    // Wait for typing to pause; a review runs every example twice and the tests.
    const t = setTimeout(() => { run = execute({ op: 'review', source: draft.source, before: draft.before, values }); run.then(r => { if (live) { setReview(r); setReviewing(false); } }, err => { if (live) { setReview({ ok: false, error: err.message }); setReviewing(false); } }); }, 300);
    return () => { live = false; clearTimeout(t); cancelRun(run); };
  }, [tab, draft.source, draft.before, values, execute]);
  const action = a => {
    if (draft.actions.length >= 500) { setNotice('Download your session before restarting the sample data: this session has reached 500 interactions.'); return; }
    const actions = recordAction(draft.actions, a);
    if (actions !== draft.actions) commit({ ...draft, actions });
  };
  // Every control is counted exactly as in screenApp; no second implementation of business behavior.
  const counts = new Map();
  const draw = (n, key) => {
    if (!n) return null;
    switch (n.k) {
      case 'screen': return e('section', { key, 'aria-label': n.name }, n.children.map(draw));
      case 'heading': return e('h4', { key }, n.text);
      case 'text': return e('p', { key }, n.text);
      case 'row': return e('div', { key, className: 'tws-app-row' }, n.children.map(draw));
      case 'list': return e('ul', { key, className: 'tws-supplies' }, n.items.map((item, i) => e('li', { key: i }, item.map(draw))));
      case 'textbox': case 'numberbox': case 'button': {
        const keyName = `${n.k === 'button' ? 'button' : 'box'}:${n.label}`, nth = (counts.get(keyName) ?? 0) + 1;
        counts.set(keyName, nth);
        if (n.k === 'button') return button(n.label, () => action({ kind: 'press', label: n.label, nth }), { key, disabled: busy || n.off });
        return e(AppField, { key, node: n, change: value => action({ kind: 'type', label: n.label, nth, value }) });
      }
      // Part of the running app's screen: announced politely, not as an interrupting alert on every re-run.
      case 'problem': case 'failed': return e(Problem, { key, problem: n.text, source: draft.source, role: 'status' });
      default: return null;
    }
  };
  const trace = result?.trace?.steps?.filter(s => s.fn === 'suggested order') ?? [];
  return e('section', { className: 'tws', 'aria-label': 'Read, change, and review a working app' },
    e('header', { className: 'tws-head' }, e('div', null,
      e('p', { className: 'tws-eyebrow' }, 'Working app'),
      e('h2', null, 'Supply planner'),
      e('p', null, 'Read the rule. Change it. Check the result.')),
      e('span', { className: 'tws-badge' }, 'Local · no AI or account')),
    e('div', { className: 'tws-layout' },
      e('section', { className: 'tws-rule', 'aria-label': 'Read and change the rule' },
        e('p', { className: 'tws-eyebrow' }, '1 · Read and change'),
        e('h3', null, 'The reorder rule'),
        e(ColorKey),
        e(DesignRecipe, { source: draft.source, commit: source => commit({ ...draft, source }), edit, execute, fullEditor: editor, onWrite: () => setEditor(false) }),
        e('form', { className: 'tws-rule-form', onSubmit: ev => { ev.preventDefault(); try { commit({ ...draft, source: changeReserve(draft.source, Number(reserve)) }); setNotice('Reserve updated. Compare in Review change.'); } catch (err) { setNotice(err.message); } } },
          e('label', { className: 'tws-field' }, 'Extra units in reserve', e('input', { type: 'number', min: 0, max: 10000, step: 1, required: true, value: reserve, onChange: ev => setReserve(ev.target.value), disabled: reserveOf(draft.source) === null })),
          e('button', { type: 'submit', disabled: reserveOf(draft.source) === null }, 'Apply rule change')),
        reserveOf(draft.source) === null && e('p', null, 'The rule was customized. Edit it in the full program.'),
        button(editor ? 'Hide full program' : 'Edit full program', () => setEditor(!editor), { 'aria-expanded': editor }),
        editor && e(CodeEditor, { value: draft.source, onChange: edit }),
        undo && button('Undo last change', () => { typing.current = false; setDraft(undo); setReserve(String(reserveOf(undo.source) ?? 10)); setUndo(null); }),
        e('p', { role: 'status', className: 'tws-notice' }, notice)),
      e('section', { className: 'tws-result' },
        e('div', { className: 'tws-tabs', 'aria-label': 'Explore the app' },
          ...[['app','2 · Use the app'], ['trace','3 · See why'], ['review','4 · Review change']].map(([key,label]) => button(label, key === 'review' ? compare : () => setTab(key), { key, 'aria-pressed': tab === key, 'aria-controls': `${id}-result` }))),
        e('div', { id: `${id}-result`, className: 'tws-panel', 'aria-busy': tab === 'review' ? reviewing : busy },
          tab !== 'review' && busy && e('p', { role: 'status' }, 'Running your current program…'),
          tab !== 'review' && !busy && !result?.ok && e('div', null, ...(result?.problems?.length ? result.problems : [result?.error ?? 'The current program could not run.']).map((p,i) => e(Problem, { key: i, problem: p, source: draft.source }))),
          tab === 'app' && result?.ok && e('div', { className: 'tws-running' },
            draw(result.tree, 'screen'),
            (result.failures?.length > 0) && e('details', null, e('summary', null, `${result.failures.length} earlier interactions did not complete`), ...result.failures.map((f,i) => e('p', { key: i }, `Interaction ${f.at + 1}: ${f.message}`))),
            button('Undo app interaction', () => commit({ ...draft, actions: draft.actions.slice(0, -1) }), { disabled: !draft.actions.length }),
            e('p', { className: 'tws-small' }, 'Data stays with your draft. No orders are sent.')),
          tab === 'trace' && e('div', null,
            e('h3', null, 'Follow an example'),
            e('div', { className: 'tws-inputs' }, ...['Stock', 'Minimum'].map((label,i) => e('label', { key: label, className: 'tws-field' }, label, e('input', { value: values[i], inputMode: 'numeric', onChange: ev => setValues(v => v.map((x,j) => j === i ? ev.target.value : x)) })))),
            !busy && result?.call && e('p', { className: 'tws-answer', role: 'status' }, result.call.ok ? `Suggested order: ${result.call.value} units` : answer(result.call)),
            !busy && result?.call?.ok && e('ol', { className: 'tws-trace' }, ...trace.map((s,i) => e('li', { key: i }, e('span', { className: 'tws-small' }, `Line ${s.line}`), e('code', null, e(Code, { source: s.code })), s.says && e('strong', null, s.says)))),
            e('p', { className: 'tws-small' }, 'Executed steps for these inputs. Other inputs may take another path.')),
          tab === 'review' && (reviewing ? e('p', { role: 'status' }, 'Comparing versions and running tests…') : review?.ok ? e('div', null,
            e('h3', null, `${review.cases.filter(c => c.changed).length} of ${review.cases.length} examples changed`),
            e('p', null, draft.before === draft.source ? 'No code changed yet. Adjust the reserve to see its effect.' : 'Saved version → current program'),
            e('div', { className: 'tws-table-wrap' }, e('table', null, e('caption', null, 'Results measured on the Thunder engine'), e('thead', null, e('tr', null, ...['Stock / minimum', 'Before', 'After'].map(x => e('th', { key: x, scope: 'col' }, x)))), e('tbody', null, ...review.cases.map((c,i) => e('tr', { key: i, className: c.changed ? 'tws-changed' : '' }, e('th', { scope: 'row' }, c.label, e('small', null, c.values.join(' / '))), e('td', null, answer(c.before)), e('td', null, answer(c.after), c.changed && e('strong', null, 'Changed'))))))),
            e('p', null, `Current program tests: ${review.afterTests.none ? 'none defined; not checked' : `${review.afterTests.passed ?? 0} passed, ${review.afterTests.failed ?? 0} failed`}.`),
            e('details', null, e('summary', null, 'What was checked'), e('p', { className: 'tws-small' }, review.limits)),
            download('change-review.md', reviewMarkdown(review)),
            button('Use current program as comparison', () => { commit({ ...draft, before: draft.source }); setNotice('Comparison version updated. This does not approve or publish a change.'); }),
            e('p', { className: 'tws-small' }, 'Download for your PR. Nothing is submitted or approved.')) : e('p', { role: 'alert', className: 'tws-problem' }, review?.error ?? 'No review available.'))))),
    e('footer', { className: 'tws-footer' },
      e('p', { role: 'status' }, saved),
      download('supply-planner.thunder', draft.source), download('supply-planner-session.json', JSON.stringify(draft, null, 2)),
      e('label', { className: 'tws-import' }, 'Open a saved session', e('input', { type: 'file', accept: '.json', onChange: async ev => { const file = ev.target.files?.[0]; if (!file) return; const restored = file.size <= 250000 ? restoreWorkshop(await file.text()) : null; if (!restored) { setNotice('That session could not be read. Your current work is kept.'); return; } commit(restored); setReserve(String(reserveOf(restored.source) ?? 10)); } })),
      button('Restart sample data', () => { commit({ ...draft, actions: [] }); setNotice('Sample data restored. Undo last change brings your previous data back.'); }),
      e('details', null, e('summary', null, 'Run or review the app in your own repository'), e('pre', null, 'thunder run supply-planner.thunder\nthunder test supply-planner.thunder\nthunder review main HEAD'), e('p', null, 'Save the program in your repository first. The review command compares committed versions; the downloaded review above compares this browser draft.'))));
}
