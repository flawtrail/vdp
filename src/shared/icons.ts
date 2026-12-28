// The icons, drawn by the server and in the browser alike.
export const ICONS = {
  calendar: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 10h18M8 2.5v4M16 2.5v4",
  check: "m5 12.5 4.5 4.5L19 7.5",
  close: "M6 6l12 12M18 6 6 18",
  copy: "M9 9h11v11H9zM15 5V4H4v11h1",
  download: "M12 3v12M7 11l5 5 5-5M4 20h16",
  file: "M6 3h8l5 5v13H6zM14 3v5h5M9.5 13h6M9.5 17h6",
  image: "M4 4h16v16H4zM4 16.5l4.5-4.5 7.5 7.5M14 14.5l2.5-2.5 3.5 3.5M9 8.2v.1",
  lock: "M5 11h14v10H5zM8 11V7.5a4 4 0 0 1 8 0V11",
  news: "M4 9v6h3l7 4V5L7 9zM18 9.5a4 4 0 0 1 0 5",
  pause: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM10 9v6M14 9v6",
  pencil: "M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17zM14 7.5l3 3",
  send: "M21 3 3 10l7.2 3.8L14 21zM21 3 10.2 13.8",
  warning: "M12 4 2.8 20h18.4zM12 10v4.5M12 17.4v.1",
} as const;
export type IconName = keyof typeof ICONS;
export const iconAttributes = (size: number) => ({ class: "icon", width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" });
