# Custom CSS

`look` in [page.yaml](PAGE.md#look) is enough for most companies. For the rest, put a `style.css` next to
it. It loads last, and the page's own rules are in [cascade layers][layer], so yours win without
`!important`.

```css
/* A font next to page.yaml */
@font-face { font-family: "Nordlys Sans"; src: url("/files/nordlys-sans.woff2"); font-weight: 400 800; }
:root { --sk-font-display: "Nordlys Sans"; --sk-font-sans: "Nordlys Sans"; }

.hero h1 { text-transform: lowercase; }
```

## Variables

| | |
|---|---|
| `--sk-bg`, `--sk-panel`, `--sk-hover` | Backgrounds: the page, panels, and rows under the pointer |
| `--sk-ink`, `--sk-ink-2`, `--sk-muted`, `--sk-faint` | Text, from strongest to weakest |
| `--sk-line`, `--sk-line-strong` | Lines and borders |
| `--sk-accent`, `--sk-accent-ink`, `--sk-accent-soft` | Your colour, text on it, and a light tint of it |
| `--sk-focus` | The ring around what has focus |
| `--sk-success`, `--sk-warning`, `--sk-danger`, `--sk-info` | Status colours. Each has a background, such as `--sk-success-soft` |
| `--sk-radius-sm`, `-md`, `-lg` | Corners |
| `--sk-font-sans`, `--sk-font-display`, `--sk-font-mono` | Fonts for text, headings and code |
| `--side`, `--wide` | The page's side margins and its width |

Dark mode has other values. Set them again in `@media (prefers-color-scheme: dark)`.

## Class names

These stay the same between versions.

| | |
|---|---|
| `body.page-front`, `.page-policy`, `.page-report`, `.page-private` | Which page it is. The last one is the reporter's private page |
| `.bar`, `.logo`, `.links`, `.footer` | The top and the bottom |
| `.hero`, `.times`, `.scope`, `.expect`, `.encryption` | The front page |
| `.policy`, `.contents` | The policy |
| `.form`, `.field`, `.drop`, `.files`, `.score` | The form |
| `.steps`, `.talk`, `.said`, `.me`, `.fact`, `.credit` | The private page |
| `.panel`, `.side`, `.messages` | Panels, the panel at the side, and announcements |
| `.sk-button`, `.sk-button-primary` | Buttons |
| `.sk-input`, `.sk-label`, `.sk-help`, `.sk-error`, `.sk-segmented` | Fields |
| `.sk-badge`, `.sk-severity`, `.sk-notice` | Badges, severity and notices |

Other names can change.

## Limits

The browser loads nothing from other addresses on this page, so fonts and images have to be next to
`page.yaml`. That's on purpose: CSS that someone has tampered with can't send what people write to
another server.

[layer]: https://developer.mozilla.org/en-US/docs/Web/CSS/@layer
