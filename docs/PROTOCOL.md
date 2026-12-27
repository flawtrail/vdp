# How the sealing works

For those who want to check it, or write another side to it. The code is in `src/shared`, and is
the same in the browser, on the server and at the desk.

It uses what others have made and checked: the [age](https://age-encryption.org/v1) format with its
keys against quantum computers (ML-KEM-768 together with X25519), Ed25519 for signatures, and HKDF
with SHA-256. What is our own is how they are put together, and nobody outside the project has gone
through that yet.

## Who has what

| | Has |
|---|---|
| The company | A secret that opens reports (`AGE-SECRET-KEY-PQ-1…`) and one that signs (`FLAWTRAIL-SECRET-1…`) |
| The server | The company's public key for signing (`flawtrail1…`, as `OWNER`). The key that reports are sealed with, signed by the company. Envelopes |
| Whoever reports | One secret of 160 bits, after the `#` in their link. Browsers don't send that part to anybody |

From the reporter's secret, HKDF makes three things, and none of them leads back to it or to the
others. The name of the box is made from the door:

| | |
|---|---|
| `door` | Shows the server that somebody may look in the box. The server keeps a hash of it |
| `box` | Names the place on the server: the first 80 bits of a hash of the door. The server sees at once whether the two belong together, so nobody can take a box that isn't theirs, or find out whether there is one |
| `identity` | Opens what is sealed for the reporter. Stays in the browser |
| `hand` | Signs what the reporter writes. Stays in the browser |

## A letter

Everything that is written is a letter in JSON with its files after it:

```
"FTVDP1\n"   length (4 bytes)   { "letter": …, "files": [{ "name", "type", "size" }] }   the files
```

The one who writes signs it, puts the signature (64 bytes) in front, and seals both. The signature
covers what the letter is for, the box, whom it is sealed for, and all of the content:

```
"flawtrail-vdp/1 " purpose \0 box " " recipient \0 content
```

So an answer can't be passed off as a report, be moved to somebody else's box, or be opened by the one
who got it and sealed again for another.

**Letters are numbered.** `n` in a letter counts what that side has written in that box, from 1. When a
number is missing, both sides say so: something was kept back or deleted on the way. `seen` is the last
letter from the other side that the writer had read. It puts an answer after what it answers, whatever
the clocks say, and shows when a letter that somebody has read is gone. The last letters can still be
missing before anybody has read them. Each letter has its own `id` too, so one that is shown twice is
still one, and the time that is shown is the one that the writer signed.

| Purpose | Signed by | Sealed for |
|---|---|---|
| `report` | the reporter's new key | the company |
| `reply` | the same key | the company |
| `answer` | the company | the reporter |
| `copy` | the reporter | the reporter |
| `page`, `desk` | the company | nobody: see below |

**The first report** says which key signed it and which key answers are sealed for. The company keeps
both, and takes nothing for that box that is signed by another, nor a second first report. What can't be
opened or doesn't fit is put aside, and the next envelope is looked at.

**The copy** is how reporters can read what they wrote. It has the letter, the names of the files, and
the company's public key **as it was that day**. Answers are checked against that one. So somebody who
takes over the server afterwards can't put another key there and answer in the company's name.

## Sending

1. The browser asks for a task, and does a short calculation (about 262,000 hashes, and more when
   the report is large, when many have come that day, or when the letterbox is filling up). It makes a
   flood expensive, and asks no other company who is human.
2. It seals the report for the company and a copy for the reporter, and sends both, with
   `Authorization: Door <door>`. Servers in front leave that header out of their logs.
3. The server gives it a number, and the browser shows the link.

The company fetches envelopes when it likes. Nothing goes from the server to the company by itself,
so the server doesn't need to know where Flawtrail is.

## What the company asks the server

Each question has a header, and there is no password:

```
Authorization: Flawtrail <time> <24 random hex> <SHA-256 of the body> <signature>
```

The signature has the purpose `desk`, and covers the address of the page, the method, the path, the
time, the random part and the hash. The server takes each one once, and only within five minutes.

| | |
|---|---|
| `GET /api/desk/status` | What is waiting, and which page is there |
| `PUT /api/desk/page` | A new page |
| `GET /api/desk/boxes/<box>/<id>` | An envelope |
| `DELETE /api/desk/boxes/<box>/<id>` | It has been fetched |
| `POST /api/desk/boxes/<box>` | An answer |
| `DELETE /api/desk/boxes/<box>` | The whole box |

**The page** is a letter with the purpose `page`: `page.yaml`, the files beside it, `key.txt`, the
address and the time. The server refuses one that isn't newer than what it has.

Each time the desk looks for reports, it also asks for `/key.txt` and the form as any visitor, compares
the keys in them with its own, and compares the time of the page with the last one it sent.

**key.txt** is a file that `age -R` reads as it is. A line in it has the company's signature.
There is one key in it: `age` seals for every key in such a file, so one with two is refused.

## What the server knows

When something came, how large it is, which box it lies in, its number, and whether the company has
fetched it. Which address it came from is in memory for an hour, for the limits, and is never written
down.

It doesn't know who anybody is, what a report is called, or how bad it is.

## What somebody can do who takes over the server

They **can't**

- open what lies there, or what came before;
- answer in the company's name to somebody who has reported already;
- write to the company in a reporter's name;
- change what a letter says, when it was written, or whom it is for.

They **can**

- **change the code that browsers get, and read what is written from then on.** Nothing that runs in
  a browser can protect against the server it came from. Those who don't want to trust it can seal
  their report with `age` and the company's key, and check that key somewhere else: publish the line
  `flawtrail1…` where people can find it, such as on your own website;
- show visitors another page or another key, or an older page that you signed yourself. The desk sees
  it when it asks as a visitor, unless whoever did it takes care to show the desk the right one;
- keep back or delete what is there. A letter in the middle of a conversation is missed, because letters
  are numbered. A whole report that never arrives, or the last letter, isn't. The numbers of reports come
  from the server, so they prove nothing;
- see who visits, from then on.

## What a lost link means

Whoever has the link can read the conversation and write in it. Whoever loses it can't get it back:
nobody else has it. They can send the report again and say that it is the same.

What somebody is writing stays in the window's own storage until it is sent or the window is closed.
Files don't.
