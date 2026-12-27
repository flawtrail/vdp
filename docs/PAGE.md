# page.yaml

All that your page says, and how it looks, is in one file. Beside it lie your logo and other
pictures, and a [style sheet](STYLE.md) if you want one.

```yaml
name: Nordlys Energi
address: https://security.nordlys.example
```

That is enough for a page. Everything else is up to you, and what you leave out isn't on the page.
Mistakes are found before the page is changed, and are told with the line they are on. An editor
that knows YAML helps while you write, with this as the first line:

```yaml
# yaml-language-server: $schema=https://raw.githubusercontent.com/flawtrail/vdp/main/page.schema.json
```

`examples` has four pages to look at: a small one to begin with, and three invented companies.

## Texts

Each text is the same in every language, or one for each:

```yaml
team: security team
team: { en: security team, nb: sikkerhetsteamet }
```

A text can have `**bold**` words and `[links](https://example.com)`. HTML is shown as it is written.

## The company

| | |
|---|---|
| `name` | The company's name. |
| `address` | Where the page is. It has to be the same as `ADDRESS` on the server. |
| `languages` | `[en, nb]`. The first one is for people whose language isn't here. The page's own words come in English and Norwegian. In another language they are English until somebody [translates them](../CONTRIBUTING.md#languages). |
| `team` | Who answers. It stands at the bottom. |
| `reference` | What the numbers of reports begin with: `NE` for NE-2026-031. |
| `time zone` | Such as `Europe/Oslo`. It says when a day begins. |

## How it looks

```yaml
look:
  colour: "#0f3d36"
```

The rest follows from that colour, light and dark, and is moved until it can be read.

| `look` | |
|---|---|
| `colour` | Your colour, with quotation marks. |
| `second` | For small details. |
| `seal` | The wax on the envelope. |
| `top` | What is behind the title: `colour`, `white` or `picture`. |
| `picture` | The name of a picture beside this file, for `top: picture`. |
| `logo` | `logo.svg` is found by itself. |
| `name beside logo` | `false` if the name is a part of the logo. |
| `mark` | What is pressed into the wax: a picture in one colour on nothing. `mark.svg` is found by itself. Without one, it is the first letter of the name. |
| `headings`, `text` | `Inter`, `Manrope`, `Hanken Grotesk` or `IBM Plex Sans`. |
| `corners` | How round, in pixels: 0 to 24. |
| `dark` | `false` keeps the page light for everybody. |

`front.title` and `front.text` change the large words on the front page.

## What you promise

```yaml
promise:
  first answer: 3 working days
  news: 2 weeks
```

| `promise` | |
|---|---|
| `first answer` | How soon somebody answers: `24 hours`, `3 working days`, `7 days`, `2 weeks`, or one for each of `critical`, `high`, `medium` and `low`. |
| `news` | How often people hear from you after that. |
| `fixed` | How fast you fix it, for each severity. A time, or a text like `The next version`. |
| `reward` | What you pay. If you leave it out, the page says that you don't, so nobody wonders. |
| `more` | Other promises, each with `title` and `text`. |

With a promise, the page works out the date and tells people: "somebody answers by 7 January".
Working days leave out weekends, `days off` and the time you are away.

```yaml
days off: [01-01, 05-17, 12-25, 2027-03-26]   # every year, or once
```

## What people may test

```yaml
test:
  - what: portal.nordlys.example
    note: Make a test user with the postcode 0000.
  - what: Meters in people's homes
    note: They can turn off the power for somebody who needs it.
    allowed: false
```

## The rules

| `rules` | |
|---|---|
| `may`, `may not` | Lists. |
| `not counted` | What comes often and rarely hurts anybody. |
| `safe harbour` | What you promise those who follow the rules. Let a lawyer read it. |
| `telling others` | How long people wait before they write about it: `90 days`, or a text of your own. |
| `changed` | The day the rules last changed. |

## The form

| `form` | |
|---|---|
| `severity` | How people can say how bad it is: `[words, cvss 4.0, cvss 3.1]`, or some of them. They can always say that they aren't sure. |
| `ask` | Your own questions, up to ten. |
| `email` | `true` lets people leave an address for a note that there is an answer. |
| `largest report` | With its files, in megabytes. It is 25 if you don't say, and at most 200. |

```yaml
form:
  ask:
    - Which version did you test?
    - question: Did you see anybody's personal data?
      why: We have 72 hours to tell the authorities.
      answers: ["Yes", "No", I don't know]
```

`"Yes"` and `"No"` need quotation marks in YAML.

`contact` has `email` and `phone`: ways to reach you when the page isn't enough. Both are optional, and
both are in `security.txt` too.

## Messages

They stand at the top of the page while they last.

```yaml
messages:
  - kind: away
    from: 12-22
    until: 01-04            # every year. With 2026-12-22 it is once
  - kind: known
    text: We know about the TLS warning on status.nordlys.example. It is fixed on Tuesday.
    until: 2027-01-12
  - kind: closed
    from: 2027-02-01
    until: 2027-02-03
```

| `kind` | |
|---|---|
| `away` | Moves your deadlines, and tells people the new date. |
| `known` | Something that people don't have to report. |
| `closed` | The page takes no new reports. Answers still come through. |
| `news` | Anything else. |

In the text, `{end}` is the last day, and `{next answer}` the day you will answer by.

## Beside the file

`logo.svg`, `mark.svg` and `style.css` are found by themselves. Pictures are SVG, PNG, JPEG, WebP or
AVIF, and fonts WOFF2: 8 MB together. Nothing that runs is taken along, and scripts in an SVG don't
run.
