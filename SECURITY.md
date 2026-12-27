# Security

This page exists so that people can tell others about security holes. If you find one in the page
itself, please tell us the same way that we would like others to be told: quietly, and first.

**Please don't open a public issue.** On GitHub, go to the **Security** tab of this repository and
choose **Report a vulnerability**. Only the maintainers see what you write there.

It helps to have the commit, what an attacker needs, and steps that show it on a page of your own.
`pnpm dev nordlys` starts one in a few seconds.

We read every report, tell you what we think, fix it, and publish an advisory with the fix. You are
named in it if you like. Please don't write about it before the fix is out, or before 90 days have
passed.

## What counts

- reading a report or an answer without its key, from the server, its disk or on the way;
- making the other side believe a message that they shouldn't: an answer that the company didn't
  write, or one from somebody else than whoever reported;
- finding out who reported, or that a certain box exists;
- running code in the browser of somebody who reports, or at the company's desk;
- taking the page down with little effort.

What a taken-over server can do to visitors who come later is described in
[docs/PROTOCOL.md](docs/PROTOCOL.md). If you know a way to make that better, we would love to hear it.
