// Pure nav data and merging (no imports, so `node --test web/lib/navMerge.test.ts` can load it).
// web/lib/nav.ts combines CORE_NAV with the instance's plug entries.

export type NavItem =
  | { kind: "section"; label: string }
  | { kind: "link"; href: string; label: string; icon: string; area?: string };

/** A plug's nav entry, from its plug.yaml (written into web/lib/instance.generated.ts by scripts/link_instance.py). */
export type PlugNav = { href: string; label: string; icon: string; area?: string; section: string; sectionBefore?: string };

// Logbook Color groups (DESIGN.md → Layout). `area` colours the icon with that life area's mark.
export const CORE_NAV: NavItem[] = [
  { kind: "section", label: "Today" },
  { kind: "link", href: "/week",    label: "This week",        icon: "home" },
  { kind: "link", href: "/habits",  label: "Habits",           icon: "habits",  area: "habit" },
  { kind: "link", href: "/checkin", label: "Check-in",         icon: "checkin", area: "check" },
  { kind: "link", href: "/capture", label: "Capture",          icon: "inbox",   area: "check" },
  { kind: "link", href: "/secretary", label: "Secretary",      icon: "secretary", area: "plan" },
  { kind: "section", label: "Track" },
  { kind: "link", href: "/goals",   label: "Goals",            icon: "goals" },
  { kind: "link", href: "/fitness", label: "Fitness",          icon: "fitness", area: "run" },
  { kind: "link", href: "/reading", label: "Reading",          icon: "reading", area: "read" },
  { kind: "link", href: "/film",    label: "Film",             icon: "film",    area: "film" },
  { kind: "link", href: "/progeny", label: "Progeny",          icon: "progeny" },
  { kind: "section", label: "Degenerates Corner" },
  { kind: "link", href: "/cfb",     label: "College Football", icon: "cfb",     area: "edge" },
  { kind: "link", href: "/nba",     label: "NBA",              icon: "nba",     area: "edge" },
  { kind: "link", href: "/nhl",     label: "NHL",              icon: "nhl",     area: "edge" },
  { kind: "section", label: "Play" },
  { kind: "link", href: "/music",   label: "Music",            icon: "music" },
  { kind: "link", href: "/kglw",    label: "King Gizzard",     icon: "kglw" },
  { kind: "link", href: "/sports",  label: "Sports",           icon: "sports" },
];

/** Shared by the sidebar, top bar and phone nav so "active" means the same thing. */
export function isActive(path: string, href: string): boolean {
  return path === href || path.startsWith(href + "/");
}

/**
 * Add plug entries to the core nav. An entry whose section exists joins the end of that section; otherwise a new
 * section is created, before the section named `sectionBefore` if there is one, else at the end. Plug order is kept.
 */
export function mergeNav(core: NavItem[], plugs: PlugNav[]): NavItem[] {
  const nav = [...core];
  const sectionEnd = (label: string): number => {
    const start = nav.findIndex((i) => i.kind === "section" && i.label === label);
    if (start < 0) return -1;
    let end = start + 1;
    while (end < nav.length && nav[end].kind !== "section") end++;
    return end;
  };
  for (const p of plugs) {
    const link: NavItem = { kind: "link", href: p.href, label: p.label, icon: p.icon, ...(p.area ? { area: p.area } : {}) };
    const end = sectionEnd(p.section);
    if (end >= 0) {
      nav.splice(end, 0, link);
      continue;
    }
    const before = p.sectionBefore ? nav.findIndex((i) => i.kind === "section" && i.label === p.sectionBefore) : -1;
    const at = before >= 0 ? before : nav.length;
    nav.splice(at, 0, { kind: "section", label: p.section }, link);
  }
  return nav;
}
