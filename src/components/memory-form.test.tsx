import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { MemoryForm } from "./memory-form";

vi.mock("@/app/settings/actions", () => ({ removeMemory: vi.fn() }));

it("exposes an accessible status and groups the memory controls", () => {
  const html = renderToStaticMarkup(
    <MemoryForm>
      <button>Esquecer</button>
    </MemoryForm>,
  );
  expect(html).toContain('role="status"');
  expect(html).toContain("<fieldset");
  expect(html).toContain("Esquecer");
});
