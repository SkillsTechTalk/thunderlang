"""Records every step a Python program made by Thunder takes: python -I thunder_steps.py FOLDER MODULE OUT [FUNCTION]

Runs MODULE's main part once (or only FUNCTION, which takes nothing). Lines are known by the `# thunder:N` marks Thunder
writes at their end. A step has the Thunder line, the call it is in, and the values that changed since the last step of
that call, as Thunder shows them. Nothing is run a second time to find a value.
"""
import ast
import importlib
import json
import os
import re
import sys

folder, module, out = sys.argv[1:4]
only = sys.argv[4] if len(sys.argv) > 4 else None
sys.path.insert(0, folder)
import thunder_runtime as runtime  # noqa: E402

MOST = 20000
TAG = re.compile(r'# thunder:(\d+)\s*$')
steps, frames, files = [], {}, {}
state = {'calls': 0, 'depth': 0, 'truncated': False}


def lines_of(path):
    """The source, { line: (thunder line, is a loop, how far in) } for the first line made from each Thunder line, the names
    each function holds, and { line: thunder line } for every line."""
    if path not in files:
        marks, source, seen, every = {}, None, set(), {}
        if os.path.dirname(os.path.realpath(path)) == os.path.realpath(folder) and not os.path.basename(path).startswith(('thunder_runtime', 'run_tests')):
            with open(path, encoding='utf-8') as f:
                for n, row in enumerate(f, 1):
                    m = TAG.search(row)
                    text = row.strip()
                    if row.startswith('THUNDER_SOURCE = '):
                        source = json.loads(row.split(' = ', 1)[1])
                    step = m and not text.startswith(('elif ', 'def ', 'class ', '@', 'try:', 'except '))
                    every[n] = m.group(1) if step else None
                    if step and m.group(1) not in seen:
                        seen.add(m.group(1))
                        marks[n] = (int(m.group(1)), text.startswith(('for ', 'while ')), len(row) - len(row.lstrip()))
        files[path] = (source, marks, names_of(path) if source is not None else {}, every)
    return files[path]


def names_of(path):
    """{ first line of a function: the names it holds }. A name inside a list filter is Python's alone, not the function's."""
    out = {}

    def bound(node, names):
        for child in ast.iter_child_nodes(node):
            if isinstance(child, (ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp, ast.Lambda, ast.FunctionDef)):
                continue
            if isinstance(child, ast.Name) and isinstance(child.ctx, ast.Store) or isinstance(child, ast.arg):
                names.add(child.id if isinstance(child, ast.Name) else child.arg)
            bound(child, names)
        return names

    with open(path, encoding='utf-8') as f:
        todo = [ast.parse(f.read())]
    while todo:
        for node in ast.iter_child_nodes(todo.pop()):
            if isinstance(node, ast.FunctionDef):
                out[node.name, min([node.lineno] + [d.lineno for d in node.decorator_list])] = bound(node, set())
            if not isinstance(node, ast.ClassDef):  # what a class does for itself is not a line anyone wrote
                todo.append(node)
    return out


def view(value):
    try:
        return value if isinstance(value, str) else runtime.show(value)
    except Exception:  # a value Thunder has no words for
        return '…'


def values(frame):
    names = files[frame.f_code.co_filename][2].get((frame.f_code.co_name, frame.f_code.co_firstlineno), ())
    return {k: view(v) for k, v in frame.f_locals.items() if k in names and not k.startswith('_') and not callable(v)}


def changed(info, frame):
    now = values(frame)
    sets = {k.replace('_', ' ').strip(): v for k, v in now.items() if info['seen'].get(k) != v}
    info['seen'] = now
    return sets


class Said:
    def __init__(self, to):
        self.to = to

    def write(self, text):
        frame = sys._getframe(1)
        while frame is not None and frame not in frames:
            frame = frame.f_back
        step = frames[frame]['last'] if frame is not None else None
        if step is not None:
            step['said'] = step.get('said', '') + text
        return self.to.write(text)

    def __getattr__(self, name):
        return getattr(self.to, name)


def trace(frame, event, arg):
    code = frame.f_code
    if event == 'call':
        source, _, names, _ = lines_of(code.co_filename)
        if source is None or (code.co_name, code.co_firstlineno) not in names:
            return None
        state['calls'] += 1
        state['depth'] += 1
        frames[frame] = {'call': state['calls'], 'depth': state['depth'], 'seen': {}, 'loops': [], 'last': None, 'on': None, 'source': source, 'fn': None if code.co_name == 'main' else code.co_name.replace('_', ' ')}
        return trace
    info = frames.get(frame)
    if info is None:
        return None
    if event == 'line':
        _, marks, _, every = lines_of(code.co_filename)
        mark, on, info['on'] = marks.get(frame.f_lineno), info['on'], every.get(frame.f_lineno)
        # Python comes back to a line it is still on (after a list filter, or a value over several lines): one step.
        if mark and (mark[1] or on != info['on']):
            line, loop, deep = mark
            info['loops'] = [x for x in info['loops'] if x[1] < deep or x[0] == frame.f_lineno]
            again = loop and any(x[0] == frame.f_lineno for x in info['loops'])
            if loop and not again:
                info['loops'].append((frame.f_lineno, deep))
            if again:
                return trace  # the loop's own line, between two rounds
            if len(steps) >= MOST:
                state['truncated'] = True
                return trace
            sets = changed(info, frame)
            info['last'] = {'n': len(steps) + 1, 'file': info['source'], 'line': line, 'depth': info['depth'], 'fn': info['fn'], 'call': info['call'], **({'sets': sets} if sets else {})}
            steps.append(info['last'])
    elif event == 'exception':
        if info['last'] is not None:
            info['last']['failed'] = True
    elif event == 'return':
        if info['last'] is not None:
            after = changed(info, frame)
            if after:
                info['last']['after'] = after
            if arg is not None and not info['last'].get('failed'):
                info['last']['gives'] = view(arg)
        state['depth'] -= 1
        del frames[frame]
    return trace


result = {'gives': None}


def run():
    program = importlib.import_module(module)
    sys.settrace(trace)
    if only:
        result['gives'] = view(getattr(program, only)())
    else:
        program.main()


sys.stdout = Said(sys.stdout)
status = 0
try:
    try:
        runtime.run(run)
    finally:
        sys.settrace(None)
except SystemExit as stop:
    status = stop.code if isinstance(stop.code, int) else 1
with open(out, 'w', encoding='utf-8') as f:
    json.dump({'steps': steps, 'truncated': state['truncated'], 'gives': result['gives'], 'version': sys.version.split()[0]}, f)
sys.exit(status)
