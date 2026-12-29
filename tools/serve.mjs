// Serve dist/ on a free local port: const {origin, server} = await serve()
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {extname, join, normalize} from "node:path";
import {fileURLToPath} from "node:url";

const root = fileURLToPath(new URL("../dist/", import.meta.url));
const TYPES = {".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".glb": "model/gltf-binary", ".mp3": "audio/mpeg", ".jpg": "image/jpeg", ".png": "image/png", ".ico": "image/x-icon", ".xml": "application/xml", ".webmanifest": "application/manifest+json"};

export async function serve() {
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/\/$/, "/index.html");
    try {
      const body = await readFile(join(root, path));
      res.writeHead(200, {"content-type": TYPES[extname(path)] || "text/plain"}).end(body);
    } catch {
      res.writeHead(404).end();
    }
  }).listen(0, "127.0.0.1");
  await new Promise(r => server.once("listening", r));
  return {server, origin: `http://127.0.0.1:${server.address().port}`};
}
