import { describe, expect, it } from "vitest";
import { z } from "zod/v4";
import { createLibrary, defineComponent } from "../../library";
import { createParser, createStreamingParser } from "../parser";
import type { LibraryJSONSchema } from "../types";

/**
 * Relationship-layer (affinity) validation — allowedParents / allowedChildren
 * metadata on component definitions, checked per parent→child edge on the
 * same execution path as type-mismatch. Significant cases, one per family:
 *
 *   1. parent-direction violation (UNALLOWED_PARENT) — named and inline child
 *   2. child-direction violation (UNALLOWED_CHILD)
 *   3. both directions declared and satisfied — renders untouched
 *   4. default-allow regression — no metadata anywhere behaves as before
 *   5. the edge rule on a forbidden edge (prune / propagate) and shared refs
 *   6. streaming — violation before or after the legal statements, no residue
 *   7. prompt serialization + defineComponent → toJSONSchema → compileSchema
 */

// Hand-written JSON schema in the shape library.toJSONSchema() emits: the
// affinity lists ride beside `properties` on the component $defs.
const schema: LibraryJSONSchema = {
  $defs: {
    // Unconstrained root container — the default-allow baseline
    Stack: {
      properties: {
        children: {
          type: "array",
          items: {
            anyOf: [
              { $ref: "#/$defs/Card" },
              { $ref: "#/$defs/Stat" },
              { $ref: "#/$defs/Text" },
            ],
          },
        },
      },
      required: [],
    },
    // Child-side constraint: only Stat and Text may nest in a Card
    Card: {
      properties: {
        children: {
          type: "array",
          items: { anyOf: [{ $ref: "#/$defs/Stat" }, { $ref: "#/$defs/Text" }] },
        },
      },
      required: [],
      allowedChildren: ["Stat", "Text"],
    },
    // Parent-side constraint: a Stat may only appear inside a Card
    Stat: {
      properties: { label: { type: "string" } },
      required: [],
      allowedParents: ["Card"],
    },
    // Unconstrained leaf
    Text: { properties: { value: { type: "string" } }, required: [] },
    // Child-side constraint with a wide slot: the type layer accepts Text,
    // only the relationship layer rejects it
    StrictBox: {
      properties: {
        children: {
          type: "array",
          items: { anyOf: [{ $ref: "#/$defs/Stat" }, { $ref: "#/$defs/Text" }] },
        },
      },
      required: [],
      allowedChildren: ["Stat"],
    },
    // Required single-element slot, child-side constrained
    Frame: {
      properties: { child: { $ref: "#/$defs/Stat" } },
      required: ["child"],
      allowedChildren: ["Stat"],
    },
  },
};

const parser = createParser(schema);

describe("parent-direction violation — allowedParents", () => {
  it("prunes the child, keeps the parent, reports a structured UNALLOWED_PARENT", () => {
    const r = parser.parse('root = Stack([s])\ns = Stat("x")');
    // the child is removed from the tree, the parent survives
    expect(r.root?.typeName).toBe("Stack");
    expect(r.root?.props.children).toEqual([]);
    expect(r.meta.errors).toHaveLength(1);
    expect(r.meta.errors[0]).toMatchObject({
      code: "UNALLOWED_PARENT",
      component: "Stat",
      parent: "Stack",
      rule: ["Card"],
      path: "/children/0",
      statementId: "s", // named after the child's own statement
    });
    expect(r.meta.errors[0].message).toBe(
      'component "Stat" is only allowed inside: Card — it was nested under "Stack" and removed',
    );
  });

  it("inline children are pruned too and attributed to the parent's statement", () => {
    const r = parser.parse('root = Stack([Stat("x")])');
    expect(r.root?.props.children).toEqual([]);
    expect(r.meta.errors[0]).toMatchObject({
      code: "UNALLOWED_PARENT",
      component: "Stat",
      parent: "Stack",
      statementId: "root",
    });
  });

  it("siblings of a pruned child survive", () => {
    const r = parser.parse('root = Stack([c, s])\nc = Card([])\ns = Stat("x")');
    expect(r.root?.props.children).toHaveLength(1);
    expect((r.root?.props.children as { typeName: string }[])[0].typeName).toBe("Card");
    expect(r.meta.errors.map((e) => e.code)).toEqual(["UNALLOWED_PARENT"]);
  });
});

