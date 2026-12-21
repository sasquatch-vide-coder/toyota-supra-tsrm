// Run after building. Exercise the production routes against the local archive.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { before, after, test } from "node:test";
import next from "next";

const site = "https://tsrm.sasquatchvc.com";
let app, server, origin;

before(async () => {
  process.env.DATABASE_URL = "";
  app = next({ dev: false, hostname: "127.0.0.1" });
  await app.prepare();
  server = createServer(app.getRequestHandler());
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  origin = "http://127.0.0.1:" + server.address().port;
});

after(async () => {
  server?.close();
  await app?.close();
});

async function get(path) {
  const response = await fetch(origin + path, { signal: AbortSignal.timeout(10_000) });
  assert.equal(response.status, 200, path);
  return response;
}

test("answer discovery leaves the workshop navigation unchanged", async () => {
  for (const path of ["/", "/mk2", "/mk3", "/mk4", "/search", "/mk3/tsrm/IG/8"]) {
    assert.doesNotMatch(await (await get(path)).text(), /Quick Answers|href="\/answers/);
  }
  assert.ok((await (await get("/llms.txt")).text()).includes(site + "/answers"));
});

test("every answer has a canonical URL, visible text and working factory citations", async () => {
  const sitemap = await (await get("/sitemap.xml")).text();
  const urls = Array.from(sitemap.matchAll(/<loc>(.*?)<\/loc>/g), m => m[1]);
  const listed = new Set(urls);
  assert.equal(listed.size, urls.length);
  const index = await (await get("/answers")).text();
  const items = urls.filter(url => /\/answers\/mk[234]\//.test(url));
  assert.ok(items.length >= 50);
  const pages = new Map();
  for (const url of items) {
    const path = new URL(url).pathname;
    assert.ok(index.includes('href="' + path + '"'), path);
    const html = await (await get(path)).text();
    assert.ok(html.includes('rel="canonical" href="' + url + '"'), path);
    const nodes = Array.from(html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs),
      match => JSON.parse(match[1])).flatMap(schema => schema["@graph"] ?? []);
    const article = nodes.find(node => node["@type"] === "TechArticle");
    assert.equal(article?.url, url);
    assert.ok(article.citation.length > 0);
    assert.ok(html.includes('<p class="answer-lead">' + article.description + "</p>"), path);
    for (const citation of article.citation) {
      const scan = new URL(citation.url).pathname;
      assert.ok(listed.has(citation.url) && html.includes('href="' + scan + '"'), citation.url);
      if (!pages.has(scan)) {
        const data = await (await get("/api/pages" + scan)).json();
        assert.ok(data.title && data.ocr_text);
        assert.equal(data.image, citation.image);
        const image = await get(new URL(data.image).pathname);
        assert.equal(image.headers.get("content-type"), "image/png");
        assert.ok((await image.arrayBuffer()).byteLength > 0);
        assert.ok((await (await get(scan)).text()).includes('rel="canonical" href="' + citation.url + '"'));
        pages.set(scan, data);
      }
      assert.ok(pages.get(scan).quick_answers.some(a => a.url === url), path);
    }
  }
});

test("search prioritizes matching scans and respects engine and document filters", async () => {
  for (const [q, expected, model = "all", doc = "both"] of [
    ["What is the spark plug gap for a 7M-GTE?", "/mk3/tsrm/IG/8"],
    ["How do I check fuel pressure on a 2JZ-GTE?", "/mk4/tsrm/SFTE/8"],
    ["2jzge fuel pressure", "/mk4/tsrm/SFGE/8"],
    ["MK IV non-turbo spark plug gap", "/mk4/tsrm/IGE/6"],
    ["Where is the fuel pump relay?", "/mk2/ewd/RL/1", "mk2", "ewd"],
    ["Where is the EFI fuse?", "/mk3/ewd/RL/1", "mk3-ewd"],
    ["How much oil does a 5M-GE take?", "/mk2/tsrm/LU/3"],
    ["What does code 52 mean on a 7MGTE?", "/mk3/tsrm/FI/28"],
    ["How do I replace the timing belt on a 7M-GTE?", "/mk3/tsrm/EM/22"],
  ]) {
    const params = new URLSearchParams({ q, model, doc });
    const { answers, results } = await (await get("/api/search?" + params)).json();
    assert.equal(results[0]?.url, expected, q);
    assert.equal(new Set(results.map(r => r.url)).size, results.length);
    if (doc === "ewd" || model.endsWith("-ewd")) assert.ok(results.every(r => r.doc === "ewd"));
    if (q.includes("5M-GE")) assert.deepEqual(answers.map(a => a.url), ["/answers/mk2/engine-oil-capacity"]);
    if (q.includes("2JZ-GTE")) assert.ok(results.every(r => r.section !== "SFGE"));
  }
  const filtered = await (await get("/api/search?q=7mgte+plug+gap&model=mk2")).json();
  assert.deepEqual(filtered.results, []);
});
