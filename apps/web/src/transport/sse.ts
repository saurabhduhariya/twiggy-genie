type EventData = { event: string; data: unknown; id?: string };
const maximum = 256 * 1024;
const malformed = () => ({ kind: "invalid_response" }) as const;

export async function* decodeEvents(response: Response, signal: AbortSignal) {
  if (
    response.headers.get("Content-Type")?.split(";")[0]?.trim() !== "text/event-stream" ||
    !response.body
  )
    throw malformed();

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let pending = "";
  let event: string | undefined;
  let id: string | undefined;
  let lines: string[] = [];
  let size = 0;
  const cancel = () => {
    void reader.cancel().catch(() => {});
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    for (;;) {
      if (signal.aborted) throw { kind: "aborted" };
      const chunk = await reader.read().catch(() => {
        throw { kind: signal.aborted ? "aborted" : "interrupted" };
      });
      if (signal.aborted) throw { kind: "aborted" };
      try {
        pending += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true });
      } catch {
        throw malformed();
      }
      // Keep a trailing CR until the next byte determines whether it is CRLF.
      if (chunk.done && pending.endsWith("\r")) pending += "\n";
      for (;;) {
        const newline = /\r\n|\r(?!$)|\n/.exec(pending);
        if (!newline) break;
        const line = pending.slice(0, newline.index);
        pending = pending.slice(newline.index + newline[0].length);
        size += line.length + newline[0].length;
        if (size > maximum) throw malformed();

        if (!line) {
          if (lines.length) {
            if (!event) throw malformed();
            let data: unknown;
            try {
              data = JSON.parse(lines.join("\n"));
            } catch {
              throw malformed();
            }
            const frame: EventData = { event, data, ...(id === undefined ? {} : { id }) };
            yield frame;
          } else if (event !== undefined || id !== undefined) {
            throw malformed();
          }
          event = undefined;
          id = undefined;
          lines = [];
          size = 0;
          continue;
        }
        if (line.startsWith(":")) continue;
        const separator = line.indexOf(":");
        const field = separator < 0 ? line : line.slice(0, separator);
        const value = separator < 0 ? "" : line.slice(separator + 1).replace(/^ /, "");
        if (field === "event") {
          if (event !== undefined) throw malformed();
          event = value;
        } else if (field === "id") {
          if (id !== undefined) throw malformed();
          id = value;
        } else if (field === "data") {
          lines.push(value);
        }
      }
      if (size + pending.length > maximum) throw malformed();
      if (chunk.done) {
        if (pending || size || lines.length) throw { kind: "interrupted" };
        return;
      }
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
