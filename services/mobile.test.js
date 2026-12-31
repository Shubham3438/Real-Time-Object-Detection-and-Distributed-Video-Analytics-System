const test = require("node:test");
const assert = require("node:assert/strict");
const { PhoneAccess } = require("./mobile");
const create = () => new PhoneAccess("https://scanner.example");
test("a used or replaced invite cannot connect a second device", async () => {
  const host = create();
  host.open();
  const original = host.invite.key;
  host.open();
  assert.equal(host.redeem(original), null);
  const link = host.invite.key;
  const a = host.redeem(link);
  assert.ok(a);
  assert.equal(host.redeem(link), null);
  host.open();
  const b = host.redeem(host.invite.key);
  assert.notEqual(a, b);
  assert.equal((await host.info()).paired, 2);
  host.stop();
  assert.equal(host.sessions.size, 0);
  assert.equal((await host.info()).status, "off");
});
test("expiry closes the relay when nobody is left", () => {
  const host = create();
  host.open();
  const old = host.invite.key;
  host.invite.expires = Date.now() - 1;
  assert.equal(host.redeem(old), null);
  assert.equal(host.origin, "");
  host.open();
  const user = host.redeem(host.invite.key);
  host.sessions.get(user).expiry = Date.now() - 1;
  host.prune();
  assert.equal(host.sessions.size, 0);
  assert.equal(host.origin, "");
});
test("QR encodes a high-entropy fragment and proxy must use HTTPS", async () => {
  assert.throws(() => new PhoneAccess("http://scanner.example"));
  const host = create();
  host.open();
  const { qr, link } = await host.info();
  assert.match(qr, /^data:image\/png;base64,/);
  assert.match(link, /^https:\/\/scanner\.example\/#join=[a-zA-Z0-9_-]{43}$/);
});
test("connector waits for registration and invalidates invitations on exit", async (t) => {
  const { EventEmitter } = require("node:events");
  const { PassThrough } = require("node:stream");
  const child = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: () => {},
  });
  t.mock.method(require("node:child_process"), "spawn", (name, args) => {
    assert.equal(name, "cloudflared");
    assert.equal(args.at(-1), "http://127.0.0.1:3002");
    return child;
  });
  delete require.cache[require.resolve("./mobile")];
  const manager = new (require("./mobile").PhoneAccess)("");
  manager.open();
  child.stderr.write("INF | https://one-use-demo.trycloudflare.com |\n");
  assert.equal((await manager.info()).status, "starting");
  child.stderr.write("INF Registered tunnel connection connIndex=0\n");
  assert.equal(manager.origin, "https://one-use-demo.trycloudflare.com");
  assert.ok(manager.invite.key);
  child.emit("exit", 1);
  assert.equal(manager.origin, "");
  assert.equal(manager.invite, null);
  assert.ok(manager.error);
});
