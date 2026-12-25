import { sql } from "drizzle-orm";
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import { blob, check, index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { ASKING } from "../../shared/devices.ts";
import type { ElementState, ModuleKind } from "../../shared/edits.ts";
import { EDIT_KINDS, MODULE_KINDS } from "../../shared/edits.ts";
import type { ImportSummary } from "../importModel.ts";

const bool = (name: string) => integer(name, { mode: "boolean" });
const date = (name: string) => integer(name, { mode: "timestamp_ms" });
const SOURCES = ["measured", "estimated", "drawing", "owner"] as const;

/** One row per model package loaded, newest last. */
export const modelImport = sqliteTable("model_import", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  version: text("version").notNull(),
  name: text("name").notNull(),
  lat: real("lat").notNull(),
  lon: real("lon").notNull(),
  yAxisAzimuth: real("y_axis_azimuth").notNull(),
  importedAt: date("imported_at").notNull(),
  summary: text("summary", { mode: "json" }).$type<ImportSummary>().notNull(),
});

/** The floors of the picker; 0 is the whole house from outside. */
export const level = sqliteTable("level", {
  id: integer("id").primaryKey(),
  name: text("name").notNull(),
  z: real("z").notNull(),
  /** Floor in Home Assistant: null follows the name, "" means none. */
  haFloorId: text("ha_floor_id"),
});

/** IfcSpace */
export const space = sqliteTable("space", {
  id: text("id").primaryKey(),
  guid: text("guid").notNull().unique(),
  levelId: integer("level_id")
    .notNull()
    .references(() => level.id),
  storey: text("storey").notNull(),
  name: text("name").notNull(),
  z: real("z").notNull(),
  height: real("height").notNull(),
  area: real("area").notNull(),
  outline: text("outline", { mode: "json" }).$type<[number, number][]>().notNull(),
  source: text("source", { enum: SOURCES }).notNull(),
  note: text("note").notNull(),
  position: integer("position").notNull(),
  /** Area in Home Assistant: null follows the name, "" means none. */
  haAreaId: text("ha_area_id"),
  removedAt: date("removed_at"),
});

/** A straight or curved stretch of a room's wall, from its left corner as seen from inside. */
export const wall = sqliteTable(
  "wall",
  {
    id: text("id").primaryKey(),
    spaceId: text("space_id")
      .notNull()
      .references(() => space.id),
    name: text("name").notNull(),
    x0: real("x0").notNull(),
    y0: real("y0").notNull(),
    x1: real("x1").notNull(),
    y1: real("y1").notNull(),
    curved: bool("curved").notNull(),
    /** Kept when the model drops it: something added in the app may still be measured from it. */
    removedAt: date("removed_at"),
  },
  (t) => [index("wall_space").on(t.spaceId)],
);

export const productType = sqliteTable("product_type", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  ifcClass: text("ifc_class").notNull(),
  ifcType: text("ifc_type").notNull(),
  movable: bool("movable").notNull(),
});

/** name, note and what a plate has inside belong to the app after the first import; the other columns follow the model. */
export const element = sqliteTable(
  "element",
  {
    id: text("id").primaryKey(),
    guid: text("guid").notNull().unique(),
    productTypeId: text("product_type_id")
      .notNull()
      .references(() => productType.id),
    spaceId: text("space_id").references(() => space.id),
    name: text("name").notNull(),
    note: text("note").notNull(),
    source: text("source", { enum: SOURCES }).notNull(),
    origin: text("origin", { enum: ["model", "app"] }).notNull(),
    width: real("width"),
    depth: real("depth"),
    height: real("height"),
    supportedBy: text("supported_by").references((): AnySQLiteColumn => element.id),
    lumen: real("lumen"),
    kelvin: real("kelvin"),
    color: text("color"),
    tunable: bool("tunable"),
    species: text("species"),
    plantSeed: real("plant_seed"),
    plantTrunk: real("plant_trunk"),
    position: integer("position").notNull(),
    /** What the plate has inside in the 3D model: when it is no longer so, the page draws it again. */
    drawn: text("drawn", { mode: "json" }).$type<ModuleKind[]>().notNull().default([]),
    /** Of the owner: it is there, but only the editor shows it. */
    hidden: bool("hidden").notNull().default(false),
    /** Without a shadow in the 3D model: it was removed or hidden when the light was calculated. */
    absent: bool("absent").notNull().default(false),
    removedAt: date("removed_at"),
    /** "app" when the owner removed it: a new model does not bring it back. */
    removedBy: text("removed_by", { enum: ["model", "app"] }),
  },
  (t) => [
    index("element_space").on(t.spaceId),
    check("element_removed", sql`(${t.removedAt} is null) = (${t.removedBy} is null)`),
  ],
);

