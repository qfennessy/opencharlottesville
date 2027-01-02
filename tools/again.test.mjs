// A file that hangs on the way (charlottesville/walk/src/again.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import {again, body} from "../charlottesville/walk/src/again.mjs";

const SECOND = 5, later = ms => new Promise(r => setTimeout(r, ms));
/** An answer that comes in so many pieces, one each `every` ms. */
const answer = (pieces, every = 0) => new Response(new ReadableStream({async pull(c) {
  await later(every);
  pieces.length ? c.enqueue(new TextEncoder().encode(pieces.shift())) : c.close();
}}));
const hangs = (_, {signal}) => new Promise((_, no) => signal.addEventListener("abort", () => no(signal.reason)));

test("a file comes whole, and one that is not there says so", async () => {
  assert.equal(await body("a", async () => answer(["ab", "cd"]), SECOND), "abcd");
  await assert.rejects(body("a", async () => new Response("", {status: 404}), SECOND), e => e.gone === true);
  await assert.rejects(body("a", async () => new Response("", {status: 503}), SECOND), e => e.gone === false);
});

test("a file that hangs is given up and asked for again", async () => {
  let n = 0;
  assert.equal(await again(() => body("a", (...all) => n++ ? answer(["here"]) : hangs(...all), SECOND)), "here");
  assert.equal(n, 2);
});

test("a file that waits its turn is left alone while another one still comes", async () => {
  let ended = false;
  const slow = body("slow", async () => answer(Array(30).fill("x"), SECOND * 2), SECOND); // three times as long as a quiet line may be
  const queued = body("queued", hangs, SECOND).catch(() => (ended = true));
  assert.equal((await slow).length, 30);
  assert.equal(ended, false);
  await queued; // and then the line is quiet, and it is given up
  assert.equal(ended, true);
});
