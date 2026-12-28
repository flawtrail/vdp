# How the encryption works

For anyone who wants to review it, or build another client. The code is in `src/shared`, and is the same
in the browser, on the server and in the command line tool.

It builds on established parts: the [age](https://age-encryption.org/v1) format with post-quantum hybrid
keys (ML-KEM-768 with X25519), Ed25519 signatures, and HKDF with SHA-256. How they are combined is our
own, and no one outside the project has reviewed that yet.

## Keys

| | Has |
|---|---|
| The company | A private key that decrypts reports (`AGE-SECRET-KEY-PQ-1…`) and one that signs (`FLAWTRAIL-SECRET-1…`) |
| The server | The company's public signing key (`flawtrail1…`, as `OWNER`). The public key that reports are encrypted to, signed by the company. Encrypted files |
| The reporter | One 160-bit secret, after the `#` in their link. Browsers never send that part to a server |

HKDF derives three keys from the reporter's secret. None of them reveals the secret or the other two. The
name of the box follows from `door`:

| | |
|---|---|
| `door` | Proves to the server that the reporter may open the box. The server stores a hash of it |
| `box` | The name of the conversation on the server: the first 80 bits of a hash of `door`. The server can see at once whether the two belong together, so no one can claim someone else's box or find out whether it exists |
| `identity` | Decrypts what is sent to the reporter. Stays in the browser |
| `hand` | Signs what the reporter writes. Stays in the browser |

## Messages

Every message is JSON, followed by its attachments:

```
"FTVDP1\n"   length (4 bytes)   { "letter": …, "files": [{ "name", "type", "size" }] }   the files
```

The sender signs it, puts the signature (64 bytes) in front, and encrypts both. The signature covers the
purpose, the box, the recipient's public key and the whole content:

```
"flawtrail-vdp/1 " purpose \0 box " " recipient \0 content
```

A reply therefore can't be presented as a report, moved to another box, or decrypted by its recipient and
encrypted again to someone else.

**Messages are numbered.** `n` counts what each side has written in the box, from 1. If a number is
missing, both sides are told that something was withheld or deleted. `seen` is the last message from the
other side that the sender had read. It places a reply after what it replies to, whatever the clocks say,
and reveals when a message that someone has read is gone. The latest messages can still be missing without
notice until someone has read them. Each message also has an `id`, so one that is delivered twice is shown
once, and the time that the page shows is the one that the sender signed. The plugin Letterbox shows when
a reporter's message reached the server, because their clock can say anything.

| Purpose | Signed by | Encrypted to |
|---|---|---|
| `report` | the reporter's new key | the company |
| `reply` | the same key | the company |
| `answer` | the company | the reporter |
| `copy` | the reporter | the reporter |
| `page`, `desk` | the company | no one: see below |

**The first report** says which key signed it, and which key replies should be encrypted to. The company
keeps both, and accepts nothing in that box that is signed by another key, and no second report. Anything
that can't be decrypted or doesn't match is set aside, and the next file is processed.

**The copy** lets reporters read what they wrote. It has the message, the names of the attachments, and
the company's public key **as it was that day**. Replies are checked against that key, so someone who takes
over the server later can't replace it and reply in the company's name.

## Sending a report

1. The browser asks for a challenge and does a proof of work (about 262,000 hashes, and more when the
   report is large, when many reports have arrived that day, or when the disk is filling up). It makes
   flooding expensive without a third-party CAPTCHA.
2. It encrypts the report to the company and a copy to the reporter, and sends both with
   `Authorization: Door <door>`. Proxies leave that header out of their logs.
3. The server assigns a number, and the browser shows the link.

The company downloads reports when it wants to. The server never contacts the company, so it doesn't need
to know where Flawtrail is.

## Requests from the company

Every request is signed. There is no password:

```
Authorization: Flawtrail <time> <24 random hex> <SHA-256 of the body> <signature>
```

The signature has the purpose `desk`. What it is about is one line with a space between each part, and the
content is the hash as it stands in the header:

```
<address of the page> <method> <path> <time> <24 random hex>
```

The time is ISO 8601 in UTC. The path begins with `/api/desk`. The server accepts each request once, and only
within five minutes.

| | |
|---|---|
| `GET /api/desk/status` | What is waiting, and which version of the page is published |
| `PUT /api/desk/page` | Publish the page |
| `GET /api/desk/page` | Get the published page back, exactly as it was sent |
| `POST /api/desk/preview` | See a page before it is published |
| `GET /api/desk/boxes/<box>/<id>` | Download a message |
| `DELETE /api/desk/boxes/<box>/<id>` | Confirm that it has been downloaded |
| `POST /api/desk/boxes/<box>` | Reply |
| `DELETE /api/desk/boxes/<box>` | Delete the conversation |

What is refused is answered with `{ "error", "message" }`: a short code, and an explanation.

**The page** is a message with the purpose `page`: `page.yaml`, the files next to it, `key.txt`, the address
and the time. It isn't encrypted, because all of it is public. The body is the signature and the content,
and the signature covers the address of the page where other messages have the box and the recipient. The
letter is

```
{ "v": 1, "address": "https://security.example.com", "at": "2026-12-28T09:00:00.000Z", "key": the text of key.txt }
```

`page.yaml` can be written as JSON, which is YAML too. The server refuses a page that isn't newer than what
it has, and one with a mistake in it (400 `page`, and the message says where).

`GET /api/desk/page` returns the same bytes, so a company that has lost its copy can get it back, check the
signature, and see that nothing has changed. The answer is 404 `missing` when nothing has been published, or
when the server reads the page from a folder.

**A preview** shows a page that isn't published yet. The body is the content only, **without the company's
signature on it**, because the server could publish a signed draft. The request is signed like every other,
but that signature has the purpose `desk`, so it can't be used to publish. The letter has one more field:

| `show` | The answer |
|---|---|
| `{ "page": "front", "language": "en" }`, or `policy` or `report` | That page as one HTML document |
| `{ "page": "data" }` | `{ "page": … }`: what `page.yaml` says, as JSON, without the default values |

The checks and the messages are the same as when a page is published. The server doesn't store or log the
draft. It makes up to four previews at a time (429 `limit`).

The document is at most 1.5 MB and needs nothing else. The CSS is in it, pictures and fonts are `data:`
addresses, there are no scripts, links lead nowhere, and the form can't be sent. If the files don't fit,
pictures are left out first, then the logo, then fonts. If the texts and the CSS alone are too large, the
answer is 413 `size`.

The answer comes from a server that may be compromised. Show the document in an `<iframe sandbox srcdoc>`, on
a page with the policy `default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:`, and
let someone read what `data` returned before you sign it.

Each time the company checks for reports, it also requests `/key.txt` and the form as an ordinary visitor,
compares the keys in them with its own, and compares the time of the page with the last one it published.

**key.txt** can be used with `age -R` as it is. It has a single key: `age` encrypts to every key in such a
file, so a file with two is refused. Two of its comments mean something:

```
# made <day>
# signed <signature in hex>
```

The signature has the purpose `page`, is about `key`, and its content is `<day> <public key>`.

## What the server knows

When something arrived, its size, which box it's in, its number, and whether the company has downloaded it.
IP addresses are kept in memory for an hour for the rate limits, and are never written to disk.

It doesn't know who anyone is, what a report is called, or how severe it is.

## If the server is compromised

An attacker **can't**

- decrypt what is stored there, or what was stored there before;
- reply in the company's name to anyone who has already sent a report;
- write to the company in a reporter's name;
- change what a message says, when it was written, or who it's for.

An attacker **can**

- **change the code that browsers get, and read what is written from then on.** Nothing that runs in a
  browser can protect against the server it came from. People who don't want to rely on it can encrypt
  their report with `age` and the company's public key, and check that key somewhere else. Publish the
  `flawtrail1…` line where people can find it, such as on your own website;
- show visitors another page or another key, or an older page that you signed yourself. The company notices
  when it checks as a visitor, unless the attacker makes sure to show the company the right one;
- withhold or delete what is there. A message in the middle of a conversation is missed, because messages
  are numbered. A whole report that never arrives, or the latest message, isn't. The server assigns the
  report numbers, so they prove nothing;
- see who visits, from then on;
- read the pages that you preview before you publish them, and show you something else in the preview.

## If a link is lost

Anyone who has the link can read the conversation and write in it. A lost link can't be recovered, because
no one else has it. The reporter can send the report again and say that it's the same one.

What someone is writing is kept in the tab's own storage until it is sent or the tab is closed. Attachments
aren't.
