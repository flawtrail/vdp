# Hosting

The page is one container. It should live by itself: not beside Flawtrail, and not on a server that
your other systems trust. If somebody breaks in there, they should find nothing but sealed envelopes.

## Keys first

On your own computer, not on the server:

```sh
git clone https://github.com/flawtrail/vdp && cd vdp && pnpm install
pnpm desk setup https://security.example.com "Example"
```

`desk/keys.json` opens every report and signs every answer. Keep a copy where you keep other things
that you can't lose. If it is gone, so are the reports, and nobody can help you.

The setup shows two lines, `ADDRESS` and `OWNER`. Neither is secret, and they are all that the server
gets.

## With Docker

Point the name (`security.example.com`) at the server, and open ports 80 and 443. On the server:

```sh
git clone https://github.com/flawtrail/vdp && cd vdp
cat > .env <<'END'
ADDRESS=security.example.com
OWNER=flawtrail1…
END
docker compose up -d --build
```

[Caddy](https://caddyserver.com) stands in front and gets the certificate. Then send your page from
your own computer:

```sh
pnpm desk publish desk/page
```

## Behind a proxy that you have

Run only the container, and let the proxy handle HTTPS. It has to:

- add `X-Forwarded-For`, and you tell the page how many proxies there are with `PROXIES`. If that
  number is wrong, the limits either stop everybody together or nobody at all;
- pass on the header `Authorization` as it is, and ask for no password of its own;
- let through bodies as large as `largest report` in [page.yaml](PAGE.md#the-form) and 5 MB more;
- have the name to itself. The page doesn't work below a path such as `example.com/security`.

If the page should also answer at `https://example.com/.well-known/security.txt`, send that address
on to the same file here.

## The page in Git

Instead of publishing it, you can put the folder with `page.yaml` and `key.txt` on the server and
name it in `PAGE`. The page reads it again when something changes. `pnpm desk setup` makes both files.

## Settings

| | | |
|---|---|---|
| `ADDRESS` | | Where people find the page |
| `OWNER` | | Your public key, which begins with `flawtrail1` |
| `PORT` | 8080 | |
| `DATA` | `data` | Where the envelopes lie. `/data` in the container |
| `PAGE` | | A folder with `page.yaml` and `key.txt`, if you don't publish |
| `PROXIES` | 0 | How many proxies stand in front |
| `LIMIT_HOUR` | 5 | New reports from one address in an hour. Those who have written already may write four times as many |
| `LIMIT_DAY` | 200 | From this many new reports in a day, each one costs the browser that sends it more. The page never shuts because of it |
| `LIMIT_WORK` | 18 | How hard the short calculation is that a browser does before it sends. One more doubles it, and it goes up to 24 by itself |
| `LIMIT_UNREAD_DAYS` | 30 | A report that nobody fetched is deleted after this, and whoever sent it is told |
| `LIMIT_QUIET_DAYS` | 365 | A conversation without news is deleted after this |
| `LIMIT_DISK_MB` | 5000 | All that may lie there. New reports are stopped at nine tenths, so that those who have written can go on |

## Backups

There is little to lose. Reports leave the server when you fetch them, and the page can be published
again. What lies in `DATA` is the envelopes that are still waiting, and the answers that people haven't
read yet. Everything in it is sealed, so a copy is safe to keep anywhere.

Your keys are what you need a backup of.

## What is in the logs

When a report came, its number and its size. No addresses, no names, no links. The Caddy in
`compose.yaml` keeps quiet about visitors too. A proxy of your own usually doesn't: both its access log
and its error log have the visitors' addresses in them, so turn off both for this page if you promise
people that they can be nobody. The link's secret part never reaches the server, so it is in no log.

## Is it up?

`GET /health` answers 200. `pnpm desk look` fetches what has come.
