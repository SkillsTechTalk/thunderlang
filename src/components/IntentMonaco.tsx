"use client";

import Editor from "@monaco-editor/react";
import { tokenizeLine, TOKEN_COLORS } from "../../compiler/src/code-meaning.mjs";
import { useResolvedTheme } from "./ThemeChoice";
import { LIGHT_TOKEN_COLORS } from "@/lib/code-colors";

/**
 * Monaco editor for ThunderLang. Syntax highlighting + a dark and a light theme, and inline
 * IntelliSense (completions + hover) that call the compiler through /api/assist.
 * The compiler is the single source of truth; this component only renders it.
 */

let registered = false;

function registerIntent(monaco: any) {
  if (registered) return;
  registered = true;

  monaco.languages.register({ id: "intent" });

  const state = { clone() { return this; }, equals() { return true; } };
  monaco.languages.setTokensProvider("intent", {
    getInitialState: () => state,
    tokenize(line: string) {
      let offset = 0;
      const tokens = tokenizeLine(line).map(token => {
        const startIndex = offset; offset += token.text.length;
        return {startIndex, scopes: `${token.cls || 'plain'}.thunder`};
      });
      return {tokens, endState: state};
    },
  });

  monaco.editor.defineTheme("intent-dark", {
    base: "vs-dark",
    inherit: true,
    rules: Object.entries(TOKEN_COLORS).map(([token, color]) => ({token:`${token}.thunder`,foreground:color.slice(1)})),
    colors: {
      "editor.background": "#080B14",
      "editorLineNumber.foreground": "#3A4459",
      "editorLineNumber.activeForeground": "#9AA6BD",
      "editor.selectionBackground": "#9A7CF759",
      "editor.lineHighlightBackground": "#ffffff08",
      "editorCursor.foreground": "#EAF0FA",
      "editorIndentGuide.background": "#ffffff10",
    },
  });

  // Light: a near-white editor with the darker token hues used across the site's light code blocks.
  monaco.editor.defineTheme("intent-light", {
    base: "vs",
    inherit: true,
    rules: Object.entries(TOKEN_COLORS).map(([token, color]) => ({token:`${token}.thunder`,foreground:(LIGHT_TOKEN_COLORS[token] ?? color).slice(1)})),
    colors: {
      "editor.background": "#FBFBFD",
      "editorLineNumber.foreground": "#9AA3B5",
      "editorLineNumber.activeForeground": "#424B5E",
      "editor.selectionBackground": "#5B3FD033",
      "editor.lineHighlightBackground": "#0E14240A",
      "editorCursor.foreground": "#111827",
      "editorIndentGuide.background": "#0E142414",
    },
  });

  async function assist(model: any, position: any) {
    const res = await fetch("/api/assist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: model.getValue(),
        position: { line: position.lineNumber, column: position.column },
      }),
    });
    return res.json();
  }

  const kindMap: Record<string, number> = {
    snippet: monaco.languages.CompletionItemKind.Snippet,
    type: monaco.languages.CompletionItemKind.TypeParameter,
    keyword: monaco.languages.CompletionItemKind.Keyword,
  };

  monaco.languages.registerCompletionItemProvider("intent", {
    triggerCharacters: [" ", ":"],
    async provideCompletionItems(model: any, position: any) {
      let data;
      try {
        data = await assist(model, position);
      } catch {
        return { suggestions: [] };
      }
      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };
      const suggestions = (data.completions || []).map((c: any) => ({
        label: c.label,
        kind: kindMap[c.kind] ?? monaco.languages.CompletionItemKind.Text,
        detail: c.detail,
        insertText: c.insertText,
        insertTextRules:
          monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
        sortText: c.sortText,
        range,
      }));
      return { suggestions };
    },
  });

  monaco.languages.registerHoverProvider("intent", {
    async provideHover(model: any, position: any) {
      let data;
      try {
        data = await assist(model, position);
      } catch {
        return null;
      }
      const h = data.hover;
      if (!h) return null;
      const md = [`**${h.title}**`, "", h.description];
      if (h.examples?.length) md.push("", ...h.examples.map((e: string) => `- ${e}`));
      if (h.relatedSuggestions?.length)
        md.push("", "Related:", ...h.relatedSuggestions.map((r: string) => `- ${r}`));
      return { contents: md.map((value) => ({ value })) };
    },
  });
}

export function IntentMonaco({
  value,
  onChange,
  onEditor,
}: {
  value: string;
  onChange: (v: string) => void;
  onEditor?: (editor: any) => void;
}) {
  const theme = useResolvedTheme();
  return (
    <div className="h-[460px] overflow-hidden rounded-2xl border border-white/10">
      <Editor
        height="460px"
        language="intent"
        theme={theme === "light" ? "intent-light" : "intent-dark"}
        value={value}
        onChange={(v) => onChange(v ?? "")}
        beforeMount={registerIntent}
        onMount={(editor) => onEditor?.(editor)}
        loading={
          <div className="flex h-full items-center justify-center text-xs text-haze-500">
            Loading editor…
          </div>
        }
        options={{
          fontFamily:
            "var(--font-mono), ui-monospace, SFMono-Regular, Menlo, monospace",
          fontSize: 13,
          minimap: { enabled: false },
          lineNumbers: "on",
          scrollBeyondLastLine: false,
          wordWrap: "off",
          padding: { top: 14, bottom: 14 },
          tabSize: 2,
          renderLineHighlight: "line",
          smoothScrolling: true,
          quickSuggestions: true,
          suggestOnTriggerCharacters: true,
          scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
        }}
      />
    </div>
  );
}