describe("child-direction violation — allowedChildren", () => {
  it("prunes the child the parent does not allow (type layer accepted it)", () => {
    const r = parser.parse('root = StrictBox([t])\nt = Text("hi")');
    expect(r.root?.typeName).toBe("StrictBox");
    expect(r.root?.props.children).toEqual([]);
    expect(r.meta.errors).toHaveLength(1);
    expect(r.meta.errors[0]).toMatchObject({
      code: "UNALLOWED_CHILD",
      component: "Text",
      parent: "StrictBox",
      rule: ["Stat"],
      path: "/children/0",
      statementId: "t",
    });
    expect(r.meta.errors[0].message).toBe(
      'component "StrictBox" only allows children: Stat — "Text" was removed',
    );
  });

  it("a forbidden child in a REQUIRED single slot drops the parent — same edge rule as type-mismatch", () => {
    const r = parser.parse('root = Frame(t)\nt = Text("x")');
    expect(r.root).toBeNull(); // Frame itself is dropped: its required slot cannot hold the child
    expect(r.meta.errors).toHaveLength(1);
    expect(r.meta.errors[0]).toMatchObject({
      code: "UNALLOWED_CHILD",
      component: "Text",
      parent: "Frame",
      path: "/child",
      statementId: "t",
    });
  });
});

describe("both directions declared and satisfied", () => {
  it("renders with zero new errors", () => {
    const r = parser.parse('root = Stack([c])\nc = Card([s])\ns = Stat("x")');
    expect(r.meta.errors).toEqual([]);
    const card = (r.root?.props.children as { typeName: string }[])[0];
    expect(card.typeName).toBe("Card");
    const stat = (card.props as { children: { typeName: string }[] }).children[0];
    expect(stat.typeName).toBe("Stat");
  });

  it("a statement shared by a legal and a forbidden edge is pruned only at the forbidden one", () => {
    // the same memoized Stat element must not be pruned in place
    const r = parser.parse('root = Stack([s, c])\nc = Card([s])\ns = Stat("x")');
    expect(r.meta.errors).toHaveLength(1);
    expect(r.meta.errors[0]).toMatchObject({ code: "UNALLOWED_PARENT", path: "/children/0" });
    const kept = (r.root?.props.children as { typeName: string }[])[0];
    expect(kept.typeName).toBe("Card");
    expect((kept.props as { children: unknown[] }).children).toHaveLength(1);
  });
});

describe("default-allow regression", () => {
  it("a library without any metadata nests as before (zero migration)", () => {
    const plain = createParser({
      $defs: {
        Box: {
          properties: {
            children: { type: "array", items: { anyOf: [{ $ref: "#/$defs/Leaf" }] } },
          },
          required: [],
        },
        Leaf: { properties: { value: { type: "string" } }, required: [] },
      },
    });
    const r = plain.parse('root = Box([l])\nl = Leaf("x")');
    expect(r.meta.errors).toEqual([]);
    expect(r.root?.props.children).toHaveLength(1);
  });

  it("ignores malformed metadata (not a string array = unrestricted)", () => {
    const malformed = createParser({
      $defs: {
        Box: {
          properties: {
            children: { type: "array", items: { anyOf: [{ $ref: "#/$defs/Leaf" }] } },
          },
          required: [],
          allowedParents: "Card", // a string, not an array
        },
        Leaf: { properties: { value: { type: "string" } }, required: [] },
      },
    });
    expect(malformed.parse('root = Box([l])\nl = Leaf("x")').meta.errors).toEqual([]);
  });
});

describe("streaming — edges checked per chunk, no cross-chunk state", () => {
  it("legal statements first, violating statement last", () => {
    const sp = createStreamingParser(schema);
    const r1 = sp.push("root = Stack([c, s2])\n");
    expect(r1.meta.errors).toEqual([]); // both refs unresolved: no edge exists yet
    expect(r1.root?.props.children).toEqual([]);
    const r2 = sp.push("c = Card([s1])\n");
    expect(r2.meta.errors).toEqual([]); // Card under Stack is legal
    expect(r2.root?.props.children).toHaveLength(1);
    const r3 = sp.push('s1 = Stat("a")\n');
    expect(r3.meta.errors).toEqual([]); // Stat under Card is legal both ways
    expect(r3.root?.props.children).toHaveLength(1);
    // the violating statement arrives last
    const r4 = sp.push('s2 = Stat("b")');
    expect(r4.meta.errors.map((e) => e.code)).toEqual(["UNALLOWED_PARENT"]);
    expect(r4.meta.errors[0]).toMatchObject({ component: "Stat", statementId: "s2" });
    expect(r4.root?.props.children).toHaveLength(1); // s2 pruned, Card keeps its Stat
    // stream end equals one full parse (spec/language.md L338)
    const once = parser.parse('root = Stack([c, s2])\nc = Card([s1])\ns1 = Stat("a")\ns2 = Stat("b")');
    expect(sp.getResult(true).root).toEqual(once.root);
    expect(sp.getResult(true).meta.errors).toEqual(once.meta.errors);
  });

  it("violating statement first, legal statements last — violation persists without residue", () => {
    const sp = createStreamingParser(schema);
    sp.push("root = Stack([c, s2])\n");
    const v = sp.push('s2 = Stat("b")\n');
    expect(v.meta.errors.map((e) => e.code)).toEqual(["UNALLOWED_PARENT"]); // visible mid-stream
    expect(v.root?.props.children).toEqual([]); // s2 pruned, c still unresolved
    const l1 = sp.push("c = Card([s1])\n");
    expect(l1.meta.errors).toHaveLength(1); // still exactly one violation
    expect(l1.root?.props.children).toHaveLength(1);
    const l2 = sp.push('s1 = Stat("a")');
    expect(l2.meta.errors).toHaveLength(1); // the legal statement adds no error and no residue
    expect(l2.root?.props.children).toHaveLength(1);
    expect(
      ((l2.root?.props.children as { props: { children: unknown[] }[] })[0] as { children: unknown[] })
        .props.children,
    ).toHaveLength(1);
  });
});

