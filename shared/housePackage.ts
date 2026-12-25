import { z } from "zod";

/** What generator/export_package.py writes to model/house.json. Lengths in cm, x and y on the house plan, z upwards. */
export const PACKAGE_FORMAT = 1;

const cm = z.number().finite();
const code = z.string().regex(/^[a-z0-9-]+(\/[a-z0-9-]+)*$/);
const source = z.enum(["measured", "estimated", "drawing", "owner"]);

const placement = z.discriminatedUnion("kind", [
  /** s: from the wall's left corner (seen from inside) to the element's left edge; z: base above the floor; offset: distance from the wall. */
  z.object({ kind: z.literal("wall"), wall: z.string(), s: cm, z: cm, offset: cm }),
  /** x, y: centre of the footprint; z: base above the floor. */
  z.object({ kind: z.literal("free"), x: cm, y: cm, z: cm, rotation: cm }),
]);
export type Placement = z.infer<typeof placement>;

const plateModule = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("key"),
    name: z.string(),
    keyKind: z.enum(["switch", "button"]),
    function: z.string(),
    confirmed: z.boolean(),
    controls: z.array(code),
  }),
  z.object({ kind: z.enum(["socket", "blank", "phone", "tv"]) }),
]);

const light = z
  .object({
    lumen: z.number().positive(),
    kelvin: z.number().positive().nullable(),
    color: z
      .string()
      .regex(/^#[0-9a-f]{6}$/i)
      .nullable(),
    tunable: z.boolean(),
  })
  .refine((l) => l.kelvin !== null || l.color !== null, "a light needs a colour temperature or a colour");

const wall = z.object({ id: z.string(), name: z.string(), x0: cm, y0: cm, x1: cm, y1: cm, curved: z.boolean() });

export const housePackage = z
  .object({
    version: z.string().regex(/^[0-9a-f]{16}$/),
    format: z.literal(PACKAGE_FORMAT),
    name: z.string(),
    location: z.object({ lat: z.number(), lon: z.number(), yAxisAzimuth: z.number() }),
    levels: z.array(z.object({ id: z.number().int().min(0).max(3), name: z.string(), z: cm })).length(4),
    spaces: z
      .array(
        z.object({
          id: code,
          level: z.number().int(),
          storey: z.string(),
          name: z.string(),
          z: cm,
          height: cm.positive(),
          area: z.number().positive(),
          source,
          note: z.string(),
          outline: z.array(z.tuple([cm, cm])).min(3),
          walls: z.array(wall).min(3),
        }),
      )
      .min(1),
    products: z.array(
      z.object({
        id: code,
        name: z.string(),
        ifcClass: z.string().startsWith("Ifc"),
        ifcType: z.string(),
        movable: z.boolean(),
      }),
    ),
    elements: z
      .array(
        z.object({
          id: code,
          product: code,
          space: code.nullable(),
          name: z.string().min(1),
          note: z.string(),
          source,
          size: z.tuple([cm, cm, cm]).nullable(),
          placement: placement.nullable(),
          supportedBy: code.nullable(),
          /** Drawn, but without a shadow: the owner had removed or hidden it when the light was calculated. */
          absent: z.enum(["removed", "hidden"]).optional(),
          modules: z.array(plateModule),
          light: light.optional(),
          plant: z.object({ species: z.string(), seed: z.number(), trunk: z.number() }).optional(),
        }),
      )
      .min(1),
  })
  .superRefine((p, ctx) => {
    const unique = (what: string, ids: string[]) => {
      if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", message: `${what}: repeated ids` });
    };
    const missing = (what: string, ids: string[], known: Set<string>) => {
      const lost = ids.filter((i) => !known.has(i));
      if (lost.length) ctx.addIssue({ code: "custom", message: `${what}: unknown ${lost.slice(0, 5).join(", ")}` });
    };
    const walls = p.spaces.flatMap((s) => s.walls.map((w) => w.id)),
      elements = p.elements.map((e) => e.id);
    unique(
      "spaces",
      p.spaces.map((s) => s.id),
    );
    unique("walls", walls);
    unique(
      "products",
      p.products.map((x) => x.id),
    );
    unique("elements", elements);
    unique(
      "levels",
      p.levels.map((l) => String(l.id)),
    );
    missing(
      "space levels",
      p.spaces.map((s) => String(s.level)),
      new Set(p.levels.map((l) => String(l.id))),
    );
    missing(
      "element spaces",
      p.elements.flatMap((e) => e.space ?? []),
      new Set(p.spaces.map((s) => s.id)),
    );
    missing(
      "element products",
      p.elements.map((e) => e.product),
      new Set(p.products.map((x) => x.id)),
    );
    missing(
      "placement walls",
      p.elements.flatMap((e) => (e.placement?.kind === "wall" ? e.placement.wall : [])),
      new Set(walls),
    );
    missing(
      "supports",
      p.elements.flatMap((e) => e.supportedBy ?? []),
      new Set(elements),
    );
    if (p.elements.some((e) => e.modules.some((m) => m.kind === "key" && new Set(m.controls).size < m.controls.length)))
      ctx.addIssue({ code: "custom", message: "controlled lights: the same lamp twice on a key" });
    const support = new Map(p.elements.map((e) => [e.id, e.supportedBy]));
    for (const id of elements) {
      let at: string | null | undefined = id;
      for (let steps = 0; at && steps <= elements.length; steps++) at = support.get(at);
      if (at) {
        ctx.addIssue({ code: "custom", message: `supports: ${id} ends up in a circle` });
        break;
      }
    }
    missing(
      "controlled lights",
      p.elements.flatMap((e) => e.modules.flatMap((m) => (m.kind === "key" ? m.controls : []))),
      new Set(p.elements.filter((e) => e.light).map((e) => e.id)),
    );
  });
export type HousePackage = z.infer<typeof housePackage>;
