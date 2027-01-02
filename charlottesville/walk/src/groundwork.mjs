// The ground of the whole walk, worked out beside the page (a worker, dist/walk/groundwork.js), so the walker never waits for it.
import {groundPosts} from "./geo.mjs";

self.onmessage = async ({data: {paths, lower}}) => {
  try {
    const docs = await Promise.all(paths.map(async p => {
      const res = await fetch(p);
      if (!res.ok) throw new Error(p + " " + res.status);
      return res.json();
    }));
    const {at, ...posts} = groundPosts(...docs, lower);
    self.postMessage({posts}, [posts.v.buffer]);
  } catch (err) {
    self.postMessage({error: err.message});
  }
};
