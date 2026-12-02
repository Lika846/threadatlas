/**
 * A small section-map atlas for view and component tests (D4.1c). Synthetic.
 *
 * - Cooking (th-a): mainly p1 and p2; s1 touches on it in its second part (from message n7).
 * - Travel (th-b): mainly b1; p1 touches on it in its second part (n9).
 * - Garden (th-c): mainly s1.
 * - Pottery (th-d): no conversation mainly about it; p2 touches on it (n5). A secondary-only theme.
 */
import type { Atlas, AtlasTheme } from "../../src/lib/semantic/topics/atlas";
import type { AtlasSection } from "../../src/lib/semantic/topics/section-atlas";

const c = (id: string) => ({ id, title: `Conversation ${id}`, updatedAtSec: null });
const theme = (id: string, name: string, typical: string[], secondary: string[]): AtlasTheme => ({ id, name, nameSource: "vocabulary", typical: typical.map(c), topics: [], loose: typical.map(c), secondary: secondary.map(c) });
const section = (conversationId: string, first: string, last: string, theme: string): AtlasSection => ({ key: `${conversationId}:${first}`, conversationId, firstSourceNodeId: first, lastSourceNodeId: last, chunks: 4, theme, topic: null });

export const sectionAtlas: Atlas = {
  method: "sections",
  requested: "sections",
  total: 4,
  indexed: true,
  cuts: null,
  themes: [theme("th-a", "Cooking", ["p1", "p2"], ["s1"]), theme("th-b", "Travel", ["b1"], ["p1"]), theme("th-c", "Garden", ["s1"], []), theme("th-d", "Pottery", [], ["p2"])],
  other: [],
  ungrouped: [],
  sections: {
    segmenterVersion: 1,
    config: "baseline",
    total: 7,
    limit: 8000,
    sections: [section("p1", "n1", "n8", "th-a"), section("p1", "n9", "n16", "th-b"), section("p2", "n1", "n4", "th-a"), section("p2", "n5", "n8", "th-d"), section("s1", "n1", "n6", "th-c"), section("s1", "n7", "n12", "th-a"), section("b1", "n1", "n4", "th-b")],
    associations: [
      { conversationId: "p1", themes: [{ theme: "th-a", weight: 0.5, primary: true, sections: ["p1:n1"] }, { theme: "th-b", weight: 0.5, primary: false, sections: ["p1:n9"] }] },
      { conversationId: "p2", themes: [{ theme: "th-a", weight: 0.5, primary: true, sections: ["p2:n1"] }, { theme: "th-d", weight: 0.5, primary: false, sections: ["p2:n5"] }] },
      { conversationId: "s1", themes: [{ theme: "th-c", weight: 0.5, primary: true, sections: ["s1:n1"] }, { theme: "th-a", weight: 0.5, primary: false, sections: ["s1:n7"] }] },
      { conversationId: "b1", themes: [{ theme: "th-b", weight: 1, primary: true, sections: ["b1:n1"] }] },
    ],
  },
};
