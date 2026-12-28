// The company's side of the talk with the page. The plugin for Flawtrail does the same.
import { signature, Status, type Waiting } from "../shared/desk.ts";
import { type Attached, heading, type Message, pack, type Place, readLetter, type Report, send, type State, unpack } from "../shared/letters.ts";
import { PAGE_FILE, Publication, type Show, writeKey } from "../shared/publication.ts";
import { join } from "../shared/bytes.ts";
import { recipientOf } from "../shared/seal.ts";
import { ownerOfSecret, sign, SIGNATURE_BYTES, signedBy } from "../shared/sign.ts";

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
    throw new Error(said?.message ?? `The server returned ${res.status}.`);
  }
  status = async (): Promise<Status> => Status.parse(await (await this.#ask("GET", "/status")).json());
  fetch = async (w: Waiting): Promise<Uint8Array> => new Uint8Array(await (await this.#ask("GET", `/boxes/${w.box}/${w.id}`)).arrayBuffer());
  /** Checks who wrote it and opens it. `hand` is from the report, when this isn't it. */
  read = (sealed: Uint8Array, box: string, hand: string | null) => readLetter(sealed, box, this.#company.identity, hand);
  open = async (w: Waiting, hand: string | null) => this.read(await this.fetch(w), w.box, hand);
  /**
   * What is wrong with what visitors get, asked for as a visitor. A server that somebody has taken
   * over can still show us something else than the others, but then it has to try.
   */
  async problems(published: string | null, last: string | null): Promise<string[]> {
    const [key, form] = await Promise.all(["/key.txt", "/report"].map(async (path) => {
      const res = await fetch(this.#at + path).catch(() => null);
      return res?.ok ? res.text() : null;
    }));
    const recipient = await recipientOf(this.#company.identity);
    return [
      ...(key != null && key !== (await this.key()) ? ["The public key on the page isn't your current one."] : []),
      ...(form?.includes("age1") && !(form.includes(recipient) && form.includes(ownerOfSecret(this.#company.secret))) ? ["The form encrypts reports with a key that isn't yours."] : []),
      ...(last && (!published || published < last) ? ["The page on the server is older than the last one you published."] : []),
    ];
  }
  /** Tells the page that it is safely here, so it can go away there. */
  fetched = async (w: Waiting): Promise<void> => void (await this.#ask("DELETE", `/boxes/${w.box}/${w.id}`));
  remove = async (box: string): Promise<void> => void (await this.#ask("DELETE", `/boxes/${box}`));

  async #answer(to: Reporter, letter: Message | State, files: Attached[]): Promise<void> {
    await this.#ask("POST", `/boxes/${to.box}`, await send({ letter, files }, "answer", this.#company.secret, to.reply));
  }
  say = (to: Reporter, place: Place, from: string, text: string, files: Attached[] = []) => this.#answer(to, { ...heading(to.box, place), kind: "message", from, text }, files);
  tell = (to: Reporter, place: Place, what: Partial<Pick<State, "step" | "reason" | "score" | "next" | "publish">>) => this.#answer(to, { ...heading(to.box, place), kind: "state", ...what }, []);

  key = async (): Promise<string> => writeKey(this.#company.name, await recipientOf(this.#company.identity), this.#company.made, this.#company.secret);
  #parcel = async (at: string, yaml: string, beside: Attached[], show?: Show) =>
    pack({ letter: { v: 1, address: this.#company.address, at, key: await this.key(), ...(show ? { show } : {}) } as never, files: [{ name: PAGE_FILE, type: "text/yaml", data: new TextEncoder().encode(yaml) }, ...beside] });
  /** Sends the page and what lies beside it. */
  async publish(yaml: string, beside: Attached[]): Promise<string> {
    const { address, secret } = this.#company;
    const at = new Date().toISOString();
    const content = await this.#parcel(at, yaml, beside);
    await this.#ask("PUT", "/page", join(sign(secret, "page", address, content), content));
    return at;
  }
  /** The page as we published it last: page.yaml and the files beside it. The signature shows that it is ours, whatever the server says. */
  async published(): Promise<{ at: string; files: Attached[] }> {
    const { address, secret } = this.#company;
    const sent = new Uint8Array(await (await this.#ask("GET", "/page")).arrayBuffer());
    const [signature, content] = [sent.subarray(0, SIGNATURE_BYTES), sent.subarray(SIGNATURE_BYTES)];
    if (!signedBy(ownerOfSecret(secret), "page", address, content, signature)) throw new Error("The page on the server isn't signed with your key.");
    const { letter, files } = unpack(content);
    return { at: Publication.parse(letter).at, files };
  }
  /** How a page would look, as one HTML document, or what its page.yaml says, as JSON. It goes without our signature: the server could publish a draft that has one. */
  preview = async (yaml: string, beside: Attached[], show: Show): Promise<string> => (await this.#ask("POST", "/preview", await this.#parcel(new Date().toISOString(), yaml, beside, show))).text();
}
