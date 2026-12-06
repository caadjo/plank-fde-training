import { Check, Copy } from "lucide-react";
import { useRef, useState, type ComponentPropsWithoutRef } from "react";
import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import { Button } from "@/components/ui/button";

function CodeBlock(props: ComponentPropsWithoutRef<"pre">) {
  const code = useRef<HTMLPreElement>(null);
  const [copy, setCopy] = useState<"idle" | "done" | "error">("idle");

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code.current?.textContent ?? "");
      setCopy("done");
    } catch {
      setCopy("error");
    }
  }

  return (
    <div className="not-prose my-4 overflow-hidden rounded-lg border bg-muted">
      <div className="flex items-center justify-end gap-2 border-b px-2 py-1">
        <span role="status" className="text-xs text-muted-foreground">
          {copy === "error" && "Não foi possível copiar."}
        </span>
        <Button type="button" size="sm" variant="ghost" onClick={copyCode}>
          {copy === "done" ? (
            <Check aria-hidden="true" />
          ) : (
            <Copy aria-hidden="true" />
          )}
          {copy === "done" ? "Copiado" : "Copiar código"}
        </Button>
      </div>
      <pre
        {...props}
        ref={code}
        tabIndex={0}
        className="overflow-x-auto p-3 font-mono text-sm focus-visible:outline-offset-[-3px]"
      />
    </div>
  );
}

const components = {
  pre: CodeBlock,
  img: ({ alt }: { alt?: string }) => (alt ? <span>{alt}</span> : null),
};

export function Markdown({ children }: { children: string }) {
  return (
    <div
      className={
        "chat-markdown prose prose-sm dark:prose-invert max-w-none wrap-anywhere"
      }
    >
      <ReactMarkdown
        components={components}
        rehypePlugins={[rehypeHighlight]}
        skipHtml
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
