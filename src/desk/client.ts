// The company's side of the talk with the page. The plugin for Flawtrail does the same.
import { signature, Status, type Waiting } from "../shared/desk.ts";
import { type Attached, heading, type Message, pack, readLetter, type Report, send, type State } from "../shared/letters.ts";
import { PAGE_FILE, writeKey } from "../shared/publication.ts";
import { join } from "../shared/bytes.ts";
import { recipientOf } from "../shared/seal.ts";
import { sign } from "../shared/sign.ts";

export interface Company {
  address: string;
  name: string;
  /** Opens reports. */
  identity: string;
  /** Signs the page, the answers and each question. */
  secret: string;
  /** The day that the key was made. */
  made: string;
}
/** Whom an answer goes to. It was in their report. */
export type Reporter = Pick<Report, "reply" | "hand" | "box">;

export class Desk {
  #company: Company;
  #at: string;
  /** `at` is where the page really answers, when that isn't its address: when trying it out. */
  constructor(company: Company, at = company.address) {
    this.#company = company;
    this.#at = at;
  }
  async #ask(method: string, path: string, body: Uint8Array = new Uint8Array()): Promise<Response> {
    const { address, secret } = this.#company;
    const res = await fetch(`${this.#at}/api/desk${path}`, { method, headers: { authorization: signature(secret, address, method, `/api/desk${path}`, body), "content-type": "application/octet-stream" }, ...(method === "GET" ? {} : { body: body as BodyInit }), redirect: "error" });
    if (res.ok) return res;
    const said = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new Error(said?.message ?? `The page answered ${res.status}.`);
  }
  status = async (): Promise<Status> => Status.parse(await (await this.#ask("GET", "/status")).json());
  /** Fetches one, checks who wrote it and opens it. `hand` is from the report, when this isn't it. */
  async open(w: Waiting, hand: string | null) {
    const sealed = new Uint8Array(await (await this.#ask("GET", `/boxes/${w.box}/${w.id}`)).arrayBuffer());
    return readLetter(sealed, w.box, this.#company.identity, hand);
  }
  /** Tells the page that it is safely here, so it can go away there. */
  fetched = async (w: Waiting): Promise<void> => void (await this.#ask("DELETE", `/boxes/${w.box}/${w.id}`));
  remove = async (box: string): Promise<void> => void (await this.#ask("DELETE", `/boxes/${box}`));

  async #answer(to: Reporter, letter: Message | State, files: Attached[]): Promise<void> {
    await this.#ask("POST", `/boxes/${to.box}`, await send({ letter, files }, "answer", this.#company.secret, to.reply));
  }
  say = (to: Reporter, from: string, text: string, files: Attached[] = []) => this.#answer(to, { ...heading(to.box), kind: "message", from, text }, files);
  tell = (to: Reporter, what: Partial<Pick<State, "step" | "reason" | "score" | "next" | "publish">>) => this.#answer(to, { ...heading(to.box), kind: "state", ...what }, []);

  key = async (): Promise<string> => writeKey(this.#company.name, await recipientOf(this.#company.identity), this.#company.made, this.#company.secret);
  /** Sends the page and what lies beside it. */
  async publish(yaml: string, beside: Attached[]): Promise<void> {
    const { address, secret } = this.#company;
    const content = pack({ letter: { v: 1, address, at: new Date().toISOString(), key: await this.key() } as never, files: [{ name: PAGE_FILE, type: "text/yaml", data: new TextEncoder().encode(yaml) }, ...beside] });
    await this.#ask("PUT", "/page", join(sign(secret, "page", address, content), content));
  }
}
