/** Somebody who lives in the house, as one viewer may see them. */
export interface Person {
  /** Entity in Home Assistant. */
  id: string;
  name: string;
  me: boolean;
  /** For the editor only, as an account of the system can be. */
  hidden: boolean;
  /** null: nobody knows. */
  home: boolean | null;
  /** Where in the house: a room, or only the Wi-Fi access point the phone uses. */
  near: { kind: "room"; space: string } | { kind: "wifi"; element: string } | null;
  /** What tells where they are; null for who may not know, or without an account. */
  devices: PersonDevice[] | null;
}
export interface PersonDevice {
  entity: string;
  name: string;
  /** Added in the app: the others belong to the person in Home Assistant. */
  added: boolean;
}

/** Whoever is signed in. */
export interface Account {
  name: string;
  /** May change the house; everybody else looks and commands. */
  admin: boolean;
  /** The others may see the room, not only whether at home. */
  share: boolean;
}
/** What the page of somebody knows about them and the others. */
export interface Self {
  /** null: nobody has to sign in. */
  account: Account | null;
  people: Person[];
}
