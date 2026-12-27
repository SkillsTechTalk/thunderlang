/**
 * ThunderLang tokenizer, shared by every surface that shows ThunderLang (code cards, the contract
 * editor, the tutorial, Markdown docs) so the language reads the same everywhere. Display only;
 * the canonical grammar lives in the compiler.
 */
// Section words that open a block (mostly line-leading).
export const THUNDER_KEYWORDS = [
    "mission", "goal", "why", "because", "requires", "input", "output",
    "guarantees", "guarantee", "never", "constraints", "assumptions", "risks",
    "target", "style", "implementation", "verify", "test", "observe", "secure",
    "explain", "ownership", "owner", "architecture", "dependencies", "contract",
    "plan", "proof", "field", "note", "service", "owns", "consumes", "publishes",
    "database", "api", "method", "path", "errors", "event", "publishedBy",
    "consumedBy", "payload", "given", "when", "then", "purpose", "decision",
    "otherwise", "examples", "case",
];
const KEYWORDS = new Set(THUNDER_KEYWORDS);
// Words that open a line inside a block (the same set the VS Code grammar colors). Only at the start of a line: in the
// middle of a sentence ("the default is", "this rule") they are ordinary words.
const LINE_WORDS = new Set(["use", "inputs", "outputs", "rule", "default", "return", "scenario", "expect", "outcome", "lifecycle", "state", "transition", "terminal", "command", "persona", "capability", "owner", "scope", "include", "exclude", "unknown", "question"]);
// Words that reliably open a ThunderLang file or block (used to detect unlabeled code blocks).
const LEAD_WORDS = new Set(["mission", "contract", "decision", "goal", "guarantee", "guarantees", "never", "service", "api", "event", "test", "examples", "purpose", "requires", "verify", "target", "architecture", "database", "use"]);
// Thunder Core: the words that start a statement (written with a capital at the start of a line), and the small
// words that join a statement's parts. Statement words are bold like keywords; joining words are softer.
const CORE_LEAD = new Set(["Set", "While", "Depending", "say", "Say", "print", "Keep", "Increase", "Decrease", "Add", "Remove", "Sort", "Reverse", "Swap", "Insert", "Open", "Write", "Close", "Leave", "Skip", "When", "If", "Otherwise", "For", "Repeat", "Stop", "Give", "Receive", "To", "Test", "Expect", "Use", "Never", "A", "An", "Screen", "Show", "Remember", "Mission", "Goal", "Why", "Needs", "Promise", "Guarantee", "Checked", "Title", "Note", "Service", "Event", "API", "Owns", "Consumes", "Publishes", "Published", "Consumed", "Payload", "Database", "Owner", "Errors", "Experience", "Pattern", "Actor", "Journey", "State", "Responsive", "Accessible", "Follows", "Enter", "Start", "Explain", "Offer", "Preserve", "Support"]);
const CORE_SOFT = new Set(["any", "every", "same", "copy", "full", "down", "up", "taken", "rounded", "remainder", "reversed", "numbered", "separate", "after", "before", "paired", "shifted", "bits", "set", "to", "with", "by", "from", "in", "as", "at", "each", "while", "until", "times", "back", "has", "allow", "this", "fails", "otherwise", "where", "sorted", "descending", "joined", "split", "replacing", "starts", "ends", "contains", "given", "of", "the", "count", "sum", "average", "largest", "smallest", "empty", "list", "map", "be", "fail", "fails", "if", "not", "given"]);
// Comparison words read like < and >: they are part of a decision, so they share its color.
const CORE_COMPARE = new Set(["less", "more", "greater", "fewer", "equal", "than", "least", "most", "below", "above", "exists"]);
const CORE_KINDS = new Set(["text", "money", "number", "whole", "date", "optional", "list", "map"]);
// yes and no are both values (as in "Set done to no"), so they share a color.
const CORE_VALUES = new Set(["yes", "no", "nothing", "true", "false"]);
// Logic words that change meaning: worth a second glance.
export const THUNDER_LOGIC = ["not", "and", "or", "is", "no"];
const LOGIC = new Set(THUNDER_LOGIC);
const TOKEN = /("(?:[^"\\]|\\.)*"?)|([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+)|(->|=>|>=|<=|==|!=|[<>=≤≥≠])|(-?\$?\d[\d,]*(?:\.\d+)?(?:[eE][-+]?\d+(?![A-Za-z_]))?%?)|([A-Za-z_][A-Za-z0-9_]*)|(\s+)|(.)/g;
/** A text value with its {holes} apart, so a value written into text stands out from the words around it. */
const textParts = (text) => text.split(/(\{[^{}"]+\})/).filter(Boolean).map((t) => ({ text: t, cls: /^\{[^{}"]+\}$/.test(t) ? "tok-interp" : "tok-str" }));
/** Split one line of ThunderLang into classed tokens. Pure: shared by React views and Markdown docs. */
export function tokenizeLine(line) {
    if (/^\s*(#|\/\/)/.test(line))
        return [{ text: line, cls: "tok-comment" }];
    // A comment after the code (` # …`, outside text) is dimmed too.
    let q = false, cut = -1;
    for (let i = 0; i < line.length; i++) {
        if (line[i] === '"' && line[i - 1] !== "\\")
            q = !q;
        else if (!q && line[i] === "#" && /\s/.test(line[i - 1] ?? "")) {
            cut = i;
            break;
        }
    }
    if (cut > 0)
        return [...tokenizeLine(line.slice(0, cut)), { text: line.slice(cut), cls: "tok-comment" }];
    const parts = [];
    for (const m of line.matchAll(TOKEN)) {
        const [text, str, id, op, num, word, , punc] = m;
        if (str)
            parts.push(...textParts(text));
        else if (id)
            parts.push({ text, cls: "tok-id" });
        else if (op)
            parts.push({ text, cls: "tok-op" });
        else if (num)
            parts.push({ text, cls: "tok-num" });
        else if (word)
            parts.push({ text, word: true });
        else if (punc)
            parts.push({ text, cls: /^[-+*/%]$/.test(text) ? "tok-math" : "tok-punc" });
        else
            parts.push({ text });
    }
    // A "field: value" line (a record or a call written as a block): every word of the name is the field.
    const fieldLine = /^\s*[a-z][a-z0-9_]*(?: [a-z][a-z0-9_]*)*:\s+\S/.test(line);
    let beforeColon = fieldLine;
    let leading = true;
    // Thunder Core definitions: "To greet:" names a function, "A Trade has:" names a record.
    const altLine = /^\s+[A-Z]\w* with [a-z][\w ]* as /.test(line); // "  Successful with amount as money"
    const core = altLine || /^\s*Put .* in heap order\s*(?:#.*)?$/.test(line) || /^\s*(?:To |Depending on |An? [A-Z]\w*(?: [A-Z]\w*)* is one of:|An? [A-Z]\w*(?: [A-Z]\w*)* has:|Set |When |Give |Receive |For each |Test "|Expect |Keep |Increase |Decrease |Add |Remove |Sort |Reverse |Swap |Insert |Open |Write |Close |Leave the loop|Skip to the next one|Repeat |While |print |say |Say |Stop |Otherwise|If |Use |Never |Screen |Show |Remember |Mission: |Service: |Event: |API: |Experience: |Pattern: |Actor |Journey |State |Responsive:|Accessible:|Follows |Enter when:|Offer |Start |Explain |Preserve |Support |Goal: |Why: |Needs |Promise "|Guarantee |Checked |Owns |Consumes |Publishes |Published by |Consumed by |Payload:? |Database: |Owner: |Errors )/.test(line);
    const fnDef = /^\s*To [a-z]/.test(line);
    // "low becomes middle + 1": a line that starts with what it changes.
    const becomes = !/^\s*#/.test(line) && /^\s*[A-Za-z][\w' ]*?\sbecomes\s/.test(line);
    // A record's field: "  Symbol is text", "  Buy price is money", "  Author is optional text".
    const kindLine = /^\s+[A-Z][\w ]* is (?:an? )?(?:optional )?(?:text|money|number|whole number|date|yes\/no|yes or no|list|map)\b/.test(line);
    let inName = false;
    // "Skip to the next one when x is 2", "Leave the loop when x is 7": the whole opening phrase is the statement.
    const phraseWords = /^\s*Skip to the next one\b/.test(line) ? 5 : /^\s*Leave the loop\b/.test(line) ? 3 : 0;
    let wordsSeen = 0;
    parts.forEach((p, i) => {
        if (p.word && core && wordsSeen++ < phraseWords) {
            p.cls = "tok-key";
            leading = false;
            return;
        }
        if (beforeColon && p.text === ":")
            beforeColon = false;
        if (beforeColon && p.word) {
            p.cls = "tok-field";
            leading = false;
            return;
        }
        if (!p.word) {
            if (p.text.trim())
                leading = false;
            return;
        }
        const next = parts.slice(i + 1).find(n => n.text.trim());
        if (kindLine) {
            if (CORE_KINDS.has(p.text) || p.text === "yes" || p.text === "no") {
                p.cls = "tok-type";
                return;
            }
            if (LOGIC.has(p.text)) {
                p.cls = "tok-logic";
                return;
            }
            if (/^[A-Z]/.test(p.text) && leading) {
                p.cls = "tok-field";
                leading = false;
                return;
            }
            p.cls = "tok-field";
            return;
        }
        if (core || becomes) {
            if (p.text === "becomes") {
                p.cls = "tok-key";
                leading = false;
                return;
            }
            // Put scores in heap order: "Put" is a statement word only on such a line.
            if (leading && p.text === "Put" && /^\s*Put .* in heap order\s*(?:#.*)?$/.test(line)) {
                p.cls = "tok-key";
                leading = false;
                return;
            }
            // in heap order, after adding x, each item in: words that belong to Thunder only in these phrases (a name
            // of yours called heap, order, or item stays a name).
            const before = parts.slice(0, i).reverse().find(n => n.text.trim());
            // an empty queue, a queue of xs, to the front of q: "queue" and "front" are Thunder's only there.
            const earlier = parts.slice(0, i).reverse().filter(n => n.text.trim())[1];
            if ((p.text === "heap" && before?.text === "in" && next?.text === "order") || (p.text === "order" && before?.text === "heap" && parts.slice(0, i).reverse().filter(n => n.text.trim())[1]?.text === "in")
                || (p.text === "queue" && ((before?.text === "empty" && earlier?.text === "an") || (before?.text === "a" && next?.text === "of")))
                || (p.text === "front" && before?.text === "the" && earlier?.text === "to" && next?.text === "of")
                || (p.text === "adding" && (before?.text === "after" || before?.text === "before")) || (p.text === "item" && before?.text === "each" && next?.text === "in" && parts.slice(0, i).reverse().filter(n => n.text.trim())[1]?.text === "of")) {
                p.cls = "tok-key-soft";
                leading = false;
                return;
            }
            if (leading && CORE_LEAD.has(p.text)) {
                p.cls = "tok-key";
                leading = false;
                inName = fnDef && p.text === "To";
                return;
            }
            if (inName) {
                if (p.text === ":" || p.text === "with")
                    inName = false;
                else {
                    p.cls = "tok-fn";
                    return;
                }
            }
            if (altLine && leading) {
                p.cls = "tok-type";
                leading = false;
                return;
            }
            if (p.text === "on" && /^\s*Depending on /.test(line) && i <= 3) {
                p.cls = "tok-key";
                return;
            }
            if (p.text === "one" && next?.text === "of") {
                p.cls = "tok-key-soft";
                return;
            }
            if (CORE_VALUES.has(p.text)) {
                p.cls = "tok-num";
                leading = false;
                return;
            }
            if (p.text === "each" && parts.slice(0, i).some((x) => x.text === "For")) {
                p.cls = "tok-key";
                return;
            }
            // Promise "…": when the answer is "approve", …: "the answer" is what the function gives, a word of Thunder's.
            if (p.text === "answer" && parts.slice(0, i).reverse().find(n => n.text.trim())?.text === "the" && /^\s*(?:Needs |Promise ")/.test(line)) {
                p.cls = "tok-key-soft";
                leading = false;
                return;
            }
            // Give "A" when score is at least 90, Skip to the next one when x is 2: a one-line When after the statement.
            if (p.text === "when" && !leading) {
                p.cls = "tok-key-soft";
                return;
            }
            if (LOGIC.has(p.text) || CORE_COMPARE.has(p.text)) {
                p.cls = "tok-logic";
                leading = false;
                return;
            }
            if (CORE_KINDS.has(p.text)) {
                p.cls = "tok-type";
                leading = false;
                return;
            }
            if (CORE_SOFT.has(p.text)) {
                p.cls = "tok-key-soft";
                leading = false;
                return;
            }
            // A capitalised name in a statement is a record (Trade); other names stay plain unless a "field: value" line.
            if (/^[A-Z][A-Za-z0-9_]*$/.test(p.text)) {
                p.cls = "tok-name";
                leading = false;
                return;
            }
            if (!fieldLine) {
                p.cls = "tok-name";
                leading = false;
                return;
            }
        }
        if (leading && next?.text !== ":" && LINE_WORDS.has(p.text))
            p.cls = "tok-key";
        else if (KEYWORDS.has(p.text))
            p.cls = leading ? "tok-key" : "tok-key-soft";
        else if (LOGIC.has(p.text))
            p.cls = "tok-logic";
        else if (p.text === "true" || p.text === "false")
            p.cls = "tok-num";
        else if (next?.text === ":")
            p.cls = "tok-field";
        // Capitalised identifiers are types, unless they just start a prose sentence.
        else if (/^[A-Z][A-Za-z0-9_]+$/.test(p.text) && !(next?.word && /^[a-z]/.test(next.text)))
            p.cls = "tok-type";
        leading = false;
    });
    // A mission's promise lines are sentences for people (Goal: …, Guarantee …, because …): after the first word, only
    // values keep a color.
    if (/^\s*(?:Mission:|Service:|Event:|API:|Experience:|Pattern:|Goal:|Why:|Title:|Guarantee |Never (?!allow\b)|because )/.test(line)) {
        let first = true;
        for (const p of parts) {
            if (first && p.cls) { first = false; continue; }
            if (p.cls === "tok-name" || p.cls === "tok-key-soft" || p.cls === "tok-logic" || p.cls === "tok-field" || p.cls === "tok-type" || p.cls === "tok-key")
                p.cls = /^(?:Mission|Service|Event|API|Experience|Pattern):/.test(line.trim()) && p.cls === "tok-name" ? "tok-type" : undefined;
        }
    }
    return parts.map(({ text, cls }) => ({ text, cls }));
}
const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Highlighted HTML for a whole ThunderLang source (for Markdown-rendered docs). */
export function highlightToHtml(source) {
    return source.split("\n").map(line => tokenizeLine(line).map(t => t.cls ? `<span class="${t.cls}">${esc(t.text)}</span>` : esc(t.text)).join("")).join("\n");
}
/** True when a code block reads as ThunderLang: its first meaningful word opens a ThunderLang block. */
export function looksLikeThunder(source) {
    const first = source.split("\n").map(l => l.trim()).find(l => l && !l.startsWith("#") && !l.startsWith("//"));
    const word = first?.match(/^[A-Za-z_]+/)?.[0];
    return !!word && LEAD_WORDS.has(word);
}
/**
 * Markdown (marked) code renderer: ThunderLang blocks get the shared palette. A block counts as
 * ThunderLang when labeled thunder/intent/thunderlang, or unlabeled and opening with a ThunderLang
 * block word. Anything else returns false so marked renders it as before.
 */
export function thunderCodeRenderer({ text, lang }) {
    const label = (lang || "").trim().toLowerCase();
    const isThunder = ["thunder", "intent", "thunderlang", "thunder-human"].includes(label) || (!label && looksLikeThunder(text));
    if (!isThunder)
        return false;
    return `<pre class="thunder-code"><code>${highlightToHtml(text.replace(/\n$/, ""))}</code></pre>\n`;
}
