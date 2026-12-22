// The model fills in this form instead of writing free text, so a stage cue can never be read aloud.
export const FORM = {
  type: "object",
  properties: {
    events: {
      type: "array",
      items: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["gavel", "judge", "other", "call", "verdict"] },
          text: { type: "string" },
          gender: { type: "string", enum: ["man", "woman"] },
          guilty: { type: "boolean" },
        },
        required: ["kind", "text"],
      },
    },
  },
  required: ["events"],
};

const clean = (s) => String(s ?? "").replace(/\*+/g, "").replace(/\([^)]*\)|\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();

export function toEvent(raw) {
  const text = clean(raw?.text);
  switch (raw?.kind) {
    case "gavel":
      return { t: "gavel" };
    case "judge":
    case "other":
      return text ? { t: "line", who: raw.kind, text: text.slice(0, 600) } : null;
    case "call":
      return text ? { t: "call", name: text.slice(0, 30), gender: raw.gender === "woman" ? "woman" : "man" } : null;
    case "verdict":
      return typeof raw.guilty === "boolean" ? { t: "verdict", guilty: raw.guilty, sentence: text.slice(0, 160) } : null;
    default:
      return null;
  }
}

// Yields each event the moment its closing brace arrives. A reply that is cut off loses only the
// unfinished event, so nobody ever hears half a sentence.
export async function* eventsFrom(pieces) {
  let object = "", depth = 0, quoted = false, escaped = false;
  for await (const piece of pieces) {
    for (const c of piece) {
      if (depth >= 2) object += c;
      if (quoted) {
        if (escaped) escaped = false;
        else if (c === "\\") escaped = true;
        else if (c === '"') quoted = false;
      } else if (c === '"') quoted = true;
      else if (c === "{" && ++depth === 2) object = c;
      else if (c === "}" && depth-- === 2) {
        const event = toEvent(JSON.parse(object));
        if (event) yield event;
      }
    }
  }
}
