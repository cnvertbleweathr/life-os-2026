// The site's nav: the core menu plus the instance's plug entries (see web/lib/navMerge.ts).
import { CORE_NAV, mergeNav, type NavItem } from "./navMerge";
import { PLUG_NAV } from "./instance.generated";

export { isActive, type NavItem, type PlugNav } from "./navMerge";
export const NAV: NavItem[] = mergeNav(CORE_NAV, PLUG_NAV);
