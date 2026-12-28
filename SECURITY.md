# Security

**Please don't open a public issue.** On GitHub, go to the **Security** tab of this repository and
choose **Report a vulnerability**. Only the maintainers see it.

Include the commit, what an attacker needs, and steps to reproduce it on a page of your own.
`pnpm dev nordlys` starts one in a few seconds.

We read every report, tell you our assessment, fix it, and publish an advisory with the fix. We credit
you in it if you want. Please don't publish it before the fix is out, or before 90 days have passed.

## In scope

- reading a report or a reply without its key, from the server, its disk or in transit;
- making one side accept a message that isn't from the other: a reply that the company didn't write, or
  one from someone other than the reporter;
- finding out who sent a report, or that a certain report exists;
- running code in a reporter's browser, or on the company's computer through the command line tool;
- taking the page down with little effort.

[docs/PROTOCOL.md](docs/PROTOCOL.md) describes what a compromised server can do to later visitors. If you
know how to improve on that, we'd love to hear it.
