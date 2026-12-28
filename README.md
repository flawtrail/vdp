<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/banner-dark.png">
  <img src=".github/banner-light.png" alt="Flawtrail: security reports from anyone. A page that says Found a vulnerability? Report it, next to response times by severity">
</picture>

# Flawtrail VDP

A public page where anyone can report a vulnerability to your company. They don't need an account, and
they can stay anonymous. Reports are encrypted in their browser, so the server can't read them, and
neither can anyone who breaks into it.

![The front page of an invented power company](docs/pictures/front.png)

It's a small server of its own: one container and one folder of encrypted files, no database. Your
company has the keys. The plugin [Letterbox](https://flawtrail.com/plugins/letterbox) brings the reports
into [Flawtrail](https://flawtrail.com), and you reply from there. There is a command line tool too.

**This is version 0.1, and no one outside the project has reviewed the encryption yet.** Try it out,
but don't use it for real reports before that has happened.

## Features

- **Your policy and your look.** One file, `page.yaml`, has your policy, scope, response times, questions,
  colour and logo, and you can add your own CSS. The page promises nothing that you haven't written.
  [Everything you can set](docs/PAGE.md).
- **Severity as a level or with CVSS.** Both 4.0 and 3.1, asked as questions that make sense if you've
  never used CVSS. You choose which to offer.
- **A private page for each report.** Reporters get a link when they send, and read your replies there.
  The link contains the key, so only they have it.
- **Announcements.** Holidays that move your response dates, known issues, or a pause.
- **Several languages.** The page comes in English and Norwegian, and your own texts can be in any language.
- `security.txt`, a public key for people who prefer to encrypt with [age](https://age-encryption.org)
  themselves, and dark mode.

## Try it

You need [Node.js](https://nodejs.org) 24 and [pnpm](https://pnpm.io).

```sh
pnpm install
pnpm dev nordlys     # or kelpie, or havdal: three invented companies
```

It prints the address of the page, and how to read the reports you send there.

## Use it

```sh
pnpm desk setup https://security.example.com "Example"
```

This creates your keys and a page to start from. It also prints the two settings that the server needs.
[Hosting](docs/HOSTING.md) covers the rest: where to run it, certificates, limits and backups.

## What the encryption protects against

Someone who breaks into the server finds files they can't decrypt. They can't reply in your name, or
write to you in a reporter's name. If they remove a message in the middle of a conversation, both sides
get a warning.

They could, however, change the code that the server sends to browsers, and read what people write
**from then on**. That's true of every page that encrypts in the browser. People who don't want to rely
on it can use your public key and encrypt the report themselves with [age](https://age-encryption.org).
[How the encryption works](docs/PROTOCOL.md) has the details, and lists what the server does know.

## Documentation

- [The short guide](https://flawtrail.com/docs/vdp), and [what it looks like](https://flawtrail.com/vdp)
- [page.yaml](docs/PAGE.md): everything you can set
- [Custom CSS](docs/STYLE.md)
- [Hosting](docs/HOSTING.md)
- [How the encryption works](docs/PROTOCOL.md)
- [Changelog](CHANGELOG.md), [contributing](CONTRIBUTING.md) and [reporting a vulnerability in this project](SECURITY.md)

## License

[AGPL-3.0](LICENSE). What you write on your page is yours.
