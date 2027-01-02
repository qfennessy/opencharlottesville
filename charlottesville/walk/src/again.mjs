// A phone with a weak signal can lose a file on the way. again(get) asks for it again after the WAITS, and then gives up.
// With `keep`, for a file that the walk can do without for a while, it goes on asking every KEEP ms until the file is there.
// A file that is not on the server (an error with `gone`, or with a response of 400 to 499) is not asked for again.
const WAITS = [500, 1500, 4000], KEEP = 10000; // ms
const gone = e => e.gone || (e.response && e.response.status >= 400 && e.response.status < 500 && e.response.status !== 429);
export async function again(get, keep = false) {
  for (let n = 0; ; n++) {
    try {
      return await get();
    } catch (e) {
      if (gone(e) || (!keep && n >= WAITS.length)) throw e;
      await new Promise(done => setTimeout(done, WAITS[n] ?? KEEP));
    }
  }
}

// In a tunnel a phone gets neither the file nor an error, and a browser waits for minutes. So body(path) gives up once no byte of any file has come
// for QUIET seconds, and again() then asks anew. A file that only waits its turn on a slow line is left alone, for the others still come.
// Ticks are counted and not the time: while the computer is too busy to read what has come, none passes either.
const QUIET = 20, open = new Set();
let quiet = 0, clock = null;
function tick() {
  if (++quiet < QUIET) return;
  quiet = 0;
  for (const stop of open) stop.abort(new Error("the line has gone quiet"));
}
export async function body(path, get = fetch, second = 1000) {
  const stop = new AbortController();
  if (!open.size) quiet = 0, clock = setInterval(tick, second);
  open.add(stop);
  try {
    const res = await get(path, {signal: stop.signal}), parts = [];
    quiet = 0;
    if (!res.ok) throw Object.assign(new Error(path + " " + res.status), {gone: res.status < 500 && res.status !== 429});
    for (const from = res.body.getReader(); ;) {
      const {done, value} = await from.read();
      quiet = 0;
      if (done) return new Blob(parts).text();
      parts.push(value);
    }
  } finally {
    open.delete(stop);
    if (!open.size) clearInterval(clock);
  }
}