/** Where an element is: the row from the model and, when it was moved, the one from the app, which wins. Centimetres. */
export const placement = sqliteTable(
  "placement",
  {
    elementId: text("element_id")
      .notNull()
      .references(() => element.id, { onDelete: "cascade" }),
    origin: text("origin", { enum: ["model", "app"] }).notNull(),
    wallId: text("wall_id").references(() => wall.id),
    s: real("s"),
    offset: real("offset"),
    x: real("x"),
    y: real("y"),
    rotation: real("rotation"),
    z: real("z").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.elementId, t.origin] }),
    index("placement_wall").on(t.wallId),
    check(
      "placement_kind",
      sql`(${t.wallId} is not null and ${t.s} is not null and ${t.offset} is not null and ${t.x} is null and ${t.y} is null and ${t.rotation} is null)
    or (${t.wallId} is null and ${t.s} is null and ${t.offset} is null and ${t.x} is not null and ${t.y} is not null and ${t.rotation} is not null)`,
    ),
  ],
);

/** Modules of a wall plate from left to right. A key is an IfcSwitchingDevice: switch = TOGGLESWITCH, button = MOMENTARYSWITCH. */
export const plateModule = sqliteTable(
  "plate_module",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    elementId: text("element_id")
      .notNull()
      .references(() => element.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    kind: text("kind", { enum: MODULE_KINDS }).notNull(),
    name: text("name").notNull().default(""),
    keyKind: text("key_kind", { enum: ["switch", "button"] }),
    function: text("function").notNull().default(""),
    confirmed: bool("confirmed"),
  },
  (t) => [
    uniqueIndex("plate_module_position").on(t.elementId, t.position),
    check("plate_module_key", sql`(${t.kind} = 'key') = (${t.keyKind} is not null)`),
  ],
);

/** IfcRelFlowControlElements: which key turns on which light. */
export const keyControl = sqliteTable(
  "key_control",
  {
    moduleId: integer("module_id")
      .notNull()
      .references(() => plateModule.id, { onDelete: "cascade" }),
    lightId: text("light_id")
      .notNull()
      .references(() => element.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.moduleId, t.lightId] }), index("key_control_light").on(t.lightId)],
);

/** The sheet of an element, in the order written: names of the IFC property sets where there is one. */
export const property = sqliteTable(
  "property",
  {
    elementId: text("element_id")
      .notNull()
      .references(() => element.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    group: text("group").notNull(),
    name: text("name").notNull(),
    value: text("value").notNull(),
  },
  (t) => [primaryKey({ columns: [t.elementId, t.position] })],
);

/** What was changed in the app, newest last. before and after: every element it touched, so it can be undone. */
export const change = sqliteTable("change", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  at: date("at").notNull(),
  kind: text("kind", { enum: EDIT_KINDS }).notNull(),
  /** The one chosen; the others followed it. */
  elementId: text("element_id")
    .notNull()
    .references(() => element.id, { onDelete: "cascade" }),
  before: text("before", { mode: "json" }).$type<Record<string, ElementState>>().notNull(),
  after: text("after", { mode: "json" }).$type<Record<string, ElementState>>().notNull(),
  undoneAt: date("undone_at"),
});

