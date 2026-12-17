/**
 * The shared template library: every built-in template and pack, in one
 * place, plus the packs Vistrel staff publish from Admin (library.ts turns
 * those rows into templates). Create, the editor, "add the whole pack" and AI
 * graphics all read templates from here, so a new pack shows up everywhere.
 *
 * Plain TypeScript, no server imports.
 */
import { SEASON_TEMPLATES } from "./season-templates";
import { PACKS, TEMPLATES, type Pack, type Shelf, type Template } from "./templates";

const builtIn = (id: string) => PACKS.find((p) => p.id === id)!;

/** Built-in packs, with when each one shows up on Create. */
export const PACK_LIST: Pack[] = [
  { ...builtIn("christmas"), include: ["christmas-eve", "advent"] },
  {
    id: "advent",
    short: "Advent",
    name: "Advent pack",
    season: { from: "11-10", to: "12-24" },
    blurb: "Four weeks of hope, peace, joy and love, from a soft dawn to candlelight.",
    include: ["advent"],
  },
  {
    id: "new-year",
    short: "New Year",
    name: "New Year pack",
    season: { from: "12-20", to: "01-25" },
    blurb: "A celebration, a fresh-start series and 21 days of prayer to open the year.",
  },
  {
    id: "lent",
    short: "Lent",
    name: "Lent pack",
    season: { easter: [56, 8] },
    blurb: "Ash Wednesday, forty days to the cross, and Wednesday soup suppers.",
  },
  { ...builtIn("easter"), include: ["easter"] },
  {
    id: "mothers-day",
    short: "Mother's Day",
    name: "Mother's Day pack",
    season: { from: "04-15", to: "05-15" },
    blurb: "Flowers, a gift for every mom and a photo booth, in blush and spring green.",
  },
  {
    id: "vbs",
    short: "VBS",
    name: "VBS pack",
    season: { from: "03-15", to: "07-31" },
    blurb: "Registration, a countdown, check-in arrows and a call for volunteers. Bright and fun.",
  },
  {
    id: "fathers-day",
    short: "Father's Day",
    name: "Father's Day pack",
    season: { from: "05-20", to: "06-22" },
    blurb: "A sunny Father's Day welcome, donuts with Dad and a cookout on the lawn.",
  },
  {
    id: "back-to-school",
    short: "Back to school",
    name: "Back to school pack",
    season: { from: "07-15", to: "09-15" },
    blurb: "Blessing of the backpacks, a school supply drive and a thank-you to teachers.",
  },
  {
    id: "fall",
    short: "Fall",
    name: "Fall pack",
    season: { from: "09-10", to: "11-05" },
    blurb: "A fall festival, trunk or treat and an autumn welcome.",
  },
  {
    id: "thanksgiving",
    short: "Thanksgiving",
    name: "Thanksgiving pack",
    season: { from: "10-25", to: "11-30" },
    blurb: "Give thanks, a community dinner and a food drive for the pantry.",
    include: ["thanksgiving"],
  },
  {
    id: "series",
    short: "Sermon series",
    name: "Sermon series starters",
    blurb: "Four series title looks in your own colours. Change the words and you're ready for Sunday.",
    include: ["sermon-series"],
  },
  {
    id: "welcome",
    short: "Welcome & wayfinding",
    name: "Welcome and wayfinding",
    blurb: "Help guests find their way: welcome, service times, arrows, next steps.",
    include: ["welcome-home", "service-times", "connect", "way-three", "way-hero", "way-split"],
  },
  {
    id: "baptism",
    short: "Baptism",
    name: "Baptism Sunday",
    blurb: "Invite people to take the step, then celebrate them by name.",
    include: ["baptism"],
  },
  {
    id: "giving",
    short: "Giving",
    name: "Giving",
    blurb: "Simple ways to give, and a thank-you that shows what giving did.",
    include: ["give-qr"],
  },
];

/** Every built-in template: the originals and the library packs. */
export const ALL_TEMPLATES: Template[] = [...TEMPLATES, ...SEASON_TEMPLATES];

export function findBuiltIn(id: string | null | undefined): Template | undefined {
  return ALL_TEMPLATES.find((t) => t.id === id);
}

/** The templates of one pack, in pack order, for a shelf. */
export function packTemplates(pack: Pack, templates: Template[], shelf?: Shelf): Template[] {
  const own = templates.filter((t) => t.pack === pack.id);
  const extra = (pack.include ?? []).map((id) => templates.find((t) => t.id === id)).filter((t): t is Template => !!t && t.pack !== pack.id);
  return [...own, ...extra].filter((t) => !shelf || t.shelves.includes(shelf));
}
