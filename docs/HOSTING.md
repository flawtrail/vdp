# Hosting

The page is one container. Run it on its own: not next to Flawtrail, and not on a server that your other
systems trust. If someone breaks in there, they should find nothing but encrypted files.

## Create your keys

On your own computer, not on the server:

```sh
git clone https://github.com/flawtrail/vdp && cd vdp && pnpm install
pnpm desk setup https://security.example.com "Example"
```

`desk/keys.json` decrypts every report and signs every reply. Keep a backup in a safe place, such as a
password manager. If you lose it, you lose the reports, and no one can recover them.

The setup prints two settings, `ADDRESS` and `OWNER`. Neither is secret, and they are all the server gets.

## Docker

Point your domain (`security.example.com`) at the server, and open ports 80 and 443. On the server:

```sh
git clone https://github.com/flawtrail/vdp && cd vdp
cat > .env <<'END'
ADDRESS=security.example.com
OWNER=flawtrail1…
END
docker compose up -d --build
```

[Caddy](https://caddyserver.com) runs in front and gets the certificate. Then publish your page from your
own computer:

```sh
pnpm desk publish desk/page
```

## Behind your own proxy

Run only the container, and let your proxy handle HTTPS. The proxy has to:

- add `X-Forwarded-For`. Set `PROXIES` to the number of proxies in front. If that number is wrong, the
  rate limits apply either to everyone together or to no one;
- forward the `Authorization` header unchanged, and not ask for a password of its own;
- allow request bodies 5 MB larger than `max size` in [page.yaml](PAGE.md#form);
- give the page a host name of its own. It doesn't work under a path such as `example.com/security`.

If you want `https://example.com/.well-known/security.txt` to work too, redirect it to the same file here.

## The page in Git

Instead of publishing the page, you can put the folder with `page.yaml` and `key.txt` on the server and
set `PAGE` to it. The server reads it again when something changes. `pnpm desk setup` creates both files.

## Settings

| | Default | |
|---|---|---|
| `ADDRESS` | | The address of the page |
| `OWNER` | | Your public key. It begins with `flawtrail1` |
| `PORT` | 8080 | |
| `DATA` | `data` | Where the encrypted files are stored. `/data` in the container |
| `PAGE` | | A folder with `page.yaml` and `key.txt`, if you don't publish |
| `PROXIES` | 0 | The number of proxies in front |
| `LIMIT_HOUR` | 5 | New reports per IP address per hour. Reporters who already have a report can send four times as many messages |
| `LIMIT_DAY` | 200 | Above this many new reports per day, the proof of work gets harder. The page never stops accepting reports because of it |
| `LIMIT_WORK` | 18 | Difficulty of the proof of work that a browser does before it sends. Each step doubles it, and it rises to 24 by itself when needed |
| `LIMIT_UNREAD_DAYS` | 30 | Reports that haven't been downloaded are deleted after this, and the reporter is told |
| `LIMIT_QUIET_DAYS` | 365 | Conversations without activity are deleted after this |
| `LIMIT_DISK_MB` | 5000 | Maximum disk use. New reports are refused at 90 %, so that existing conversations can go on |

## Backups

There is little to lose on the server. Reports leave it when you download them, and you can publish the
page again. If you have lost your copy of the page, `pnpm desk pull <folder>` gets it back from the server.
`DATA` only has that page, which is public, the reports that are waiting and the replies that people
haven't read yet. The reports and replies are encrypted, so a copy is safe to store anywhere.

What you need a backup of is your keys.

## Logs

The server logs when a report arrived, its number and its size. No IP addresses, names or links. The Caddy
in `compose.yaml` doesn't log visitors either. A proxy of your own usually does: both its access log and
its error log contain IP addresses. Turn off both for this page if you promise people that they can be
anonymous. The secret part of a link never reaches the server, so it's in no log.

## Monitoring

`GET /health` returns 200. `pnpm desk fetch` downloads new reports.
