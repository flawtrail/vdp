# Helping out

Thank you! Small things can go straight to a pull request. For larger ones, open an issue first, so
that nobody does work that ends up unused.

```sh
pnpm install
pnpm dev nordlys      # a page to look at, that starts again when the server's code changes
pnpm typecheck
pnpm test             # the protocol, the server and the scores: about ten seconds
pnpm test:browser     # a whole trip in Chrome, from the form to the thanks
```

`pnpm build` makes the browser's code and `page.schema.json`. Take the schema along when you change
`src/shared/page.ts`.

## Where things are

| | |
|---|---|
| `src/shared` | The protocol, and what both sides need: seals, signatures, letters, `page.yaml`, dates, CVSS |
| `src/server` | The server: a few routes and folders, no framework and no database |
| `src/browser` | The form, the private page and the style sheet |
| `src/desk` | The company's side in the terminal |
| `locales` | The page's own words |

## What we look for

- **As little as possible.** People should be able to read all of it before they trust it. A new
  dependency needs a good reason.
- **Nothing promised that the company didn't write.** The page doesn't decide for them.
- **It works for everybody**: with a keyboard, on a phone, in the dark, and without JavaScript as far
  as reading goes.
- A change to the protocol comes with a change to [docs/PROTOCOL.md](docs/PROTOCOL.md) and a test that
  fails without it.

## Languages

Copy `locales/en.json` to a file with your language's code, and translate the right side of each line.
Leave `{names}` and `[[brackets]]` as they are. `pnpm test` says if something is missing.

## Licence

What you send is under the [AGPL-3.0](LICENSE), like the rest.