/** Which Home Assistant entity an element, or one socket of a plate, is. A control moves it, readings only tell something. */
export const haLink = sqliteTable(
  "ha_link",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    elementId: text("element_id")
      .notNull()
      .references(() => element.id, { onDelete: "cascade" }),
    moduleId: integer("module_id").references(() => plateModule.id, { onDelete: "cascade" }),
    entityId: text("entity_id").notNull(),
    /** Id in Home Assistant's registry: the link survives when the entity is renamed there. */
    registryId: text("registry_id"),
    /** plugged: one of the things behind the same socket, such as on a power strip; each is commanded on its own. */
    role: text("role", { enum: ["control", "reading", "plugged"] }).notNull(),
    /** Chosen by a person, the same in every link of the entity; null: it depends on what is wired to it. */
    ask: text("ask", { enum: ASKING }),
  },
  (t) => [
    // in SQLite two nulls are different, so the element and the socket each need their own index
    uniqueIndex("ha_link_element_control").on(t.elementId).where(sql`${t.role} = 'control' and ${t.moduleId} is null`),
    uniqueIndex("ha_link_module_control").on(t.moduleId).where(sql`${t.role} = 'control'`),
    uniqueIndex("ha_link_element_entity").on(t.elementId, t.entityId).where(sql`${t.moduleId} is null`),
    uniqueIndex("ha_link_module_entity").on(t.moduleId, t.entityId),
  ],
);

/** Quick accesses, in the order chosen: a room, an object or one of its sockets, a scene of Home Assistant. */
export const shortcut = sqliteTable(
  "shortcut",
  {
    position: integer("position").primaryKey(),
    kind: text("kind", { enum: ["space", "element", "scene"] }).notNull(),
    spaceId: text("space_id").references(() => space.id, { onDelete: "cascade" }),
    elementId: text("element_id").references(() => element.id, { onDelete: "cascade" }),
    moduleId: integer("module_id").references(() => plateModule.id, { onDelete: "cascade" }),
    /** The scene, or one of the things behind a socket. */
    entityId: text("entity_id"),
    /** Id in Home Assistant's registry: it is found again when it is renamed there. */
    registryId: text("registry_id"),
    /** null: its own name, and the icon and shape of its kind. */
    name: text("name"),
    icon: text("icon"),
    shape: text("shape"),
  },
  (t) => [
    check(
      "shortcut_kind",
      sql`(${t.kind} = 'space') = (${t.spaceId} is not null) and (${t.kind} = 'element') = (${t.elementId} is not null) and (${t.kind} <> 'scene' or ${t.entityId} is not null) and (${t.kind} <> 'space' or ${t.entityId} is null) and (${t.moduleId} is null or ${t.kind} = 'element') and (${t.registryId} is null or ${t.entityId} is not null)`,
    ),
  ],
);

/** A browser somebody signed in from. This and the next two are about people, not the house: see PERSONAL in transfer.ts. */
export const session = sqliteTable("session", {
  /** Hash of the secret in the cookie. */
  id: text("id").primaryKey(),
  /** User in Home Assistant, as it was at the last check. */
  userId: text("user_id").notNull(),
  name: text("name").notNull(),
  admin: bool("admin").notNull(),
  /** Address of the app in that browser: Home Assistant knows the token by it. */
  app: text("app").notNull(),
  /** Its token of Home Assistant, sealed with the secret. */
  token: blob("token", { mode: "buffer" }).notNull(),
  checkedAt: date("checked_at").notNull(),
});
/** What somebody with an account in Home Assistant chose in the app. */
export const account = sqliteTable("account", {
  /** Id of the user in Home Assistant. */
  id: text("id").primaryKey(),
  /** The others may see in which room they are. */
  share: bool("share").notNull().default(false),
});
/** People of Home Assistant that only the editor shows: whoever is not here is shown. */
export const hiddenPerson = sqliteTable("hidden_person", {
  /** Their own id there, which stays the same when they are renamed. */
  id: text("id").primaryKey(),
});
/** Trackers of Home Assistant that follow somebody, besides those of their person there. */
export const accountDevice = sqliteTable(
  "account_device",
  {
    accountId: text("account_id").notNull(),
    entityId: text("entity_id").notNull(),
    /** Id in Home Assistant's registry: it is found again when it is renamed there. */
    registryId: text("registry_id"),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.entityId] })],
);
