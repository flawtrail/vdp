# A style sheet of your own

`look` in [page.yaml](PAGE.md#how-it-looks) is enough for most. For the rest, put a `style.css`
beside it. It comes last, and the page's own rules lie in a [cascade layer][layer], so whatever you
write wins without `!important`.

```css
/* fonts beside page.yaml */
@font-face { font-family: "Nordlys Sans"; src: url("/files/nordlys-sans.woff2"); font-weight: 400 800; }
:root { --head: "Nordlys Sans"; --text: "Nordlys Sans"; }

.hero h1 { text-transform: lowercase; }
```

## Values

| | |
|---|---|
| `--brand`, `--on`, `--on-soft`, `--edge` | The top: behind, words, quieter words, lines |
| `--bg`, `--card`, `--tint` | Behind the page, the boxes at the side, and boxes that stand out |
| `--ink`, `--soft` | Words, and quieter words |
| `--line`, `--edges` | Lines, and what is around a field |
| `--go`, `--go-ink` | Buttons and what is chosen, and the words on them |
| `--second` | Small details |
| `--yes`, `--no` | "Yes, please" and "Not this" |
| `--wax`, `--pressed`, `--paper`, `--flap` | The seal, the mark in it, and the envelope |
| `--radius`, `--side` | Corners, and the space at the sides of the page |
| `--head`, `--text`, `--head-weight` | Fonts |

In the dark they have other values. Set them again in `@media (prefers-color-scheme: dark)`.

## Names

These stay the same between versions.

| | |
|---|---|
| `body.page-front`, `.page-rules`, `.page-report`, `.page-r` | Which page it is. The last one is the private page |
| `.top`, `.logo`, `.hero`, `.title`, `.envelope`, `.seal` | The top |
| `.button`, `.button.second`, `.button.small` | Buttons |
| `.notice.away`, `.known`, `.closed`, `.news` | Messages |
| `.promise`, `.test`, `.times`, `.sealed`, `.rules` | Parts of the front page and the rules |
| `.form`, `.label`, `.hint`, `.error`, `.choice`, `.drop`, `.files`, `.score` | The form |
| `.steps`, `.talk`, `.said`, `.me`, `.fact`, `.box` | The private page |
| `.severity.critical`, `.high`, `.medium`, `.low` | How bad it is |
| `.footer` | The bottom |

Other names can change.

## What it can't do

The browser fetches nothing from other addresses for this page, so fonts and pictures have to lie
beside `page.yaml`. That is on purpose: a style sheet that somebody has changed can't send what
people write to anybody else.

[layer]: https://developer.mozilla.org/en-US/docs/Web/CSS/@layer
