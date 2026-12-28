# Contributing

Thank you! Small changes can go straight to a pull request. For larger ones, please open an issue first,
so you don't spend time on something we can't merge.

```sh
pnpm install
pnpm dev nordlys      # a page to look at. It rebuilds when you change src
pnpm typecheck
pnpm test             # the protocol, the server and the scores: about ten seconds
pnpm test:browser     # a whole report in Chrome, from the form to the credit
```

`pnpm build` also writes `page.schema.json`. Commit it when you change `src/shared/page.ts`.

## Where things are

| | |
|---|---|
| `src/shared` | The protocol and what both sides need: encryption, signatures, messages, `page.yaml`, dates, CVSS |
| `src/server` | The server: a few routes and folders, no framework and no database |
| `src/browser` | The form, the private page and the CSS |
| `src/desk` | The command line tool for the company |
| `locales` | The page's own texts |

Buttons, fields, badges and colours come from `@flawtrail/design`, which lives in
[flawtrail/flawtrail](https://github.com/flawtrail/flawtrail/tree/main/packages/design). Change them there,
so that the app and this page stay alike. It is installed from a commit there. When you move to a newer
commit, look in `pnpm-lock.yaml`: the line with its `tarball` needs `path: /packages/design`, which pnpm
sometimes leaves out. The container doesn't build without it.

## What we look for

- **As little as possible.** People should be able to read all of it before they trust it. A new
  dependency needs a good reason.
- **No promises the company didn't make.** The page doesn't decide for them.
- **It works for everyone**: with a keyboard, on a phone, in dark mode, and without JavaScript for
  everything that is only read.
- **Usual words.** Policy, scope, severity, attachments. No invented terms.
- A change to the protocol comes with a change to [docs/PROTOCOL.md](docs/PROTOCOL.md) and a test that
  fails without it.

## Languages

Copy `locales/en.json` to a file named after your language's code, and translate the values. Leave
`{names}` and `[[brackets]]` as they are. `pnpm test` tells you if something is missing.

## License

Contributions are licensed under the [AGPL-3.0](LICENSE), like the rest.
