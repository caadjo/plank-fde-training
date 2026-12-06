import { isToolUIPart, type UIMessage } from "ai";
import { Workflow } from "lucide-react";
import { Markdown } from "./markdown";
import { ToolCall, type ResolveApproval } from "./tool-call";

export function Message({
  message,
  busy,
  resolve,
}: {
  message: UIMessage;
  busy: boolean;
  resolve: ResolveApproval;
}) {
  if (message.role === "user") {
    return (
      <li className="flex justify-end">
        <div className="max-w-[min(85%,35rem)] rounded-xl bg-muted px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere">
          <span className="sr-only">Você</span>
          {message.parts.map((part, index) =>
            part.type === "text" ? <p key={index}>{part.text}</p> : null,
          )}
        </div>
      </li>
    );
  }
  if (!message.parts.some((part) => part.type === "text" || isToolUIPart(part)))
    return null;

  return (
    <li className="grid min-w-0 grid-cols-[1.75rem_minmax(0,1fr)] items-start gap-3">
      <span className="flex size-7 items-center justify-center rounded-md border">
        <Workflow className="size-4" aria-hidden="true" />
      </span>
      <div className="min-w-0 space-y-3 pt-1">
        <span className="sr-only">WorkBot</span>
        {message.parts.map((part, index) => {
          if (part.type === "text")
            return <Markdown key={index}>{part.text}</Markdown>;
          return isToolUIPart(part) ? (
            <ToolCall
              key={part.toolCallId}
              part={part}
              busy={busy}
              resolve={resolve}
            />
          ) : null;
        })}
      </div>
    </li>
  );
}
