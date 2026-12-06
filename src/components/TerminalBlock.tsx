// Terminal commands in the terminal colors the docs use (commands, flags, paths, # comments), for pages written in
// JSX rather than Markdown. Display only: the text is unchanged, and every character is escaped by the renderer.
import { terminalCodeRenderer } from "@/lib/terminal-tokens";

export function TerminalBlock({ text, className = "" }: { text: string; className?: string }) {
  const html = terminalCodeRenderer({ text, lang: "sh" }) || "";
  const inner = html.replace(/^\s*<pre[^>]*>\s*<code[^>]*>/, "").replace(/<\/code>\s*<\/pre>\s*$/, "");
  return <pre className={`terminal-code ${className}`}><code dangerouslySetInnerHTML={{ __html: inner }} /></pre>;
}
