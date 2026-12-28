# page.yaml

One file has everything your page says, and how it looks. Your logo and other images go next to it, and
your [CSS](STYLE.md) if you want to add some.

```yaml
name: Nordlys Energi
address: https://security.nordlys.example
```

That's enough for a page. Everything else is optional, and what you leave out isn't on the page.
Mistakes are found before the page changes, and the message says which line they are on. An editor with
YAML support can help while you write. Add this as the first line:

```yaml
# yaml-language-server: $schema=https://raw.githubusercontent.com/flawtrail/vdp/main/page.schema.json
```

`examples` has four pages to look at: a small one to start from, and three invented companies.

## Texts

Every text is either the same in all languages, or one for each:

```yaml
team: security team
team: { en: security team, nb: sikkerhetsteamet }
```

A text can have `**bold**` words and `[links](https://example.com)`. HTML is shown as plain text.

## Company

| | |
|---|---|
| `name` | Your company's name. |
| `address` | The address of the page. It has to match `ADDRESS` on the server. |
| `languages` | Such as `[en, nb]`. Visitors whose language isn't listed get the first one. The page's own texts come in English and Norwegian. In other languages they are English until someone [translates them](../CONTRIBUTING.md#languages). |
| `team` | Who handles the reports. Shown at the bottom. |
| `reference` | The prefix for report numbers: `NE` for NE-2026-031. |
| `time zone` | Such as `Europe/Oslo`. It decides when a day begins. |
| `front` | `title` and `text` replace the headline and the text on the front page. |
| `contact` | `email` and `phone`, for when the page isn't enough. Both are also added to `security.txt`. |

## Look

```yaml
look:
  colour: "#0f5c4d"
  menu: colour
```

Buttons, links and tints follow from the colour, in light and dark mode, and are adjusted until they are
readable. The choices are the same as in Flawtrail under *Settings, Appearance*.

| `look` | |
|---|---|
| `colour` | Your colour, in quotation marks. |
| `tone` | The greys: `cool`, `neutral`, `warm` or `tinted`. |
| `menu` | The bar at the top: `light`, `dark` or `colour`. |
| `corners` | `sharp`, `standard` or `round`. |
| `typeface` | `Inter`, `Schibsted Grotesk`, `IBM Plex Sans`, `Source Sans 3`, `Manrope`, `Hanken Grotesk`, `Source Serif 4` or `Lora`. If you leave it out, text is Inter and headings are Manrope. |
| `logo` | The file name of your logo. `logo.svg` is found automatically. |
| `name beside logo` | `false` if your logo already contains the name. |
| `dark` | `false` keeps the page light for everyone. |

## Response times

```yaml
response:
  first: 3 working days
  updates: 2 weeks
```

| `response` | |
|---|---|
| `first` | Time to first response: `24 hours`, `3 working days`, `7 days`, `2 weeks`, or one for each of `critical`, `high`, `medium` and `low`. |
| `updates` | How often the reporter hears from you after that. |
| `fixed` | Time to fix, for each severity. A time, or a text like `Next release`. |

The page works out the date for each report and shows it: "We'll respond by 7 January." Working days
leave out weekends, `holidays` and the time you're away.

```yaml
holidays: [01-01, 05-17, 12-25, 2027-03-26]   # every year, or once
```

## Rewards and commitments

| | |
|---|---|
| `reward` | What you pay. If you leave it out, the page says that you don't pay for reports. |
| `commitments` | Anything else you promise, each with `title` and `text`. |

## Scope

```yaml
scope:
  - asset: portal.nordlys.example
    note: Sign up with the postcode 0000 to get a test user.
  - asset: Smart meters
    note: They can cut the power to people who depend on it.
    in scope: false
```

## Policy

| `policy` | |
|---|---|
| `allowed`, `not allowed` | Lists. |
| `not accepted` | Reports you often get that are rarely a real risk. |
| `safe harbour` | What you promise people who follow the policy. Have a lawyer read it. |
| `disclosure` | How long people wait before they publish: `90 days`, or a text of your own. |
| `updated` | The date you last changed the policy. |

## Form

| `form` | |
|---|---|
| `severity` | How people can rate the severity: `[level, cvss 4.0, cvss 3.1]`, or some of them. They can always choose *Not sure*. |
| `questions` | Your own questions, up to ten. |
| `email` | `true` lets people leave an email address. The page tells them that you use it to let them know when you reply, and you have to send that email yourself. |
| `max size` | The limit for a report with its attachments, in MB. The default is 25, and the most is 200. |

```yaml
form:
  questions:
    - Which version did you test?
    - question: Did you see anyone's personal data?
      help: We have 72 hours to notify the authorities.
      options: ["Yes", "No", Not sure]
```

`"Yes"` and `"No"` need quotation marks in YAML.

## Announcements

They are shown at the top of the page while they last.

```yaml
messages:
  - kind: away
    from: 12-22
    until: 01-04            # every year. With 2026-12-22 it's only once
  - kind: known
    text: We know about the TLS warning on status.nordlys.example and will fix it on Tuesday.
    until: 2027-01-12
  - kind: closed
    from: 2027-02-01
    until: 2027-02-03
```

| `kind` | |
|---|---|
| `away` | Moves your response dates, and tells people the new one. |
| `known` | An issue that people don't need to report. |
| `closed` | The page doesn't accept new reports. Replies still work. |
| `news` | Anything else. |

In the text, `{end}` is the last day, and `{response date}` the date you'll respond by.

## Files next to page.yaml

`logo.svg` and `style.css` are found automatically. Images can be SVG, PNG, JPEG, WebP or AVIF, and fonts
WOFF2, up to 8 MB in total. Scripts aren't published, and scripts inside an SVG don't run.
