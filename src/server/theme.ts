// How the page looks: Flawtrail's own design, with the company's colour, corners and typeface.
import { type Look, lookCss, lookOf, menuClass } from "@flawtrail/design";
import type { Page } from "../shared/page.ts";

export const lookFor = ({ colour, tone, menu, corners, typeface }: Page["look"]): Look => lookOf({ accent: colour.toLowerCase(), tone, menu, corners, typeface });

/** What differs from the usual look, as a style sheet. It comes after the page's own. */
export const theme = (look: Page["look"]): string => lookCss(lookFor(look), { system: look.dark });
/** The class of the bar at the top. */
export const barClass = (look: Page["look"]): string => menuClass(lookFor(look).menu);