// ─── defineComponent → toJSONSchema → compileSchema → prompt ────────────────

const Stat = defineComponent({
  name: "Stat",
  description: "A labeled number",
  props: z.object({ label: z.string() }),
  component: null,
  allowedParents: ["Card"],
});
const Text = defineComponent({
  name: "Text",
  description: "Plain text",
  props: z.object({ value: z.string() }),
  component: null,
});
const Card = defineComponent({
  name: "Card",
  description: "A content card",
  props: z.object({ children: z.array(z.union([Stat.ref, Text.ref])) }),
  component: null,
  allowedChildren: ["Stat", "Text"],
});
const Plain = defineComponent({
  name: "Plain",
  description: "Unconstrained leaf",
  props: z.object({ value: z.string() }),
  component: null,
});
const Stack = defineComponent({
  name: "Stack",
  description: "Layout container",
  props: z.object({ children: z.array(z.union([Card.ref, Stat.ref, Text.ref, Plain.ref])) }),
  component: null,
});

const library = createLibrary({
  root: "Stack",
  components: [Stack, Card, Stat, Text, Plain],
  componentGroups: [{ name: "Layout", components: ["Stack", "Card"] }],
});

describe("library wiring — metadata rides the JSON schema and the prompt", () => {
  it("toJSONSchema writes the lists beside the props schema, never inside it", () => {
    const json = library.toJSONSchema();
    expect(json.$defs?.Stat).toMatchObject({ allowedParents: ["Card"] });
    expect(json.$defs?.Card).toMatchObject({ allowedChildren: ["Stat", "Text"] });
    expect(json.$defs?.Plain).not.toHaveProperty("allowedParents");
    expect(json.$defs?.Plain).not.toHaveProperty("allowedChildren");
    expect(json.$defs?.Card?.properties).not.toHaveProperty("allowedChildren");
    expect(json.$defs?.Card?.properties).not.toHaveProperty("allowedParents");
  });

  it("a parser built from that schema enforces the edges (compileSchema roundtrip)", () => {
    const roundtrip = createParser(library.toJSONSchema());
    const bad = roundtrip.parse('root = Stack([s])\ns = Stat("x")');
    expect(bad.meta.errors[0]).toMatchObject({ code: "UNALLOWED_PARENT", parent: "Stack" });
    expect(bad.root?.props.children).toEqual([]);
    const good = roundtrip.parse('root = Stack([c])\nc = Card([s])\ns = Stat("x")');
    expect(good.meta.errors).toEqual([]);
  });

  it("signatures are unchanged — the metadata is not a prop", () => {
    const prompt = library.prompt();
    expect(prompt).toContain("Stat(label: string) — A labeled number");
    expect(prompt).toContain("Card(children: (Stat | Text)[])");
    expect(prompt).toContain("Stack(children: (Card | Stat | Text | Plain)[])");
  });

  it("declared constraints serialize into the Composition section; undeclared stay out", () => {
    const prompt = library.prompt();
    expect(prompt).toContain("### Composition");
    expect(prompt).toContain("- Stat → allowed parents: Card");
    expect(prompt).toContain("- Card → allowed children: Stat, Text");
    expect(prompt).not.toContain("Plain →"); // unconstrained: no relationship hint at all
    expect(prompt).not.toContain("Text →");
    expect(prompt).not.toContain("Stack →");
  });

  it("a library without constraints emits no Composition section", () => {
    const bare = createLibrary({
      root: "Box",
      components: [
        defineComponent({
          name: "Box",
          description: "Bare",
          props: z.object({ children: z.array(z.string()) }),
          component: null,
        }),
      ],
    });
    expect(bare.prompt()).not.toContain("### Composition");
  });
});
