<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/banner-dark.png">
  <img src=".github/banner-light.png" alt="Flawtrail: sealed reports from anyone. A page that says Found a hole? Tell us, and we fix it, and an envelope with a wax seal">
</picture>

# Flawtrail VDP

A public page where anybody can tell your company about a security hole. They need no account, and
they don't have to say who they are. The report is sealed in their browser, so the page can't read
it, and neither can anybody who breaks into the page.

![The front page of an invented power company](docs/pictures/front.png)

It is a small server of its own: one container, one folder for the sealed envelopes, no database.
The company's side has the keys. That will be a plugin for [Flawtrail](https://flawtrail.com), and
until then there is a small desk for the terminal.

**This is version 0.1, and nobody outside the project has gone through the sealing yet.** Try it out,
but don't let real reports depend on it before that has happened.

## What it does

- **Your page, your words.** One file, `page.yaml`: what you promise, what people may test, the
  rules, your own questions, colours, logo, and a style sheet of your own if you like. Nothing is
  promised that you haven't written. [All that can be in it](docs/PAGE.md).
- **Severity in plain words or with CVSS.** Both 4.0 and 3.1, asked as questions that somebody who
  has never seen CVSS can answer. You choose which.
- **A private page for whoever reports.** They get a link when they send, and read your answers
  there. The link is also the key: only they have it.
- **Messages at the top.** Holidays that move your deadlines, holes you know about, or a pause.
- **Several languages.** English and Norwegian come with it, and your own texts can be in any.
- `security.txt`, a key for those who would rather use [age](https://age-encryption.org) in their
  own terminal, and dark mode.

## Try it

You need [Node.js](https://nodejs.org) 24 and [pnpm](https://pnpm.io).

```sh
pnpm install
pnpm dev nordlys     # or kelpie, or havdal: three invented companies
```

It shows where the page is, and how to read what you send there.

## Use it

```sh
pnpm desk setup https://security.example.com "Example"
```

This makes your keys, and a page to begin with. It also shows the two lines that the server needs.
[Hosting](docs/HOSTING.md) has the rest: where to put it, certificates, limits and backups.

## What the sealing does, and what it can't do

Somebody who gets into the server finds envelopes that they can't open. They can't answer in your
name, or write to you in the name of whoever reported. If they keep a letter back in the middle of a
conversation, both sides are told.

But they could change the code that the server gives to browsers, and then read what people write
**from then on**. That is true of every page that seals something in the browser. For those who
don't want to trust it, the page has your key, and [age](https://age-encryption.org) seals a report
in their own terminal. [How it works](docs/PROTOCOL.md) says more, and what the server does know.

## More

- [page.yaml](docs/PAGE.md), all that can be on your page
- [A style sheet of your own](docs/STYLE.md)
- [Hosting](docs/HOSTING.md)
- [How the sealing works](docs/PROTOCOL.md)
- [Changes](CHANGELOG.md), [helping out](CONTRIBUTING.md) and [telling us about a hole](SECURITY.md)

[AGPL-3.0](LICENSE). What you write on your page is yours.
