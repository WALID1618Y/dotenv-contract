import assert from "node:assert/strict";
import test from "node:test";
import { formatDotenvValue, parseDotenv } from "../src/parser.ts";

test("parseDotenv parses standard, exported, quoted, and multiline values with line numbers", () => {
  const input = [
    "\uFEFF# Header comment",
    "PORT=3000 # inline comment",
    "export HOST=127.0.0.1",
    'GREETING="hello\\n\\"world\\""',
    "SINGLE='no\\nescape#kept'",
    'MULTILINE="line1',
    'line2"',
    "HASH_NO_SPACE=foo#bar",
    "EMPTY=",
  ].join("\n");

  const parsed = parseDotenv(input);
  assert.deepEqual(parsed.diagnostics, []);
  assert.equal(parsed.values.PORT, "3000");
  assert.equal(parsed.values.HOST, "127.0.0.1");
  assert.equal(parsed.values.GREETING, 'hello\n"world"');
  assert.equal(parsed.values.SINGLE, "no\\nescape#kept");
  assert.equal(parsed.values.MULTILINE, "line1\nline2");
  assert.equal(parsed.values.HASH_NO_SPACE, "foo#bar");
  assert.equal(parsed.values.EMPTY, "");
  assert.equal(parsed.linesByKey.MULTILINE, 6);
  assert.equal(parsed.linesByKey.EMPTY, 9);
});

test("parseDotenv reports duplicate keys, invalid lines, and unterminated quotes", () => {
  const input = [
    "GOOD=1",
    "not_an_assignment",
    "BAD-KEY=2",
    "GOOD=3",
    'BROKEN="unclosed',
  ].join("\n");

  const parsed = parseDotenv(input);
  assert.equal(parsed.values.GOOD, "3");
  assert.equal(parsed.values.BROKEN, "unclosed");
  assert.deepEqual(
    parsed.diagnostics.map((d) => [d.code, d.line]),
    [
      ["INVALID_LINE", 2],
      ["INVALID_LINE", 3],
      ["DUPLICATE_KEY", 4],
      ["UNTERMINATED_QUOTE", 5],
    ],
  );
});

test("formatDotenvValue quotes whitespace and control characters safely", () => {
  assert.equal(formatDotenvValue(""), "");
  assert.equal(formatDotenvValue("production"), "production");
  assert.equal(formatDotenvValue("hello world"), '"hello world"');
  assert.equal(formatDotenvValue("a\nb"), '"a\\nb"');
});
